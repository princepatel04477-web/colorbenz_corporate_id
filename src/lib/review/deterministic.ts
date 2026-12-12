import {
  computeAutoFitFontSize,
  type TemplateFieldConfig,
} from "../templates/schema";
import { readPngInfo } from "../images/png";
import { unprintableCharacters } from "../pdf/text";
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

    const unprintable = unprintableCharacters(value);
    if (unprintable.length) {
      reasons.push({
        code: "UNPRINTABLE_TEXT",
        field: field.key,
        message: `${field.label} has characters the card cannot print: ${unprintable
          .slice(0, 5)
          .join(" ")}. Use English letters.`,
      });
      if (field.locked_to_roster) {
        needsAdminAction = true;
      }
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
    // The cropper always saves a PNG, and cards can only print PNG.
    const pngDims = readPngInfo(input.photoBytes);
    if (!pngDims) {
      reasons.push({
        code: "PHOTO_INVALID_FORMAT",
        field: "photo",
        message: "The photo could not be read. Choose and crop it again.",
      });
    }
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
