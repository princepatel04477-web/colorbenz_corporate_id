import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerEnv } from "@/lib/env";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server";
import { AccountError, findProfileByEmail, getOrCreateAccount } from "@/lib/team/accounts";

/**
 * First-time setup for Colorbenz platform admins.
 *
 * Only emails listed in COLORBENZ_PLATFORM_ADMIN_EMAILS can use this, and
 * only while they have no account yet. Everyone else gets their account from
 * a platform admin or a company-admin invitation.
 */
const setupSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email."),
  fullName: z.string().trim().min(1, "Enter your name.").max(160),
  password: z.string().min(8, "Password must be at least 8 characters."),
});

export async function POST(request: Request) {
  const parsed = setupSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid details." },
      { status: 400 }
    );
  }

  try {
    const { platformAdminEmails } = getServerEnv();
    if (!platformAdminEmails.includes(parsed.data.email)) {
      return NextResponse.json(
        {
          error:
            "This email is not on the Colorbenz admin list. Ask a Colorbenz admin to add you.",
        },
        { status: 403 }
      );
    }

    if (await findProfileByEmail(parsed.data.email)) {
      return NextResponse.json(
        { error: "An account already exists for this email. Sign in instead." },
        { status: 409 }
      );
    }

    const { profile } = await getOrCreateAccount(parsed.data);
    await createSupabaseAdminClient()
      .from("profiles")
      .update({ is_platform_admin: true })
      .eq("id", profile.id);

    const supabase = await createSupabaseServerClient();
    await supabase.auth.signInWithPassword({
      email: parsed.data.email,
      password: parsed.data.password,
    });

    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    const status = err instanceof AccountError ? err.status : 500;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Setup failed." },
      { status }
    );
  }
}
