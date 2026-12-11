import { NextResponse } from "next/server";
import {
  handleAuthError,
  requireAuthContext,
  requirePlatformAdmin,
} from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createOrganizationSchema } from "@/lib/validation/schemas";

export async function GET() {
  try {
    const ctx = await requireAuthContext();
    const supabase = await createSupabaseServerClient();

    const { data, error } = await supabase
      .from("organizations")
      .select("id, name, slug, status, active_template_version_id, created_at")
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({
      organizations: data ?? [],
      isPlatformAdmin: ctx.isPlatformAdmin,
    });
  } catch (err) {
    return handleAuthError(err);
  }
}

export async function POST(request: Request) {
  try {
    await requirePlatformAdmin();
    const body = await request.json();
    const parsed = createOrganizationSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input" },
        { status: 400 }
      );
    }

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("organizations")
      .insert({
        name: parsed.data.name,
        slug: parsed.data.slug,
      })
      .select("id, name, slug, status, created_at")
      .single();

    if (error) {
      const status = error.code === "23505" ? 409 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }

    return NextResponse.json({ organization: data }, { status: 201 });
  } catch (err) {
    return handleAuthError(err);
  }
}
