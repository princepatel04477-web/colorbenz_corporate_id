import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import zlib from "node:zlib";
import { pathToFileURL } from "node:url";
import { buildSync } from "esbuild";

function load(relPath) {
  const outfile = path.join(
    os.tmpdir(),
    `cb-${path.basename(relPath, ".ts")}-${process.pid}-${Date.now()}.mjs`
  );
  buildSync({
    entryPoints: [path.join(process.cwd(), relPath)],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile,
  });
  return import(pathToFileURL(outfile).href);
}

function chunk(type, data) {
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(zlib.crc32(out.subarray(4, data.length + 8)), data.length + 8);
  return out;
}

/** `rows` holds each row with its filter byte first. */
function png({ width, height, depth, type, rows, interlace = 0, extra = [] }) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([depth, type, 0, 0, interlace], 8);
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", ihdr),
      ...extra,
      chunk("IDAT", zlib.deflateSync(Buffer.from(rows.flat()))),
      chunk("IEND", Buffer.alloc(0)),
    ])
  );
}

test("PNG decoder reads every color type", async () => {
  const { decodePngToRgb } = await load("src/lib/images/png.ts");
  const rgb = (image) => [...decodePngToRgb(png(image)).rgbBytes];
  const one = { width: 1, height: 1, depth: 8 };

  assert.deepEqual(rgb({ ...one, type: 2, rows: [[0, 10, 20, 30]] }), [10, 20, 30]);
  assert.deepEqual(rgb({ ...one, type: 0, rows: [[0, 77]] }), [77, 77, 77]);
  // Transparent pixels print as white paper.
  assert.deepEqual(rgb({ ...one, type: 6, rows: [[0, 9, 9, 9, 0]] }), [255, 255, 255]);
  assert.deepEqual(rgb({ ...one, type: 4, rows: [[0, 0, 255]] }), [0, 0, 0]);
  // 16-bit color
  assert.deepEqual(
    rgb({ ...one, depth: 16, type: 2, rows: [[0, 10, 0, 20, 0, 30, 0]] }),
    [10, 20, 30]
  );
  // 1-bit black and white
  assert.deepEqual(
    rgb({ width: 2, height: 1, depth: 1, type: 0, rows: [[0, 0b01000000]] }),
    [0, 0, 0, 255, 255, 255]
  );
  // 4-bit palette with a transparent second color
  assert.deepEqual(
    rgb({
      width: 2,
      height: 1,
      depth: 4,
      type: 3,
      rows: [[0, 0x01]],
      extra: [
        chunk("PLTE", Buffer.from([200, 0, 0, 0, 0, 200])),
        chunk("tRNS", Buffer.from([255, 0])),
      ],
    }),
    [200, 0, 0, 255, 255, 255]
  );
  // Filters: Sub, Up, Average and Paeth
  assert.deepEqual(
    rgb({
      width: 2,
      height: 5,
      depth: 8,
      type: 0,
      rows: [
        [0, 10, 20],
        [1, 10, 10],
        [2, 1, 1],
        [3, 5, 5],
        [4, 1, 1],
      ],
    }).filter((_, i) => i % 3 === 0),
    [10, 20, 10, 20, 11, 21, 10, 20, 11, 21]
  );
});

test("PNG files that cannot print are refused with a reason", async () => {
  const { decodePngToRgb, pngProblem } = await load("src/lib/images/png.ts");
  const base = { width: 1, height: 1, depth: 8, type: 2, rows: [[0, 1, 2, 3]] };
  assert.equal(pngProblem(png(base)), null);
  assert.match(pngProblem(png({ ...base, interlace: 1 })), /interlac/);
  assert.match(pngProblem(png({ ...base, width: 9000, height: 9000 })), /too large/);
  assert.match(pngProblem(new Uint8Array(200)), /not a PNG/);
  assert.throws(() => decodePngToRgb(png({ ...base, height: 4 })), /damaged/);
});

test("File paths stay inside the employee's own folder", async () => {
  const { isEmployeeFilePath } = await load("src/lib/storage/objects.ts");
  const ok = (p) => isEmployeeFilePath(p, "orgA", "emp1");
  assert.ok(ok("orgA/emp1/cropped-1.png"));
  for (const bad of [
    "orgA/emp1/../../orgB/emp2/a.png",
    "orgA/emp1/%2e%2e/a.png",
    "orgA/emp1/..\\a.png",
    "orgA/emp1/..",
    "orgA/emp1/",
    "orgA/emp1/sub/a.png",
    "orgA/emp10/a.png",
    "orgB/emp1/a.png",
    null,
  ]) {
    assert.ok(!ok(bad), String(bad));
  }
});

test("Card text: accents print, other scripts are reported", async () => {
  const { escapePdfText, unprintableCharacters } = await load("src/lib/pdf/text.ts");
  assert.equal(escapePdfText("Zoë (A\\B)"), "Zo\xeb \\(A\\\\B\\)");
  // An accent typed as a separate character still prints.
  assert.equal(escapePdfText("Zoe\u0308"), "Zo\xeb");
  assert.equal(escapePdfText("O’Neil"), "O\x92Neil");
  assert.deepEqual(unprintableCharacters("José Š"), []);
  assert.ok(unprintableCharacters("प्रिया").length > 0);
});

test("Card text: the roster wins unless the employee may edit the field", async () => {
  const { cardValues } = await load("src/lib/cards/values.ts");
  const employee = {
    staff_id: "A-1",
    full_name: "Priya Shah",
    display_name: null,
    department: "Ops",
    job_title: "",
    email: "p@example.com",
  };
  const values = cardValues(
    [
      { key: "full_name", type: "text", locked_to_roster: true },
      { key: "display_name", type: "text", locked_to_roster: false },
    ],
    employee,
    { full_name: "Someone Else", display_name: "Pri" }
  );
  assert.equal(values.full_name, "Priya Shah");
  assert.equal(values.display_name, "Pri");
  assert.equal(values.email, "p@example.com");
});

test("A print sheet stores shared artwork once", async () => {
  const { renderPrintSheetPdf } = await load("src/lib/pdf/sheet-layout.ts");
  const artworkBytes = png({ width: 1, height: 1, depth: 8, type: 2, rows: [[0, 1, 2, 3]] });
  const card = {
    side: "front",
    widthMm: 85.6,
    heightMm: 53.98,
    artworkBytes,
    fields: [],
    values: {},
    photoBytes: null,
    photoMimeType: null,
  };
  const pdf = Buffer.from(renderPrintSheetPdf([card, card, card])).toString("latin1");
  assert.equal(pdf.match(/\/Subtype \/Image/g).length, 1);
  assert.equal(pdf.match(/ImArtfront Do/g).length, 3);
});
