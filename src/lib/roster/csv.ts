export interface NormalizedRosterRow {
  rowNumber: number;
  staff_id: string;
  full_name: string;
  display_name: string | null;
  department: string;
  job_title: string;
  email: string | null;
  status: "active" | "inactive";
}

export interface CsvRowValidationError {
  rowNumber: number;
  staff_id?: string;
  message: string;
}

export function parseCsvMatrix(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  const text = csvText.replace(/^\uFEFF/, "");

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }

  return rows;
}

export function parseRosterCsv(csvText: string): {
  rows: NormalizedRosterRow[];
  errors: CsvRowValidationError[];
} {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length < 2) {
    return {
      rows: [],
      errors: [
        {
          rowNumber: 1,
          message: "CSV must include a header row and at least one data row.",
        },
      ],
    };
  }

  const headers = matrix[0].map((h) => h.toLowerCase().replace(/\s+/g, "_"));
  const colIndex = (aliases: string[]) =>
    headers.findIndex((h) => aliases.includes(h));

  const idxStaffId = colIndex(["staff_id", "employee_id", "id"]);
  const idxFullName = colIndex(["full_name", "name", "official_name"]);
  const idxDisplayName = colIndex(["display_name", "preferred_name"]);
  const idxDept = colIndex(["department", "dept"]);
  const idxTitle = colIndex(["job_title", "title", "role"]);
  const idxEmail = colIndex(["email", "work_email"]);
  const idxStatus = colIndex(["status", "active"]);

  if (idxStaffId === -1 || idxFullName === -1) {
    return {
      rows: [],
      errors: [
        {
          rowNumber: 1,
          message: "CSV header must include 'staff_id' and 'full_name' columns.",
        },
      ],
    };
  }

  const rows: NormalizedRosterRow[] = [];
  const errors: CsvRowValidationError[] = [];
  const seenStaffIds = new Set<string>();

  for (let i = 1; i < matrix.length; i++) {
    const line = matrix[i];
    const rowNumber = i + 1;
    const staffId = (line[idxStaffId] ?? "").trim();
    const fullName = (line[idxFullName] ?? "").trim();

    if (!staffId) {
      errors.push({ rowNumber, message: "Missing staff_id." });
      continue;
    }
    if (seenStaffIds.has(staffId)) {
      errors.push({
        rowNumber,
        staff_id: staffId,
        message: `Duplicate staff_id "${staffId}" in CSV.`,
      });
      continue;
    }
    seenStaffIds.add(staffId);

    if (!fullName) {
      errors.push({
        rowNumber,
        staff_id: staffId,
        message: "Missing full_name.",
      });
      continue;
    }

    const emailRaw = idxEmail >= 0 ? (line[idxEmail] ?? "").trim().toLowerCase() : "";
    if (emailRaw && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
      errors.push({
        rowNumber,
        staff_id: staffId,
        message: `Invalid email "${emailRaw}".`,
      });
      continue;
    }

    const rawStatus =
      idxStatus >= 0 ? (line[idxStatus] ?? "").trim().toLowerCase() : "active";
    const status: "active" | "inactive" =
      rawStatus === "inactive" ||
      rawStatus === "false" ||
      rawStatus === "departed" ||
      rawStatus === "terminated"
        ? "inactive"
        : "active";

    rows.push({
      rowNumber,
      staff_id: staffId,
      full_name: fullName,
      display_name:
        idxDisplayName >= 0 && line[idxDisplayName]
          ? line[idxDisplayName].trim()
          : null,
      department: idxDept >= 0 ? (line[idxDept] ?? "").trim() : "",
      job_title: idxTitle >= 0 ? (line[idxTitle] ?? "").trim() : "",
      email: emailRaw || null,
      status,
    });
  }

  return { rows, errors };
}
