"use client";

import { saveOwing, settleOwing } from "@/app/actions/owing";
import { FormNotice, MoneyField, SubmitButton, TextArea, TextField, useFormAction, useFormId } from "@/components/ui/form";
import type { Loan } from "@/lib/types";

export function OwingForm({ id, owing, people = [], today }: { id: string; owing?: Loan; people?: string[]; today: string }) {
  const [state, action] = useFormAction(saveOwing);
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  const formId = useFormId(id);
  const locked = owing?.has_repayments ?? false;
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormNotice state={state} />
      <input type="hidden" name="mode" value={owing ? "edit" : "new"} />
      <input type="hidden" name="id" value={owing?.id ?? formId} />
      {!owing && (
        <>
          <TextField label="Who owes you?" name="person" maxLength={120} autoComplete="off" list="people" defaultValue={v.person} errors={e.person} />
          <datalist id="people">{people.map((name) => <option key={name} value={name} />)}</datalist>
        </>
      )}
      {locked ? (
        <>
          <p className="rounded-lg bg-subtle px-3 py-2 text-sm text-muted">The amount and date are locked because something has been paid back.</p>
          <input type="hidden" name="amount" value={owing!.principal} />
          <input type="hidden" name="on" value={owing!.disbursed_on} />
        </>
      ) : (
        <>
          <MoneyField label="How much?" name="amount" defaultValue={v.amount ?? owing?.principal} errors={e.amount} />
          <TextField label="Since" name="on" type="date" max={today} defaultValue={v.on ?? owing?.disbursed_on ?? today} errors={e.on} />
        </>
      )}
      <TextField label="They'll pay by (optional)" name="due" type="date" defaultValue={v.due ?? owing?.due_on ?? ""} errors={e.due} hint="With a date, it's also counted in your calendar and in When can I lend?" />
      <TextArea label="What was it for? (optional)" name="notes" maxLength={2000} defaultValue={v.notes ?? owing?.notes} errors={e.notes} />
      <SubmitButton className="w-full">{owing ? "Save changes" : "Add"}</SubmitButton>
    </form>
  );
}

/** One step, because without interest there is nothing to divide. */
export function PaidBackForm({ id, requestId, today, start }: { id: string; requestId: string; today: string; start: string }) {
  const [state, action] = useFormAction(settleOwing);
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  return (
    // A new form for every payment, with an id of its own.
    <form key={requestId} action={action} className="space-y-4" noValidate>
      <input type="hidden" name="loan_id" value={id} />
      <input type="hidden" name="request_id" value={requestId} />
      <input type="hidden" name="kind" value="payment" />
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <MoneyField label="They paid me" name="amount" defaultValue={v.amount} errors={e.amount} />
        <TextField label="On" name="on" type="date" min={start} max={today} defaultValue={v.on ?? today} errors={e.on} />
      </div>
      <FormNotice state={state} />
      <SubmitButton>Save payment</SubmitButton>
    </form>
  );
}
