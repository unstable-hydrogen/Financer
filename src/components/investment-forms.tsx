"use client";

import { saveInvestment, updateValue } from "@/app/actions/investments";
import { FormNotice, MoneyField, Options, SelectField, SubmitButton, TextArea, TextField, useFormAction, useFormId } from "@/components/ui/form";
import { INVESTMENT_CATEGORIES } from "@/lib/labels";
import type { Investment } from "@/lib/types";

export function InvestmentForm({ id, investment, today }: { id: string; investment?: Investment; today: string }) {
  const [state, action] = useFormAction(saveInvestment);
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormNotice state={state} />
      <input type="hidden" name="mode" value={investment ? "edit" : "new"} />
      <input type="hidden" name="id" value={useFormId(id)} />
      <TextField label="Name" name="name" maxLength={120} autoComplete="off" defaultValue={v.name ?? investment?.name} errors={e.name} />
      <SelectField label="Category" name="category" defaultValue={v.category ?? investment?.category ?? "stocks"} errors={e.category}>
        <Options labels={INVESTMENT_CATEGORIES} />
      </SelectField>
      <MoneyField label="Amount invested" name="invested_amount" defaultValue={v.invested_amount ?? investment?.invested} errors={e.invested_amount} />
      <MoneyField
        label="Current value" name="current_value" defaultValue={v.current_value ?? investment?.current_value} errors={e.current_value}
        hint="Leave this empty if it's the same as the amount invested."
      />
      <TextField label="Purchase date" name="purchased_on" type="date" max={today} defaultValue={v.purchased_on ?? investment?.purchased_on ?? today} errors={e.purchased_on} />
      <TextArea label="Notes (optional)" name="notes" maxLength={2000} defaultValue={v.notes ?? investment?.notes} errors={e.notes} />
      <SubmitButton className="w-full">{investment ? "Save changes" : "Add investment"}</SubmitButton>
    </form>
  );
}

export function ValueForm({ id, value }: { id: string; value: string }) {
  const [state, action] = useFormAction(updateValue);
  return (
    <form action={action} className="space-y-3" noValidate>
      <input type="hidden" name="id" value={id} />
      <div className="flex items-start gap-2">
        <div className="flex-1">
          <MoneyField
            key={value} label="Current value" hideLabel name="current_value"
            defaultValue={state.values?.current_value ?? value} errors={state.fieldErrors?.current_value}
          />
        </div>
        <SubmitButton>Update value</SubmitButton>
      </div>
      <FormNotice state={state} />
    </form>
  );
}
