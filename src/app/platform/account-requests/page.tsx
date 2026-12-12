import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/layout/AppShell";
import { AccountRequestsClient } from "@/components/team/AccountRequestsClient";

export default async function AccountRequestsPage() {
  const ctx = await getAuthContext();
  if (!ctx) redirect("/login");
  if (!ctx.isPlatformAdmin) redirect("/");

  const supabase = await createSupabaseServerClient();
  const { data: orgs } = await supabase
    .from("organizations")
    .select("id, name, slug")
    .order("name");

  return (
    <AppShell
      userEmail={ctx.email}
      isPlatformAdmin={true}
      organizations={orgs ?? []}
      activeOrg={null}
    >
      <AccountRequestsClient organizations={orgs ?? []} />
    </AppShell>
  );
}
