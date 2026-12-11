import { NextResponse } from "next/server";
import { z } from "zod";
import {
  enforceLockedRosterFields,
  validateInviteToken,
} from "@/lib/invites/validate";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { processPendingJobs } from "@/lib/jobs/worker";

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

  const body = await request.json();
  const parsed = submitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid submission payload" },
      { status: 400 }
    );
  }

  const expectedPrefix = `${result.invite.organization_id}/${result.invite.employee_id}/`;
  if (!parsed.data.cropped_photo_path.startsWith(expectedPrefix)) {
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

  // Create submission pinned to invite.template_version_id
  const { data: submission, error: subErr } = await admin
    .from("submissions")
    .insert({
      organization_id: result.invite.organization_id,
      employee_id: result.invite.employee_id,
      invite_id: result.invite.id,
      template_version_id: result.invite.template_version_id,
      status: "in_review",
      submitted_fields: lockCheck.mergedFields,
      photo_path: parsed.data.photo_path || parsed.data.cropped_photo_path,
      cropped_photo_path: parsed.data.cropped_photo_path,
      correction_reasons: [],
      submitted_at: nowIso,
    })
    .select("*")
    .single();

  if (subErr || !submission) {
    return NextResponse.json(
      { error: subErr?.message ?? "Failed to save submission." },
      { status: 400 }
    );
  }

  // Close the invite once submission succeeds
  await admin
    .from("invites")
    .update({ status: "used", used_at: nowIso })
    .eq("id", result.invite.id);

  // Enqueue durable review job (idempotent per submission)
  await admin.from("review_jobs").upsert(
    {
      organization_id: result.invite.organization_id,
      submission_id: submission.id,
      job_type: "review",
      idempotency_key: `review:${submission.id}`,
      status: "queued",
      run_after: nowIso,
    },
    { onConflict: "idempotency_key", ignoreDuplicates: true }
  );

  // Trigger worker inline (safe & idempotent) so review + PDF render run immediately
  await processPendingJobs(4).catch(() => null);

  return NextResponse.json({ submission }, { status: 201 });
}
