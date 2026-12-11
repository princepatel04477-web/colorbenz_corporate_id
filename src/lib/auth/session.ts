import { NextResponse } from "next/server";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server";
import { getServerEnv } from "@/lib/env";
import {
  AuthorizationError,
  canAccessOrganization,
  type AuthContext,
  type OrgMembership,
} from "@/lib/auth/authorization";

export {
  AuthorizationError,
  canAccessOrganization,
  type AuthContext,
  type OrgMembership,
};

export async function getAuthContext(): Promise<AuthContext | null> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, email, full_name, is_platform_admin")
    .eq("id", user.id)
    .maybeSingle();

  let isPlatformAdmin = Boolean(profile?.is_platform_admin);

  // Bootstrap platform admin if configured in COLORBENZ_PLATFORM_ADMIN_EMAILS
  if (!isPlatformAdmin && user.email) {
    const { platformAdminEmails } = getServerEnv();
    if (platformAdminEmails.includes(user.email.toLowerCase())) {
      const adminClient = createSupabaseAdminClient();
      await adminClient
        .from("profiles")
        .upsert(
          {
            id: user.id,
            email: user.email.toLowerCase(),
            full_name: profile?.full_name || user.user_metadata?.full_name || "",
            is_platform_admin: true,
          },
          { onConflict: "id" }
        );
      isPlatformAdmin = true;
    }
  }

  const { data: membershipRows } = await supabase
    .from("organization_memberships")
    .select(
      `
      organization_id,
      role,
      status,
      organizations (
        name,
        slug
      )
    `
    )
    .eq("user_id", user.id)
    .eq("status", "active");

  const memberships: OrgMembership[] = (membershipRows || []).map((row) => {
    const org = Array.isArray(row.organizations)
      ? row.organizations[0]
      : row.organizations;
    return {
      organization_id: row.organization_id,
      organization_name: org?.name ?? "Unknown organization",
      organization_slug: org?.slug ?? "",
      role: row.role as "company_admin",
      status: row.status as "active" | "revoked",
    };
  });

  return {
    userId: user.id,
    email: (profile?.email || user.email || "").toLowerCase(),
    fullName: profile?.full_name || user.user_metadata?.full_name || "",
    isPlatformAdmin,
    memberships,
  };
}

export async function requireAuthContext(): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) {
    throw new AuthorizationError("Authentication required.", 401);
  }
  return ctx;
}

export async function requirePlatformAdmin(): Promise<AuthContext> {
  const ctx = await requireAuthContext();
  if (!ctx.isPlatformAdmin) {
    throw new AuthorizationError("Platform admin access required.", 403);
  }
  return ctx;
}

export async function requireOrgAccess(
  organizationId: string
): Promise<AuthContext> {
  const ctx = await requireAuthContext();
  if (!canAccessOrganization(ctx, organizationId)) {
    throw new AuthorizationError(
      "You do not have access to this organization workspace.",
      403
    );
  }
  return ctx;
}

export function handleAuthError(err: unknown) {
  if (err instanceof AuthorizationError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  const message = err instanceof Error ? err.message : "Internal server error";
  return NextResponse.json({ error: message }, { status: 500 });
}
