import "server-only";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/** What the user has decided to keep back, and the most to have out with one person. */
export async function getLimits(): Promise<{ reserve: string; person: string | null }> {
  const user = await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").select("reserve_amount::text, person_limit::text").eq("id", user.id).maybeSingle();
  if (error) throw new Error("Could not load the limits", { cause: error });
  const row = data as { reserve_amount: string; person_limit: string | null } | null;
  return { reserve: row?.reserve_amount ?? "0.00", person: row?.person_limit ?? null };
}
