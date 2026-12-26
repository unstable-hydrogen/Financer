"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { mutate, mutateFor, read } from "@/lib/db";
import { date, formValues, id, money, optionalDate, requiredText, text } from "@/lib/fields";
import { getFormat } from "@/lib/format";
import type { Loan } from "@/lib/types";
import { fieldErrors, type FormState } from "@/lib/validation";

const fields = z.object({ amount: money, on: date, due: optionalDate, notes: text(2000) });

/** Someone who owes the user money, without interest. */
export async function saveOwing(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const values = formValues(form);
  const input = fields.safeParse(values);
  const edit = values.mode === "edit";
  const who = z.object(edit ? { id } : { id, person: requiredText(120, "Enter a name") }).safeParse(values);
  if (!input.success || !who.success) {
    return { fieldErrors: { ...(input.success ? {} : fieldErrors(input.error)), ...(who.success ? {} : fieldErrors(who.error)) }, values };
  }
  const v = input.data;
  let target = values.id;
  if (edit) {
    const failure = await mutate("update_loan", { p_id: target, p_principal: v.amount, p_on: v.on, p_model: "none", p_due: v.due, p_notes: v.notes });
    if (failure) return { ...failure, values };
  } else {
    const { data, failure } = await mutateFor<string>("create_owing", {
      p_request_id: values.id, p_person: values.person, p_amount: v.amount, p_on: v.on, p_due: v.due, p_notes: v.notes,
    });
    if (failure) return { ...failure, values };
    target = data;
  }
  revalidatePath("/", "layout");
  redirect(`/owing/${target}`);
}

const payment = z.object({ request_id: id, loan_id: id, amount: money, on: date, kind: z.enum(["payment", "waiver"]) });

/** Money that was paid back, all or part of it, or let go of. */
export async function settleOwing(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const values = formValues(form);
  const input = payment.safeParse(values);
  if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
  const { request_id, loan_id, amount, on, kind } = input.data;
  const failure = await mutate("record_repayment", { p_request_id: request_id, p_loan_id: loan_id, p_amount: amount, p_on: on, p_kind: kind, p_note: "" });
  if (failure) return { ...failure, values };
  const [[left], { money: show }] = await Promise.all([read<Loan>("loans_overview", { p_loan_id: loan_id }), getFormat()]);
  revalidatePath("/", "layout");
  return { message: left?.status === "closed" ? "All settled." : `Saved. ${show(left.outstanding)} is left.` };
}
