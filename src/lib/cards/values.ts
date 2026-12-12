import type { RosterEmployeeValues } from "../invites/locked-fields";
import type { TemplateFieldConfig } from "../templates/schema";

/**
 * The text printed on a card. The roster wins, except for fields the template
 * lets the employee change: those use what was submitted and previewed.
 */
export function cardValues(
  fields: TemplateFieldConfig[],
  employee: RosterEmployeeValues,
  submitted: Record<string, string> | null | undefined
): Record<string, string> {
  const values: Record<string, string> = {
    full_name: employee.full_name,
    display_name: employee.display_name || employee.full_name,
    staff_id: employee.staff_id,
    department: employee.department || "",
    job_title: employee.job_title || "",
    email: employee.email || "",
  };
  for (const field of fields) {
    if (field.type === "photo" || field.locked_to_roster) continue;
    const value = submitted?.[field.key]?.trim();
    if (value) values[field.key] = value;
  }
  return values;
}
