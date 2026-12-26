import "server-only";

export function supabaseEnv() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  return url && key ? { url, key } : null;
}

/** Push messages stay off, and out of sight, unless all of these are set. */
export function pushEnv() {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, CRON_SECRET: cronSecret } = process.env;
  if (!publicKey || !privateKey || !cronSecret) return null;
  // Tells push services whose messages these are. They insist on https.
  return { publicKey, privateKey, cronSecret, subject: siteUrl().replace(/^http:/, "https:") };
}

/** Fixed by configuration, never taken from request headers, so email links can't be spoofed. */
export function siteUrl() {
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const url = process.env.SITE_URL || (vercel ? `https://${vercel}` : "http://localhost:3000");
  return url.replace(/\/+$/, "");
}
