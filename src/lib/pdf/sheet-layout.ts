import {
  buildCardPageSpec,
  buildPdfDocument,
  MM_TO_PT,
  type PdfPageSpec,
  type RenderCardSideInput,
} from "./render-card";

export interface SheetLayoutConfig {
  page_width_mm: number;
  page_height_mm: number;
  columns: number;
  rows: number;
  margin_x_mm: number;
  margin_y_mm: number;
  gap_x_mm: number;
  gap_y_mm: number;
  bleed_mm: number;
  crop_marks: boolean;
}

export const DEFAULT_A4_SHEET_LAYOUT: SheetLayoutConfig = {
  page_width_mm: 210,
  page_height_mm: 297,
  columns: 2,
  rows: 4,
  margin_x_mm: 14,
  margin_y_mm: 18,
  gap_x_mm: 10,
  gap_y_mm: 10,
  bleed_mm: 2,
  crop_marks: true,
};

function buildCropMarkCommands(
  xPt: number,
  yPt: number,
  wPt: number,
  hPt: number,
  bleedPt: number
): string[] {
  const markLen = 8;
  const gap = Math.max(2, bleedPt);
  const cmds: string[] = ["q 0.4 w 0 0 0 RG"];

  // Bottom-left
  cmds.push(`${(xPt - gap - markLen).toFixed(2)} ${yPt.toFixed(2)} m ${(xPt - gap).toFixed(2)} ${yPt.toFixed(2)} l S`);
  cmds.push(`${xPt.toFixed(2)} ${(yPt - gap - markLen).toFixed(2)} m ${xPt.toFixed(2)} ${(yPt - gap).toFixed(2)} l S`);
  // Bottom-right
  cmds.push(`${(xPt + wPt + gap).toFixed(2)} ${yPt.toFixed(2)} m ${(xPt + wPt + gap + markLen).toFixed(2)} ${yPt.toFixed(2)} l S`);
  cmds.push(`${(xPt + wPt).toFixed(2)} ${(yPt - gap - markLen).toFixed(2)} m ${(xPt + wPt).toFixed(2)} ${(yPt - gap).toFixed(2)} l S`);
  // Top-left
  cmds.push(`${(xPt - gap - markLen).toFixed(2)} ${(yPt + hPt).toFixed(2)} m ${(xPt - gap).toFixed(2)} ${(yPt + hPt).toFixed(2)} l S`);
  cmds.push(`${xPt.toFixed(2)} ${(yPt + hPt + gap).toFixed(2)} m ${xPt.toFixed(2)} ${(yPt + hPt + gap + markLen).toFixed(2)} l S`);
  // Top-right
  cmds.push(`${(xPt + wPt + gap).toFixed(2)} ${(yPt + hPt).toFixed(2)} m ${(xPt + wPt + gap + markLen).toFixed(2)} ${(yPt + hPt).toFixed(2)} l S`);
  cmds.push(`${(xPt + wPt).toFixed(2)} ${(yPt + hPt + gap).toFixed(2)} m ${(xPt + wPt).toFixed(2)} ${(yPt + hPt + gap + markLen).toFixed(2)} l S`);

  cmds.push("Q");
  return cmds;
}

export function renderPrintSheetPdf(
  cards: RenderCardSideInput[],
  layout: SheetLayoutConfig = DEFAULT_A4_SHEET_LAYOUT
): Uint8Array {
  const pageWidthPt = layout.page_width_mm * MM_TO_PT;
  const pageHeightPt = layout.page_height_mm * MM_TO_PT;
  const perPage = Math.max(1, layout.columns * layout.rows);
  const pages: PdfPageSpec[] = [];

  for (let start = 0; start < cards.length; start += perPage) {
    const slice = cards.slice(start, start + perPage);
    const pageCommands: string[] = [];
    const pageImages: PdfPageSpec["images"] = [];

    slice.forEach((card, idx) => {
      const col = idx % layout.columns;
      const row = Math.floor(idx / layout.columns);

      const xMm =
        layout.margin_x_mm + col * (card.widthMm + layout.gap_x_mm);
      const topMm =
        layout.margin_y_mm + row * (card.heightMm + layout.gap_y_mm);

      const xPt = xMm * MM_TO_PT;
      const yPt = pageHeightPt - (topMm + card.heightMm) * MM_TO_PT;
      const wPt = card.widthMm * MM_TO_PT;
      const hPt = card.heightMm * MM_TO_PT;
      const bleedPt = layout.bleed_mm * MM_TO_PT;

      if (bleedPt > 0) {
        pageCommands.push(
          `0.96 0.96 0.96 rg ${(xPt - bleedPt).toFixed(2)} ${(
            yPt - bleedPt
          ).toFixed(2)} ${(wPt + bleedPt * 2).toFixed(2)} ${(
            hPt +
            bleedPt * 2
          ).toFixed(2)} re f`
        );
      }

      const spec = buildCardPageSpec(card, xPt, yPt, `C${idx}`);
      pageCommands.push(...spec.commands);
      pageImages.push(...spec.images);

      if (layout.crop_marks) {
        pageCommands.push(...buildCropMarkCommands(xPt, yPt, wPt, hPt, bleedPt));
      }
    });

    pages.push({
      widthPt: pageWidthPt,
      heightPt: pageHeightPt,
      commands: pageCommands,
      images: pageImages,
    });
  }

  if (pages.length === 0) {
    pages.push({
      widthPt: pageWidthPt,
      heightPt: pageHeightPt,
      commands: [],
      images: [],
    });
  }

  return buildPdfDocument(pages);
}
