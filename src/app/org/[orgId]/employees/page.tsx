import { redirect } from "next/navigation";
import Link from "next/link";
import { AuthorizationError, getAuthContext, requireOrgAccess } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/layout/AppShell";
import type { TemplateFieldConfig } from "@/lib/templates/schema";
import {
  EmployeesWorkspaceClient,
  type EmployeeRow,
} from "@/components/employees/EmployeesWorkspaceClient";

export default async function OrganizationEmployeesPage({
  params,
}: {
  params: Promise<{ orgId: string }>;
}) {
  const { orgId } = await params;
  const ctx = await getAuthContext();
  if (!ctx) {
    redirect("/login");
  }

  try {
    await requireOrgAccess(orgId);
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F6F5F1] px-4">
          <div className="w-full max-w-md rounded-lg border border-[#D8DED7] bg-white p-6">
            <h1 className="text-lg font-semibold text-[#1B201C]">
              Access denied (403)
            </h1>
            <p className="mt-2 text-sm text-[#545C56]">
              You do not have permission to view this organization&apos;s
              workspace or employee records.
            </p>
            <Link
              href="/"
              className="mt-4 inline-flex min-h-[44px] items-center rounded-md bg-[#23563F] px-4 text-sm font-medium text-white hover:bg-[#1B4432]"
            >
              Return to your workspace
            </Link>
          </div>
        </div>
      );
    }
    throw err;
  }

  const supabase = await createSupabaseServerClient();

  const [{ data: orgRow }, { data: allOrgs }, { data: employees }, { data: invites }, { data: submissions }, { data: cards }] =
    await Promise.all([
      supabase
        .from("organizations")
        .select("id, name, slug, active_template_version_id")
        .eq("id", orgId)
        .single(),
      supabase
        .from("organizations")
        .select("id, name, slug")
        .order("name", { ascending: true }),
      supabase
        .from("employees")
        .select(
          "id, organization_id, staff_id, full_name, display_name, department, job_title, email, status, created_at"
        )
        .eq("organization_id", orgId)
        .order("created_at", { ascending: false }),
      supabase
        .from("invites")
        .select("id, employee_id, status, expires_at, created_at")
        .eq("organization_id", orgId)
        .order("created_at", { ascending: false }),
      supabase
        .from("submissions")
        .select("id, employee_id, status, correction_reasons, created_at")
        .eq("organization_id", orgId)
        .order("created_at", { ascending: false }),
      supabase
        .from("issued_cards")
        .select("id, employee_id, card_number, status, front_pdf_path, back_pdf_path, created_at")
        .eq("organization_id", orgId)
        .order("created_at", { ascending: false }),
    ]);

  const latestInviteByEmp = new Map<string, { status: string }>();
  for (const inv of invites ?? []) {
    if (!latestInviteByEmp.has(inv.employee_id)) {
      latestInviteByEmp.set(inv.employee_id, inv);
    }
  }

  const latestSubByEmp = new Map<string, { status: string }>();
  for (const sub of submissions ?? []) {
    if (!latestSubByEmp.has(sub.employee_id)) {
      latestSubByEmp.set(sub.employee_id, sub);
    }
  }

  const latestCardByEmp = new Map<
    string,
    { id: string; status: string; front_pdf_path: string | null }
  >();
  for (const card of cards ?? []) {
    if (!latestCardByEmp.has(card.employee_id)) {
      latestCardByEmp.set(card.employee_id, card);
    }
  }

  const enrichedEmployees: EmployeeRow[] = (employees ?? []).map((emp) => {
    const sub = latestSubByEmp.get(emp.id);
    const inv = latestInviteByEmp.get(emp.id);
    const card = latestCardByEmp.get(emp.id);

    const intakeStatus = sub
      ? sub.status
      : inv?.status === "active"
        ? "invited"
        : "not_invited";

    return {
      ...emp,
      intake_status: intakeStatus,
      card_status: card ? card.status : "none",
      latest_card_id: card?.id ?? null,
    };
  });

  const activeOrg = orgRow ?? {
    id: orgId,
    name: "Organization Workspace",
    slug: "",
    active_template_version_id: null,
  };

  // Crop photos to the shape the card uses: the assigned template, or the
  // newest draft while nothing is published yet.
  const versions = supabase
    .from("template_versions")
    .select("fields_schema")
    .eq("organization_id", orgId);
  const { data: version } = await (activeOrg.active_template_version_id
    ? versions.eq("id", activeOrg.active_template_version_id)
    : versions.order("created_at", { ascending: false })
  )
    .limit(1)
    .maybeSingle();
  const photoField = (
    (version?.fields_schema ?? []) as TemplateFieldConfig[]
  ).find((f) => f.type === "photo");
  const photoAspectRatio = photoField
    ? photoField.width_mm / photoField.height_mm
    : 24 / 30;

  return (
    <AppShell
      userEmail={ctx.email}
      isPlatformAdmin={ctx.isPlatformAdmin}
      organizations={allOrgs ?? [activeOrg]}
      activeOrg={activeOrg}
    >
      <EmployeesWorkspaceClient
        organizationId={orgId}
        organizationName={activeOrg.name}
        hasAssignedTemplate={Boolean(activeOrg.active_template_version_id)}
        isPlatformAdmin={ctx.isPlatformAdmin}
        photoAspectRatio={photoAspectRatio}
        initialEmployees={enrichedEmployees}
      />
    </AppShell>
  );
}
