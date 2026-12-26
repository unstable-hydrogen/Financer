"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { describeError, mutate, read, removeRow, saveRow } from "@/lib/db";
import { detectType, MAX_DOCUMENT_BYTES } from "@/lib/documents";
import { date, formValues, id, money, optionalDate, optionalMoney, requiredText, text } from "@/lib/fields";
import { getFormat } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import type { LedgerLine, Loan, LoanPreview, RepaymentPreview } from "@/lib/types";
import { fieldErrors, type FormState } from "@/lib/validation";

const borrowerFields = z.object({
  id,
  name: requiredText(120, "Enter a name"),
  notes: text(2000),
});

export async function saveBorrower(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const values = formValues(form);
  const input = borrowerFields.safeParse(values);
  if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
  const { id: borrowerId, ...fields } = input.data;

  const failure = await saveRow("borrowers", borrowerId, fields, values.mode === "edit");
  if (failure) return { ...failure, values };
  revalidatePath("/", "layout");
  redirect(values.then === "loan" ? `/lending/loans/new?borrower=${borrowerId}` : `/lending/borrowers/${borrowerId}`);
}

export async function deleteBorrower(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const input = z.object({ id }).safeParse(formValues(form));
  if (!input.success) return { error: "That borrower doesn't exist." };
  const failure = await removeRow("borrowers", input.data.id, "This person has loans on record, so they can't be deleted.");
  if (failure) return failure;
  revalidatePath("/", "layout");
  redirect("/lending");
}

/** Zero, in whichever box is filled in, means that there is no interest. */
const isZero = (typed?: string) => typed !== undefined && /^\s*0+(\.0*)?\s*$/.test(typed);
function withoutZero(values: Record<string, string>): Record<string, string> {
  const { charge, rate, ...rest } = values;
  const free = values.model?.endsWith("_fixed") ? isZero(charge) : values.model?.endsWith("_percent") && isZero(rate);
  return free ? { ...rest, model: "none" } : values;
}

const loanFields = z.object({
  principal: money,
  on: date,
  model: z.enum(["none", "daily_fixed", "daily_percent", "weekly_fixed", "weekly_percent", "monthly_fixed", "monthly_percent"]),
  charge: optionalMoney.optional(),
  rate: z.string().trim().regex(/^\d{1,3}(\.\d{1,4})?$/, "Enter a percentage, such as 40").optional(),
  due: optionalDate,
  notes: text(2000),
});

/** What the terms typed so far would add. Null while something is missing or not valid. */
export async function previewLoan(values: Record<string, string>): Promise<LoanPreview[] | null> {
  await requireUser();
  const input = loanFields.pick({ principal: true, on: true, model: true, charge: true, rate: true }).safeParse(withoutZero(values));
  if (!input.success) return null;
  const v = input.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("preview_loan", {
    p_principal: v.principal, p_on: v.on, p_model: v.model, p_charge: v.charge ?? null, p_rate: v.rate ?? null,
  });
  return error ? null : (data as LoanPreview[]);
}

export async function saveLoan(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const values = formValues(form);
  const input = loanFields.safeParse(withoutZero(values));
  if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
  const v = input.data;
  const terms = {
    p_principal: v.principal, p_on: v.on, p_model: v.model, p_charge: v.charge ?? null,
    p_rate: v.rate ?? null, p_due: v.due, p_notes: v.notes,
  };

  if (values.mode === "edit") {
    const loan = id.safeParse(values.id);
    if (!loan.success) return { error: "That loan doesn't exist.", values };
    const failure = await mutate("update_loan", { p_id: loan.data, ...terms });
    if (failure) return { ...failure, values };
    revalidatePath("/", "layout");
    redirect(`/lending/loans/${loan.data}`);
  }

  const keys = z.object({ request_id: id, borrower_id: id }).safeParse(values);
  if (!keys.success) return { fieldErrors: fieldErrors(keys.error), values };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_loan", {
    p_request_id: keys.data.request_id, p_borrower_id: keys.data.borrower_id, ...terms,
  });
  if (error) return { ...describeError(error), values };
  revalidatePath("/", "layout");
  redirect(`/lending/loans/${data as string}`);
}

export async function deleteLoan(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const input = z.object({ id }).safeParse(formValues(form));
  if (!input.success) return { error: "That loan doesn't exist." };
  const [entry] = await read<Loan>("loans_overview", { p_loan_id: input.data.id });
  const failure = await mutate("delete_loan", { p_id: input.data.id });
  if (failure) return failure;
  revalidatePath("/", "layout");
  redirect(entry?.is_owing ? "/owing" : "/lending");
}

export type RepaymentState = FormState & { preview?: RepaymentPreview };

const repaymentKeys = z.object({
  request_id: id,
  loan_id: id,
  action: z.enum(["record", "add", "replace", "remove"]),
  repayment_id: id.optional(),
  reason: text(500).optional(),
});
const repaymentFields = z.object({ kind: z.enum(["payment", "waiver"]), amount: money, on: date, note: text(500) });

/** Used for both steps: "review" shows the allocation, "save" records it. */
export async function submitRepayment(_: RepaymentState, form: FormData): Promise<RepaymentState> {
  await requireUser();
  const values = formValues(form);
  const keys = repaymentKeys.safeParse(values);
  if (!keys.success) return { fieldErrors: fieldErrors(keys.error), values };
  const k = keys.data;

  let details = {};
  let note = {};
  if (k.action !== "remove") {
    const input = repaymentFields.safeParse(values);
    if (!input.success) return { fieldErrors: fieldErrors(input.error), values };
    details = { p_amount: input.data.amount, p_on: input.data.on, p_kind: input.data.kind };
    note = { p_note: input.data.note };
  }
  if (k.action !== "record" && !k.reason) {
    return { fieldErrors: { reason: ["Say why you're making this change"] }, values };
  }

  if (values.intent !== "save") {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("preview_repayment", {
      p_loan_id: k.loan_id, p_action: k.action, p_repayment_id: k.repayment_id ?? null, ...details,
    });
    if (error) return { ...describeError(error), values };
    const preview = data as RepaymentPreview;
    if (k.action === "record" || k.action === "add") {
      const [lines, { money: show, date: say }] = await Promise.all([read<LedgerLine>("loan_ledger", { p_loan_id: k.loan_id }), getFormat()]);
      const { p_amount, p_on } = details as { p_amount: string; p_on: string };
      if (lines.some((l) => l.repayment_id && l.amount === p_amount && l.event_date === p_on)) {
        preview.warning = `${show(p_amount)} on ${say(p_on)} is already recorded. Save this only if they paid it twice.`;
      }
    }
    return { preview, values };
  }

  const failure = k.action === "record"
    ? await mutate("record_repayment", { p_request_id: k.request_id, p_loan_id: k.loan_id, ...details, ...note })
    : await mutate("correct_repayment", {
        p_request_id: k.request_id, p_loan_id: k.loan_id, p_action: k.action, p_reason: k.reason,
        p_repayment_id: k.repayment_id ?? null, ...details, ...note,
      });
  if (failure) return { ...failure, values };
  revalidatePath("/", "layout");
  redirect(`/lending/loans/${k.loan_id}`);
}

const paidKeys = z.object({ request_id: id, loan_id: id, amount: money });

/** Records everything that is owed as received today, which closes the loan. */
export async function payInFull(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const input = paidKeys.safeParse(formValues(form));
  if (!input.success) return { error: "That loan doesn't exist." };
  const { request_id, loan_id, amount } = input.data;
  const [[loan], { money: show, today }] = await Promise.all([read<Loan>("loans_overview", { p_loan_id: loan_id }), getFormat()]);
  if (!loan) return { error: "That loan doesn't exist." };
  // Closed already, perhaps by this same request if its answer was lost.
  if (loan.status !== "closed") {
    // The page may have been open since before more interest was added.
    if (loan.outstanding !== amount) return { error: `The amount owed is now ${show(loan.outstanding)}. Reload the page, then try again.` };
    const failure = await mutate("record_repayment", { p_request_id: request_id, p_loan_id: loan_id, p_amount: amount, p_on: today, p_kind: "payment", p_note: "Paid in full" });
    if (failure) return failure;
    revalidatePath("/", "layout");
  }
  redirect(`/lending/loans/${loan_id}`);
}

export async function uploadDocument(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const loan = id.safeParse(form.get("loan_id"));
  const file = form.get("file");
  if (!loan.success) return { error: "That loan doesn't exist." };
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a file to upload." };
  if (file.size > MAX_DOCUMENT_BYTES) return { error: "Choose a file smaller than 4 MB." };

  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = detectType(bytes);
  if (!type) return { error: "Only PDF, JPEG, PNG and WebP files can be uploaded." };

  // Stored under a name made from its content, so sending the same file again can't add it
  // twice. The original name is kept only as a label.
  const path = `${user.id}/${loan.data}/${createHash("sha256").update(bytes).digest("hex")}.${type.extension}`;
  const supabase = await createClient();
  const bucket = supabase.storage.from("loan-documents");
  const uploaded = await bucket.upload(path, bytes, { contentType: type.mime, upsert: false });
  const alreadyThere = [uploaded.error?.statusCode, uploaded.error?.status].map(String).includes("409");
  if (uploaded.error && !alreadyThere) return { error: "The file couldn't be uploaded. Please try again." };

  const { error } = await supabase.rpc("add_loan_document", {
    p_loan_id: loan.data, p_path: path, p_name: file.name.slice(-200) || "document", p_mime: type.mime, p_size: file.size,
  });
  if (error) {
    // Clean up only a file this request added, and only if it was certainly refused.
    if (error.code && !alreadyThere) await bucket.remove([path]);
    return describeError(error);
  }
  revalidatePath(`/lending/loans/${loan.data}`);
  return { message: "Document added." };
}

export async function deleteDocument(_: FormState, form: FormData): Promise<FormState> {
  await requireUser();
  const input = z.object({ id }).safeParse(formValues(form));
  if (!input.success) return { error: "That document doesn't exist." };
  const supabase = await createClient();
  const { data } = await supabase.from("loan_documents").select("storage_path, loan_id").eq("id", input.data.id).maybeSingle();
  if (!data) return { error: "That document doesn't exist." };
  const removed = await supabase.storage.from("loan-documents").remove([data.storage_path]);
  if (removed.error) return { error: "The file couldn't be deleted. Please try again." };
  const failure = await mutate("remove_loan_document", { p_id: input.data.id });
  if (failure) return failure;
  revalidatePath("/", "layout");
  redirect(`/lending/loans/${data.loan_id}`);
}
