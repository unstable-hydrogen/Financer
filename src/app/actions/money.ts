"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { mutate, removeRow, saveRow } from "@/lib/db";
import { date, formValues, id, money, optionalDate, optionalMoney, requiredText, text } from "@/lib/fields";
import { getFormat } from "@/lib/format";
import { INCOME_SOURCES, keysOf, REPEATS } from "@/lib/labels";
import { createClient } from "@/lib/supabase/server";
import { fieldErrors, type FormState } from "@/lib/validation";

const HOME = "/income-expenses";
const monthOf = (day: string) => `${HOME}?month=${day.slice(0, 7)}`;
const FUTURE = ["The date can't be in the future"];
const MISSING_CATEGORY = { "23503": { fieldErrors: { category_id: ["That category no longer exists"] } } };

/** Refreshes every page that shows totals, then leaves the form. */
function done(to: string): never {
  revalidatePath("/", "layout");
  redirect(to);
}

const expenseFields = z.object({ id, amount: money, category_id: id, spent_on: date, note: text(500) });

export async function saveExpense(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const values = formValues(form);
  const input = expenseFields.safeParse(values);
  if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
  const { id: expenseId, ...row } = input.data;
  if (row.spent_on > (await getFormat()).today) return { fieldErrors: { spent_on: FUTURE }, values };
  const failure = await saveRow("expenses", expenseId, row, values.mode === "edit", MISSING_CATEGORY);
  if (failure) return { ...failure, values };
  done(monthOf(row.spent_on));
}

const incomeFields = z.object({ id, amount: money, source: z.enum(keysOf(INCOME_SOURCES)), received_on: date, note: text(500) });

export async function saveIncome(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const values = formValues(form);
  const input = incomeFields.safeParse(values);
  if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
  const v = input.data;
  const details = { p_amount: v.amount, p_source: v.source, p_on: v.received_on, p_note: v.note };
  const failure = values.mode === "edit"
    ? await mutate("update_income", { p_id: v.id, ...details })
    : await mutate("record_income", { p_request_id: v.id, ...details });
  if (failure) return { ...failure, values };
  done(monthOf(v.received_on));
}

export async function deleteEntry(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const input = z.object({ id, kind: z.enum(["income", "expense"]), on: date }).safeParse(formValues(form));
  if (!input.success) return { error: "That entry doesn't exist." };
  const v = input.data;
  const failure = v.kind === "income" ? await mutate("delete_income", { p_id: v.id }) : await removeRow("expenses", v.id);
  if (failure) return failure;
  done(monthOf(v.on));
}

const recurringFields = z
  .object({
    id, kind: z.enum(["income", "expense"]), amount: money, description: text(500),
    income_source: z.enum(keysOf(INCOME_SOURCES)).optional(), category_id: id.optional(),
    frequency: z.enum(keysOf(REPEATS)), starts_on: date, ends_on: optionalDate,
  })
  .refine((v) => v.kind === "expense" || v.income_source, { path: ["income_source"], message: "Choose a source" })
  .refine((v) => v.kind === "income" || v.category_id, { path: ["category_id"], message: "Choose a category" })
  .refine((v) => !v.ends_on || v.ends_on >= v.starts_on, { path: ["ends_on"], message: "The last date can't be before the first" });

export async function saveRecurring(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const values = formValues(form);
  const input = recurringFields.safeParse(values);
  if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
  const { id: ruleId, ...v } = input.data;
  const edit = values.mode === "edit";

  // Nothing is ever filled in for the past, so a new first date there would be misleading.
  if (v.starts_on < (await getFormat()).today) {
    const supabase = await createClient();
    const { data } = edit ? await supabase.from("recurring_rules").select("starts_on").eq("id", ruleId).maybeSingle() : { data: null };
    if (data?.starts_on !== v.starts_on) return { fieldErrors: { starts_on: ["Choose today or a later date"] }, values };
  }
  const row = {
    ...v,
    income_source: v.kind === "income" ? v.income_source : null,
    category_id: v.kind === "expense" ? v.category_id : null,
  };
  const failure = await saveRow("recurring_rules", ruleId, row, edit, MISSING_CATEGORY);
  if (failure) return { ...failure, values };
  done(`${HOME}/recurring`);
}

/** Pauses or resumes a recurring entry. */
export async function setRecurring(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const input = z.object({ id, active: z.enum(["true", "false"]) }).safeParse(formValues(form));
  if (!input.success) return { error: "That recurring entry doesn't exist." };
  const failure = await mutate("set_recurring", { p_id: input.data.id, p_active: input.data.active === "true" });
  if (failure) return failure;
  done(`${HOME}/recurring`);
}

export async function deleteRecurring(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const input = z.object({ id }).safeParse(formValues(form));
  if (!input.success) return { error: "That recurring entry doesn't exist." };
  const failure = await removeRow("recurring_rules", input.data.id);
  if (failure) return failure;
  done(`${HOME}/recurring`);
}

/** Fields are named budget-all and budget-<category id>. An empty one means no budget. */
export async function saveBudgets(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const values = formValues(form);
  const errors: Record<string, string[]> = {};
  const items: { category_id: string | null; amount: string }[] = [];
  for (const [field, value] of Object.entries(values)) {
    const key = field.match(/^budget-(all|[0-9a-f-]{36})$/)?.[1];
    if (!key) continue;
    const amount = optionalMoney.safeParse(value);
    if (amount.success) items.push({ category_id: key === "all" ? null : key, amount: amount.data ?? "0" });
    else errors[field] = [amount.error.issues[0].message];
  }
  if (Object.keys(errors).length > 0) return { fieldErrors: errors, values };
  const failure = await mutate("save_budgets", { p_items: items });
  if (failure) return { ...failure, values };
  done(HOME);
}

const categoryActs = z.object({ id, do: z.enum(["add", "rename", "archive", "restore", "delete"]) });
const CATEGORY_DONE = { add: "Category added.", rename: "Renamed.", archive: "Archived.", restore: "Restored.", delete: "Deleted." };

/** Adds, renames, archives, restores or deletes one expense category. */
export async function changeCategory(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const values = formValues(form);
  const input = categoryActs.safeParse(values);
  if (!input.success) return { error: "That category doesn't exist." };
  const { id: categoryId, do: act } = input.data;

  let failure: FormState | null;
  if (act === "add" || act === "rename") {
    const name = requiredText(60, "Enter a name").safeParse(values.name);
    if (!name.success) return { fieldErrors: { name: [name.error.issues[0].message] }, values };
    const taken = { fieldErrors: { name: ["You already have a category with that name"] } };
    failure = await saveRow("expense_categories", categoryId, { name: name.data }, act === "rename", { "23505": taken });
  } else if (act === "delete") {
    failure = await removeRow("expense_categories", categoryId, "This category has been used, so it can't be deleted. Archive it instead.");
  } else {
    failure = await saveRow("expense_categories", categoryId, { archived_at: act === "archive" ? new Date().toISOString() : null }, true);
  }
  if (failure) return { ...failure, values };
  revalidatePath("/", "layout");
  return { message: CATEGORY_DONE[act] };
}
