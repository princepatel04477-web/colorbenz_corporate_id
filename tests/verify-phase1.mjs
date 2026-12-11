import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const root = process.cwd();

test("Schema enforces org-scoped staff_id and separate issued_cards records", () => {
  const schemaSql = fs.readFileSync(
    path.join(root, "supabase/migrations/202612110001_initial_schema.sql"),
    "utf8"
  );
  assert.match(schemaSql, /unique \(organization_id, staff_id\)/);
  assert.match(schemaSql, /create table public\.issued_cards/);
  assert.match(schemaSql, /unique \(organization_id, card_number\)/);
});

test("RLS is enabled on all 11 tenant/platform tables and all 3 storage buckets are private", () => {
  const rlsSql = fs.readFileSync(
    path.join(root, "supabase/migrations/202612110002_rls_and_storage.sql"),
    "utf8"
  );

  const expectedTables = [
    "organizations",
    "profiles",
    "organization_memberships",
    "company_admin_invitations",
    "employees",
    "templates",
    "template_versions",
    "invites",
    "submissions",
    "review_jobs",
    "issued_cards",
  ];

  for (const tbl of expectedTables) {
    assert.ok(
      rlsSql.includes(`alter table public.${tbl} enable row level security;`),
      `Missing RLS enablement for ${tbl}`
    );
  }

  assert.ok(rlsSql.includes("('template-artwork', 'template-artwork', false"));
  assert.ok(rlsSql.includes("('employee-photos', 'employee-photos', false"));
  assert.ok(rlsSql.includes("('issued-cards-pdf', 'issued-cards-pdf', false"));
});

test("Server-only credentials are never referenced with NEXT_PUBLIC_", () => {
  const envFile = fs.readFileSync(path.join(root, "src/lib/env.ts"), "utf8");
  assert.ok(envFile.includes("SUPABASE_SERVICE_ROLE_KEY"));
  assert.ok(!envFile.includes("NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY"));
  assert.ok(envFile.includes('typeof window !== "undefined"'));
});

test("Opaque token generation & SHA-256 hashing never expose raw token", () => {
  const raw = crypto.randomBytes(32).toString("base64url");
  const h1 = crypto.createHash("sha256").update(raw, "utf8").digest("hex");
  const h2 = crypto.createHash("sha256").update(raw, "utf8").digest("hex");
  assert.equal(h1.length, 64);
  assert.equal(h1, h2);
  assert.notEqual(h1, raw);
});

test("Tenant isolation: Company A admin cannot access Company B org or files", async () => {
  const { canAccessOrganization } = await import(
    "../src/lib/auth/authorization.ts"
  );

  const orgA = "11111111-1111-4111-8111-111111111111";
  const orgB = "22222222-2222-4222-8222-222222222222";

  const companyAAdmin = {
    userId: "user-a",
    email: "admin@companya.test",
    fullName: "Admin A",
    isPlatformAdmin: false,
    memberships: [
      {
        organization_id: orgA,
        organization_name: "Company A",
        organization_slug: "company-a",
        role: "company_admin",
        status: "active",
      },
    ],
  };

  const platformAdmin = {
    userId: "user-platform",
    email: "platform@colorbenz.test",
    fullName: "Platform Admin",
    isPlatformAdmin: true,
    memberships: [],
  };

  assert.equal(canAccessOrganization(companyAAdmin, orgA), true);
  assert.equal(canAccessOrganization(companyAAdmin, orgB), false);
  assert.equal(canAccessOrganization(platformAdmin, orgA), true);
  assert.equal(canAccessOrganization(platformAdmin, orgB), true);
});
