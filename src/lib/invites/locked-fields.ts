import type { TemplateFieldConfig } from "../templates/schema";

export interface RosterEmployeeValues {
  staff_id: string;
  full_name: string;
  display_name: string | null;
  department: string;
  job_title: string;
  email: string | null;
}

/**
 * Enforces locked roster fields server-side.
 * Returns `{ ok: false, field }` if a client attempted to modify a locked field.
 */
export function enforceLockedRosterFields(
  fieldsSchema: TemplateFieldConfig[],
  employee: RosterEmployeeValues,
  submittedFields: Record<string, string | undefined>
):
  | { ok: true; mergedFields: Record<string, string> }
  | { ok: false; field: string; message: string } {
  const officialValues: Record<string, string> = {
    full_name: employee.full_name,
    display_name: employee.display_name || employee.full_name,
    staff_id: employee.staff_id,
    department: employee.department || "",
    job_title: employee.job_title || "",
    email: employee.email || "",
  };

  const mergedFields: Record<string, string> = { ...officialValues };

  for (const field of fieldsSchema) {
    if (field.type === "photo") continue;
    const clientVal = submittedFields[field.key];

    if (field.locked_to_roster) {
      if (
        clientVal !== undefined &&
        clientVal.trim() !== (officialValues[field.key] ?? "").trim()
      ) {
        return {
          ok: false,
          field: field.key,
          message: `Field "${field.label}" is locked to official roster records and cannot be modified.`,
        };
      }
      mergedFields[field.key] = officialValues[field.key] ?? "";
    } else if (clientVal !== undefined) {
      mergedFields[field.key] = clientVal.trim();
    }
  }

  return { ok: true, mergedFields };
}
