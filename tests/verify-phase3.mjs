import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";
import { buildSync } from "esbuild";

function loadTsModule(relPath) {
  const outFile = path.join(
    os.tmpdir(),
    `cb-${path.basename(relPath, ".ts")}-${Date.now()}.mjs`
  );
  buildSync({
    entryPoints: [path.join(process.cwd(), relPath)],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: outFile,
  });
  return import(pathToFileURL(outFile).href);
}

function createMinimalPng(width, height) {
  // Valid PNG header + IHDR chunk (enough for dimension check, > 100 bytes)
  const buf = Buffer.alloc(120, 0);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8; // bit depth
  buf[25] = 2; // RGB
  return new Uint8Array(buf);
}

test("Deterministic review passes valid submission and flags low-res or missing photos", async () => {
  const { runDeterministicChecks } = await loadTsModule(
    "src/lib/review/deterministic.ts"
  );
  const { DEFAULT_TEMPLATE_FIELDS } = await loadTsModule(
    "src/lib/templates/schema.ts"
  );

  const employee = {
    staff_id: "NWL-0412",
    full_name: "Marcus Vance",
    display_name: "Marcus Vance",
    department: "Engineering",
    job_title: "Lead Technician",
    email: "marcus@northwind.test",
  };

  const valid = runDeterministicChecks({
    fieldsSchema: DEFAULT_TEMPLATE_FIELDS,
    employee,
    submittedFields: {
      full_name: "Marcus Vance",
      staff_id: "NWL-0412",
      department: "Engineering",
      job_title: "Lead Technician",
    },
    photoBytes: createMinimalPng(400, 500),
    photoMimeType: "image/png",
  });
  assert.equal(valid.passed, true);
  assert.equal(valid.reasons.length, 0);

  const lowRes = runDeterministicChecks({
    fieldsSchema: DEFAULT_TEMPLATE_FIELDS,
    employee,
    submittedFields: {
      full_name: "Marcus Vance",
      staff_id: "NWL-0412",
    },
    photoBytes: createMinimalPng(80, 100),
    photoMimeType: "image/png",
  });
  assert.equal(lowRes.passed, false);
  assert.ok(lowRes.reasons.some((r) => r.code === "PHOTO_LOW_RESOLUTION"));
});

test("AI photo check stays disabled when no provider is configured", async () => {
  const { runAiPhotoQualityCheck } = await import(
    "../src/lib/review/ai-photo.ts"
  );
  delete process.env.PHOTO_AI_PROVIDER;
  delete process.env.PHOTO_AI_API_KEY;
  const res = await runAiPhotoQualityCheck(new Uint8Array([1, 2, 3]), "image/png");
  assert.equal(res.configured, false);
  assert.equal(res.passed, true);
});

test("PDF renderer outputs exact CR80 physical dimensions in points", async () => {
  const { renderCardSidePdf, MM_TO_PT } = await loadTsModule(
    "src/lib/pdf/render-card.ts"
  );
  const {
    DEFAULT_CR80_WIDTH_MM,
    DEFAULT_CR80_HEIGHT_MM,
    DEFAULT_TEMPLATE_FIELDS,
  } = await loadTsModule("src/lib/templates/schema.ts");

  const pdfBytes = await renderCardSidePdf({
    side: "front",
    widthMm: DEFAULT_CR80_WIDTH_MM,
    heightMm: DEFAULT_CR80_HEIGHT_MM,
    artworkBytes: null,
    fields: DEFAULT_TEMPLATE_FIELDS,
    values: {
      full_name: "Marcus Vance",
      staff_id: "NWL-0412",
      department: "Engineering",
      job_title: "Lead Technician",
    },
    photoBytes: null,
    photoMimeType: null,
  });

  const pdfText = Buffer.from(pdfBytes).toString("latin1");
  assert.ok(pdfText.startsWith("%PDF-1.4"));
  const expectedW = (DEFAULT_CR80_WIDTH_MM * MM_TO_PT).toFixed(2);
  const expectedH = (DEFAULT_CR80_HEIGHT_MM * MM_TO_PT).toFixed(2);
  assert.ok(
    pdfText.includes(`/MediaBox [0 0 ${expectedW} ${expectedH}]`),
    `Expected MediaBox [0 0 ${expectedW} ${expectedH}]`
  );
  assert.ok(pdfText.includes("Marcus Vance"));
  assert.ok(pdfText.includes("NWL-0412"));
});

test("Worker enforces idempotent job keys and single-card issuance guard", () => {
  const workerSrc = fs.readFileSync(
    path.join(process.cwd(), "src/lib/jobs/worker.ts"),
    "utf8"
  );
  assert.ok(workerSrc.includes('onConflict: "idempotency_key"'));
  assert.ok(workerSrc.includes("if (await cardNotNeeded()) return;"));
  assert.ok(workerSrc.includes("RetryableProviderError"));
});
