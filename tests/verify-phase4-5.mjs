import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import { pathToFileURL } from "node:url";
import { buildSync } from "esbuild";

function loadTsModule(relPath) {
  const outFile = path.join(
    os.tmpdir(),
    `cb45-${path.basename(relPath, ".ts")}-${Date.now()}.mjs`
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

test("Sheet PDF layout renders exact A4 dimensions with bleed and crop marks", async () => {
  const { renderPrintSheetPdf, DEFAULT_A4_SHEET_LAYOUT } = await loadTsModule(
    "src/lib/pdf/sheet-layout.ts"
  );
  const { MM_TO_PT } = await loadTsModule("src/lib/pdf/render-card.ts");
  const {
    DEFAULT_CR80_WIDTH_MM,
    DEFAULT_CR80_HEIGHT_MM,
    DEFAULT_TEMPLATE_FIELDS,
  } = await loadTsModule("src/lib/templates/schema.ts");

  const pdfBytes = renderPrintSheetPdf(
    [
      {
        side: "front",
        widthMm: DEFAULT_CR80_WIDTH_MM,
        heightMm: DEFAULT_CR80_HEIGHT_MM,
        artworkBytes: null,
        fields: DEFAULT_TEMPLATE_FIELDS,
        values: { full_name: "Marcus Vance", staff_id: "NWL-0412" },
        photoBytes: null,
        photoMimeType: null,
      },
      {
        side: "front",
        widthMm: DEFAULT_CR80_WIDTH_MM,
        heightMm: DEFAULT_CR80_HEIGHT_MM,
        artworkBytes: null,
        fields: DEFAULT_TEMPLATE_FIELDS,
        values: { full_name: "Elena Rostova", staff_id: "NWL-0891" },
        photoBytes: null,
        photoMimeType: null,
      },
    ],
    DEFAULT_A4_SHEET_LAYOUT
  );

  const text = Buffer.from(pdfBytes).toString("latin1");
  const a4W = (210 * MM_TO_PT).toFixed(2);
  const a4H = (297 * MM_TO_PT).toFixed(2);
  assert.ok(text.includes(`/MediaBox [0 0 ${a4W} ${a4H}]`));
  assert.ok(text.includes("Marcus Vance"));
  assert.ok(text.includes("Elena Rostova"));
  // Crop mark line operators
  assert.ok(text.includes(" l S"));
});

test("CSV parser and sync engine handle new hires, printed vs non-print changes, explicit deactivations, and idempotency", async () => {
  const { parseRosterCsv } = await loadTsModule("src/lib/roster/csv.ts");
  const { computeRosterSyncPreview } = await loadTsModule(
    "src/lib/roster/sync-engine.ts"
  );

  const existing = [
    {
      id: "e1",
      staff_id: "NWL-001",
      full_name: "Alice Johnson",
      display_name: null,
      department: "Ops",
      job_title: "Coordinator",
      email: "alice@nw.test",
      status: "active",
    },
    {
      id: "e2",
      staff_id: "NWL-002",
      full_name: "Bob Smith",
      display_name: null,
      department: "Sales",
      job_title: "Rep",
      email: "bob@nw.test",
      status: "active",
    },
    {
      id: "e3",
      staff_id: "NWL-003",
      full_name: "Carol MissingFromCsv",
      display_name: null,
      department: "HR",
      job_title: "Lead",
      email: "carol@nw.test",
      status: "active",
    },
    {
      id: "e4",
      staff_id: "NWL-004",
      full_name: "Dave Departed",
      display_name: null,
      department: "IT",
      job_title: "Admin",
      email: "dave@nw.test",
      status: "active",
    },
  ];

  // NWL-001: email-only change (other_field_change)
  // NWL-002: department change (printed_field_change)
  // NWL-003: omitted from CSV (must NOT be deactivated!)
  // NWL-004: explicit status=inactive (explicit_deactivation)
  // NWL-005: new hire
  const csv = [
    "staff_id,full_name,department,job_title,email,status",
    "NWL-001,Alice Johnson,Ops,Coordinator,alice.new@nw.test,active",
    "NWL-002,Bob Smith,Enterprise Sales,Rep,bob@nw.test,active",
    "NWL-004,Dave Departed,IT,Admin,dave@nw.test,inactive",
    "NWL-005,Eve NewHire,Engineering,Engineer,eve@nw.test,active",
  ].join("\n");

  const parsed = parseRosterCsv(csv);
  assert.equal(parsed.errors.length, 0);
  const preview = computeRosterSyncPreview(parsed.rows, existing, parsed.errors);

  assert.equal(preview.counts.other_field_change, 1);
  assert.equal(preview.counts.printed_field_change, 1);
  assert.equal(preview.counts.explicit_deactivation, 1);
  assert.equal(preview.counts.new_hire, 1);
  assert.equal(preview.counts.unchanged, 0);

  // Repeat import after applying -> all unchanged!
  const afterApply = [
    { ...existing[0], email: "alice.new@nw.test" },
    { ...existing[1], department: "Enterprise Sales" },
    existing[2],
    { ...existing[3], status: "inactive" },
    {
      id: "e5",
      staff_id: "NWL-005",
      full_name: "Eve NewHire",
      display_name: null,
      department: "Engineering",
      job_title: "Engineer",
      email: "eve@nw.test",
      status: "active",
    },
  ];

  const repeatPreview = computeRosterSyncPreview(parsed.rows, afterApply, []);
  assert.equal(repeatPreview.counts.unchanged, 4);
  assert.equal(repeatPreview.counts.new_hire, 0);
  assert.equal(repeatPreview.counts.printed_field_change, 0);
});
