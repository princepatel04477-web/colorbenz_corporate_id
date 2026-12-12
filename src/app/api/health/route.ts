import { NextResponse } from "next/server";
import { getSupabaseConfig } from "@/lib/env";
import { SUPABASE_PLACEHOLDER_URL, supabaseFetch } from "@/lib/supabase/origin";

/**
 * Deployment health check: confirms the server (Cloudflare Worker) can reach
 * the self-hosted Supabase Auth API through the registered barboox tunnel.
 */
export async function GET() {
  let supabase: { reachable: boolean; status?: number; error?: string };
  try {
    const { supabaseAnonKey } = getSupabaseConfig();
    const res = await supabaseFetch(`${SUPABASE_PLACEHOLDER_URL}/auth/v1/health`, {
      headers: { apikey: supabaseAnonKey },
      signal: AbortSignal.timeout(5000),
    });
    supabase = { reachable: res.ok, status: res.status };
  } catch (err) {
    supabase = {
      reachable: false,
      error: err instanceof Error ? err.message : "Unknown error",
    };
  }

  return NextResponse.json(
    { ok: supabase.reachable, service: "colorbenz-id-cards", supabase },
    { status: supabase.reachable ? 200 : 503 }
  );
}
