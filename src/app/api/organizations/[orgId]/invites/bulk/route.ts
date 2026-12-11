import { NextResponse } from "next/server";
import { z } from "zod";
import { handleAuthError, requireOrgAccess } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { generateOpaqueToken, hashToken } from "@/lib/security/tokens";
import { getPublicEnv } from "@/lib/env";
import { sendTransactionalEmail } from "@/lib/email/delivery";

const bulkInviteSchema = z.object({
  action: z.enum(["bulk_invite", "send_reminders"]),
  employeeIds: z.array(z.string().uuid()).optional(),
  expiresInDays: z.number().int().min(1).max(60).optional().default(14),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ orgId: string }> }
) {
  try {
    const { orgId } = await context.params;
    const ctx = await requireOrgAccess(orgId);
    const body = await request.json();
    const parsed = bulkInviteSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid bulk invite payload" },
        { status: 400 }
      );
    }

    const supabase = await createSupabaseServerClient();
    const { data: org } = await supabase
      .from("organizations")
      .select("id, name, active_template_version_id")
      .eq("id", orgId)
      .single();

    if (!org?.active_template_version_id) {
      return NextResponse.json(
        { error: "Assign a published template version before sending invites." },
        { status: 400 }
      );
    }

    const { appUrl } = getPublicEnv();

    if (parsed.data.action === "bulk_invite") {
      let query = supabase
        .from("employees")
        .select("id, full_name, email, status")
        .eq("organization_id", orgId)
        .eq("status", "active");

      if (parsed.data.employeeIds && parsed.data.employeeIds.length > 0) {
        query = query.in("id", parsed.data.employeeIds);
      }

      const { data: employees } = await query;
      const { data: existingInvites } = await supabase
        .from("invites")
        .select("employee_id, status")
        .eq("organization_id", orgId)
        .eq("status", "active");

      const alreadyActive = new Set(
        (existingInvites ?? []).map((i) => i.employee_id)
      );

      let createdCount = 0;
      let emailsSent = 0;
      const generatedLinks: Array<{ employeeId: string; url: string }> = [];
      const expiresAt = new Date(
        Date.now() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000
      ).toISOString();

      for (const emp of employees ?? []) {
        if (alreadyActive.has(emp.id)) continue;

        const rawToken = generateOpaqueToken(32);
        const { error } = await supabase.from("invites").insert({
          organization_id: orgId,
          employee_id: emp.id,
          template_version_id: org.active_template_version_id,
          token_hash: hashToken(rawToken),
          purpose: "initial",
          status: "active",
          expires_at: expiresAt,
          created_by: ctx.userId,
        });

        if (!error) {
          createdCount += 1;
          const url = `${appUrl}/i/${encodeURIComponent(rawToken)}`;
          generatedLinks.push({ employeeId: emp.id, url });

          if (emp.email) {
            const emailRes = await sendTransactionalEmail({
              to: emp.email,
              subject: `${org.name} — Submit your employee ID card details`,
              text: `Hello ${emp.full_name},\n\nPlease complete your employee ID card form using this private link:\n${url}\n`,
            });
            if (emailRes.sent) emailsSent += 1;
          }
        }
      }

      return NextResponse.json({
        createdCount,
        emailsSent,
        generatedLinks,
      });
    }

    // send_reminders: re-issue fresh reminder links for active invites with email
    const { data: activeInvites } = await supabase
      .from("invites")
      .select("id, employee_id, employees(full_name, email)")
      .eq("organization_id", orgId)
      .eq("status", "active");

    let remindersSent = 0;
    let eligibleCount = 0;

    for (const inv of activeInvites ?? []) {
      const emp = Array.isArray(inv.employees)
        ? inv.employees[0]
        : inv.employees;
      if (!emp?.email) continue;
      eligibleCount += 1;

      const rawToken = generateOpaqueToken(32);
      await supabase
        .from("invites")
        .update({ token_hash: hashToken(rawToken) })
        .eq("id", inv.id);

      const url = `${appUrl}/i/${encodeURIComponent(rawToken)}`;
      const emailRes = await sendTransactionalEmail({
        to: emp.email,
        subject: `Reminder: ${org.name} employee ID card submission`,
        text: `Hello ${emp.full_name},\n\nThis is a reminder to complete your employee ID card submission:\n${url}\n`,
      });
      if (emailRes.sent) remindersSent += 1;
    }

    return NextResponse.json({
      eligibleCount,
      remindersSent,
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
