/**
 * Runtime configuration.
 *
 * Every Supabase setting is read on the server at request time (never
 * NEXT_PUBLIC_*), so the browser never talks to Supabase directly. Only the
 * Next.js server (Cloudflare Worker) reaches Supabase, through the barboox
 * tunnel address kept in KV (see src/lib/supabase/origin.ts).
 */

function readEnv(...names: string[]): string | undefined {
  for (const name of names) {
    const value = process.env[name];
    if (value && value.trim()) return value.trim();
  }
  return undefined;
}

export function getSupabaseConfig() {
  if (typeof window !== "undefined") {
    throw new Error("Supabase configuration is server-only.");
  }
  // The Supabase address itself comes from src/lib/supabase/origin.ts
  // (KV "sb_origin" registered by barboox, or SUPABASE_URL for local dev).
  const supabaseAnonKey = readEnv("SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEY");
  if (!supabaseAnonKey) {
    throw new Error(
      "Missing SUPABASE_ANON_KEY. Set it in .env.local for local dev, or with `wrangler secret put` for Cloudflare."
    );
  }
  return { supabaseAnonKey };
}

/**
 * Public base URL of the app, used in invite links and emails.
 * Prefers APP_URL; otherwise falls back to the incoming request origin.
 */
export function getAppUrl(request?: Request): string {
  const configured = readEnv("APP_URL");
  if (configured) return configured.replace(/\/+$/, "");
  if (request) return new URL(request.url).origin;
  return "http://localhost:3000";
}

export function getServerEnv() {
  if (typeof window !== "undefined") {
    throw new Error("getServerEnv() must never be called in browser code.");
  }
  const { supabaseAnonKey } = getSupabaseConfig();
  const serviceRoleKey = readEnv("SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEY");
  if (!serviceRoleKey) {
    throw new Error(
      "Missing SUPABASE_SERVICE_ROLE_KEY. Keep this credential server-side (.env.local or `wrangler secret put`)."
    );
  }
  const platformAdminEmails = (process.env.COLORBENZ_PLATFORM_ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  return {
    supabaseAnonKey,
    serviceRoleKey,
    platformAdminEmails,
  };
}
