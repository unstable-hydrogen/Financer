import { createServerClient } from "@supabase/ssr";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseEnv } from "@/lib/env";
import { isGuestOnlyPath, isPublicPath } from "@/lib/routes";
import { authCookieOptions } from "@/lib/supabase/server";

function contentSecurityPolicy(nonce: string) {
  const dev = process.env.NODE_ENV === "development";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self'${dev ? " ws:" : ""}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/**
 * Refreshes the session, sends signed-out visitors to the login page and sets the CSP.
 * This is a convenience layer: pages and actions check the session again themselves,
 * and the database enforces ownership.
 */
export async function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = contentSecurityPolicy(nonce);
  const { pathname, search } = request.nextUrl;

  let refreshed: Parameters<typeof NextResponse.prototype.cookies.set>[] = [];
  let cacheHeaders: Record<string, string> = {};
  let signedIn = false;
  let unknown = false;

  const env = supabaseEnv();
  if (env) {
    const supabase = createServerClient(env.url, env.key, {
      cookieOptions: authCookieOptions(),
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(list, headers) {
          for (const { name, value } of list) request.cookies.set(name, value);
          refreshed = [...refreshed, ...list.map((c) => [c.name, c.value, c.options] as [string, string, object])];
          cacheHeaders = { ...cacheHeaders, ...headers };
        },
      },
    });
    const { data, error } = await supabase.auth.getClaims();
    signedIn = Boolean(data?.claims.sub);
    // If the service can't be reached, the page explains that. Asking for a login wouldn't help.
    unknown = isAuthRetryableFetchError(error);
  }

  const finish = (response: NextResponse) => {
    for (const cookie of refreshed) response.cookies.set(...cookie);
    for (const [key, value] of Object.entries(cacheHeaders)) response.headers.set(key, value);
    response.headers.set("Content-Security-Policy", csp);
    return response;
  };

  if (!signedIn && !unknown && !isPublicPath(pathname)) {
    const url = new URL("/login", request.url);
    if (request.method === "GET") url.searchParams.set("next", pathname + search);
    return finish(NextResponse.redirect(url, 303));
  }
  if (signedIn && isGuestOnlyPath(pathname) && request.method === "GET") {
    return finish(NextResponse.redirect(new URL("/dashboard", request.url)));
  }

  // Copied after the refresh above, so the page sees the new session cookies.
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  return finish(NextResponse.next({ request: { headers } }));
}

export const config = {
  matcher: [{
    source: "/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|icons/|manifest.webmanifest|sw.js|offline.html).*)",
    // Link preloads need no CSP, and pages check the session themselves.
    missing: [{ type: "header", key: "next-router-prefetch" }],
  }],
};
