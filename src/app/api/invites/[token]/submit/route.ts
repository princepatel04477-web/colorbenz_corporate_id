import { NextResponse } from "next/server";
import { z } from "zod";
import {
  enforceLockedRosterFields,
  validateInviteToken,
} from "@/lib/invites/validate";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { isEmployeeFilePath } from "@/lib/storage/objects";
import { runReviewAndRender, saveSubmission } from "@/lib/cards/submissions";

const submitSchema = z.object({
  fields: z.record(z.string(), z.string().optional()).default({}),
  photo_path: z.string().min(1).optional().nullable(),
  cropped_photo_path: z.string().min(1),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> }
) {
  const { token } = await context.params;
  const result = await validateInviteToken(token);

  if (!result.ok) {
    const status =
      result.reason === "invalid"
        ? 404
        : result.reason === "used"
          ? 409
          : 410;
    return NextResponse.json(
      { error: result.message, reason: result.reason },
      { status }
    );
  }

  const body = await request.json().catch(() => ({}));
  const parsed = submitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid submission payload" },
      { status: 400 }
    );
  }

  const { organization_id: orgId, employee_id: employeeId } = result.invite;
  const originalPath = parsed.data.photo_path || parsed.data.cropped_photo_path;
  if (
    !isEmployeeFilePath(parsed.data.cropped_photo_path, orgId, employeeId) ||
    !isEmployeeFilePath(originalPath, orgId, employeeId)
  ) {
    return NextResponse.json(
      { error: "Photo path does not belong to this employee invite." },
      { status: 403 }
    );
  }

  const lockCheck = enforceLockedRosterFields(
    result.templateVersion.fields_schema,
    result.employee,
    parsed.data.fields
  );

  if (!lockCheck.ok) {
    return NextResponse.json(
      { error: lockCheck.message, field: lockCheck.field },
      { status: 400 }
    );
  }

  // Check required text fields
  for (const field of result.templateVersion.fields_schema) {
    if (field.type === "photo") continue;
    if (field.required && !(lockCheck.mergedFields[field.key] || "").trim()) {
      return NextResponse.json(
        { error: `${field.label} is required.` },
        { status: 400 }
      );
    }
  }

  const admin = createSupabaseAdminClient();
  const nowIso = new Date().toISOString();

  // Close the invite first, so sending the form twice makes one submission.
  const { data: claimed, error: claimError } = await admin
    .from("invites")
    .update({ status: "used", used_at: nowIso })
    .eq("id", result.invite.id)
    .eq("status", "active")
    .select("id")
    .maybeSingle();
  if (claimError) {
    return NextResponse.json(
      { error: "Could not send your details. Please try again." },
      { status: 503 }
    );
  }
  if (!claimed) {
    return NextResponse.json(
      {
        error: "Your card details have already been submitted with this link.",
        reason: "used",
      },
      { status: 409 }
    );
  }

  // Create submission pinned to invite.template_version_id and queue its review
  let submission;
  try {
    submission = await saveSubmission({
      organizationId: result.invite.organization_id,
      employeeId: result.invite.employee_id,
      inviteId: result.invite.id,
      templateVersionId: result.invite.template_version_id,
      fields: lockCheck.mergedFields,
      photoPath: originalPath,
      croppedPhotoPath: parsed.data.cropped_photo_path,
    });
  } catch (err) {
    // Nothing was saved, so let the employee use the link again.
    await admin
      .from("invites")
      .update({ status: "active", used_at: null })
      .eq("id", result.invite.id);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save submission." },
      { status: 400 }
    );
  }

  await runReviewAndRender();

  return NextResponse.json({ submission }, { status: 201 });
}
