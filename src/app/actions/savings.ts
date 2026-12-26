"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { mutate } from "@/lib/db";
import { date, formValues, id, money, optionalId, optionalMoney, requiredText, text } from "@/lib/fields";
import { INCOME_SOURCES, keysOf } from "@/lib/labels";
import { safeNext } from "@/lib/routes";
import { fieldErrors, type FormState } from "@/lib/validation";

const entry = z.object({ request_id: id, amount: money, on: date, goal_id: optionalId, note: text(500) });

const schemas = {
  add: entry,
  withdraw: entry,
  allocate: entry.extend({ income: money, source: z.enum(keysOf(INCOME_SOURCES)) }),
  fromIncome: entry.extend({ income_id: id }),
  transfer: z.object({ request_id: id, amount: money, on: date, from: optionalId, to: optionalId, note: text(500) }),
};

/** Shared ending: refresh every page that shows balances, then leave the form. */
function done(form: FormData, fallback: string): never {
  revalidatePath("/", "layout");
  redirect(safeNext(form.get("return_to"), fallback));
}

export async function saveSavings(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const values = formValues(form);
  const kind = z.enum(["add", "withdraw", "allocate", "transfer"]).safeParse(values.kind);
  if (!kind.success) return { error: "Unknown entry type." };

  let failure: FormState | null;
  if (kind.data === "transfer") {
    const input = schemas.transfer.safeParse(values);
    if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
    const v = input.data;
    failure = await mutate("transfer_savings", {
      p_request_id: v.request_id, p_amount: v.amount, p_on: v.on, p_from: v.from, p_to: v.to, p_note: v.note,
    });
  } else if (kind.data === "allocate" && values.income_id) {
    const input = schemas.fromIncome.safeParse(values);
    if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
    const v = input.data;
    failure = await mutate("save_from_income", {
      p_request_id: v.request_id, p_income_id: v.income_id, p_amount: v.amount, p_on: v.on, p_goal_id: v.goal_id, p_note: v.note,
    });
  } else if (kind.data === "allocate") {
    const input = schemas.allocate.safeParse(values);
    if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
    const v = input.data;
    failure = await mutate("allocate_income", {
      p_request_id: v.request_id, p_income: v.income, p_source: v.source, p_savings: v.amount,
      p_on: v.on, p_goal_id: v.goal_id, p_note: v.note,
    });
  } else {
    const input = schemas[kind.data].safeParse(values);
    if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
    const v = input.data;
    failure = await mutate(kind.data === "add" ? "add_savings" : "withdraw_savings", {
      p_request_id: v.request_id, p_amount: v.amount, p_on: v.on, p_goal_id: v.goal_id, p_note: v.note,
    });
  }
  if (failure) return { ...failure, values };
  done(form, "/savings");
}

const entryKind = z.enum(["contribution", "withdrawal", "transfer"]);

export async function updateEntry(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const values = formValues(form);
  const input = z
    .object({
      kind: entryKind, id, amount: money, on: date, note: text(500),
      goal_id: optionalId.optional(), income: optionalMoney.optional(),
    })
    .safeParse(values);
  if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
  const v = input.data;
  const failure = await mutate("update_savings_entry", {
    p_kind: v.kind, p_id: v.id, p_amount: v.amount, p_on: v.on, p_goal_id: v.goal_id ?? null,
    p_note: v.note, p_income: v.income ?? null,
  });
  if (failure) return { ...failure, values };
  done(form, "/savings");
}

export async function deleteEntry(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const input = z.object({ kind: entryKind, id }).safeParse(formValues(form));
  if (!input.success) return { error: "That entry doesn't exist." };
  const failure = await mutate("delete_savings_entry", { p_kind: input.data.kind, p_id: input.data.id });
  if (failure) return failure;
  done(form, "/savings");
}

const goalFields = z.object({
  id,
  name: requiredText(100, "Give the goal a name"),
  description: text(1000),
  target: money,
  starts_on: date,
  target_date: date,
  priority: z.enum(["low", "medium", "high"]),
  icon: text(40),
});

export async function saveGoal(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const values = formValues(form);
  const input = goalFields.extend({ starting: optionalMoney.optional() }).safeParse(values);
  if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
  const v = input.data;
  const shared = {
    p_id: v.id, p_name: v.name, p_description: v.description, p_target: v.target,
    p_starts_on: v.starts_on, p_target_date: v.target_date, p_priority: v.priority, p_icon: v.icon,
  };
  const failure = values.mode === "edit"
    ? await mutate("update_goal", shared)
    : await mutate("create_goal", { ...shared, p_starting: v.starting ?? null });
  if (failure) return { ...failure, values };
  revalidatePath("/", "layout");
  redirect(`/goals/${v.id}`);
}

export async function setGoalStatus(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const input = z
    .object({ id, status: z.enum(["active", "paused", "completed", "cancelled"]) })
    .safeParse(formValues(form));
  if (!input.success) return { error: "That goal doesn't exist." };
  const failure = await mutate("set_goal_status", { p_id: input.data.id, p_status: input.data.status });
  if (failure) return failure;
  revalidatePath("/", "layout");
  redirect(`/goals/${input.data.id}`);
}
