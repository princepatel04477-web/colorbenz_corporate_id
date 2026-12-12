import { NextResponse } from "next/server";
import { z } from "zod";
import { handleAuthError, requireOrgAccess, type AuthContext } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { generateOpaqueToken, hashToken } from "@/lib/security/tokens";
import { getAppUrl } from "@/lib/env";
import { sendTransactionalEmail } from "@/lib/email/delivery";
import {
  AccountError,
  addOrganizationMember,
  findProfileByEmail,
  getOrCreateAccount,
  setAccountPassword,
} from "@/lib/team/accounts";

/**
 * Company team (company admins) for one organization.
 *
 * Platform admins and the organization's own company admins can:
 *  - add a member directly (creates a confirmed login with a password),
 *  - invite by link (optionally emailed), revoke pending invites,
 *  - deactivate / reactivate members and reset their passwords.
 *
 * Authorization is checked here; writes use the service-role client because
 * account creation needs the Supabase admin API.
 */

const emailField = z.string().trim().toLowerCase().email("Enter a valid email.");

const postSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("create"),
    email: emailField,
    fullName: z.string().trim().max(160).optional().default(""),
    password: z.string().optional(),
  }),
  z.object({
    mode: z.literal("invite"),
    email: emailField,
    fullName: z.string().trim().max(160).optional().default(""),
    expiresInDays: z.number().int().min(1).max(30).optional().default(7),
  }),
]);

const patchSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("deactivate"), membershipId: z.string().uuid() }),
  z.object({ action: z.literal("reactivate"), membershipId: z.string().uuid() }),
  z.object({
    action: z.literal("reset_password"),
    membershipId: z.string().uuid(),
    password: z.string(),
  }),
  z.object({ action: z.literal("revoke_invite"), invitationId: z.string().uuid() }),
]);

type RouteContext = { params: Promise<{ orgId: string }> };

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { orgId } = await context.params;
    await requireOrgAccess(orgId);
    const admin = createSupabaseAdminClient();

    const [{ data: memberships, error }, { data: invitations }] = await Promise.all([
      admin
        .from("organization_memberships")
        .select("id, user_id, role, status, created_at")
        .eq("organization_id", orgId)
        .order("created_at", { ascending: true }),
      admin
        .from("company_admin_invitations")
        .select("id, email, full_name, status, expires_at, accepted_at, created_at")
        .eq("organization_id", orgId)
        .order("created_at", { ascending: false })
        .limit(50),
    ]);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const userIds = (memberships ?? []).map((m) => m.user_id);
    const { data: profiles } = userIds.length
      ? await admin
          .from("profiles")
          .select("id, email, full_name, is_platform_admin")
          .in("id", userIds)
      : { data: [] as Array<{ id: string; email: string; full_name: string; is_platform_admin: boolean }> };
    const profileById = new Map((profiles ?? []).map((p) => [p.id, p]));

    const now = Date.now();
    return NextResponse.json({
      members: (memberships ?? []).map((m) => ({
        ...m,
        email: profileById.get(m.user_id)?.email ?? "",
        full_name: profileById.get(m.user_id)?.full_name ?? "",
      })),
      invitations: (invitations ?? []).map((inv) => ({
        ...inv,
        status:
          inv.status === "pending" && new Date(inv.expires_at).getTime() < now
            ? "expired"
            : inv.status,
      })),
    });
  } catch (err) {
    return handleAuthError(err);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const { orgId } = await context.params;
    const ctx = await requireOrgAccess(orgId);
    const parsed = postSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input" },
        { status: 400 }
      );
    }

    const admin = createSupabaseAdminClient();
    const { data: org } = await admin
      .from("organizations")
      .select("id, name")
      .eq("id", orgId)
      .maybeSingle();
    if (!org) {
      return NextResponse.json({ error: "Organization not found." }, { status: 404 });
    }

    if (parsed.data.mode === "create") {
      // An account someone already uses is only added when its owner agrees,
      // by accepting an invitation. Colorbenz admins can add it directly.
      if (!ctx.isPlatformAdmin) {
        const existing = await findProfileByEmail(parsed.data.email);
        if (existing) {
          const { data: member, error: memberError } = await admin
            .from("organization_memberships")
            .select("id")
            .eq("organization_id", orgId)
            .eq("user_id", existing.id)
            .maybeSingle();
          if (memberError) {
            throw new AccountError("Could not check this account. Try again.", 503);
          }
          return NextResponse.json(
            {
              error: member
                ? "This person is already on your team. Use the list to change their access."
                : "This email already has a Colorbenz account. Use \"Invite by link\" so they can accept.",
            },
            { status: 409 }
          );
        }
      }

      const { profile, created } = await getOrCreateAccount({
        email: parsed.data.email,
        fullName: parsed.data.fullName,
        password: parsed.data.password,
      });
      const membership = await addOrganizationMember({
        organizationId: orgId,
        userId: profile.id,
        invitedBy: ctx.userId,
      });

      // Close any pending invitation for the same email.
      await admin
        .from("company_admin_invitations")
        .update({ status: "accepted", accepted_at: new Date().toISOString() })
        .eq("organization_id", orgId)
        .eq("email", parsed.data.email)
        .eq("status", "pending");

      return NextResponse.json(
        {
          member: { ...membership, email: profile.email, full_name: profile.full_name },
          accountCreated: created,
        },
        { status: 201 }
      );
    }

    // mode === "invite"
    const rawToken = generateOpaqueToken(32);
    const expiresAt = new Date(
      Date.now() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000
    ).toISOString();

    // Only one pending invitation per email per organization.
    await admin
      .from("company_admin_invitations")
      .update({ status: "revoked" })
      .eq("organization_id", orgId)
      .eq("email", parsed.data.email)
      .eq("status", "pending");

    const { data: invitation, error } = await admin
      .from("company_admin_invitations")
      .insert({
        organization_id: orgId,
        email: parsed.data.email,
        full_name: parsed.data.fullName,
        token_hash: hashToken(rawToken),
        role: "company_admin",
        status: "pending",
        invited_by: ctx.userId,
        expires_at: expiresAt,
      })
      .select("id, email, full_name, status, expires_at, accepted_at, created_at")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const inviteUrl = `${getAppUrl(request)}/accept-invite?token=${encodeURIComponent(rawToken)}`;
    const email = await sendTransactionalEmail({
      to: parsed.data.email,
      subject: `You're invited to manage ${org.name} ID cards`,
      text: `Hello${parsed.data.fullName ? ` ${parsed.data.fullName}` : ""},\n\n${ctx.fullName || ctx.email} invited you to manage employee ID cards for ${org.name} on Colorbenz.\n\nOpen this link to set your password and join (valid until ${new Date(expiresAt).toDateString()}):\n${inviteUrl}\n`,
    }).catch((err: unknown) => ({
      sent: false,
      provider: "error",
      skippedReason: err instanceof Error ? err.message : "Email failed.",
    }));

    return NextResponse.json(
      {
        invitation,
        inviteUrl,
        emailSent: email.sent,
        emailNote: email.sent ? null : email.skippedReason ?? "Email not sent.",
      },
      { status: 201 }
    );
  } catch (err) {
    return handleTeamError(err);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { orgId } = await context.params;
    const ctx = await requireOrgAccess(orgId);
    const parsed = patchSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input" },
        { status: 400 }
      );
    }
    const admin = createSupabaseAdminClient();
    const body = parsed.data;

    if (body.action === "revoke_invite") {
      const { data, error } = await admin
        .from("company_admin_invitations")
        .update({ status: "revoked" })
        .eq("id", body.invitationId)
        .eq("organization_id", orgId)
        .eq("status", "pending")
        .select("id, status")
        .maybeSingle();
      if (error || !data) {
        return NextResponse.json({ error: "Pending invitation not found." }, { status: 404 });
      }
      return NextResponse.json({ invitation: data });
    }

    const { data: membership } = await admin
      .from("organization_memberships")
      .select("id, user_id, status")
      .eq("id", body.membershipId)
      .eq("organization_id", orgId)
      .maybeSingle();
    if (!membership) {
      return NextResponse.json({ error: "Team member not found." }, { status: 404 });
    }

    if (body.action === "deactivate" || body.action === "reactivate") {
      if (body.action === "deactivate" && membership.user_id === ctx.userId) {
        return NextResponse.json(
          { error: "You cannot deactivate your own access." },
          { status: 400 }
        );
      }
      const { data, error } = await admin
        .from("organization_memberships")
        .update({ status: body.action === "deactivate" ? "revoked" : "active" })
        .eq("id", membership.id)
        .select("id, status")
        .single();
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({ member: data });
    }

    // reset_password
    await assertCanResetPassword(ctx, orgId, membership.user_id);
    await setAccountPassword(membership.user_id, body.password);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleTeamError(err);
  }
}

/**
 * Company admins may only reset passwords of accounts that belong solely to
 * their own workspace. Platform admins may reset any company member.
 */
async function assertCanResetPassword(ctx: AuthContext, orgId: string, targetUserId: string) {
  if (ctx.isPlatformAdmin) return;
  const admin = createSupabaseAdminClient();
  const { data: target, error: targetError } = await admin
    .from("profiles")
    .select("email, is_platform_admin")
    .eq("id", targetUserId)
    .maybeSingle();
  if (targetError || !target) {
    throw new AccountError("Could not check this account. Try again.", 503);
  }
  // Switched-off access and open invitations count too: the account is still
  // used by, or promised to, another company.
  const [memberships, invitations] = await Promise.all([
    admin
      .from("organization_memberships")
      .select("id")
      .eq("user_id", targetUserId)
      .neq("organization_id", orgId)
      .limit(1),
    admin
      .from("company_admin_invitations")
      .select("id")
      .eq("email", target.email)
      .eq("status", "pending")
      .neq("organization_id", orgId)
      .limit(1),
  ]);
  if (memberships.error || invitations.error) {
    throw new AccountError("Could not check this account. Try again.", 503);
  }
  if (
    target.is_platform_admin ||
    memberships.data.length > 0 ||
    invitations.data.length > 0
  ) {
    throw new AccountError(
      "This account is shared with another workspace. Ask Colorbenz to reset its password.",
      403
    );
  }
}

function handleTeamError(err: unknown) {
  if (err instanceof AccountError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  return handleAuthError(err);
}
