import test from "node:test";
import assert from "node:assert/strict";

test("Auto-fit shrinks long employee names down to min_font_size_pt and detects overflow", async () => {
  const { computeAutoFitFontSize } = await import(
    "../src/lib/templates/schema.ts"
  );

  const field = {
    width_mm: 46,
    font_size_pt: 12,
    min_font_size_pt: 8,
    auto_fit: true,
  };

  const shortFit = computeAutoFitFontSize("Marcus Vance", field);
  assert.equal(shortFit.fittedFontSizePt, 12);
  assert.equal(shortFit.overflows, false);

  const longFit = computeAutoFitFontSize(
    "Alexandrina Bartholomew-Vandenberg",
    field
  );
  assert.ok(longFit.fittedFontSizePt < 12);
  assert.ok(longFit.fittedFontSizePt >= 8);
});

test("Locked roster fields are enforced server-side and reject tampering", async () => {
  const { enforceLockedRosterFields } = await import(
    "../src/lib/invites/locked-fields.ts"
  );
  const { DEFAULT_TEMPLATE_FIELDS } = await import(
    "../src/lib/templates/schema.ts"
  );

  const employee = {
    id: "emp-1",
    staff_id: "NWL-0412",
    full_name: "Marcus Vance",
    display_name: "Marcus Vance",
    department: "Engineering",
    job_title: "Lead Technician",
    email: "marcus@northwind.test",
  };

  // Legitimate submission with matching locked fields + editable display_name
  const okRes = enforceLockedRosterFields(DEFAULT_TEMPLATE_FIELDS, employee, {
    full_name: "Marcus Vance",
    staff_id: "NWL-0412",
    display_name: "Marc Vance",
  });
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.mergedFields.full_name, "Marcus Vance");
    assert.equal(okRes.mergedFields.staff_id, "NWL-0412");
  }

  // Tampering attempt on locked full_name
  const tamperRes = enforceLockedRosterFields(
    DEFAULT_TEMPLATE_FIELDS,
    employee,
    {
      full_name: "Fake Name",
      staff_id: "NWL-0412",
    }
  );
  assert.equal(tamperRes.ok, false);
  if (!tamperRes.ok) {
    assert.equal(tamperRes.field, "full_name");
  }
});
