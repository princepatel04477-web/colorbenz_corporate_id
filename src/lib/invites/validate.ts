import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { hashToken } from "@/lib/security/tokens";
import type { TemplateFieldConfig, TemplateVersionRecord } from "@/lib/templates/schema";
import { enforceLockedRosterFields } from "@/lib/invites/locked-fields";

export { enforceLockedRosterFields };

export type InviteFailureReason = "invalid" | "expired" | "revoked" | "used";

export interface ValidatedInviteContext {
  ok: true;
  invite: {
    id: string;
    organization_id: string;
    employee_id: string;
    template_version_id: string;
    purpose: "initial" | "resubmission";
    status: string;
    expires_at: string;
  };
  organization: {
    id: string;
    name: string;
    slug: string;
  };
  employee: {
    id: string;
    staff_id: string;
    full_name: string;
    display_name: string | null;
    department: string;
    job_title: string;
    email: string | null;
  };
  templateVersion: TemplateVersionRecord;
  previousSubmission: {
    id: string;
    status: string;
    submitted_fields: Record<string, string>;
    photo_path: string | null;
    cropped_photo_path: string | null;
    correction_reasons: Array<{ code: string; message: string; field?: string }>;
  } | null;
}

export type InviteValidationResult =
  | ValidatedInviteContext
  | { ok: false; reason: InviteFailureReason; message: string };

export async function validateInviteToken(
  rawToken: string
): Promise<InviteValidationResult> {
  if (!rawToken || rawToken.trim().length < 16) {
    return {
      ok: false,
      reason: "invalid",
      message: "This invite link is invalid.",
    };
  }

  const tokenHash = hashToken(rawToken.trim());
  const admin = createSupabaseAdminClient();

  const { data: invite, error } = await admin
    .from("invites")
    .select(
      "id, organization_id, employee_id, template_version_id, purpose, status, expires_at, used_at"
    )
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (error || !invite) {
    return {
      ok: false,
      reason: "invalid",
      message: "This invite link was not found.",
    };
  }

  if (invite.status === "revoked") {
    return {
      ok: false,
      reason: "revoked",
      message:
        "This invite link has been revoked by your company administrator.",
    };
  }

  if (invite.status === "used") {
    return {
      ok: false,
      reason: "used",
      message: "Your card details have already been submitted with this link.",
    };
  }

  if (
    invite.status === "expired" ||
    new Date(invite.expires_at).getTime() < Date.now()
  ) {
    if (invite.status === "active") {
      await admin
        .from("invites")
        .update({ status: "expired" })
        .eq("id", invite.id);
    }
    return {
      ok: false,
      reason: "expired",
      message:
        "This invite link has expired. Contact your company administrator for a new link.",
    };
  }

  const [{ data: org }, { data: employee }, { data: tplVersion }] =
    await Promise.all([
      admin
        .from("organizations")
        .select("id, name, slug")
        .eq("id", invite.organization_id)
        .single(),
      admin
        .from("employees")
        .select(
          "id, staff_id, full_name, display_name, department, job_title, email, status"
        )
        .eq("id", invite.employee_id)
        .single(),
      admin
        .from("template_versions")
        .select("*")
        .eq("id", invite.template_version_id)
        .single(),
    ]);

  if (!org || !employee || !tplVersion) {
    return {
      ok: false,
      reason: "invalid",
      message: "Invite configuration is incomplete.",
    };
  }

  if (employee.status !== "active") {
    return {
      ok: false,
      reason: "revoked",
      message: "This employee record is no longer active.",
    };
  }

  const { data: prevSub } = await admin
    .from("submissions")
    .select(
      "id, status, submitted_fields, photo_path, cropped_photo_path, correction_reasons"
    )
    .eq("organization_id", invite.organization_id)
    .eq("employee_id", invite.employee_id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return {
    ok: true,
    invite: {
      id: invite.id,
      organization_id: invite.organization_id,
      employee_id: invite.employee_id,
      template_version_id: invite.template_version_id,
      purpose: invite.purpose as "initial" | "resubmission",
      status: invite.status,
      expires_at: invite.expires_at,
    },
    organization: org,
    employee,
    templateVersion: {
      ...tplVersion,
      width_mm: Number(tplVersion.width_mm),
      height_mm: Number(tplVersion.height_mm),
      fields_schema: (tplVersion.fields_schema ?? []) as TemplateFieldConfig[],
    },
    previousSubmission: prevSub
      ? {
          id: prevSub.id,
          status: prevSub.status,
          submitted_fields: (prevSub.submitted_fields ?? {}) as Record<
            string,
            string
          >,
          photo_path: prevSub.photo_path,
          cropped_photo_path: prevSub.cropped_photo_path,
          correction_reasons: (prevSub.correction_reasons ?? []) as Array<{
            code: string;
            message: string;
            field?: string;
          }>,
        }
      : null,
  };
}
