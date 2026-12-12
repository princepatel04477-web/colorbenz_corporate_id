import zlib from "node:zlib";
import { decodePngToRgb } from "../images/png";
import { escapePdfText } from "./text";
import {
  computeAutoFitFontSize,
  type TemplateFieldConfig,
  type TemplateSide,
} from "../templates/schema";

export const MM_TO_PT = 72 / 25.4; // 2.8346456693 pt per mm

export function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return [0.106, 0.125, 0.11];
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [r, g, b];
}

interface PdfImage {
  width: number;
  height: number;
  compressedRgb: Buffer;
}

// A print sheet uses the same artwork on every card, so decode it once.
const imageCache = new WeakMap<Uint8Array, PdfImage>();

/** Throws if the image cannot be printed, so a card is never made without it. */
function toPdfImage(bytes: Uint8Array, what: string): PdfImage {
  let image = imageCache.get(bytes);
  if (!image) {
    try {
      const { width, height, rgbBytes } = decodePngToRgb(bytes);
      image = { width, height, compressedRgb: zlib.deflateSync(rgbBytes) };
    } catch (err) {
      const reason = err instanceof Error ? err.message : "";
      throw new Error(`The ${what} could not be printed. ${reason}`.trim());
    }
    imageCache.set(bytes, image);
  }
  return image;
}

export interface PdfPageSpec {
  widthPt: number;
  heightPt: number;
  commands: string[];
  images: Array<PdfImage & { name: string }>;
}

export function buildPdfDocument(pages: PdfPageSpec[]): Uint8Array {
  const objects: Buffer[] = [];
  const addObj = (content: string | Buffer): number => {
    objects.push(typeof content === "string" ? Buffer.from(content, "latin1") : content);
    return objects.length;
  };

  addObj(""); // 1 Catalog
  addObj(""); // 2 Pages
  addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"); // 3
  addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"); // 4
  addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>"); // 5

  const pageIds: number[] = [];
  const imageIds = new Map<Buffer, number>();

  for (const page of pages) {
    const xObjectEntries: string[] = [];
    for (const img of page.images) {
      const known = imageIds.get(img.compressedRgb);
      if (known) {
        xObjectEntries.push(`/${img.name} ${known} 0 R`);
        continue;
      }
      const header = Buffer.from(
        `<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${img.compressedRgb.length} >>\nstream\n`,
        "latin1"
      );
      const footer = Buffer.from("\nendstream", "latin1");
      const imgObjId = addObj(Buffer.concat([header, img.compressedRgb, footer]));
      imageIds.set(img.compressedRgb, imgObjId);
      xObjectEntries.push(`/${img.name} ${imgObjId} 0 R`);
    }

    const streamStr = page.commands.join("\n");
    const streamBuf = Buffer.from(streamStr, "latin1");
    const contentId = addObj(
      Buffer.concat([
        Buffer.from(`<< /Length ${streamBuf.length} >>\nstream\n`, "latin1"),
        streamBuf,
        Buffer.from("\nendstream", "latin1"),
      ])
    );

    const xObjDict =
      xObjectEntries.length > 0
        ? `/XObject << ${xObjectEntries.join(" ")} >>`
        : "";

    const pageId = addObj(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.widthPt.toFixed(
        2
      )} ${page.heightPt.toFixed(
        2
      )}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> ${xObjDict} >> /Contents ${contentId} 0 R >>`
    );
    pageIds.push(pageId);
  }

  objects[0] = Buffer.from("<< /Type /Catalog /Pages 2 0 R >>", "latin1");
  objects[1] = Buffer.from(
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`,
    "latin1"
  );

  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n%\xFF\xFF\xFF\xFF\n", "latin1")];
  const offsets: number[] = [0];
  let currentOffset = chunks[0].length;

  for (let i = 0; i < objects.length; i++) {
    offsets.push(currentOffset);
    const prefix = Buffer.from(`${i + 1} 0 obj\n`, "latin1");
    const suffix = Buffer.from("\nendobj\n", "latin1");
    const objBuf = Buffer.concat([prefix, objects[i], suffix]);
    chunks.push(objBuf);
    currentOffset += objBuf.length;
  }

  const xrefOffset = currentOffset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, "latin1"));

  return new Uint8Array(Buffer.concat(chunks));
}

export interface RenderCardSideInput {
  side: TemplateSide;
  widthMm: number;
  heightMm: number;
  artworkBytes: Uint8Array | null;
  fields: TemplateFieldConfig[];
  values: Record<string, string>;
  photoBytes: Uint8Array | null;
  photoMimeType: string | null;
}

export function buildCardPageSpec(
  input: RenderCardSideInput,
  offsetXPt = 0,
  offsetYPt = 0,
  imagePrefix = ""
): PdfPageSpec {
  const widthPt = input.widthMm * MM_TO_PT;
  const heightPt = input.heightMm * MM_TO_PT;
  const commands: string[] = [];
  const images: PdfPageSpec["images"] = [];

  commands.push(
    `1 1 1 rg ${offsetXPt.toFixed(2)} ${offsetYPt.toFixed(2)} ${widthPt.toFixed(
      2
    )} ${heightPt.toFixed(2)} re f`
  );

  if (input.artworkBytes) {
    const name = `${imagePrefix}ImArt${input.side}`;
    images.push({ name, ...toPdfImage(input.artworkBytes, "card artwork") });
    commands.push(
      `q ${widthPt.toFixed(2)} 0 0 ${heightPt.toFixed(2)} ${offsetXPt.toFixed(
        2
      )} ${offsetYPt.toFixed(2)} cm /${name} Do Q`
    );
  }

  const sideFields = input.fields.filter((f) => f.side === input.side);

  for (const field of sideFields) {
    const xPt = offsetXPt + field.x_mm * MM_TO_PT;
    const wPt = field.width_mm * MM_TO_PT;
    const hPt = field.height_mm * MM_TO_PT;
    const bottomY =
      offsetYPt + heightPt - (field.y_mm + field.height_mm) * MM_TO_PT;

    if (field.type === "photo") {
      if (input.photoBytes) {
        const photo = toPdfImage(input.photoBytes, "employee photo");
        const name = `${imagePrefix}ImPhoto${field.id.replace(/[^a-zA-Z0-9]/g, "")}`;
        images.push({ name, ...photo });
        // Cover the photo box and clip, so a photo cropped for another
        // template is never stretched.
        const scale = Math.max(wPt / photo.width, hPt / photo.height);
        const drawW = photo.width * scale;
        const drawH = photo.height * scale;
        const drawX = xPt - (drawW - wPt) / 2;
        const drawY = bottomY - (drawH - hPt) / 2;
        commands.push(
          `q ${xPt.toFixed(2)} ${bottomY.toFixed(2)} ${wPt.toFixed(
            2
          )} ${hPt.toFixed(2)} re W n ${drawW.toFixed(2)} 0 0 ${drawH.toFixed(
            2
          )} ${drawX.toFixed(2)} ${drawY.toFixed(2)} cm /${name} Do Q`
        );
      }
      continue;
    }

    const rawText =
      field.key === "display_name"
        ? input.values.display_name || input.values.full_name || ""
        : input.values[field.key] || "";
    const text = rawText.trim();
    if (!text) continue;

    const fit = computeAutoFitFontSize(text, field);
    const fontSize = fit.fittedFontSizePt;
    const fontRef =
      field.key === "staff_id"
        ? "F3"
        : field.font_weight === "400"
          ? "F1"
          : "F2";

    const approxTextWidth = text.length * fontSize * 0.52;
    let drawX = xPt;
    if (field.align === "center") {
      drawX = xPt + Math.max(0, (wPt - approxTextWidth) / 2);
    } else if (field.align === "right") {
      drawX = xPt + Math.max(0, wPt - approxTextWidth);
    }
    const drawY =
      bottomY + Math.max(1, (hPt - fontSize) / 2) + fontSize * 0.15;

    const [r, g, b] = hexToRgbTuple(field.color_hex);
    commands.push(
      `BT /${fontRef} ${fontSize.toFixed(1)} Tf ${r.toFixed(3)} ${g.toFixed(
        3
      )} ${b.toFixed(3)} rg ${drawX.toFixed(2)} ${drawY.toFixed(
        2
      )} Td (${escapePdfText(text)}) Tj ET`
    );
  }

  return { widthPt, heightPt, commands, images };
}

export async function renderCardSidePdf(
  input: RenderCardSideInput
): Promise<Uint8Array> {
  const page = buildCardPageSpec(input);
  return buildPdfDocument([page]);
}
