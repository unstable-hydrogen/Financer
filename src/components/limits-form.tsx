"use client";

import { saveLimits } from "@/app/actions/safety";
import { FormNotice, MoneyField, SubmitButton, useFormAction } from "@/components/ui/form";

export function LimitsForm({ reserve, person }: { reserve: string; person: string | null }) {
  const [state, action] = useFormAction(saveLimits);
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  return (
    <form key={`${reserve}/${person}`} action={action} className="max-w-md space-y-4" noValidate>
      <MoneyField label="Emergency reserve" name="reserve" defaultValue={v.reserve ?? (reserve === "0.00" ? "" : reserve)} errors={e.reserve} hint="Never counted as money you can lend. Leave empty for none." />
      <MoneyField label="Most to have out with one person" name="person" defaultValue={v.person ?? person ?? ""} errors={e.person} hint="You're warned above this, but never stopped. Leave empty for no limit." />
      <FormNotice state={state} />
      <SubmitButton variant="outline">Save limits</SubmitButton>
    </form>
  );
}
