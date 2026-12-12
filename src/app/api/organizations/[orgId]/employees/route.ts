import { NextResponse } from "next/server";
import { handleAuthError, requireOrgAccess } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createEmployeeSchema } from "@/lib/validation/schemas";

export async function GET(
  request: Request,
  context: { params: Promise<{ orgId: string }> }
) {
  try {
    const { orgId } = await context.params;
    await requireOrgAccess(orgId);

    const { searchParams } = new URL(request.url);
    // These characters have a meaning in the filter below, so drop them.
    const search = (searchParams.get("q") ?? "")
      .replace(/[,()%*\\"]/g, " ")
      .trim();

    const supabase = await createSupabaseServerClient();
    let query = supabase
      .from("employees")
      .select(
        "id, organization_id, staff_id, full_name, display_name, department, job_title, email, status, created_at, updated_at"
      )
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false });

    if (search) {
      query = query.or(
        `full_name.ilike.%${search}%,staff_id.ilike.%${search}%,department.ilike.%${search}%`
      );
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ employees: data ?? [] });
  } catch (err) {
    return handleAuthError(err);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ orgId: string }> }
) {
  try {
    const { orgId } = await context.params;
    await requireOrgAccess(orgId);

    const body = await request.json();
    const parsed = createEmployeeSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid employee data" },
        { status: 400 }
      );
    }

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("employees")
      .insert({
        organization_id: orgId,
        staff_id: parsed.data.staff_id,
        full_name: parsed.data.full_name,
        display_name: parsed.data.display_name || null,
        department: parsed.data.department,
        job_title: parsed.data.job_title,
        email: parsed.data.email || null,
        status: "active",
      })
      .select(
        "id, organization_id, staff_id, full_name, display_name, department, job_title, email, status, created_at"
      )
      .single();

    if (error) {
      const status = error.code === "23505" ? 409 : 400;
      const message =
        error.code === "23505"
          ? `Staff ID "${parsed.data.staff_id}" already exists in this organization.`
          : error.message;
      return NextResponse.json({ error: message }, { status });
    }

    return NextResponse.json({ employee: data }, { status: 201 });
  } catch (err) {
    return handleAuthError(err);
  }
}
