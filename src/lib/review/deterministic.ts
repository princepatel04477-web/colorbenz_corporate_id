import {
  computeAutoFitFontSize,
  type TemplateFieldConfig,
} from "../templates/schema";
import type { RosterEmployeeValues } from "../invites/locked-fields";

export interface CorrectionReason {
  code: string;
  message: string;
  field?: string;
}

export interface DeterministicCheckInput {
  fieldsSchema: TemplateFieldConfig[];
  employee: RosterEmployeeValues;
  submittedFields: Record<string, string>;
  photoBytes: Uint8Array | null;
  photoMimeType: string | null;
}

export interface DeterministicCheckResult {
  passed: boolean;
  reasons: CorrectionReason[];
  needsAdminAction: boolean;
}

function readPngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47
  ) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    width: view.getUint32(16, false),
    height: view.getUint32(20, false),
  };
}

export function runDeterministicChecks(
  input: DeterministicCheckInput
): DeterministicCheckResult {
  const reasons: CorrectionReason[] = [];
  let needsAdminAction = false;

  const official: Record<string, string> = {
    full_name: input.employee.full_name,
    display_name: input.employee.display_name || input.employee.full_name,
    staff_id: input.employee.staff_id,
    department: input.employee.department || "",
    job_title: input.employee.job_title || "",
    email: input.employee.email || "",
  };

  for (const field of input.fieldsSchema) {
    if (field.type === "photo") {
      if (field.required && (!input.photoBytes || input.photoBytes.length < 100)) {
        reasons.push({
          code: "PHOTO_MISSING",
          field: "photo",
          message: "A portrait photo is required.",
        });
      }
      continue;
    }

    const value = (input.submittedFields[field.key] ?? "").trim();

    if (field.required && !value) {
      reasons.push({
        code: "REQUIRED_FIELD_MISSING",
        field: field.key,
        message: `${field.label} is required.`,
      });
      if (field.locked_to_roster) {
        needsAdminAction = true;
      }
      continue;
    }

    if (
      field.locked_to_roster &&
      value !== (official[field.key] ?? "").trim()
    ) {
      reasons.push({
        code: "ROSTER_MISMATCH",
        field: field.key,
        message: `${field.label} does not match the official organization roster.`,
      });
      needsAdminAction = true;
    }

    if (value) {
      const fit = computeAutoFitFontSize(value, field);
      if (fit.overflows) {
        reasons.push({
          code: "TEMPLATE_OVERFLOW",
          field: field.key,
          message: `${field.label} is too long to fit legibly on the card template (exceeds ${field.width_mm} mm at minimum ${field.min_font_size_pt} pt).`,
        });
        if (field.locked_to_roster) {
          needsAdminAction = true;
        }
      }
    }
  }

  // Photo file & resolution checks
  if (input.photoBytes && input.photoBytes.length > 0) {
    const allowedMimes = new Set(["image/png", "image/jpeg", "image/webp"]);
    if (input.photoMimeType && !allowedMimes.has(input.photoMimeType)) {
      reasons.push({
        code: "PHOTO_INVALID_FORMAT",
        field: "photo",
        message: "Photo must be a PNG, JPEG, or WebP image.",
      });
    }

    const pngDims = readPngDimensions(input.photoBytes);
    if (pngDims && (pngDims.width < 200 || pngDims.height < 200)) {
      reasons.push({
        code: "PHOTO_LOW_RESOLUTION",
        field: "photo",
        message: `Photo resolution (${pngDims.width}×${pngDims.height}px) is too low for print quality. Upload a clearer, higher-resolution photo.`,
      });
    }
  }

  return {
    passed: reasons.length === 0,
    reasons,
    needsAdminAction,
  };
}
