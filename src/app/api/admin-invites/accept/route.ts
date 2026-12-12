import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthContext, handleAuthError } from "@/lib/auth/session";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server";
import { hashToken } from "@/lib/security/tokens";
import {
  AccountError,
  addOrganizationMember,
  findProfileByEmail,
  getOrCreateAccount,
  isPendingSignupId,
} from "@/lib/team/accounts";

/**
 * Company-admin invitation acceptance.
 *
 * Works without public sign-up: a new invitee sets their name and password
 * here and the account is created server-side (already confirmed). An
 * existing user enters their password, or is accepted directly if already
 * signed in with the invited email.
 */

/** The invited email's account, unless it is an unapproved sign-up. */
async function findUsableAccount(email: string) {
  const existing = await findProfileByEmail(email);
  return existing && !(await isPendingSignupId(existing.id)) ? existing : null;
}

const tokenSchema = z.string().trim().min(16, "Invalid invitation token.");

const acceptSchema = z.object({
  token: tokenSchema,
  fullName: z.string().trim().max(160).optional(),
  password: z.string().optional(),
});

async function loadPendingInvitation(rawToken: string) {
  const admin = createSupabaseAdminClient();
  const { data: invite } = await admin
    .from("company_admin_invitations")
    .select("id, organization_id, email, full_name, status, expires_at, invited_by, organizations(name)")
    .eq("token_hash", hashToken(rawToken))
    .maybeSingle();

  if (!invite) {
    return { error: "This invitation link is not valid.", status: 404 } as const;
  }
  if (invite.status === "pending" && new Date(invite.expires_at).getTime() < Date.now()) {
    await admin
      .from("company_admin_invitations")
      .update({ status: "expired" })
      .eq("id", invite.id);
    return { error: "This invitation has expired. Ask for a new one.", status: 410 } as const;
  }
  if (invite.status !== "pending") {
    return {
      error:
        invite.status === "accepted"
          ? "This invitation was already used. Sign in instead."
          : `This invitation is ${invite.status}.`,
      status: 410,
    } as const;
  }

  const org = Array.isArray(invite.organizations) ? invite.organizations[0] : invite.organizations;
  return {
    invite: {
      id: invite.id,
      organizationId: invite.organization_id,
      organizationName: (org as { name?: string } | null)?.name ?? "your company",
      email: invite.email.toLowerCase(),
      fullName: invite.full_name ?? "",
      invitedBy: (invite.invited_by as string | null) ?? null,
    },
  } as const;
}

export async function GET(request: Request) {
  try {
    const token = tokenSchema.safeParse(new URL(request.url).searchParams.get("token") ?? "");
    if (!token.success) {
      return NextResponse.json({ error: "Invalid invitation link." }, { status: 400 });
    }
    const result = await loadPendingInvitation(token.data);
    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    const [existing, ctx] = await Promise.all([
      findUsableAccount(result.invite.email),
      getAuthContext(),
    ]);

    return NextResponse.json({
      organizationName: result.invite.organizationName,
      email: result.invite.email,
      fullName: result.invite.fullName,
      accountExists: Boolean(existing),
      signedInEmail: ctx?.email ?? null,
    });
  } catch (err) {
    return handleAuthError(err);
  }
}

export async function POST(request: Request) {
  try {
    const parsed = acceptSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request" },
        { status: 400 }
      );
    }

    const result = await loadPendingInvitation(parsed.data.token);
    if ("error" in result) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    const { invite } = result;

    const ctx = await getAuthContext();
    let userId: string;

    if (ctx && ctx.email === invite.email) {
      userId = ctx.userId;
    } else {
      if (!parsed.data.password) {
        return NextResponse.json({ error: "Enter a password." }, { status: 400 });
      }
      const existing = await findUsableAccount(invite.email);
      if (!existing) {
        const { profile } = await getOrCreateAccount({
          email: invite.email,
          fullName: parsed.data.fullName || invite.fullName,
          password: parsed.data.password,
        });
        userId = profile.id;
      } else {
        userId = existing.id;
      }

      // Sign in as the invited account (replaces any other session).
      const supabase = await createSupabaseServerClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: invite.email,
        password: parsed.data.password,
      });
      if (signInError) {
        return NextResponse.json(
          {
            error: existing
              ? "Incorrect password for this account."
              : "Account created, but sign-in failed. Try signing in from the login page.",
          },
          { status: 401 }
        );
      }
    }

    await addOrganizationMember({
      organizationId: invite.organizationId,
      userId,
      invitedBy: invite.invitedBy,
    });

    await createSupabaseAdminClient()
      .from("company_admin_invitations")
      .update({ status: "accepted", accepted_at: new Date().toISOString() })
      .eq("id", invite.id);

    return NextResponse.json({ accepted: true, organizationId: invite.organizationId });
  } catch (err) {
    if (err instanceof AccountError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return handleAuthError(err);
  }
}
