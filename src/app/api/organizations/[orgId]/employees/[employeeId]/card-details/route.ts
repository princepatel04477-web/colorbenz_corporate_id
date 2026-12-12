import { NextResponse } from "next/server";
import { handleAuthError, requireOrgAccess } from "@/lib/auth/session";
import {
  createSupabaseAdminClient,
  createSupabaseServerClient,
} from "@/lib/supabase/server";
import { enforceLockedRosterFields } from "@/lib/invites/locked-fields";
import { runReviewAndRender, saveSubmission } from "@/lib/cards/submissions";
import type { TemplateFieldConfig } from "@/lib/templates/schema";
import { employeeDetailsSchema } from "@/lib/validation/schemas";

const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const EMPLOYEE_COLUMNS =
  "id, organization_id, staff_id, full_name, display_name, department, job_title, email, status, created_at";

/**
 * An admin fills in an employee's card themselves, with no employee link.
 * Multipart form: the employee details, plus an optional cropped PNG `photo`.
 * Without a new photo the last one is reused; with no photo at all, only the
 * details are saved.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ orgId: string; employeeId: string }> }
) {
  try {
    const { orgId, employeeId } = await context.params;
    await requireOrgAccess(orgId);

    const form = await request.formData();
    const parsed = employeeDetailsSchema.safeParse({
      full_name: form.get("full_name") ?? "",
      display_name: form.get("display_name") ?? "",
      department: form.get("department") ?? "",
      job_title: form.get("job_title") ?? "",
      email: form.get("email") ?? "",
    });
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid employee data" },
        { status: 400 }
      );
    }

    const photo = form.get("photo");
    let photoBytes: Uint8Array | null = null;
    if (photo instanceof File) {
      if (photo.size > MAX_PHOTO_BYTES) {
        return NextResponse.json(
          { error: "Photo must be 10 MB or smaller." },
          { status: 400 }
        );
      }
      photoBytes = new Uint8Array(await photo.arrayBuffer());
      if (!PNG_SIGNATURE.every((byte, i) => photoBytes?.[i] === byte)) {
        return NextResponse.json(
          { error: "Photo could not be read. Choose the photo again." },
          { status: 400 }
        );
      }
    }

    const supabase = await createSupabaseServerClient();
    const { data: current } = await supabase
      .from("employees")
      .select(EMPLOYEE_COLUMNS)
      .eq("id", employeeId)
      .eq("organization_id", orgId)
      .maybeSingle();
    if (!current) {
      return NextResponse.json({ error: "Employee not found." }, { status: 404 });
    }
    if (current.status !== "active") {
      return NextResponse.json(
        { error: "This employee is inactive." },
        { status: 400 }
      );
    }

    const details = {
      full_name: parsed.data.full_name,
      display_name: parsed.data.display_name || null,
      department: parsed.data.department,
      job_title: parsed.data.job_title,
      email: parsed.data.email || null,
    };

    const { data: org } = await supabase
      .from("organizations")
      .select("active_template_version_id")
      .eq("id", orgId)
      .single();
    const templateVersionId: string | null =
      org?.active_template_version_id ?? null;

    const admin = createSupabaseAdminClient();

    let previousPhotoPath: string | null = null;
    if (!photoBytes) {
      const { data: previous } = await admin
        .from("submissions")
        .select("cropped_photo_path")
        .eq("organization_id", orgId)
        .eq("employee_id", employeeId)
        .not("cropped_photo_path", "is", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      previousPhotoPath = previous?.cropped_photo_path ?? null;
    }
    const makesCard = Boolean(photoBytes || previousPhotoPath);

    let fieldsSchema: TemplateFieldConfig[] = [];
    if (templateVersionId) {
      const { data: version } = await admin
        .from("template_versions")
        .select("fields_schema")
        .eq("id", templateVersionId)
        .single();
      fieldsSchema = (version?.fields_schema ?? []) as TemplateFieldConfig[];
    }
    const merged = enforceLockedRosterFields(
      fieldsSchema,
      { ...current, ...details },
      {}
    );
    const fields = merged.ok ? merged.mergedFields : {};

    if (makesCard) {
      const missing = fieldsSchema.find(
        (f) => f.type !== "photo" && f.required && !(fields[f.key] ?? "").trim()
      );
      if (missing) {
        return NextResponse.json(
          { error: `${missing.label} is required on this company's card.` },
          { status: 400 }
        );
      }
    }

    const { data: employee, error: updateError } = await supabase
      .from("employees")
      .update(details)
      .eq("id", employeeId)
      .eq("organization_id", orgId)
      .select(EMPLOYEE_COLUMNS)
      .single();
    if (updateError || !employee) {
      return NextResponse.json(
        { error: updateError?.message ?? "Could not save the employee." },
        { status: 400 }
      );
    }

    if (!makesCard) {
      return NextResponse.json({ employee, submission: null, cardStatus: null });
    }

    let photoPath = previousPhotoPath;
    if (photoBytes) {
      photoPath = `${orgId}/${employeeId}/admin-cropped-${Date.now()}.png`;
      const { error: uploadError } = await admin.storage
        .from("employee-photos")
        .upload(photoPath, photoBytes, {
          contentType: "image/png",
          upsert: false,
        });
      if (uploadError) {
        return NextResponse.json(
          { error: `Photo could not be saved: ${uploadError.message}` },
          { status: 400 }
        );
      }
    }

    const saved = await saveSubmission({
      organizationId: orgId,
      employeeId,
      inviteId: null,
      templateVersionId,
      fields,
      photoPath: photoPath as string,
      croppedPhotoPath: photoPath as string,
    });

    // The admin has done it, so an open employee link is no longer needed.
    await admin
      .from("invites")
      .update({ status: "revoked" })
      .eq("organization_id", orgId)
      .eq("employee_id", employeeId)
      .eq("status", "active");

    if (templateVersionId) {
      await runReviewAndRender();
    }

    const [{ data: submission }, { data: card }] = await Promise.all([
      admin
        .from("submissions")
        .select("id, status, correction_reasons")
        .eq("id", saved.id)
        .single(),
      admin
        .from("issued_cards")
        .select("status")
        .eq("submission_id", saved.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    return NextResponse.json({
      employee,
      submission,
      cardStatus: card?.status ?? null,
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
