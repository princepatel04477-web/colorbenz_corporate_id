import { createSupabaseAdminClient } from "@/lib/supabase/server";

/** Time plus a random part, so two cards made together never share a number. */
export function newCardNumber(staffId: string, prefix = ""): string {
  const time = Date.now().toString(36);
  const random = crypto.randomUUID().slice(0, 4);
  return `${staffId}-${prefix}${`${time}${random}`.toUpperCase()}`;
}

/**
 * Marks an employee's other cards as replaced, so the print queue never holds
 * two current cards for one person. Pass null to retire all of them.
 */
export async function retireOtherCards(
  organizationId: string,
  employeeId: string,
  currentCardId: string | null
) {
  let query = createSupabaseAdminClient()
    .from("issued_cards")
    .update({ status: "replaced" })
    .eq("organization_id", organizationId)
    .eq("employee_id", employeeId)
    .in("status", ["queued", "printed", "issued"]);
  if (currentCardId) query = query.neq("id", currentCardId);
  const { error } = await query;
  if (error) {
    console.error("Could not retire an employee's earlier cards", error.message);
  }
}
