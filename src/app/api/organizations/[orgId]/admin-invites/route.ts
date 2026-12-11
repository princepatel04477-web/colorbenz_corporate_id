import { NextResponse } from "next/server";
import {
  handleAuthError,
  requireOrgAccess,
  requirePlatformAdmin,
} from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { generateOpaqueToken, hashToken } from "@/lib/security/tokens";
import { inviteCompanyAdminSchema } from "@/lib/validation/schemas";
import { getPublicEnv } from "@/lib/env";

export async function GET(
  _request: Request,
  context: { params: Promise<{ orgId: string }> }
) {
  try {
    const { orgId } = await context.params;
    await requireOrgAccess(orgId);
    const supabase = await createSupabaseServerClient();

    const { data, error } = await supabase
      .from("company_admin_invitations")
      .select("id, organization_id, email, role, status, expires_at, accepted_at, created_at")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ invitations: data ?? [] });
  } catch (err) {
    return handleAuthError(err);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ orgId: string }> }
) {
  try {
    const { orgId } = await context.params;
    const ctx = await requirePlatformAdmin();
    const body = await request.json();
    const parsed = inviteCompanyAdminSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input" },
        { status: 400 }
      );
    }

    const rawToken = generateOpaqueToken(32);
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(
      Date.now() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000
    ).toISOString();

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("company_admin_invitations")
      .insert({
        organization_id: orgId,
        email: parsed.data.email,
        token_hash: tokenHash,
        role: "company_admin",
        status: "pending",
        invited_by: ctx.userId,
        expires_at: expiresAt,
      })
      .select("id, organization_id, email, role, status, expires_at, created_at")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const { appUrl } = getPublicEnv();
    const inviteUrl = `${appUrl}/accept-invite?token=${encodeURIComponent(rawToken)}`;

    return NextResponse.json(
      {
        invitation: data,
        inviteUrl,
      },
      { status: 201 }
    );
  } catch (err) {
    return handleAuthError(err);
  }
}
