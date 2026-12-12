import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isPendingSignup } from "@/lib/team/accounts";

const signInSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email."),
  password: z.string().min(1, "Enter your password."),
});

export async function POST(request: Request) {
  const parsed = signInSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid sign-in details." },
      { status: 400 }
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
    if (error) {
      return NextResponse.json(
        { error: "Incorrect email or password." },
        { status: 401 }
      );
    }
    if (isPendingSignup(data.user)) {
      await supabase.auth.signOut({ scope: "local" });
      return NextResponse.json(
        {
          error:
            "Your account is waiting for approval. You can sign in once Colorbenz approves it.",
        },
        { status: 403 }
      );
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `Sign-in service unavailable: ${err.message}`
            : "Sign-in service unavailable.",
      },
      { status: 503 }
    );
  }
}
