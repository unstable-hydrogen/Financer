"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { mutateFor, read, removeRow, saveRow } from "@/lib/db";
import { date, formValues, id, optionalId, optionalTime, requiredText, text } from "@/lib/fields";
import { getFormat } from "@/lib/format";
import { safeNext } from "@/lib/routes";
import { createClient } from "@/lib/supabase/server";
import type { Loan } from "@/lib/types";
import { fieldErrors, type FormState } from "@/lib/validation";

const fields = z.object({
  id,
  title: requiredText(150, "Enter a title"),
  description: text(2000),
  category: z.enum(["loan", "savings", "commitment", "date", "personal"]),
  borrower_id: optionalId,
  loan_id: optionalId,
  due_on: date,
  due_time: optionalTime,
  repeat: z.enum(["none", "daily", "weekly", "monthly", "yearly"]),
  priority: z.enum(["low", "medium", "high"]),
  notify: z.literal("on").optional().transform((v) => v === "on"),
});

export async function saveReminder(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const values = formValues(form);
  const input = fields.safeParse(values);
  if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
  const { id: reminderId, ...row } = input.data;

  if (row.loan_id) {
    const [loan] = await read<Loan>("loans_overview", { p_loan_id: row.loan_id });
    if (!loan) return { fieldErrors: { loan_id: ["That loan doesn't exist"] }, values };
    row.borrower_id = loan.borrower_id;
  }

  const edit = values.mode === "edit";
  let schedule: Record<string, unknown> = { anchor_on: row.due_on };
  if (edit) {
    const supabase = await createClient();
    const { data: old } = await supabase.from("reminders").select("due_on,due_time,repeat").eq("id", reminderId).maybeSingle();
    if (!old) return { error: "That reminder doesn't exist.", values };
    // A new date restarts the repeat cycle and ends any snooze. Other edits leave both alone.
    const moved = old.due_on !== row.due_on || (old.due_time?.slice(0, 5) ?? null) !== row.due_time || old.repeat !== row.repeat;
    schedule = moved ? { ...schedule, snoozed_until: null } : {};
  }
  const failure = await saveRow("reminders", reminderId, { ...row, ...schedule }, edit);
  if (failure) return { ...failure, values };
  revalidatePath("/", "layout");
  redirect(safeNext(values.return_to, "/reminders"));
}

const acts = z.object({ id, due_on: date, do: z.enum(["complete", "dismiss", "hour", "tomorrow", "week", "reopen"]) });

/** Completes, dismisses, snoozes or reopens a reminder. Linked loans are never changed. */
export async function actOnReminder(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const input = acts.safeParse(formValues(form));
  if (!input.success) return { error: "That reminder doesn't exist." };
  const { id: reminderId, due_on, do: act } = input.data;
  const format = await getFormat();

  let message: string;
  if (act === "reopen") {
    const failure = await saveRow("reminders", reminderId, { status: "pending" }, true);
    if (failure) return failure;
    message = "Moved back to your reminders.";
  } else if (act === "complete" || act === "dismiss") {
    const status = act === "complete" ? "completed" : "dismissed";
    const { data, failure } = await mutateFor<string | null>("resolve_reminder", { p_id: reminderId, p_status: status, p_due_on: due_on });
    if (failure) return failure;
    message = `Reminder ${status}.${data ? ` It's next due on ${format.date(data)}.` : ""}`;
  } else {
    const { data, failure } = await mutateFor<string>("snooze_reminder", { p_id: reminderId, p_for: act });
    if (failure) return failure;
    message = `Snoozed until ${format.moment(data)}.`;
  }
  revalidatePath("/", "layout");
  return { message };
}

export async function deleteReminder(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const input = z.object({ id }).safeParse(formValues(form));
  if (!input.success) return { error: "That reminder doesn't exist." };
  const failure = await removeRow("reminders", input.data.id);
  if (failure) return failure;
  revalidatePath("/", "layout");
  redirect("/reminders");
}

/** Marks a notification as read and goes to what it is about. */
export async function openNotification(form: FormData): Promise<void> {
  await requireUser();
  const input = z.object({ id }).safeParse(formValues(form));
  if (!input.success) redirect("/notifications");
  const supabase = await createClient();
  const { data } = await supabase.from("notifications").select("link").eq("id", input.data.id).maybeSingle();
  await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", input.data.id);
  revalidatePath("/", "layout");
  redirect(safeNext(data?.link, "/notifications"));
}

export async function readAllNotifications(): Promise<void> {
  await requireUser();
  const supabase = await createClient();
  await supabase.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
  revalidatePath("/", "layout");
}
