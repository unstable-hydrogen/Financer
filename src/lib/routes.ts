/** Pages that need no session. Everything else is private by default. */
const PUBLIC = new Set(["/", "/login", "/signup", "/forgot-password", "/auth/confirm", "/auth/expired", "/api/push"]);
/** Pages that make no sense once signed in. */
const GUEST_ONLY = new Set(["/", "/login", "/signup", "/forgot-password"]);

export const isPublicPath = (path: string) => PUBLIC.has(path);
export const isGuestOnlyPath = (path: string) => GUEST_ONLY.has(path);

/** Accepts only paths on this site, to prevent open redirects. */
export function safeNext(value: unknown, fallback = "/dashboard") {
  if (typeof value !== "string" || !value.startsWith("/")) return fallback;
  try {
    const url = new URL(value, "http://internal.invalid");
    if (url.origin !== "http://internal.invalid" || url.pathname.startsWith("//")) return fallback;
    return url.pathname + url.search;
  } catch {
    return fallback;
  }
}
