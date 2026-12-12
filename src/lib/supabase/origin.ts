import { getCloudflareContext } from "@opennextjs/cloudflare";

/**
 * Where the self-hosted Supabase API currently is (same pattern as School Store).
 *
 * barboox runs a Cloudflare quick tunnel to Supabase's API gateway (:8400).
 * Its random *.trycloudflare.com address changes when the tunnel restarts, so
 * a timer on barboox (deploy/barboox/register-origin.sh) POSTs the current
 * address to /api/origin, which stores it in Worker KV under "sb_origin".
 *
 * Supabase clients are created with a fixed placeholder URL and this fetch,
 * which swaps in the current address on every request. The fixed URL also
 * keeps the auth cookie name stable, so a tunnel restart never logs anyone out.
 *
 * Local dev (no KV binding): SUPABASE_URL, e.g. http://100.120.239.58:8400.
 */

export const SUPABASE_PLACEHOLDER_URL = "https://supabase.colorbenz-id.internal";
export const ORIGIN_KV_KEY = "sb_origin";

interface KVLike {
  get(key: string, options?: { cacheTtl?: number }): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

const CACHE_MS = 30_000;
// Answers Cloudflare gives when a tunnel is gone or restarting.
const TUNNEL_DOWN = new Set([502, 503, 504, 521, 522, 523, 524, 530]);

let cached: { origin: string; at: number } | null = null;

export function getConfigKV(): KVLike | null {
  try {
    const { env } = getCloudflareContext();
    return ((env as unknown as { CONFIG?: KVLike }).CONFIG) ?? null;
  } catch {
    return null; // `next dev` / `next start`: no Cloudflare bindings.
  }
}

export async function resolveSupabaseOrigin(): Promise<string> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.origin;

  let origin: string | null | undefined;
  const kv = getConfigKV();
  if (kv) {
    origin = await kv.get(ORIGIN_KV_KEY, { cacheTtl: 60 }).catch(() => null);
  }
  origin = origin || process.env.SUPABASE_URL;

  if (!origin) {
    throw new Error(
      "Supabase address unknown: barboox has not registered its tunnel yet (KV sb_origin), and SUPABASE_URL is not set."
    );
  }
  origin = origin.trim().replace(/\/+$/, "");
  cached = { origin, at: Date.now() };
  return origin;
}

export function forgetSupabaseOrigin() {
  cached = null;
}

/** fetch for Supabase clients: rewrites the placeholder URL to the live address. */
export const supabaseFetch: typeof fetch = async (input, init) => {
  const origin = await resolveSupabaseOrigin();
  const rewrite = (url: string) =>
    url.startsWith(SUPABASE_PLACEHOLDER_URL)
      ? origin + url.slice(SUPABASE_PLACEHOLDER_URL.length)
      : url;

  let res: Response;
  try {
    res =
      input instanceof Request
        ? await fetch(new Request(rewrite(input.url), input), init)
        : await fetch(rewrite(input instanceof URL ? input.toString() : input), init);
  } catch (err) {
    // The address may be dead. Look it up again next time.
    forgetSupabaseOrigin();
    throw err;
  }

  if (TUNNEL_DOWN.has(res.status)) forgetSupabaseOrigin();
  return res;
};
