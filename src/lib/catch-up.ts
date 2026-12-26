import "server-only";
import { cache } from "react";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/**
 * Adds recurring entries that have fallen due, refreshes notifications and returns how many are
 * unread. Runs once per request, so pages that show income or notifications can wait for it
 * before reading. A failure returns zero, because it must not block the rest of the app.
 */
export const catchUp = cache(async (): Promise<number> => {
  await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("catch_up");
  if (error) console.error("Could not catch up", error.code);
  return error ? 0 : (data as number);
});
