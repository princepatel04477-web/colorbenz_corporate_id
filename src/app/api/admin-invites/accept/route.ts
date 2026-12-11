import { NextResponse } from "next/server";
import { handleAuthError, requireAuthContext } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { hashToken } from "@/lib/security/tokens";
import { acceptAdminInviteSchema } from "@/lib/validation/schemas";

export async function POST(request: Request) {
  try {
    const ctx = await requireAuthContext();
    const body = await request.json();
    const parsed = acceptAdminInviteSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid token" },
        { status: 400 }
      );
    }

    const tokenHash = hashToken(parsed.data.token);
    const admin = createSupabaseAdminClient();

    const { data: invite, error: fetchError } = await admin
      .from("company_admin_invitations")
      .select("id, organization_id, email, role, status, expires_at")
      .eq("token_hash", tokenHash)
      .maybeSingle();

    if (fetchError || !invite) {
      return NextResponse.json(
        { error: "Invitation not found or invalid." },
        { status: 404 }
      );
    }

    if (invite.status !== "pending") {
      return NextResponse.json(
        { error: `Invitation is ${invite.status}.` },
        { status: 400 }
      );
    }

    if (new Date(invite.expires_at).getTime() < Date.now()) {
      await admin
        .from("company_admin_invitations")
        .update({ status: "expired" })
        .eq("id", invite.id);
      return NextResponse.json(
        { error: "Invitation has expired." },
        { status: 410 }
      );
    }

    if (invite.email.toLowerCase() !== ctx.email.toLowerCase()) {
      return NextResponse.json(
        {
          error:
            "This invitation was issued for a different email address than your signed-in account.",
        },
        { status: 403 }
      );
    }

    const { error: membershipError } = await admin
      .from("organization_memberships")
      .upsert(
        {
          organization_id: invite.organization_id,
          user_id: ctx.userId,
          role: "company_admin",
          status: "active",
        },
        { onConflict: "organization_id,user_id" }
      );

    if (membershipError) {
      return NextResponse.json(
        { error: membershipError.message },
        { status: 400 }
      );
    }

    await admin
      .from("company_admin_invitations")
      .update({
        status: "accepted",
        accepted_at: new Date().toISOString(),
      })
      .eq("id", invite.id);

    return NextResponse.json({
      accepted: true,
      organizationId: invite.organization_id,
    });
  } catch (err) {
    return handleAuthError(err);
  }
}
