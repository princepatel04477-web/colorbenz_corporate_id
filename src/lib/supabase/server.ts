import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { getServerEnv, getSupabaseConfig } from "@/lib/env";
import { SUPABASE_PLACEHOLDER_URL, supabaseFetch } from "@/lib/supabase/origin";

export async function createSupabaseServerClient() {
  const { supabaseAnonKey } = getSupabaseConfig();
  const cookieStore = await cookies();

  return createServerClient(SUPABASE_PLACEHOLDER_URL, supabaseAnonKey, {
    global: { fetch: supabaseFetch },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(
        cookiesToSet: { name: string; value: string; options: CookieOptions }[]
      ) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Server Component read-only cookie context; middleware handles refresh.
        }
      },
    },
  });
}

/**
 * Privileged service-role client. Server-side only.
 * Never expose to browser or client bundles.
 */
export function createSupabaseAdminClient() {
  if (typeof window !== "undefined") {
    throw new Error("createSupabaseAdminClient() cannot run in the browser.");
  }
  const { serviceRoleKey } = getServerEnv();
  return createClient(SUPABASE_PLACEHOLDER_URL, serviceRoleKey, {
    global: { fetch: supabaseFetch },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
