"use client";

import { saveReminder } from "@/app/actions/reminders";
import { FormNotice, Options, SelectField, SubmitButton, TextArea, TextField, useFormAction, useFormId } from "@/components/ui/form";
import { REPEATS } from "@/lib/labels";
import type { Reminder } from "@/lib/types";

type Option = { id: string; label: string };
type Initial = Partial<Pick<Reminder, "title" | "category" | "borrower_id" | "loan_id" | "due_on">>;

export function ReminderForm({ id, reminder, initial = {}, borrowers, loans, today, returnTo }: {
  id: string; reminder?: Reminder; initial?: Initial; borrowers: Option[]; loans: Option[]; today: string; returnTo: string;
}) {
  const [state, action] = useFormAction(saveReminder);
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  const start = reminder ?? initial;
  const notify = state.values ? v.notify === "on" : (reminder?.notify ?? true);
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormNotice state={state} />
      <input type="hidden" name="mode" value={reminder ? "edit" : "new"} />
      <input type="hidden" name="id" value={useFormId(id)} />
      <input type="hidden" name="return_to" value={returnTo} />
      <TextField label="Title" name="title" maxLength={150} autoComplete="off" defaultValue={v.title ?? start.title} errors={e.title} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField label="Date" name="due_on" type="date" defaultValue={v.due_on ?? start.due_on ?? today} errors={e.due_on} />
        <TextField label="Time (optional)" name="due_time" type="time" defaultValue={v.due_time ?? reminder?.due_time ?? ""} errors={e.due_time} />
        <SelectField label="Repeat" name="repeat" defaultValue={v.repeat ?? reminder?.repeat ?? "none"} errors={e.repeat}>
          <option value="none">Doesn&apos;t repeat</option>
          <Options labels={REPEATS} />
        </SelectField>
        <SelectField label="Priority" name="priority" defaultValue={v.priority ?? reminder?.priority ?? "medium"} errors={e.priority}>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </SelectField>
      </div>
      <SelectField label="Type" name="category" defaultValue={v.category ?? start.category ?? "personal"} errors={e.category}>
        <option value="personal">Personal</option>
        <option value="loan">Loan</option>
        <option value="savings">Savings</option>
        <option value="commitment">Financial commitment</option>
        <option value="date">Important date</option>
      </SelectField>
      {borrowers.length > 0 ? (
        <SelectField label="Person (optional)" name="borrower_id" defaultValue={v.borrower_id ?? start.borrower_id ?? ""} errors={e.borrower_id}>
          <option value="">No one</option>
          {borrowers.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
        </SelectField>
      ) : <input type="hidden" name="borrower_id" value="" />}
      {loans.length > 0 ? (
        <SelectField
          label="Loan (optional)" name="loan_id" defaultValue={v.loan_id ?? start.loan_id ?? ""} errors={e.loan_id}
          hint="The person is filled in from the loan. Completing a reminder doesn't record a repayment."
        >
          <option value="">No loan</option>
          {loans.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
        </SelectField>
      ) : <input type="hidden" name="loan_id" value="" />}
      <TextArea label="Description (optional)" name="description" maxLength={2000} defaultValue={v.description ?? reminder?.description} errors={e.description} />
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input key={String(notify)} type="checkbox" name="notify" defaultChecked={notify} className="size-5 accent-primary" />
        Notify me in Financer when it&apos;s due
      </label>
      <SubmitButton className="w-full">{reminder ? "Save changes" : "Create reminder"}</SubmitButton>
    </form>
  );
}
