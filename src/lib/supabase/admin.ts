import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * Bypasses Row Level Security. Used only to delete an account, with an id taken from the
 * verified session, and to send push messages, after checking the scheduler's secret.
 */
export function createAdminClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
