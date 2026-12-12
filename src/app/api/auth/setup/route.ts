import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerEnv } from "@/lib/env";
import { secretsMatch } from "@/lib/security/tokens";
import { createSupabaseAdminClient, createSupabaseServerClient } from "@/lib/supabase/server";
import { AccountError, findProfileByEmail, getOrCreateAccount } from "@/lib/team/accounts";

/**
 * First-time setup for Colorbenz platform admins.
 *
 * Needs the secret ADMIN_SETUP_CODE and an email listed in
 * COLORBENZ_PLATFORM_ADMIN_EMAILS that has no account yet. Knowing a listed
 * email is not enough, because nothing here proves who owns it. Setup is off
 * while the code is unset or too short. Later admins are added by an existing
 * one on the Colorbenz Staff page.
 */
const MIN_SETUP_CODE_LENGTH = 16;

const setupSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email."),
  fullName: z.string().trim().min(1, "Enter your name.").max(160),
  password: z.string().min(8, "Password must be at least 8 characters."),
  setupCode: z.string().min(1, "Enter the setup code."),
});

export async function POST(request: Request) {
  const parsed = setupSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid details." },
      { status: 400 }
    );
  }

  const expectedCode = (process.env.ADMIN_SETUP_CODE ?? "").trim();
  if (expectedCode.length < MIN_SETUP_CODE_LENGTH) {
    return NextResponse.json(
      {
        error:
          "First-time setup is turned off. Ask a Colorbenz admin to add you on the Staff page.",
      },
      { status: 403 }
    );
  }
  if (!secretsMatch(parsed.data.setupCode.trim(), expectedCode)) {
    return NextResponse.json(
      { error: "The setup code is not correct." },
      { status: 403 }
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
    const { error: promoteError } = await createSupabaseAdminClient()
      .from("profiles")
      .update({ is_platform_admin: true })
      .eq("id", profile.id);
    if (promoteError) throw new Error(promoteError.message);

    const supabase = await createSupabaseServerClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: parsed.data.email,
      password: parsed.data.password,
    });

    return NextResponse.json({ ok: true, signedIn: !signInError }, { status: 201 });
  } catch (err) {
    const status = err instanceof AccountError ? err.status : 500;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Setup failed." },
      { status }
    );
  }
}
