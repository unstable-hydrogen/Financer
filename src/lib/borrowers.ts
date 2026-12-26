import "server-only";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { id as idField } from "@/lib/fields";
import { createClient } from "@/lib/supabase/server";
import type { Borrower } from "@/lib/types";

/** Loads one of the user's borrowers, or shows the not-found page. */
export async function getBorrower(rawId: string): Promise<Borrower> {
  await requireUser();
  const id = idField.safeParse(rawId);
  if (!id.success) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase.from("borrowers").select("id,name,notes").eq("id", id.data).maybeSingle();
  if (error) throw new Error("Could not load borrower", { cause: error });
  if (!data) notFound();
  return data;
}
