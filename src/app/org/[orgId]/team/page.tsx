import { redirect } from "next/navigation";
import { AuthorizationError, getAuthContext, requireOrgAccess } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/layout/AppShell";
import { TeamMembersClient } from "@/components/team/TeamMembersClient";

export default async function OrganizationTeamPage({
  params,
}: {
  params: Promise<{ orgId: string }>;
}) {
  const { orgId } = await params;
  const ctx = await getAuthContext();
  if (!ctx) redirect("/login");

  try {
    await requireOrgAccess(orgId);
  } catch (err) {
    if (err instanceof AuthorizationError) redirect("/");
    throw err;
  }

  const supabase = await createSupabaseServerClient();
  const [{ data: orgRow }, { data: allOrgs }] = await Promise.all([
    supabase.from("organizations").select("id, name, slug").eq("id", orgId).single(),
    supabase.from("organizations").select("id, name, slug").order("name"),
  ]);

  const activeOrg = orgRow ?? { id: orgId, name: "Organization", slug: "" };

  return (
    <AppShell
      userEmail={ctx.email}
      isPlatformAdmin={ctx.isPlatformAdmin}
      organizations={allOrgs ?? [activeOrg]}
      activeOrg={activeOrg}
    >
      <TeamMembersClient
        organizationId={orgId}
        organizationName={activeOrg.name}
        currentUserId={ctx.userId}
      />
    </AppShell>
  );
}
