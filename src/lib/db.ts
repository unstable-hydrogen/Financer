import "server-only";
import type { PostgrestError } from "@supabase/supabase-js";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/lib/validation";

/** Turns a database error into something safe to show. */
export function describeError(error: PostgrestError): FormState {
  // P0001 marks messages our database functions wrote for the user.
  if (error.code === "P0001") return { error: error.message };
  if (error.code === "23503") return { error: "Something you chose no longer exists. Refresh the page and choose again." };
  console.error("Database error", error.code || error.message);
  // Without a code, no answer came back, so the change may have gone through. Every form can be
  // sent again safely.
  if (!error.code) return { error: "The server didn't answer. Please try again: nothing will be recorded twice." };
  return { error: "That couldn't be saved. Nothing was changed. Please try again." };
}

type Table = "borrowers" | "collections" | "expense_categories" | "expenses" | "investments" | "lend_requests" | "recurring_rules" | "reminders";
/** What to show for the database errors a form expects, by error code. */
type Expected = Partial<Record<string, FormState>>;

/**
 * Adds a row under the id its form was opened with, or changes that row. Row Level Security
 * limits both to the user's own rows. Returns an error to display, or null.
 */
export async function saveRow(
  table: Table, id: string, row: Record<string, unknown>, edit: boolean, expected: Expected = {},
): Promise<FormState | null> {
  const user = await requireUser();
  const supabase = await createClient();
  if (edit) {
    const { data, error } = await supabase.from(table).update(row).eq("id", id).select("id");
    if (error) return expected[error.code] ?? describeError(error);
    return data.length > 0 ? null : { error: "This has been deleted, so it can't be changed." };
  }
  const { error } = await supabase.from(table).insert({ id, user_id: user.id, ...row });
  if (!error) return null;
  // The id is taken, so this same form was saved before, perhaps without an answer getting back.
  // What was sent last wins, in case something was changed in between.
  if (error.code === "23505" && error.message.includes(`"${table}_pkey"`)) return saveRow(table, id, row, true, expected);
  return expected[error.code] ?? describeError(error);
}

/** Deletes one of the user's rows. Returns an error to display, or null. */
export async function removeRow(table: Table, id: string, inUse = "Other records still use this, so it can't be deleted."): Promise<FormState | null> {
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase.from(table).delete().eq("id", id);
  if (error?.code === "23503") return { error: inUse };
  return error && describeError(error);
}

/** Runs a change and returns an error to display, or null. */
export async function mutate(fn: string, args: Record<string, unknown>): Promise<FormState | null> {
  const supabase = await createClient();
  const { error } = await supabase.rpc(fn, args);
  return error ? describeError(error) : null;
}

/** Like mutate, for functions whose result is needed. */
export async function mutateFor<T>(
  fn: string, args: Record<string, unknown>,
): Promise<{ data: T; failure: null } | { data: null; failure: FormState }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  return error ? { data: null, failure: describeError(error) } : { data: data as T, failure: null };
}

/** Reads rows from a database function. Row Level Security limits them to the user's own. */
export async function read<T>(fn: string, args: Record<string, unknown> = {}): Promise<T[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(`Could not load ${fn}`, { cause: error });
  return data as T[];
}
