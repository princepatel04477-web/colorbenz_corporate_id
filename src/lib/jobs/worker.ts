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
import {
  downloadFile,
  isEmployeeFilePath,
  uploadFile,
} from "@/lib/storage/objects";
import { newCardNumber, retireOtherCards } from "@/lib/cards/issued";
import { cardValues } from "@/lib/cards/values";
import type { TemplateFieldConfig } from "@/lib/templates/schema";

export interface JobProcessSummary {
  processed: number;
  succeeded: number;
  retried: number;
  failed: number;
}

/** A job locked for longer than this belonged to a Worker that was stopped. */
const STALE_LOCK_MS = 5 * 60 * 1000;

/** Retries on a database error, so a dropped connection never loses a card. */
function throwOnDbError(error: { message: string; code?: string } | null) {
  // PGRST116: the row does not exist, which callers report themselves.
  if (error && error.code !== "PGRST116") {
    throw new RetryableProviderError(`Database error: ${error.message}`);
  }
}

async function markActionRequired(submissionId: string, message: string) {
  await createSupabaseAdminClient()
    .from("submissions")
    .update({
      status: "action_required",
      correction_reasons: [
        {
          code: "SYSTEM_REVIEW_FAILED",
          message: `Automated processing could not complete: ${message}`,
        },
      ],
    })
    .eq("id", submissionId);
}

/** Puts jobs back in the queue when the Worker running them was stopped. */
async function releaseStaleJobs() {
  const admin = createSupabaseAdminClient();
  const cutoff = new Date(Date.now() - STALE_LOCK_MS).toISOString();
  const { data: stale } = await admin
    .from("review_jobs")
    .select("id, submission_id, attempts, max_attempts, locked_at")
    .eq("status", "processing")
    .lt("locked_at", cutoff)
    .limit(50);

  for (const job of stale ?? []) {
    const canRetry = job.attempts < job.max_attempts;
    const message = "Processing stopped before it finished.";
    const nowIso = new Date().toISOString();
    const { data: released } = await admin
      .from("review_jobs")
      .update({
        status: canRetry ? "retry_scheduled" : "failed",
        last_error: message,
        run_after: nowIso,
        completed_at: canRetry ? null : nowIso,
      })
      .eq("id", job.id)
      .eq("status", "processing")
      .eq("locked_at", job.locked_at)
      .select("id")
      .maybeSingle();
    if (released && !canRetry) {
      await markActionRequired(job.submission_id, message);
    }
  }
}

/**
 * Processes queued or due retry_scheduled jobs idempotently.
 * Safe to invoke concurrently or repeatedly without issuing duplicate cards.
 */
export async function processPendingJobs(limit = 10): Promise<JobProcessSummary> {
  const admin = createSupabaseAdminClient();
  await releaseStaleJobs();
  const nowIso = new Date().toISOString();

  // "render" sorts before "review": finish cards that are nearly done first.
  const { data: jobs } = await admin
    .from("review_jobs")
    .select("*")
    .in("status", ["queued", "retry_scheduled"])
    .lte("run_after", nowIso)
    .order("job_type", { ascending: true })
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
        await markActionRequired(claimed.submission_id, msg);

        summary.failed += 1;
      }
    }
  }

  return summary;
}

async function loadSubmissionContext(job: {
  organization_id: string;
  submission_id: string;
}) {
  const admin = createSupabaseAdminClient();
  const { data: submission, error } = await admin
    .from("submissions")
    .select("*")
    .eq("id", job.submission_id)
    .eq("organization_id", job.organization_id)
    .single();
  throwOnDbError(error);
  if (!submission) throw new Error("Submission not found.");

  const [employeeResult, versionResult] = await Promise.all([
    admin
      .from("employees")
      .select("*")
      .eq("id", submission.employee_id)
      .eq("organization_id", submission.organization_id)
      .single(),
    admin
      .from("template_versions")
      .select("*")
      .eq("id", submission.template_version_id)
      .eq("organization_id", submission.organization_id)
      .single(),
  ]);
  throwOnDbError(employeeResult.error);
  throwOnDbError(versionResult.error);
  if (!employeeResult.data || !versionResult.data) {
    throw new Error("Employee or template version missing.");
  }
  return {
    submission,
    employee: employeeResult.data,
    tplVersion: versionResult.data,
  };
}

async function loadSubmissionPhoto(submission: {
  organization_id: string;
  employee_id: string;
  photo_path: string | null;
  cropped_photo_path: string | null;
}) {
  const path = submission.cropped_photo_path || submission.photo_path;
  if (!path) return null;
  if (
    !isEmployeeFilePath(
      path,
      submission.organization_id,
      submission.employee_id
    )
  ) {
    throw new Error("The photo does not belong to this employee.");
  }
  return downloadFile(createSupabaseAdminClient(), "employee-photos", path);
}

async function loadArtwork(path: string | null): Promise<Uint8Array | null> {
  if (!path) return null;
  const file = await downloadFile(
    createSupabaseAdminClient(),
    "template-artwork",
    path
  );
  if (!file) throw new Error("The card artwork is missing. Upload it again.");
  return file.bytes;
}

async function handleReviewJob(job: {
  id: string;
  organization_id: string;
  submission_id: string;
}) {
  const admin = createSupabaseAdminClient();
  const { submission, employee, tplVersion } = await loadSubmissionContext(job);

  const photo = await loadSubmissionPhoto(submission);
  const photoBytes = photo?.bytes ?? null;
  const photoMimeType = photo?.type ?? null;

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
      await uploadFile(
        admin,
        "employee-photos",
        normPath,
        aiResult.normalizedPhotoBytes,
        "image/png"
      );
      const { error } = await admin
        .from("submissions")
        .update({ cropped_photo_path: normPath })
        .eq("id", submission.id);
      throwOnDbError(error);
    }
  }

  // Passed all checks -> mark approved & enqueue idempotent render job
  const nowIso = new Date().toISOString();
  const { error: approveError } = await admin
    .from("submissions")
    .update({
      status: "approved",
      correction_reasons: [],
      reviewed_at: nowIso,
    })
    .eq("id", submission.id);
  throwOnDbError(approveError);

  const { error: renderError } = await admin.from("review_jobs").upsert(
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
  throwOnDbError(renderError);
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
  const { submission, employee, tplVersion } = await loadSubmissionContext(job);

  // Nothing to do if this submission already has its card, or if a newer one
  // from the same employee was approved: that one makes the current card.
  async function cardNotNeeded() {
    const [existing, newer] = await Promise.all([
      admin
        .from("issued_cards")
        .select("id")
        .eq("submission_id", submission.id)
        .eq("issuance_type", "initial")
        .limit(1),
      admin
        .from("submissions")
        .select("id")
        .eq("organization_id", submission.organization_id)
        .eq("employee_id", submission.employee_id)
        .eq("status", "approved")
        .gt("submitted_at", submission.submitted_at ?? submission.created_at)
        .limit(1),
    ]);
    throwOnDbError(existing.error);
    throwOnDbError(newer.error);
    return Boolean(existing.data?.length || newer.data?.length);
  }
  if (await cardNotNeeded()) return;

  const fields = (tplVersion.fields_schema ?? []) as TemplateFieldConfig[];
  const [frontArt, backArt, photo] = await Promise.all([
    loadArtwork(tplVersion.front_artwork_path),
    loadArtwork(tplVersion.back_artwork_path),
    loadSubmissionPhoto(submission),
  ]);
  if (!photo && fields.some((f) => f.type === "photo" && f.required)) {
    throw new Error("The employee photo is missing. Add it again.");
  }

  const shared = {
    widthMm: Number(tplVersion.width_mm),
    heightMm: Number(tplVersion.height_mm),
    fields,
    values: cardValues(fields, employee, submission.submitted_fields),
    photoBytes: photo?.bytes ?? null,
    photoMimeType: photo?.type ?? null,
  };
  const [frontPdf, backPdf] = await Promise.all([
    renderCardSidePdf({ ...shared, side: "front", artworkBytes: frontArt }),
    renderCardSidePdf({ ...shared, side: "back", artworkBytes: backArt }),
  ]);

  const basePath = `${submission.organization_id}/${submission.employee_id}/${submission.id}`;
  const frontPdfPath = `${basePath}-front.pdf`;
  const backPdfPath = `${basePath}-back.pdf`;
  const pdfType = "application/pdf";
  await Promise.all([
    uploadFile(admin, "issued-cards-pdf", frontPdfPath, frontPdf, pdfType),
    uploadFile(admin, "issued-cards-pdf", backPdfPath, backPdf, pdfType),
  ]);

  // Check again: another submission may have finished while this one rendered.
  if (await cardNotNeeded()) return;

  const { data: previous, error: previousError } = await admin
    .from("issued_cards")
    .select("id")
    .eq("organization_id", submission.organization_id)
    .eq("employee_id", submission.employee_id)
    .in("status", ["queued", "printed", "issued"])
    .order("created_at", { ascending: false })
    .limit(1);
  throwOnDbError(previousError);

  const { data: card, error: cardError } = await admin
    .from("issued_cards")
    .insert({
      organization_id: submission.organization_id,
      employee_id: submission.employee_id,
      submission_id: submission.id,
      template_version_id: submission.template_version_id,
      card_number: newCardNumber(employee.staff_id),
      issuance_type: "initial",
      status: "queued",
      front_pdf_path: frontPdfPath,
      back_pdf_path: backPdfPath,
      supersedes_card_id: previous?.[0]?.id ?? null,
      issued_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (cardError || !card) {
    throw new RetryableProviderError(
      `Card could not be saved: ${cardError?.message ?? "no response"}`
    );
  }

  await retireOtherCards(
    submission.organization_id,
    submission.employee_id,
    card.id
  );
}
