import { NextResponse } from "next/server";
import { z } from "zod";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { AccountError } from "@/lib/team/accounts";
import { createSignup } from "@/lib/team/signups";

/**
 * Public sign-up. Creates an account that cannot sign in until a Colorbenz
 * admin approves it on the Account Requests page.
 */
const signUpSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email.").max(254),
  fullName: z.string().trim().min(1, "Enter your name.").max(160),
  companyName: z
    .string()
    .trim()
    .min(2, "Enter your company name.")
    .max(120, "Company name is too long."),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(72, "Password must be 72 characters or fewer."),
});

interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** Cloudflare's rate limiter (wrangler.jsonc). Not present in `next dev`. */
async function isRateLimited(request: Request): Promise<boolean> {
  try {
    const { env } = getCloudflareContext();
    const limiter = (env as unknown as { SIGNUP_LIMITER?: RateLimiter }).SIGNUP_LIMITER;
    if (!limiter) return false;
    const key = request.headers.get("cf-connecting-ip") ?? "unknown";
    return !(await limiter.limit({ key })).success;
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const parsed = signUpSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid details." },
      { status: 400 }
    );
  }
  if (await isRateLimited(request)) {
    return NextResponse.json(
      { error: "Too many tries. Wait a minute and try again." },
      { status: 429 }
    );
  }

  try {
    await createSignup(parsed.data);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    if (err instanceof AccountError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: "Could not create the account right now. Try again." },
      { status: 503 }
    );
  }
}
