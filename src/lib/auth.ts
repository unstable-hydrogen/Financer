import "server-only";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { DateFormat } from "@/lib/dates";

export type Profile = {
  id: string;
  display_name: string;
  currency: string;
  date_format: DateFormat;
  timezone: string;
  theme: "system" | "light" | "dark";
  expenses_enabled: boolean;
  notify_reminders: boolean;
  notify_overdue_loans: boolean;
};

/** The verified user. Call this in every private page and Server Action. */
export const requireUser = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  // The service can't be reached, which says nothing about whether the user is signed in.
  if (isAuthRetryableFetchError(error)) throw new Error("Could not check the session", { cause: error });
  const id = data?.claims.sub;
  if (!id) redirect("/login");
  return { id, email: String(data.claims.email ?? "") };
});

export const requireProfile = cache(async (): Promise<Profile> => {
  const user = await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, display_name, currency, date_format, timezone, theme, expenses_enabled, notify_reminders, notify_overdue_loans")
    .eq("id", user.id)
    .maybeSingle();
  if (error) throw new Error("Could not load your profile", { cause: error });
  // The account was deleted but this browser still holds a token.
  if (!data) redirect("/auth/expired");
  return data as Profile;
});
