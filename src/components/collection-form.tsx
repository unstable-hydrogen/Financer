"use client";

import { saveCollection } from "@/app/actions/collections";
import { FormNotice, MoneyField, SelectField, SubmitButton, TextField, useFormAction, useFormId } from "@/components/ui/form";

type Existing = { loan_id: string; expected_on: string; expected_amount: string; note: string };

export function CollectionForm({ id, loans, loanId = "", today, existing, returnTo }: {
  id: string; loans: { id: string; label: string }[]; loanId?: string; today: string; existing?: Existing; returnTo: string;
}) {
  const [state, action] = useFormAction(saveCollection);
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormNotice state={state} />
      <input type="hidden" name="mode" value={existing ? "edit" : "new"} />
      <input type="hidden" name="id" value={useFormId(id)} />
      <input type="hidden" name="return_to" value={returnTo} />
      {existing ? <input type="hidden" name="loan_id" value={existing.loan_id} /> : (
        <SelectField label="Loan" name="loan_id" defaultValue={v.loan_id ?? loanId} errors={e.loan_id}>
          <option value="">Choose a loan</option>
          {loans.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
        </SelectField>
      )}
      <MoneyField label="Amount expected" name="amount" defaultValue={v.amount ?? existing?.expected_amount} errors={e.amount} />
      <TextField label="Expected on" name="on" type="date" defaultValue={v.on ?? existing?.expected_on ?? today} errors={e.on} />
      <TextField label="Note (optional)" name="note" maxLength={500} defaultValue={v.note ?? existing?.note} errors={e.note} />
      <SubmitButton className="w-full">{existing ? "Save changes" : "Schedule collection"}</SubmitButton>
    </form>
  );
}
