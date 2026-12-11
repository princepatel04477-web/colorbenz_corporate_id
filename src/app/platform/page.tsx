import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/layout/AppShell";
import { PlatformWorkspaceClient } from "@/components/platform/PlatformWorkspaceClient";

export default async function PlatformPage() {
  const ctx = await getAuthContext();
  if (!ctx) {
    redirect("/login");
  }
  if (!ctx.isPlatformAdmin) {
    redirect("/");
  }

  const supabase = await createSupabaseServerClient();
  const { data: orgs } = await supabase
    .from("organizations")
    .select("id, name, slug, status, created_at")
    .order("created_at", { ascending: false });

  const organizations = orgs ?? [];

  return (
    <AppShell
      userEmail={ctx.email}
      isPlatformAdmin={true}
      organizations={organizations}
      activeOrg={null}
    >
      <PlatformWorkspaceClient initialOrganizations={organizations} />
    </AppShell>
  );
}
