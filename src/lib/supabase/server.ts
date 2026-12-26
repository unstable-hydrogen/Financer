import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient as createPlainClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { siteUrl, supabaseEnv } from "@/lib/env";

const NOT_CONFIGURED = "Supabase is not configured. Copy .env.example to .env.local and fill it in.";

export const authCookieOptions = () => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: siteUrl().startsWith("https://"),
  path: "/",
});

/** Acts as the signed-in user, so Row Level Security applies. */
export async function createClient() {
  const store = await cookies(); // First, because it tells Next.js not to prepare the page in advance.
  const env = supabaseEnv();
  if (!env) throw new Error(NOT_CONFIGURED);
  return createServerClient(env.url, env.key, {
    cookieOptions: authCookieOptions(),
    cookies: {
      getAll: () => store.getAll(),
      setAll(list) {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Server Components cannot set cookies; src/proxy.ts refreshes the session instead.
        }
      },
    },
  });
}

/** Checks a password without touching the current session. Returns what is wrong, or null. */
export async function verifyPassword(email: string, password: string): Promise<string | null> {
  const env = supabaseEnv();
  if (!env) throw new Error(NOT_CONFIGURED);
  const client = createPlainClient(env.url, env.key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error?.code === "invalid_credentials") return "That password isn't correct";
  if (error) return error.status === 429 ? "Too many attempts. Wait a few minutes and try again" : "The password couldn't be checked. Please try again";
  await client.auth.signOut({ scope: "local" });
  return null;
}
