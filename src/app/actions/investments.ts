"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { removeRow, saveRow } from "@/lib/db";
import { date, formValues, id, money, moneyOrZero, optionalMoneyOrZero, requiredText, text } from "@/lib/fields";
import { getFormat } from "@/lib/format";
import { INVESTMENT_CATEGORIES, keysOf } from "@/lib/labels";
import { fieldErrors, type FormState } from "@/lib/validation";

const fields = z.object({
  id,
  name: requiredText(120, "Enter a name"),
  category: z.enum(keysOf(INVESTMENT_CATEGORIES)),
  invested_amount: money,
  current_value: optionalMoneyOrZero,
  purchased_on: date,
  notes: text(2000),
});

export async function saveInvestment(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const values = formValues(form);
  const input = fields.safeParse(values);
  if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
  const { id: investmentId, ...v } = input.data;
  if (v.purchased_on > (await getFormat()).today) {
    return { fieldErrors: { purchased_on: ["The date can't be in the future"] }, values };
  }

  const row = { ...v, current_value: v.current_value ?? v.invested_amount };
  const failure = await saveRow("investments", investmentId, row, values.mode === "edit");
  if (failure) return { ...failure, values };
  revalidatePath("/", "layout");
  redirect(`/investments/${investmentId}`);
}

export async function updateValue(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const values = formValues(form);
  const input = z.object({ id, current_value: moneyOrZero }).safeParse(values);
  if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
  const failure = await saveRow("investments", input.data.id, { current_value: input.data.current_value }, true);
  if (failure) return { ...failure, values };
  revalidatePath("/", "layout");
  return { message: "Value updated." };
}

export async function deleteInvestment(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const input = z.object({ id }).safeParse(formValues(form));
  if (!input.success) return { error: "That investment doesn't exist." };
  const failure = await removeRow("investments", input.data.id);
  if (failure) return failure;
  revalidatePath("/", "layout");
  redirect("/investments");
}
