import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { renderCardSidePdf } from "@/lib/pdf/render-card";
import { generateOpaqueToken, hashToken } from "@/lib/security/tokens";
import { getAppUrl } from "@/lib/env";
import { newCardNumber, retireOtherCards } from "@/lib/cards/issued";
import { cardValues } from "@/lib/cards/values";
import {
  downloadFile,
  isEmployeeFilePath,
  uploadFile,
} from "@/lib/storage/objects";
import type { TemplateFieldConfig } from "@/lib/templates/schema";

export interface ReplacementResult {
  mode: "reissued_to_print_queue" | "invited_for_new_photo";
  newCardId?: string;
  inviteUrl?: string;
}

export async function issueReplacementForEmployee(params: {
  organizationId: string;
  employeeId: string;
  reason: string;
  previousCardId?: string | null;
  requestedByUserId?: string | null;
  forceNewPhoto?: boolean;
  /** Fields just changed on the roster: these override what was submitted. */
  changedFields?: string[];
}): Promise<ReplacementResult> {
  const admin = createSupabaseAdminClient();
  const nowIso = new Date().toISOString();

  const [{ data: org }, { data: employee }] = await Promise.all([
    admin
      .from("organizations")
      .select("id, active_template_version_id")
      .eq("id", params.organizationId)
      .single(),
    admin
      .from("employees")
      .select("*")
      .eq("id", params.employeeId)
      .eq("organization_id", params.organizationId)
      .single(),
  ]);

  if (!employee) {
    throw new Error("Employee not found.");
  }
  if (employee.status !== "active") {
    throw new Error("This employee is inactive.");
  }

  // Find latest approved submission with photo
  const { data: approvedSub } = await admin
    .from("submissions")
    .select("*")
    .eq("organization_id", params.organizationId)
    .eq("employee_id", params.employeeId)
    .eq("status", "approved")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const templateVersionId =
    org?.active_template_version_id || approvedSub?.template_version_id;

  const canReusePhoto =
    !params.forceNewPhoto &&
    Boolean(approvedSub?.cropped_photo_path || approvedSub?.photo_path) &&
    Boolean(templateVersionId);

  if (canReusePhoto && approvedSub && templateVersionId) {
    const { data: tplVersion } = await admin
      .from("template_versions")
      .select("*")
      .eq("id", templateVersionId)
      .single();

    if (tplVersion) {
      const photoPath =
        approvedSub.cropped_photo_path || approvedSub.photo_path;
      if (
        !isEmployeeFilePath(photoPath, params.organizationId, params.employeeId)
      ) {
        throw new Error("The saved photo does not belong to this employee.");
      }
      const download = async (bucket: string, path: string | null, what: string) => {
        if (!path) return null;
        const file = await downloadFile(admin, bucket, path);
        if (!file) throw new Error(`The ${what} is missing. Add it again.`);
        return file;
      };
      const [frontArt, backArt, photo] = await Promise.all([
        download("template-artwork", tplVersion.front_artwork_path, "card artwork"),
        download("template-artwork", tplVersion.back_artwork_path, "card artwork"),
        download("employee-photos", photoPath, "employee photo"),
      ]);

      const fields = (tplVersion.fields_schema ?? []) as TemplateFieldConfig[];
      const submitted = { ...(approvedSub.submitted_fields ?? {}) } as Record<
        string,
        string
      >;
      if (params.changedFields?.length) {
        for (const key of params.changedFields) delete submitted[key];
        // Print sheets read these too, so the old text must not come back.
        const { error } = await admin
          .from("submissions")
          .update({ submitted_fields: submitted })
          .eq("id", approvedSub.id);
        if (error) throw new Error(error.message);
      }

      const shared = {
        widthMm: Number(tplVersion.width_mm),
        heightMm: Number(tplVersion.height_mm),
        fields,
        values: cardValues(fields, employee, submitted),
        photoBytes: photo?.bytes ?? null,
        photoMimeType: photo?.type ?? null,
      };
      const [frontPdf, backPdf] = await Promise.all([
        renderCardSidePdf({
          ...shared,
          side: "front",
          artworkBytes: frontArt?.bytes ?? null,
        }),
        renderCardSidePdf({
          ...shared,
          side: "back",
          artworkBytes: backArt?.bytes ?? null,
        }),
      ]);

      const cardNumber = newCardNumber(employee.staff_id, "R");
      const basePath = `${params.organizationId}/${params.employeeId}/repl-${crypto.randomUUID()}`;
      const frontPdfPath = `${basePath}-front.pdf`;
      const backPdfPath = `${basePath}-back.pdf`;
      const pdfType = "application/pdf";
      await Promise.all([
        uploadFile(admin, "issued-cards-pdf", frontPdfPath, frontPdf, pdfType),
        uploadFile(admin, "issued-cards-pdf", backPdfPath, backPdf, pdfType),
      ]);

      const { data: newCard, error } = await admin
        .from("issued_cards")
        .insert({
          organization_id: params.organizationId,
          employee_id: params.employeeId,
          submission_id: approvedSub.id,
          template_version_id: templateVersionId,
          card_number: cardNumber,
          issuance_type: "replacement",
          replacement_reason: params.reason,
          status: "queued",
          front_pdf_path: frontPdfPath,
          back_pdf_path: backPdfPath,
          supersedes_card_id: params.previousCardId ?? null,
          issued_by: params.requestedByUserId ?? null,
          issued_at: nowIso,
        })
        .select("id")
        .single();

      if (error || !newCard) {
        throw new Error(error?.message ?? "Failed to insert replacement card.");
      }

      // Only now that the new card exists does the old one stop counting.
      await retireOtherCards(
        params.organizationId,
        params.employeeId,
        newCard.id
      );

      return { mode: "reissued_to_print_queue", newCardId: newCard.id };
    }
  }

  // Otherwise request a new photo via resubmission invite
  if (!templateVersionId) {
    throw new Error("No published template assigned to organization.");
  }

  await admin
    .from("invites")
    .update({ status: "revoked" })
    .eq("organization_id", params.organizationId)
    .eq("employee_id", params.employeeId)
    .eq("status", "active");

  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();

  const { error: inviteError } = await admin.from("invites").insert({
    organization_id: params.organizationId,
    employee_id: params.employeeId,
    template_version_id: templateVersionId,
    token_hash: tokenHash,
    purpose: "resubmission",
    status: "active",
    expires_at: expiresAt,
    created_by: params.requestedByUserId ?? null,
  });
  if (inviteError) throw new Error(inviteError.message);

  await retireOtherCards(params.organizationId, params.employeeId, null);

  const appUrl = getAppUrl();
  return {
    mode: "invited_for_new_photo",
    inviteUrl: `${appUrl}/i/${encodeURIComponent(rawToken)}`,
  };
}
