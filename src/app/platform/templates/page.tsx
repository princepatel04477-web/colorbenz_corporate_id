import { redirect } from "next/navigation";
import { getAuthContext } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/layout/AppShell";
import { TemplateEditorClient } from "@/components/templates/TemplateEditorClient";

export default async function PlatformTemplatesPage() {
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
    .select("id, name, slug, active_template_version_id")
    .order("name", { ascending: true });

  const organizations = orgs ?? [];

  return (
    <AppShell
      userEmail={ctx.email}
      isPlatformAdmin={true}
      organizations={organizations}
      activeOrg={null}
    >
      <TemplateEditorClient organizations={organizations} />
    </AppShell>
  );
}
