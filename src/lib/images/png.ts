import zlib from "node:zlib";

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** Samples per pixel for each PNG color type. */
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const DEPTHS: Record<number, number[]> = {
  0: [1, 2, 4, 8, 16],
  2: [8, 16],
  3: [1, 2, 4, 8],
  4: [8, 16],
  6: [8, 16],
};
/** Decoding needs several bytes per pixel, and a Worker has 128 MB in total. */
export const MAX_PNG_PIXELS = 8_000_000;

export interface PngInfo {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  interlaced: boolean;
}

export interface DecodedPng {
  width: number;
  height: number;
  rgbBytes: Uint8Array;
}

export function readPngInfo(png: Uint8Array): PngInfo | null {
  if (png.length < 33 || !SIGNATURE.every((byte, i) => png[i] === byte)) {
    return null;
  }
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return {
    width: view.getUint32(16, false),
    height: view.getUint32(20, false),
    bitDepth: png[24],
    colorType: png[25],
    interlaced: png[28] !== 0,
  };
}

/** Why a PNG cannot be printed, in words for the person uploading it. */
export function pngProblem(png: Uint8Array): string | null {
  const info = readPngInfo(png);
  if (!info) return "This file is not a PNG image.";
  if (
    !info.width ||
    !info.height ||
    !DEPTHS[info.colorType]?.includes(info.bitDepth)
  ) {
    return "This PNG image is damaged.";
  }
  if (info.interlaced) {
    return "This PNG is saved as interlaced. Save it again with interlacing turned off.";
  }
  if (info.width * info.height > MAX_PNG_PIXELS) {
    return `This image is too large (${info.width} × ${info.height} pixels). Use 8 megapixels or less.`;
  }
  return null;
}

/** Decodes any non-interlaced PNG to RGB on white. Throws if it cannot. */
export function decodePngToRgb(png: Uint8Array): DecodedPng {
  const problem = pngProblem(png);
  if (problem) throw new Error(problem);
  const { width, height, bitDepth, colorType } = readPngInfo(png) as PngInfo;

  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const idat: Uint8Array[] = [];
  let palette: Uint8Array | null = null;
  let transparency: Uint8Array | null = null;
  for (let pos = 8; pos + 8 <= png.length; ) {
    const length = view.getUint32(pos, false);
    const type = String.fromCharCode(...png.subarray(pos + 4, pos + 8));
    const start = pos + 8;
    const end = start + length;
    if (end > png.length) break;
    if (type === "PLTE") palette = png.subarray(start, end);
    else if (type === "tRNS") transparency = png.subarray(start, end);
    else if (type === "IDAT") idat.push(png.subarray(start, end));
    else if (type === "IEND") break;
    pos = end + 4;
  }

  const channels = CHANNELS[colorType];
  const stride = Math.ceil((width * channels * bitDepth) / 8);
  const expected = height * (stride + 1);
  let raw: Uint8Array;
  try {
    raw = zlib.inflateSync(Buffer.concat(idat), {
      maxOutputLength: expected + 1024,
    });
  } catch {
    throw new Error("This PNG image is damaged.");
  }
  if (raw.length < expected || (colorType === 3 && !palette)) {
    throw new Error("This PNG image is damaged.");
  }

  // Undo each row's filter.
  const bpp = Math.max(1, (channels * bitDepth) >> 3);
  const rows = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const from = y * (stride + 1);
    const filter = raw[from];
    const out = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? rows[out + x - bpp] : 0;
      const b = y > 0 ? rows[out - stride + x] : 0;
      let predicted = 0;
      if (filter === 1) predicted = a;
      else if (filter === 2) predicted = b;
      else if (filter === 3) predicted = (a + b) >> 1;
      else if (filter === 4) {
        const c = y > 0 && x >= bpp ? rows[out - stride + x - bpp] : 0;
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        predicted = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      rows[out + x] = raw[from + 1 + x] + predicted;
    }
  }

  if (colorType === 2 && bitDepth === 8 && !transparency) {
    return { width, height, rgbBytes: rows };
  }

  // One sample as 0-255, or the palette index for color type 3.
  const max = (1 << bitDepth) - 1;
  const toByte = (value: number) =>
    bitDepth === 8 ? value : Math.round((value * 255) / max);
  const sample = (y: number, i: number): number => {
    const row = y * stride;
    if (bitDepth === 8) return rows[row + i];
    if (bitDepth === 16) return rows[row + i * 2];
    const bit = i * bitDepth;
    const value = (rows[row + (bit >> 3)] >> (8 - bitDepth - (bit & 7))) & max;
    return colorType === 3 ? value : toByte(value);
  };

  // For gray and RGB images, tRNS names one color that is fully transparent.
  let clear: number[] | null = null;
  if (transparency && (colorType === 0 || colorType === 2)) {
    const t = transparency;
    clear = Array.from({ length: channels }, (_, i) =>
      bitDepth === 16 ? (t[i * 2] ?? 0) : toByte(t[i * 2 + 1] ?? 0)
    );
  }

  const rgbBytes = new Uint8Array(width * height * 3);
  let j = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++, j += 3) {
      const i = x * channels;
      let r: number;
      let g: number;
      let b: number;
      let alpha = 255;
      if (colorType === 3) {
        const index = sample(y, i);
        r = palette?.[index * 3] ?? 0;
        g = palette?.[index * 3 + 1] ?? 0;
        b = palette?.[index * 3 + 2] ?? 0;
        alpha = transparency?.[index] ?? 255;
      } else if (channels <= 2) {
        r = g = b = sample(y, i);
        if (channels === 2) alpha = sample(y, i + 1);
      } else {
        r = sample(y, i);
        g = sample(y, i + 1);
        b = sample(y, i + 2);
        if (channels === 4) alpha = sample(y, i + 3);
      }
      if (
        clear &&
        r === clear[0] &&
        (channels === 1 || (g === clear[1] && b === clear[2]))
      ) {
        alpha = 0;
      }
      const white = 255 * (255 - alpha);
      rgbBytes[j] = Math.round((r * alpha + white) / 255);
      rgbBytes[j + 1] = Math.round((g * alpha + white) / 255);
      rgbBytes[j + 2] = Math.round((b * alpha + white) / 255);
    }
  }
  return { width, height, rgbBytes };
}
