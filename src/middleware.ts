import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SUPABASE_PLACEHOLDER_URL, supabaseFetch } from "@/lib/supabase/origin";

/**
 * Refreshes the Supabase auth session cookie on each request.
 * Runs on the server (Cloudflare Worker), so it reads runtime env vars.
 */
export async function middleware(request: NextRequest) {
  const supabaseAnonKey =
    process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;

  if (!supabaseAnonKey) {
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(SUPABASE_PLACEHOLDER_URL, supabaseAnonKey, {
    global: { fetch: supabaseFetch },
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(
        cookiesToSet: { name: string; value: string; options: CookieOptions }[]
      ) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  try {
    await supabase.auth.getUser();
  } catch {
    // If Supabase is unreachable, let the page render its own error state
    // instead of failing every request at the edge.
  }
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|api/invites|api/origin|i/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
