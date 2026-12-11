import { NextResponse } from "next/server";
import { z } from "zod";
import { handleAuthError, requirePlatformAdmin } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { AccountError, getOrCreateAccount, setAccountPassword } from "@/lib/team/accounts";

/** Colorbenz platform staff (platform admins). Platform admins only. */

const postSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email."),
  fullName: z.string().trim().max(160).optional().default(""),
  password: z.string().optional(),
});

const patchSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("remove"), userId: z.string().uuid() }),
  z.object({
    action: z.literal("reset_password"),
    userId: z.string().uuid(),
    password: z.string(),
  }),
]);

export async function GET() {
  try {
    await requirePlatformAdmin();
    const { data, error } = await createSupabaseAdminClient()
      .from("profiles")
      .select("id, email, full_name, created_at")
      .eq("is_platform_admin", true)
      .order("created_at", { ascending: true });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ staff: data ?? [] });
  } catch (err) {
    return handleAuthError(err);
  }
}

export async function POST(request: Request) {
  try {
    await requirePlatformAdmin();
    const parsed = postSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input" },
        { status: 400 }
      );
    }
    const { profile, created } = await getOrCreateAccount(parsed.data);
    const { data, error } = await createSupabaseAdminClient()
      .from("profiles")
      .update({ is_platform_admin: true })
      .eq("id", profile.id)
      .select("id, email, full_name, created_at")
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ staff: data, accountCreated: created }, { status: 201 });
  } catch (err) {
    return handleStaffError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await requirePlatformAdmin();
    const parsed = patchSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input" },
        { status: 400 }
      );
    }
    const body = parsed.data;

    if (body.action === "remove") {
      if (body.userId === ctx.userId) {
        return NextResponse.json(
          { error: "You cannot remove your own platform access." },
          { status: 400 }
        );
      }
      const { error } = await createSupabaseAdminClient()
        .from("profiles")
        .update({ is_platform_admin: false })
        .eq("id", body.userId);
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      return NextResponse.json({ ok: true });
    }

    await setAccountPassword(body.userId, body.password);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleStaffError(err);
  }
}

function handleStaffError(err: unknown) {
  if (err instanceof AccountError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  return handleAuthError(err);
}
