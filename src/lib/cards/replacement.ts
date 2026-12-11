import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { renderCardSidePdf } from "@/lib/pdf/render-card";
import { generateOpaqueToken, hashToken } from "@/lib/security/tokens";
import { getPublicEnv } from "@/lib/env";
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

  // Mark previous active cards as replaced (retaining issuance history)
  if (params.previousCardId) {
    await admin
      .from("issued_cards")
      .update({ status: "replaced" })
      .eq("id", params.previousCardId)
      .eq("organization_id", params.organizationId);
  } else {
    await admin
      .from("issued_cards")
      .update({ status: "replaced" })
      .eq("organization_id", params.organizationId)
      .eq("employee_id", params.employeeId)
      .in("status", ["queued", "printed", "issued"]);
  }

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
      let frontArt: Uint8Array | null = null;
      let backArt: Uint8Array | null = null;
      let photoBytes: Uint8Array | null = null;
      let photoMime: string | null = null;

      if (tplVersion.front_artwork_path) {
        const { data } = await admin.storage
          .from("template-artwork")
          .download(tplVersion.front_artwork_path);
        if (data) frontArt = new Uint8Array(await data.arrayBuffer());
      }
      if (tplVersion.back_artwork_path) {
        const { data } = await admin.storage
          .from("template-artwork")
          .download(tplVersion.back_artwork_path);
        if (data) backArt = new Uint8Array(await data.arrayBuffer());
      }
      const pPath = approvedSub.cropped_photo_path || approvedSub.photo_path;
      if (pPath) {
        const { data } = await admin.storage
          .from("employee-photos")
          .download(pPath);
        if (data) {
          photoBytes = new Uint8Array(await data.arrayBuffer());
          photoMime = data.type || "image/png";
        }
      }

      const fields = (tplVersion.fields_schema ?? []) as TemplateFieldConfig[];
      const values: Record<string, string> = {
        full_name: employee.full_name,
        display_name: employee.display_name || employee.full_name,
        staff_id: employee.staff_id,
        department: employee.department || "",
        job_title: employee.job_title || "",
        email: employee.email || "",
      };

      const widthMm = Number(tplVersion.width_mm);
      const heightMm = Number(tplVersion.height_mm);

      const [frontPdf, backPdf] = await Promise.all([
        renderCardSidePdf({
          side: "front",
          widthMm,
          heightMm,
          artworkBytes: frontArt,
          fields,
          values,
          photoBytes,
          photoMimeType: photoMime,
        }),
        renderCardSidePdf({
          side: "back",
          widthMm,
          heightMm,
          artworkBytes: backArt,
          fields,
          values,
          photoBytes,
          photoMimeType: photoMime,
        }),
      ]);

      const suffix = Date.now().toString(36).toUpperCase();
      const cardNumber = `${employee.staff_id}-R${suffix}`;
      const basePath = `${params.organizationId}/${params.employeeId}/repl-${suffix}`;
      const frontPdfPath = `${basePath}-front.pdf`;
      const backPdfPath = `${basePath}-back.pdf`;

      await Promise.all([
        admin.storage.from("issued-cards-pdf").upload(frontPdfPath, frontPdf, {
          contentType: "application/pdf",
          upsert: true,
        }),
        admin.storage.from("issued-cards-pdf").upload(backPdfPath, backPdf, {
          contentType: "application/pdf",
          upsert: true,
        }),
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

  await admin.from("invites").insert({
    organization_id: params.organizationId,
    employee_id: params.employeeId,
    template_version_id: templateVersionId,
    token_hash: tokenHash,
    purpose: "resubmission",
    status: "active",
    expires_at: expiresAt,
    created_by: params.requestedByUserId ?? null,
  });

  const { appUrl } = getPublicEnv();
  return {
    mode: "invited_for_new_photo",
    inviteUrl: `${appUrl}/i/${encodeURIComponent(rawToken)}`,
  };
}
