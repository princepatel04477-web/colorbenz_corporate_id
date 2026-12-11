export type TemplateSide = "front" | "back";
export type FieldType = "photo" | "text";
export type TextAlign = "left" | "center" | "right";

export type RosterFieldKey =
  | "photo"
  | "full_name"
  | "display_name"
  | "staff_id"
  | "department"
  | "job_title"
  | "email";

export interface TemplateFieldConfig {
  id: string;
  key: RosterFieldKey;
  label: string;
  side: TemplateSide;
  type: FieldType;
  x_mm: number;
  y_mm: number;
  width_mm: number;
  height_mm: number;
  required: boolean;
  locked_to_roster: boolean;
  align: TextAlign;
  font_size_pt: number;
  min_font_size_pt: number;
  auto_fit: boolean;
  color_hex: string;
  font_weight: "400" | "600" | "700";
}

export interface TemplateVersionRecord {
  id: string;
  organization_id: string;
  template_id: string;
  version_number: number;
  status: "draft" | "published" | "archived";
  width_mm: number;
  height_mm: number;
  front_artwork_path: string | null;
  back_artwork_path: string | null;
  fields_schema: TemplateFieldConfig[];
  published_at: string | null;
  created_at: string;
}

export const DEFAULT_CR80_WIDTH_MM = 85.6;
export const DEFAULT_CR80_HEIGHT_MM = 53.98;

export const DEFAULT_TEMPLATE_FIELDS: TemplateFieldConfig[] = [
  {
    id: "field-photo",
    key: "photo",
    label: "Employee Photo",
    side: "front",
    type: "photo",
    x_mm: 6.0,
    y_mm: 12.0,
    width_mm: 24.0,
    height_mm: 30.0,
    required: true,
    locked_to_roster: false,
    align: "center",
    font_size_pt: 10,
    min_font_size_pt: 8,
    auto_fit: false,
    color_hex: "#1B201C",
    font_weight: "400",
  },
  {
    id: "field-full-name",
    key: "full_name",
    label: "Full Name",
    side: "front",
    type: "text",
    x_mm: 34.0,
    y_mm: 16.0,
    width_mm: 46.0,
    height_mm: 8.5,
    required: true,
    locked_to_roster: true,
    align: "left",
    font_size_pt: 12.0,
    min_font_size_pt: 8.0,
    auto_fit: true,
    color_hex: "#1B201C",
    font_weight: "700",
  },
  {
    id: "field-job-title",
    key: "job_title",
    label: "Job Title",
    side: "front",
    type: "text",
    x_mm: 34.0,
    y_mm: 25.0,
    width_mm: 46.0,
    height_mm: 6.0,
    required: false,
    locked_to_roster: true,
    align: "left",
    font_size_pt: 9.0,
    min_font_size_pt: 7.0,
    auto_fit: true,
    color_hex: "#545C56",
    font_weight: "400",
  },
  {
    id: "field-department",
    key: "department",
    label: "Department",
    side: "front",
    type: "text",
    x_mm: 34.0,
    y_mm: 32.0,
    width_mm: 46.0,
    height_mm: 6.0,
    required: false,
    locked_to_roster: true,
    align: "left",
    font_size_pt: 8.5,
    min_font_size_pt: 7.0,
    auto_fit: true,
    color_hex: "#545C56",
    font_weight: "600",
  },
  {
    id: "field-staff-id",
    key: "staff_id",
    label: "Staff ID",
    side: "front",
    type: "text",
    x_mm: 34.0,
    y_mm: 40.0,
    width_mm: 46.0,
    height_mm: 6.0,
    required: true,
    locked_to_roster: true,
    align: "left",
    font_size_pt: 9.0,
    min_font_size_pt: 7.5,
    auto_fit: true,
    color_hex: "#1B201C",
    font_weight: "600",
  },
];

export interface AutoFitResult {
  fittedFontSizePt: number;
  overflows: boolean;
  estimatedTextWidthMm: number;
}

/**
 * Deterministic text auto-fit calculation in physical mm/pt units.
 * 1 pt = 0.352778 mm. Average Latin glyph advance ~ 0.54 em.
 */
export function computeAutoFitFontSize(
  text: string,
  field: Pick<
    TemplateFieldConfig,
    "width_mm" | "font_size_pt" | "min_font_size_pt" | "auto_fit"
  >
): AutoFitResult {
  const clean = (text || "").trim();
  if (!clean) {
    return {
      fittedFontSizePt: field.font_size_pt,
      overflows: false,
      estimatedTextWidthMm: 0,
    };
  }

  const PT_TO_MM = 0.352778;
  const AVG_GLYPH_EM = 0.54;

  const widthAtPt = (pt: number) => clean.length * pt * PT_TO_MM * AVG_GLYPH_EM;

  if (!field.auto_fit) {
    const w = widthAtPt(field.font_size_pt);
    return {
      fittedFontSizePt: field.font_size_pt,
      overflows: w > field.width_mm,
      estimatedTextWidthMm: Number(w.toFixed(2)),
    };
  }

  let currentPt = field.font_size_pt;
  const minPt = Math.max(5, field.min_font_size_pt || 7);

  while (currentPt > minPt && widthAtPt(currentPt) > field.width_mm) {
    currentPt = Number((currentPt - 0.5).toFixed(1));
  }

  const finalWidth = widthAtPt(currentPt);
  return {
    fittedFontSizePt: Math.max(minPt, currentPt),
    overflows: finalWidth > field.width_mm,
    estimatedTextWidthMm: Number(finalWidth.toFixed(2)),
  };
}
