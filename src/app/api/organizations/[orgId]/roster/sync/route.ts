import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { handleAuthError, requireOrgAccess } from "@/lib/auth/session";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server";
import { parseRosterCsv, type NormalizedRosterRow } from "@/lib/roster/csv";
import {
  computeRosterSyncPreview,
  type ExistingRosterEmployee,
} from "@/lib/roster/sync-engine";
import { generateOpaqueToken, hashToken } from "@/lib/security/tokens";
import { issueReplacementForEmployee } from "@/lib/cards/replacement";

const syncRequestSchema = z.object({
  mode: z.enum(["preview", "apply"]),
  source: z.enum(["csv", "hr_connector"]).optional().default("csv"),
  csvText: z.string().optional(),
  rows: z
    .array(
      z.object({
        rowNumber: z.number().int().optional(),
        staff_id: z.string().min(1),
        full_name: z.string().min(1),
        display_name: z.string().nullable().optional(),
        department: z.string().optional().default(""),
        job_title: z.string().optional().default(""),
        email: z.string().nullable().optional(),
        status: z.enum(["active", "inactive"]).optional().default("active"),
      })
    )
    .optional(),
  inviteNewHires: z.boolean().optional().default(true),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ orgId: string }> }
) {
  try {
    const { orgId } = await context.params;
    const ctx = await requireOrgAccess(orgId);
    const body = await request.json();
    const parsed = syncRequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid sync payload" },
        { status: 400 }
      );
    }

    let incomingRows: NormalizedRosterRow[] = [];
    let csvErrors: Array<{ rowNumber: number; staff_id?: string; message: string }> = [];

    if (parsed.data.csvText !== undefined) {
      const parsedCsv = parseRosterCsv(parsed.data.csvText);
      incomingRows = parsedCsv.rows;
      csvErrors = parsedCsv.errors;
    } else if (parsed.data.rows) {
      incomingRows = parsed.data.rows.map((r, i) => ({
        rowNumber: r.rowNumber ?? i + 1,
        staff_id: r.staff_id.trim(),
        full_name: r.full_name.trim(),
        display_name: r.display_name ?? null,
        department: r.department ?? "",
        job_title: r.job_title ?? "",
        email: r.email ?? null,
        status: r.status ?? "active",
      }));
    } else {
      return NextResponse.json(
        { error: "Provide either csvText or rows." },
        { status: 400 }
      );
    }

    const supabase = await createSupabaseServerClient();
    const { data: existing, error: fetchErr } = await supabase
      .from("employees")
      .select(
        "id, staff_id, full_name, display_name, department, job_title, email, status"
      )
      .eq("organization_id", orgId);

    if (fetchErr) {
      return NextResponse.json({ error: fetchErr.message }, { status: 400 });
    }

    const preview = computeRosterSyncPreview(
      incomingRows,
      (existing ?? []) as ExistingRosterEmployee[],
      csvErrors
    );

    if (parsed.data.mode === "preview") {
      return NextResponse.json({ preview });
    }

    if (preview.errors.length > 0) {
      return NextResponse.json(
        {
          error: "Fix CSV validation errors before applying sync.",
          preview,
        },
        { status: 400 }
      );
    }

    const admin = createSupabaseAdminClient();
    const { data: org } = await admin
      .from("organizations")
      .select("id, active_template_version_id")
      .eq("id", orgId)
      .single();

    const appliedActions: Array<{
      staff_id: string;
      classification: string;
      action: string;
    }> = [];

    // One row failing must not stop the rest, but it must be reported.
    const failed: Array<{ staff_id: string; message: string }> = [];
    const fail = (staffId: string, message: string) =>
      failed.push({ staff_id: staffId, message });

    for (const item of preview.items) {
      const r = item.row;

      if (item.classification === "new_hire") {
        const { data: created, error: createError } = await admin
          .from("employees")
          .insert({
            organization_id: orgId,
            staff_id: r.staff_id,
            full_name: r.full_name,
            display_name: r.display_name,
            department: r.department,
            job_title: r.job_title,
            email: r.email,
            status: "active",
          })
          .select("id")
          .single();

        if (createError || !created) {
          fail(r.staff_id, createError?.message ?? "Could not add this employee.");
          continue;
        }

        let actionDesc = "created_employee";
        if (
          parsed.data.inviteNewHires &&
          org?.active_template_version_id
        ) {
          const rawToken = generateOpaqueToken(32);
          const { error: inviteError } = await admin.from("invites").insert({
            organization_id: orgId,
            employee_id: created.id,
            template_version_id: org.active_template_version_id,
            token_hash: hashToken(rawToken),
            purpose: "initial",
            status: "active",
            expires_at: new Date(
              Date.now() + 14 * 24 * 60 * 60 * 1000
            ).toISOString(),
            created_by: ctx.userId,
          });
          if (inviteError) {
            fail(r.staff_id, "Added, but their link could not be created.");
          } else {
            actionDesc = "created_employee_and_invited";
          }
        }
        appliedActions.push({
          staff_id: r.staff_id,
          classification: item.classification,
          action: actionDesc,
        });
      } else if (
        item.classification === "printed_field_change" &&
        item.existingEmployeeId
      ) {
        const { error: updateError } = await admin
          .from("employees")
          .update({
            full_name: r.full_name,
            display_name: r.display_name,
            department: r.department,
            job_title: r.job_title,
            email: r.email,
            status: "active",
          })
          .eq("id", item.existingEmployeeId)
          .eq("organization_id", orgId);

        if (updateError) {
          fail(r.staff_id, updateError.message);
          continue;
        }

        let actionDesc = "updated_printed_fields";
        if (org?.active_template_version_id) {
          const repl = await issueReplacementForEmployee({
            organizationId: orgId,
            employeeId: item.existingEmployeeId,
            reason: `Printed field updated (${item.changedFields.join(", ")})`,
            requestedByUserId: ctx.userId,
            changedFields: item.changedFields,
          }).catch((err: unknown) => {
            fail(
              r.staff_id,
              `Details updated, but the new card was not made: ${
                err instanceof Error ? err.message : "unknown error"
              }`
            );
            return null;
          });
          if (repl) {
            actionDesc = `updated_and_${repl.mode}`;
          }
        }
        appliedActions.push({
          staff_id: r.staff_id,
          classification: item.classification,
          action: actionDesc,
        });
      } else if (
        item.classification === "other_field_change" &&
        item.existingEmployeeId
      ) {
        // Non-print changes do NOT trigger replacements
        const { error: updateError } = await admin
          .from("employees")
          .update({
            email: r.email,
            status: r.status,
          })
          .eq("id", item.existingEmployeeId)
          .eq("organization_id", orgId);
        if (updateError) {
          fail(r.staff_id, updateError.message);
          continue;
        }

        appliedActions.push({
          staff_id: r.staff_id,
          classification: item.classification,
          action: "updated_non_print_fields_no_replacement",
        });
      } else if (
        item.classification === "explicit_deactivation" &&
        item.existingEmployeeId
      ) {
        // Mark employee inactive internally
        const { error: updateError } = await admin
          .from("employees")
          .update({ status: "inactive" })
          .eq("id", item.existingEmployeeId)
          .eq("organization_id", orgId);
        if (updateError) {
          fail(r.staff_id, updateError.message);
          continue;
        }

        // Close outstanding active invites
        await admin
          .from("invites")
          .update({ status: "revoked" })
          .eq("organization_id", orgId)
          .eq("employee_id", item.existingEmployeeId)
          .eq("status", "active");

        // Remove pending print work while retaining issuance history
        const { data: queuedCards } = await admin
          .from("issued_cards")
          .select("id")
          .eq("organization_id", orgId)
          .eq("employee_id", item.existingEmployeeId)
          .eq("status", "queued");

        const queuedIds = (queuedCards ?? []).map((c) => c.id);
        if (queuedIds.length > 0) {
          await admin
            .from("print_batch_items")
            .delete()
            .in("issued_card_id", queuedIds)
            .eq("status", "queued");

          await admin
            .from("issued_cards")
            .update({ status: "void" })
            .in("id", queuedIds);
        }

        appliedActions.push({
          staff_id: r.staff_id,
          classification: item.classification,
          action: "deactivated_closed_invites_cleared_pending_print",
        });
      }
    }

    const fileHash = crypto
      .createHash("sha256")
      .update(parsed.data.csvText || JSON.stringify(incomingRows))
      .digest("hex");

    await admin.from("roster_sync_runs").insert({
      organization_id: orgId,
      source: parsed.data.source,
      status: "applied",
      file_hash: fileHash,
      summary: preview.counts,
      applied_actions: appliedActions,
      created_by: ctx.userId,
      applied_at: new Date().toISOString(),
    });

    return NextResponse.json({
      applied: true,
      summary: preview.counts,
      appliedActions,
      failed,
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
