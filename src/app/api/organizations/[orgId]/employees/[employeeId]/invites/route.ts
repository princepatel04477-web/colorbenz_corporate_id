import { NextResponse } from "next/server";
import { z } from "zod";
import { handleAuthError, requireOrgAccess } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { generateOpaqueToken, hashToken } from "@/lib/security/tokens";
import { getPublicEnv } from "@/lib/env";

const createInviteSchema = z.object({
  expiresInDays: z.number().int().min(1).max(60).optional().default(14),
  replaceActive: z.boolean().optional().default(true),
  purpose: z.enum(["initial", "resubmission"]).optional().default("initial"),
});

const revokeInviteSchema = z.object({
  inviteId: z.string().uuid(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ orgId: string; employeeId: string }> }
) {
  try {
    const { orgId, employeeId } = await context.params;
    await requireOrgAccess(orgId);
    const supabase = await createSupabaseServerClient();

    const { data: invites, error } = await supabase
      .from("invites")
      .select(
        "id, employee_id, template_version_id, purpose, status, expires_at, used_at, created_at"
      )
      .eq("organization_id", orgId)
      .eq("employee_id", employeeId)
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const { data: submissions } = await supabase
      .from("submissions")
      .select(
        "id, status, template_version_id, photo_path, cropped_photo_path, correction_reasons, submitted_at, created_at"
      )
      .eq("organization_id", orgId)
      .eq("employee_id", employeeId)
      .order("created_at", { ascending: false });

    const { data: issuedCards } = await supabase
      .from("issued_cards")
      .select(
        "id, card_number, issuance_type, replacement_reason, status, front_pdf_path, back_pdf_path, issued_at, created_at"
      )
      .eq("organization_id", orgId)
      .eq("employee_id", employeeId)
      .order("created_at", { ascending: false });

    return NextResponse.json({
      invites: invites ?? [],
      submissions: submissions ?? [],
      issuedCards: issuedCards ?? [],
    });
  } catch (err) {
    return handleAuthError(err);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ orgId: string; employeeId: string }> }
) {
  try {
    const { orgId, employeeId } = await context.params;
    const ctx = await requireOrgAccess(orgId);
    const body = await request.json().catch(() => ({}));
    const parsed = createInviteSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid invite payload" },
        { status: 400 }
      );
    }

    const supabase = await createSupabaseServerClient();

    const { data: org } = await supabase
      .from("organizations")
      .select("id, active_template_version_id")
      .eq("id", orgId)
      .single();

    if (!org?.active_template_version_id) {
      return NextResponse.json(
        {
          error:
            "This organization does not have a published card template assigned yet. Ask a Colorbenz platform admin to publish and assign a template first.",
        },
        { status: 400 }
      );
    }

    const { data: employee } = await supabase
      .from("employees")
      .select("id, status")
      .eq("id", employeeId)
      .eq("organization_id", orgId)
      .single();

    if (!employee) {
      return NextResponse.json({ error: "Employee not found." }, { status: 404 });
    }

    if (employee.status !== "active") {
      return NextResponse.json(
        { error: "Cannot invite an inactive employee." },
        { status: 400 }
      );
    }

    if (parsed.data.replaceActive) {
      await supabase
        .from("invites")
        .update({ status: "revoked" })
        .eq("organization_id", orgId)
        .eq("employee_id", employeeId)
        .eq("status", "active");
    }

    const rawToken = generateOpaqueToken(32);
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(
      Date.now() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000
    ).toISOString();

    const { data: invite, error } = await supabase
      .from("invites")
      .insert({
        organization_id: orgId,
        employee_id: employeeId,
        template_version_id: org.active_template_version_id,
        token_hash: tokenHash,
        purpose: parsed.data.purpose,
        status: "active",
        expires_at: expiresAt,
        created_by: ctx.userId,
      })
      .select(
        "id, employee_id, template_version_id, purpose, status, expires_at, created_at"
      )
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const { appUrl } = getPublicEnv();
    const inviteUrl = `${appUrl}/i/${encodeURIComponent(rawToken)}`;

    return NextResponse.json({ invite, inviteUrl }, { status: 201 });
  } catch (err) {
    return handleAuthError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ orgId: string; employeeId: string }> }
) {
  try {
    const { orgId, employeeId } = await context.params;
    await requireOrgAccess(orgId);
    const body = await request.json();
    const parsed = revokeInviteSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid inviteId" }, { status: 400 });
    }

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("invites")
      .update({ status: "revoked" })
      .eq("id", parsed.data.inviteId)
      .eq("organization_id", orgId)
      .eq("employee_id", employeeId)
      .eq("status", "active")
      .select("id, status")
      .single();

    if (error || !data) {
      return NextResponse.json(
        { error: "Active invite not found." },
        { status: 404 }
      );
    }

    return NextResponse.json({ invite: data });
  } catch (err) {
    return handleAuthError(err);
  }
}
