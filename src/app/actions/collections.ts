"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { read, removeRow, saveRow } from "@/lib/db";
import { date, formValues, id, money, text } from "@/lib/fields";
import { getFormat } from "@/lib/format";
import { safeNext } from "@/lib/routes";
import type { Loan } from "@/lib/types";
import { fieldErrors, type FormState } from "@/lib/validation";

const fields = z.object({ id, loan_id: id, on: date, amount: money, note: text(500) });

/** Schedules an expected payment. It never changes the loan itself. */
export async function saveCollection(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const values = formValues(form);
  const input = fields.safeParse(values);
  if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
  const v = input.data;

  const [[loan], format] = await Promise.all([read<Loan>("loans_overview", { p_loan_id: v.loan_id }), getFormat()]);
  if (!loan) return { error: "That loan doesn't exist.", values };
  if (loan.status === "closed") return { error: "This loan is fully repaid, so there's nothing left to collect.", values };
  if (v.on < loan.disbursed_on) return { fieldErrors: { on: ["The date can't be before the loan was given"] }, values };
  if (loan.due_on && v.on > loan.due_on) {
    const message = `Everything on this loan is due by ${format.date(loan.due_on)}. Choose an earlier date, or change the loan's due date first`;
    return { fieldErrors: { on: [message] }, values };
  }

  const edit = values.mode === "edit";
  const row = { expected_on: v.on, expected_amount: v.amount, note: v.note };
  const failure = await saveRow("collections", v.id, edit ? row : { ...row, loan_id: v.loan_id, counts_from: format.today }, edit);
  if (failure) return { ...failure, values };
  revalidatePath("/", "layout");
  redirect(safeNext(values.return_to, "/collections"));
}

export async function deleteCollection(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const values = formValues(form);
  const input = z.object({ id }).safeParse(values);
  if (!input.success) return { error: "That collection doesn't exist." };
  const failure = await removeRow("collections", input.data.id);
  if (failure) return failure;
  revalidatePath("/", "layout");
  redirect(safeNext(values.return_to, "/collections"));
}
