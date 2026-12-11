import { redirect } from "next/navigation";
import { AuthorizationError, getAuthContext, requireOrgAccess } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/layout/AppShell";
import { PrintQueueClient } from "@/components/print/PrintQueueClient";

export default async function PrintQueuePage({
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
  const [{ data: orgRow }, { data: allOrgs }, { data: cards }, { data: batches }] =
    await Promise.all([
      supabase.from("organizations").select("id, name, slug").eq("id", orgId).single(),
      supabase.from("organizations").select("id, name, slug").order("name"),
      supabase
        .from("issued_cards")
        .select(
          "id, employee_id, card_number, issuance_type, replacement_reason, status, front_pdf_path, back_pdf_path, supersedes_card_id, issued_at, created_at, employees(full_name, staff_id, department)"
        )
        .eq("organization_id", orgId)
        .order("created_at", { ascending: false }),
      supabase
        .from("print_batches")
        .select(
          "id, batch_code, status, layout_config, sheet_pdf_path, printed_at, created_at"
        )
        .eq("organization_id", orgId)
        .order("created_at", { ascending: false }),
    ]);

  const activeOrg = orgRow ?? { id: orgId, name: "Organization", slug: "" };

  const normalizedCards = (cards ?? []).map((c) => {
    const emp = Array.isArray(c.employees) ? c.employees[0] : c.employees;
    return {
      ...c,
      employee_name: emp?.full_name ?? "Unknown",
      staff_id: emp?.staff_id ?? "",
      department: emp?.department ?? "",
    };
  });

  return (
    <AppShell
      userEmail={ctx.email}
      isPlatformAdmin={ctx.isPlatformAdmin}
      organizations={allOrgs ?? [activeOrg]}
      activeOrg={activeOrg}
    >
      <PrintQueueClient
        organizationId={orgId}
        organizationName={activeOrg.name}
        initialCards={normalizedCards}
        initialBatches={batches ?? []}
      />
    </AppShell>
  );
}
