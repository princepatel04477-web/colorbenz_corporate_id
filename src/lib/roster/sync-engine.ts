import type { CsvRowValidationError, NormalizedRosterRow } from "./csv";

export interface ExistingRosterEmployee {
  id: string;
  staff_id: string;
  full_name: string;
  display_name: string | null;
  department: string;
  job_title: string;
  email: string | null;
  status: "active" | "inactive";
}

export type SyncClassification =
  | "new_hire"
  | "printed_field_change"
  | "other_field_change"
  | "explicit_deactivation"
  | "unchanged";

export interface SyncPreviewItem {
  classification: SyncClassification;
  row: NormalizedRosterRow;
  existingEmployeeId?: string;
  changedFields: string[];
}

export interface SyncPreviewResult {
  items: SyncPreviewItem[];
  errors: CsvRowValidationError[];
  counts: {
    new_hire: number;
    printed_field_change: number;
    other_field_change: number;
    explicit_deactivation: number;
    unchanged: number;
    errors: number;
  };
}

/**
 * Pure roster diff engine reusable by CSV sync and future HR connectors.
 * Matches employees by staff_id. Missing rows are NEVER treated as deactivations.
 */
export function computeRosterSyncPreview(
  incomingRows: NormalizedRosterRow[],
  existingEmployees: ExistingRosterEmployee[],
  errors: CsvRowValidationError[] = []
): SyncPreviewResult {
  const byStaffId = new Map<string, ExistingRosterEmployee>();
  for (const emp of existingEmployees) {
    byStaffId.set(emp.staff_id, emp);
  }

  const items: SyncPreviewItem[] = [];
  const counts = {
    new_hire: 0,
    printed_field_change: 0,
    other_field_change: 0,
    explicit_deactivation: 0,
    unchanged: 0,
    errors: errors.length,
  };

  for (const row of incomingRows) {
    const existing = byStaffId.get(row.staff_id);

    if (!existing) {
      if (row.status === "inactive") {
        // Explicit inactive row for unknown employee -> record as unchanged/skip
        items.push({
          classification: "unchanged",
          row,
          changedFields: [],
        });
        counts.unchanged += 1;
        continue;
      }
      items.push({
        classification: "new_hire",
        row,
        changedFields: ["staff_id", "full_name"],
      });
      counts.new_hire += 1;
      continue;
    }

    if (row.status === "inactive" && existing.status === "active") {
      items.push({
        classification: "explicit_deactivation",
        row,
        existingEmployeeId: existing.id,
        changedFields: ["status"],
      });
      counts.explicit_deactivation += 1;
      continue;
    }

    if (row.status === "inactive" && existing.status === "inactive") {
      items.push({
        classification: "unchanged",
        row,
        existingEmployeeId: existing.id,
        changedFields: [],
      });
      counts.unchanged += 1;
      continue;
    }

    const printedChanged: string[] = [];
    if (row.full_name !== existing.full_name) printedChanged.push("full_name");
    if ((row.display_name || null) !== (existing.display_name || null)) {
      printedChanged.push("display_name");
    }
    if (row.department !== (existing.department || "")) {
      printedChanged.push("department");
    }
    if (row.job_title !== (existing.job_title || "")) {
      printedChanged.push("job_title");
    }

    const otherChanged: string[] = [];
    if ((row.email || null) !== (existing.email || null)) {
      otherChanged.push("email");
    }
    if (row.status !== existing.status) {
      otherChanged.push("status");
    }

    if (printedChanged.length > 0) {
      items.push({
        classification: "printed_field_change",
        row,
        existingEmployeeId: existing.id,
        changedFields: [...printedChanged, ...otherChanged],
      });
      counts.printed_field_change += 1;
    } else if (otherChanged.length > 0) {
      items.push({
        classification: "other_field_change",
        row,
        existingEmployeeId: existing.id,
        changedFields: otherChanged,
      });
      counts.other_field_change += 1;
    } else {
      items.push({
        classification: "unchanged",
        row,
        existingEmployeeId: existing.id,
        changedFields: [],
      });
      counts.unchanged += 1;
    }
  }

  return { items, errors, counts };
}
