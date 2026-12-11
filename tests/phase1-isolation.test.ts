import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  canAccessOrganization,
  AuthorizationError,
  type AuthContext,
} from "@/lib/auth/session";
import { generateOpaqueToken, hashToken } from "@/lib/security/tokens";

const ORG_A_ID = "11111111-1111-4111-8111-111111111111";
const ORG_B_ID = "22222222-2222-4222-8222-222222222222";

const companyAAdmin: AuthContext = {
  userId: "aaaa0000-0000-4000-8000-000000000001",
  email: "admin-a@companya.test",
  fullName: "Company A Admin",
  isPlatformAdmin: false,
  memberships: [
    {
      organization_id: ORG_A_ID,
      organization_name: "Company A",
      organization_slug: "company-a",
      role: "company_admin",
      status: "active",
    },
  ],
};

const platformAdmin: AuthContext = {
  userId: "ffff0000-0000-4000-8000-000000000001",
  email: "platform@colorbenz.test",
  fullName: "Colorbenz Platform Admin",
  isPlatformAdmin: true,
  memberships: [],
};

// Mock session + supabase for endpoint-level isolation tests
const mockGetAuthContext = vi.fn<() => Promise<AuthContext | null>>();

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getAuthContext: () => mockGetAuthContext(),
    requireAuthContext: async () => {
      const ctx = await mockGetAuthContext();
      if (!ctx) throw new actual.AuthorizationError("Authentication required.", 401);
      return ctx;
    },
    requirePlatformAdmin: async () => {
      const ctx = await mockGetAuthContext();
      if (!ctx) throw new actual.AuthorizationError("Authentication required.", 401);
      if (!ctx.isPlatformAdmin) {
        throw new actual.AuthorizationError("Platform admin access required.", 403);
      }
      return ctx;
    },
    requireOrgAccess: async (orgId: string) => {
      const ctx = await mockGetAuthContext();
      if (!ctx) throw new actual.AuthorizationError("Authentication required.", 401);
      if (!actual.canAccessOrganization(ctx, orgId)) {
        throw new actual.AuthorizationError(
          "You do not have access to this organization workspace.",
          403
        );
      }
      return ctx;
    },
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(async () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          order: async () => ({ data: [], error: null }),
        }),
      }),
    }),
    storage: {
      from: () => ({
        download: async () => ({ data: null, error: { message: "Not found" } }),
      }),
    },
  })),
  createSupabaseAdminClient: vi.fn(),
}));

describe("Phase 1 — Tenant Isolation & Security Foundation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks Company A admin from Company B workspace via canAccessOrganization", () => {
    expect(canAccessOrganization(companyAAdmin, ORG_A_ID)).toBe(true);
    expect(canAccessOrganization(companyAAdmin, ORG_B_ID)).toBe(false);
    expect(canAccessOrganization(platformAdmin, ORG_A_ID)).toBe(true);
    expect(canAccessOrganization(platformAdmin, ORG_B_ID)).toBe(true);
  });

  it("returns 403 when Company A admin requests Company B employees endpoint", async () => {
    mockGetAuthContext.mockResolvedValue(companyAAdmin);
    const { GET } = await import(
      "@/app/api/organizations/[orgId]/employees/route"
    );

    const req = new Request(
      `http://localhost:3000/api/organizations/${ORG_B_ID}/employees`
    );
    const res = await GET(req, { params: Promise.resolve({ orgId: ORG_B_ID }) });
    expect(res.status).toBe(403);
  });

  it("returns 200 when Company A admin requests Company A employees endpoint", async () => {
    mockGetAuthContext.mockResolvedValue(companyAAdmin);
    const { GET } = await import(
      "@/app/api/organizations/[orgId]/employees/route"
    );

    const req = new Request(
      `http://localhost:3000/api/organizations/${ORG_A_ID}/employees`
    );
    const res = await GET(req, { params: Promise.resolve({ orgId: ORG_A_ID }) });
    expect(res.status).toBe(200);
  });

  it("returns 403 when Company A admin attempts to download Company B private files", async () => {
    mockGetAuthContext.mockResolvedValue(companyAAdmin);
    const { GET } = await import(
      "@/app/api/files/[bucket]/[...path]/route"
    );

    const req = new Request(
      `http://localhost:3000/api/files/employee-photos/${ORG_B_ID}/emp-1/photo.png`
    );
    const res = await GET(req, {
      params: Promise.resolve({
        bucket: "employee-photos",
        path: [ORG_B_ID, "emp-1", "photo.png"],
      }),
    });
    expect(res.status).toBe(403);
  });

  it("returns 403 when non-platform admin tries to create an organization", async () => {
    mockGetAuthContext.mockResolvedValue(companyAAdmin);
    const { POST } = await import("@/app/api/organizations/route");

    const req = new Request("http://localhost:3000/api/organizations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Rogue Corp", slug: "rogue-corp" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(403);
  });

  it("hashes opaque tokens deterministically without exposing raw token", () => {
    const raw = generateOpaqueToken(32);
    const hash1 = hashToken(raw);
    const hash2 = hashToken(raw);
    expect(raw.length).toBeGreaterThanOrEqual(32);
    expect(hash1).toHaveLength(64);
    expect(hash1).toBe(hash2);
    expect(hash1).not.toBe(raw);
  });

  it("enforces RLS on all tenant tables and private=false on all storage buckets in migrations", () => {
    const schemaSql = fs.readFileSync(
      path.join(process.cwd(), "supabase/migrations/202612110001_initial_schema.sql"),
      "utf8"
    );
    const rlsSql = fs.readFileSync(
      path.join(process.cwd(), "supabase/migrations/202612110002_rls_and_storage.sql"),
      "utf8"
    );

    expect(schemaSql).toContain("unique (organization_id, staff_id)");
    expect(schemaSql).toContain("create table public.issued_cards");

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
      expect(rlsSql).toContain(`alter table public.${tbl} enable row level security;`);
    }

    expect(rlsSql).toContain("('template-artwork', 'template-artwork', false");
    expect(rlsSql).toContain("('employee-photos', 'employee-photos', false");
    expect(rlsSql).toContain("('issued-cards-pdf', 'issued-cards-pdf', false");
  });
});
