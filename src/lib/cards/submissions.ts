import { createSupabaseAdminClient } from "@/lib/supabase/server";
import {
  enforceLockedRosterFields,
  type RosterEmployeeValues,
} from "@/lib/invites/locked-fields";
import { processPendingJobs } from "@/lib/jobs/worker";

/**
 * A submission holds the details and photo a card is made from. It comes from
 * the employee's private link, or from an admin who fills everything in.
 *
 * With no published template there is nothing to review against yet, so the
 * submission waits as "submitted" without a template version until
 * queueWaitingSubmissions() picks it up.
 */
export interface SaveSubmissionInput {
  organizationId: string;
  employeeId: string;
  /** null when an admin entered the details. */
  inviteId: string | null;
  /** null when the company has no published template yet. */
  templateVersionId: string | null;
  fields: Record<string, string>;
  photoPath: string;
  croppedPhotoPath: string;
}

export async function saveSubmission(input: SaveSubmissionInput) {
  const admin = createSupabaseAdminClient();
  const nowIso = new Date().toISOString();

  const values = {
    organization_id: input.organizationId,
    employee_id: input.employeeId,
    invite_id: input.inviteId,
    template_version_id: input.templateVersionId,
    status: input.templateVersionId ? "in_review" : "submitted",
    submitted_fields: input.fields,
    photo_path: input.photoPath,
    cropped_photo_path: input.croppedPhotoPath,
    correction_reasons: [],
    submitted_at: nowIso,
  };

  // Reuse a submission that is still waiting for a template, so publishing one
  // never makes two cards for the same person.
  const { data: waiting } = await admin
    .from("submissions")
    .select("id")
    .eq("organization_id", input.organizationId)
    .eq("employee_id", input.employeeId)
    .eq("status", "submitted")
    .is("template_version_id", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const write = waiting
    ? admin.from("submissions").update(values).eq("id", waiting.id)
    : admin.from("submissions").insert(values);
  const { data: submission, error } = await write.select("*").single();

  if (error || !submission) {
    throw new Error(error?.message ?? "Failed to save submission.");
  }

  if (input.templateVersionId) {
    await enqueueReview(input.organizationId, submission.id);
  }
  return submission;
}

async function enqueueReview(organizationId: string, submissionId: string) {
  const admin = createSupabaseAdminClient();
  // Idempotent per submission
  const { error } = await admin.from("review_jobs").upsert(
    {
      organization_id: organizationId,
      submission_id: submissionId,
      job_type: "review",
      idempotency_key: `review:${submissionId}`,
      status: "queued",
      run_after: new Date().toISOString(),
    },
    { onConflict: "idempotency_key", ignoreDuplicates: true }
  );
  if (error) throw new Error(error.message);
}

/**
 * Sends submissions saved before the company had a template to review, using
 * the template version that was just assigned. Returns how many were queued.
 */
export async function queueWaitingSubmissions(
  organizationId: string,
  templateVersionId: string
): Promise<number> {
  const admin = createSupabaseAdminClient();
  const [{ data: version }, { data: waiting }] = await Promise.all([
    admin
      .from("template_versions")
      .select("fields_schema")
      .eq("id", templateVersionId)
      .eq("organization_id", organizationId)
      .single(),
    admin
      .from("submissions")
      .select(
        "id, employees(staff_id, full_name, display_name, department, job_title, email, status)"
      )
      .eq("organization_id", organizationId)
      .eq("status", "submitted")
      .is("template_version_id", null),
  ]);
  if (!version) return 0;

  let queued = 0;
  for (const row of waiting ?? []) {
    const employee = (
      Array.isArray(row.employees) ? row.employees[0] : row.employees
    ) as (RosterEmployeeValues & { status: string }) | null;
    if (!employee || employee.status !== "active") continue;

    // Details may have changed since they were saved; the roster wins.
    const merged = enforceLockedRosterFields(
      version.fields_schema ?? [],
      employee,
      {}
    );
    const { data: claimed } = await admin
      .from("submissions")
      .update({
        template_version_id: templateVersionId,
        status: "in_review",
        submitted_fields: merged.ok ? merged.mergedFields : {},
      })
      .eq("id", row.id)
      .eq("status", "submitted")
      .select("id")
      .maybeSingle();
    if (!claimed) continue;

    await enqueueReview(organizationId, row.id);
    queued += 1;
  }
  return queued;
}

/**
 * Runs review, then the card render that an approval queues. Anything that does
 * not finish here is picked up by the 5-minute cron.
 */
export async function runReviewAndRender(limit = 4) {
  await processPendingJobs(limit).catch(() => null);
  await processPendingJobs(limit).catch(() => null);
}
