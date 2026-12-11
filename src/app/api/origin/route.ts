import { NextResponse } from "next/server";
import { ORIGIN_KV_KEY, forgetSupabaseOrigin, getConfigKV } from "@/lib/supabase/origin";

/**
 * barboox registers its current Supabase tunnel address here
 * (deploy/barboox/register-origin.sh), exactly like School Store's /__origin.
 * Protected by REGISTER_SECRET; only *.trycloudflare.com addresses are accepted.
 */
const ORIGIN_OK = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/;

function secretsMatch(given: string, want: string) {
  const enc = new TextEncoder();
  const a = enc.encode(given);
  const b = enc.encode(want);
  if (!b.length || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function POST(request: Request) {
  if (!secretsMatch(request.headers.get("x-register-secret") ?? "", process.env.REGISTER_SECRET ?? "")) {
    return new NextResponse("forbidden", { status: 403 });
  }
  const { origin } = (await request.json().catch(() => ({}))) as { origin?: string };
  if (!origin || !ORIGIN_OK.test(origin)) {
    return new NextResponse("bad origin", { status: 400 });
  }
  const kv = getConfigKV();
  if (!kv) {
    return new NextResponse("CONFIG KV binding missing", { status: 500 });
  }
  await kv.put(ORIGIN_KV_KEY, origin);
  forgetSupabaseOrigin();
  return NextResponse.json({ ok: true, origin, target: "supabase" });
}
