"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { read } from "@/lib/db";
import { formValues, optionalMoney, optionalMoneyOrZero } from "@/lib/fields";
import { createClient } from "@/lib/supabase/server";
import type { Issue } from "@/lib/types";
import { fieldErrors, type FormState } from "@/lib/validation";

const limits = z.object({ reserve: optionalMoneyOrZero, person: optionalMoney });

export async function saveLimits(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = formValues(form);
  const input = limits.safeParse(values);
  if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
  const supabase = await createClient();
  const { error } = await supabase.from("profiles").update({ reserve_amount: input.data.reserve ?? "0", person_limit: input.data.person }).eq("id", user.id);
  if (error) return { error: "That couldn't be saved. Please try again.", values };
  revalidatePath("/", "layout");
  return { message: "Saved." };
}

/** Stops mentioning a finding. The records themselves stay exactly as they are. */
export async function acceptIssue(form: FormData): Promise<void> {
  const user = await requireUser();
  const key = z.string().min(1).max(5000).safeParse(form.get("key"));
  // Only something that is really being reported can be accepted.
  if (!key.success || !(await read<Issue>("find_issues")).some((i) => i.key === key.data)) return;
  const supabase = await createClient();
  await supabase.from("accepted_checks").upsert({ user_id: user.id, key: key.data.slice(0, 300) }, { onConflict: "user_id,key", ignoreDuplicates: true });
  revalidatePath("/", "layout");
}
