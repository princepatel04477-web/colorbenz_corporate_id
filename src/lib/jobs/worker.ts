import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { generateOpaqueToken, hashToken } from "@/lib/security/tokens";
import { getAppUrl } from "@/lib/env";
import { sendTransactionalEmail } from "@/lib/email/delivery";
import { runDeterministicChecks } from "@/lib/review/deterministic";
import {
  RetryableProviderError,
  runAiPhotoQualityCheck,
} from "@/lib/review/ai-photo";
import { renderCardSidePdf } from "@/lib/pdf/render-card";
import type { TemplateFieldConfig } from "@/lib/templates/schema";

export interface JobProcessSummary {
  processed: number;
  succeeded: number;
  retried: number;
  failed: number;
}

/**
 * Processes queued or due retry_scheduled jobs idempotently.
 * Safe to invoke concurrently or repeatedly without issuing duplicate cards.
 */
export async function processPendingJobs(limit = 10): Promise<JobProcessSummary> {
  const admin = createSupabaseAdminClient();
  const nowIso = new Date().toISOString();

  const { data: jobs } = await admin
    .from("review_jobs")
    .select("*")
    .in("status", ["queued", "retry_scheduled"])
    .lte("run_after", nowIso)
    .order("created_at", { ascending: true })
    .limit(limit);

  const summary: JobProcessSummary = {
    processed: 0,
    succeeded: 0,
    retried: 0,
    failed: 0,
  };

  for (const job of jobs ?? []) {
    // Optimistic lock: claim job only if still queued/retry_scheduled
    const { data: claimed } = await admin
      .from("review_jobs")
      .update({
        status: "processing",
        locked_at: new Date().toISOString(),
        attempts: job.attempts + 1,
      })
      .eq("id", job.id)
      .in("status", ["queued", "retry_scheduled"])
      .select("*")
      .maybeSingle();

    if (!claimed) continue;
    summary.processed += 1;

    try {
      if (claimed.job_type === "review") {
        await handleReviewJob(claimed);
      } else if (claimed.job_type === "render") {
        await handleRenderJob(claimed);
      }

      await admin
        .from("review_jobs")
        .update({
          status: "succeeded",
          completed_at: new Date().toISOString(),
          last_error: null,
        })
        .eq("id", claimed.id);

      summary.succeeded += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unknown worker error";
      const isRetryable = err instanceof RetryableProviderError;

      if (isRetryable && claimed.attempts < claimed.max_attempts) {
        const backoffSec = 30 * Math.pow(2, claimed.attempts - 1);
        const nextRun = new Date(Date.now() + backoffSec * 1000).toISOString();
        await admin
          .from("review_jobs")
          .update({
            status: "retry_scheduled",
            last_error: msg,
            run_after: nextRun,
          })
          .eq("id", claimed.id);
        summary.retried += 1;
      } else {
        await admin
          .from("review_jobs")
          .update({
            status: "failed",
            last_error: msg,
            completed_at: new Date().toISOString(),
          })
          .eq("id", claimed.id);

        // Route unresolved failure to company admin
        await admin
          .from("submissions")
          .update({
            status: "action_required",
            correction_reasons: [
              {
                code: "SYSTEM_REVIEW_FAILED",
                message: `Automated processing could not complete: ${msg}`,
              },
            ],
          })
          .eq("id", claimed.submission_id);

        summary.failed += 1;
      }
    }
  }

  return summary;
}

async function handleReviewJob(job: {
  id: string;
  organization_id: string;
  submission_id: string;
}) {
  const admin = createSupabaseAdminClient();

  const { data: submission } = await admin
    .from("submissions")
    .select("*")
    .eq("id", job.submission_id)
    .single();

  if (!submission) {
    throw new Error("Submission not found.");
  }

  const [{ data: employee }, { data: tplVersion }] = await Promise.all([
    admin
      .from("employees")
      .select("*")
      .eq("id", submission.employee_id)
      .single(),
    admin
      .from("template_versions")
      .select("*")
      .eq("id", submission.template_version_id)
      .single(),
  ]);

  if (!employee || !tplVersion) {
    throw new Error("Employee or template version missing for submission.");
  }

  let photoBytes: Uint8Array | null = null;
  let photoMimeType: string | null = null;

  const photoPath = submission.cropped_photo_path || submission.photo_path;
  if (photoPath) {
    const { data: blob } = await admin.storage
      .from("employee-photos")
      .download(photoPath);
    if (blob) {
      photoBytes = new Uint8Array(await blob.arrayBuffer());
      photoMimeType = blob.type || "image/png";
    }
  }

  const fieldsSchema = (tplVersion.fields_schema ?? []) as TemplateFieldConfig[];
  const submittedFields = (submission.submitted_fields ?? {}) as Record<
    string,
    string
  >;

  const det = runDeterministicChecks({
    fieldsSchema,
    employee,
    submittedFields,
    photoBytes,
    photoMimeType,
  });

  if (!det.passed) {
    await applyReviewFailure(
      submission,
      det.reasons,
      det.needsAdminAction
    );
    return;
  }

  if (photoBytes) {
    const aiResult = await runAiPhotoQualityCheck(
      photoBytes,
      photoMimeType || "image/png"
    );

    if (!aiResult.passed) {
      await applyReviewFailure(submission, aiResult.reasons, false);
      return;
    }

    if (aiResult.normalizedPhotoBytes) {
      const normPath = `${submission.organization_id}/${submission.employee_id}/${submission.id}-normalized.png`;
      await admin.storage
        .from("employee-photos")
        .upload(normPath, aiResult.normalizedPhotoBytes, {
          contentType: "image/png",
          upsert: true,
        });
      await admin
        .from("submissions")
        .update({ cropped_photo_path: normPath })
        .eq("id", submission.id);
    }
  }

  // Passed all checks -> mark approved & enqueue idempotent render job
  const nowIso = new Date().toISOString();
  await admin
    .from("submissions")
    .update({
      status: "approved",
      correction_reasons: [],
      reviewed_at: nowIso,
    })
    .eq("id", submission.id);

  await admin.from("review_jobs").upsert(
    {
      organization_id: submission.organization_id,
      submission_id: submission.id,
      job_type: "render",
      idempotency_key: `render:${submission.id}`,
      status: "queued",
      run_after: nowIso,
    },
    { onConflict: "idempotency_key", ignoreDuplicates: true }
  );
}

async function applyReviewFailure(
  submission: {
    id: string;
    organization_id: string;
    employee_id: string;
    template_version_id: string;
    invite_id: string | null;
  },
  reasons: Array<{ code: string; message: string; field?: string }>,
  needsAdminAction: boolean
) {
  const admin = createSupabaseAdminClient();

  // Check if employee already has >= 2 prior correction rounds -> route to admin
  const { count } = await admin
    .from("submissions")
    .select("id", { count: "exact", head: true })
    .eq("employee_id", submission.employee_id)
    .eq("status", "needs_correction");

  // Details an admin entered (no invite) go back to the admin, not the employee.
  const routeToAdmin =
    needsAdminAction || !submission.invite_id || (count ?? 0) >= 2;
  const nextStatus = routeToAdmin ? "action_required" : "needs_correction";

  await admin
    .from("submissions")
    .update({
      status: nextStatus,
      correction_reasons: reasons,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", submission.id);

  if (!routeToAdmin) {
    // Issue a time-limited resubmission link (7 days)
    await admin
      .from("invites")
      .update({ status: "revoked" })
      .eq("organization_id", submission.organization_id)
      .eq("employee_id", submission.employee_id)
      .eq("status", "active");

    const rawToken = generateOpaqueToken(32);
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(
      Date.now() + 7 * 24 * 60 * 60 * 1000
    ).toISOString();

    await admin.from("invites").insert({
      organization_id: submission.organization_id,
      employee_id: submission.employee_id,
      template_version_id: submission.template_version_id,
      token_hash: tokenHash,
      purpose: "resubmission",
      status: "active",
      expires_at: expiresAt,
    });

    // Send the employee their correction reasons and the new private link.
    const [{ data: employee }, { data: org }] = await Promise.all([
      admin
        .from("employees")
        .select("full_name, email")
        .eq("id", submission.employee_id)
        .maybeSingle(),
      admin
        .from("organizations")
        .select("name")
        .eq("id", submission.organization_id)
        .maybeSingle(),
    ]);

    if (employee?.email) {
      const url = `${getAppUrl()}/i/${encodeURIComponent(rawToken)}`;
      const reasonLines = reasons.map((r) => `- ${r.message}`).join("\n");
      try {
        await sendTransactionalEmail({
          to: employee.email,
          subject: `${org?.name ?? "Your company"} — please update your ID card details`,
          text: `Hello ${employee.full_name},\n\nWe could not approve your ID card submission yet:\n${reasonLines}\n\nPlease fix these using your private link (valid for 7 days):\n${url}\n`,
        });
      } catch {
        // Email is best-effort; company admins can still issue a fresh link.
      }
    }
  }
}

async function handleRenderJob(job: {
  id: string;
  organization_id: string;
  submission_id: string;
}) {
  const admin = createSupabaseAdminClient();

  // Idempotency guard: never create duplicate initial issuance records
  const { data: existingCard } = await admin
    .from("issued_cards")
    .select("id")
    .eq("submission_id", job.submission_id)
    .eq("issuance_type", "initial")
    .maybeSingle();

  if (existingCard) {
    return;
  }

  const { data: submission } = await admin
    .from("submissions")
    .select("*")
    .eq("id", job.submission_id)
    .single();

  if (!submission) {
    throw new Error("Submission not found for render job.");
  }

  const [{ data: employee }, { data: tplVersion }] = await Promise.all([
    admin
      .from("employees")
      .select("*")
      .eq("id", submission.employee_id)
      .single(),
    admin
      .from("template_versions")
      .select("*")
      .eq("id", submission.template_version_id)
      .single(),
  ]);

  if (!employee || !tplVersion) {
    throw new Error("Employee or template version missing for render job.");
  }

  // Download artwork & photo
  let frontArtBytes: Uint8Array | null = null;
  let backArtBytes: Uint8Array | null = null;
  let photoBytes: Uint8Array | null = null;
  let photoMime: string | null = null;

  if (tplVersion.front_artwork_path) {
    const { data } = await admin.storage
      .from("template-artwork")
      .download(tplVersion.front_artwork_path);
    if (data) frontArtBytes = new Uint8Array(await data.arrayBuffer());
  }

  if (tplVersion.back_artwork_path) {
    const { data } = await admin.storage
      .from("template-artwork")
      .download(tplVersion.back_artwork_path);
    if (data) backArtBytes = new Uint8Array(await data.arrayBuffer());
  }

  const photoPath = submission.cropped_photo_path || submission.photo_path;
  if (photoPath) {
    const { data } = await admin.storage
      .from("employee-photos")
      .download(photoPath);
    if (data) {
      photoBytes = new Uint8Array(await data.arrayBuffer());
      photoMime = data.type || "image/png";
    }
  }

  const fields = (tplVersion.fields_schema ?? []) as TemplateFieldConfig[];
  const values: Record<string, string> = {
    full_name: employee.full_name,
    display_name:
      submission.submitted_fields?.display_name ||
      employee.display_name ||
      employee.full_name,
    staff_id: employee.staff_id,
    department: employee.department || "",
    job_title: employee.job_title || "",
    email: submission.submitted_fields?.email || employee.email || "",
  };

  const widthMm = Number(tplVersion.width_mm);
  const heightMm = Number(tplVersion.height_mm);

  const [frontPdf, backPdf] = await Promise.all([
    renderCardSidePdf({
      side: "front",
      widthMm,
      heightMm,
      artworkBytes: frontArtBytes,
      fields,
      values,
      photoBytes,
      photoMimeType: photoMime,
    }),
    renderCardSidePdf({
      side: "back",
      widthMm,
      heightMm,
      artworkBytes: backArtBytes,
      fields,
      values,
      photoBytes,
      photoMimeType: photoMime,
    }),
  ]);

  const cardNumber = `${employee.staff_id}-${Date.now().toString(36).toUpperCase()}`;
  const basePath = `${submission.organization_id}/${submission.employee_id}/${submission.id}`;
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

  // A newer submission replaces the employee's earlier card, so the print queue
  // never holds two current cards for one person.
  const { data: previousCards } = await admin
    .from("issued_cards")
    .select("id")
    .eq("organization_id", submission.organization_id)
    .eq("employee_id", submission.employee_id)
    .in("status", ["queued", "printed", "issued"])
    .order("created_at", { ascending: false });

  const { error: cardError } = await admin.from("issued_cards").insert({
    organization_id: submission.organization_id,
    employee_id: submission.employee_id,
    submission_id: submission.id,
    template_version_id: submission.template_version_id,
    card_number: cardNumber,
    issuance_type: "initial",
    status: "queued",
    front_pdf_path: frontPdfPath,
    back_pdf_path: backPdfPath,
    supersedes_card_id: previousCards?.[0]?.id ?? null,
    issued_at: new Date().toISOString(),
  });
  if (cardError) {
    throw new Error(`Card could not be saved: ${cardError.message}`);
  }

  if (previousCards?.length) {
    await admin
      .from("issued_cards")
      .update({ status: "replaced" })
      .in(
        "id",
        previousCards.map((c) => c.id)
      );
  }
}
