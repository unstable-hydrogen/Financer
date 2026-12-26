"use client";

import { useState } from "react";
import { saveGoal, saveSavings, updateEntry } from "@/app/actions/savings";
import { GOAL_ICONS } from "@/components/goal-icon";
import { FormNotice, MoneyField, Options, SelectField, SubmitButton, TextArea, TextField, useFormAction, useFormId } from "@/components/ui/form";
import { INCOME_SOURCES } from "@/lib/labels";
import { formatMoney, percentOf, parseMoney, subtractMoney } from "@/lib/money";
import type { Goal, SavingsEntry } from "@/lib/types";

export type GoalOption = { id: string; name: string; available: string };
/** Income recorded earlier, for saving part of it. */
export type RecordedIncome = { id: string; amount: string; saved: string };

function Pots({ goals, none = "Unallocated savings" }: { goals: GoalOption[]; none?: string }) {
  return (
    <>
      <option value="">{none}</option>
      {goals.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
    </>
  );
}

function AllocationSummary({ income, already, savings, currency }: { income: string; already: string; savings: string; currency: string }) {
  const [total, saving] = [parseMoney(income), parseMoney(savings)];
  const unsaved = total && subtractMoney(total, already);
  const left = unsaved && saving && subtractMoney(unsaved, saving);
  if (!total || !left || total === "0.00") return null;
  return (
    <dl className="grid grid-cols-2 gap-4 rounded-lg bg-subtle p-4 text-sm" aria-live="polite">
      <div><dt className="text-muted">Available to spend</dt><dd className="font-medium tabular-nums">{formatMoney(left, currency)}</dd></div>
      <div><dt className="text-muted">Savings rate</dt><dd className="font-medium tabular-nums">{percentOf(subtractMoney(total, left)!, total)}%</dd></div>
    </dl>
  );
}

export type SavingsKind = "add" | "withdraw" | "allocate" | "transfer";
const SUBMIT = { add: "Add savings", withdraw: "Record withdrawal", allocate: "Save allocation", transfer: "Move money" };

export function SavingsForm({ kind, requestId, today, currency, sources, targets, goalId = "", fromIncome, returnTo }: {
  kind: SavingsKind; requestId: string; today: string; currency: string;
  sources: GoalOption[]; targets: GoalOption[]; goalId?: string; fromIncome?: RecordedIncome; returnTo: string;
}) {
  const [state, action] = useFormAction(saveSavings);
  const [income, setIncome] = useState("");
  const [savings, setSavings] = useState("");
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormNotice state={state} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="request_id" value={useFormId(requestId)} />
      <input type="hidden" name="return_to" value={returnTo} />
      {fromIncome ? <input type="hidden" name="income_id" value={fromIncome.id} /> : kind === "allocate" && (
        <>
          <MoneyField label="Income received" name="income" defaultValue={v.income} errors={e.income} onChange={(x) => setIncome(x.target.value)} />
          <SelectField label="Source" name="source" defaultValue={v.source ?? "salary"} errors={e.source}>
            <Options labels={INCOME_SOURCES} />
          </SelectField>
        </>
      )}
      <MoneyField
        label={kind === "allocate" ? "Amount to save" : "Amount"} name="amount" defaultValue={v.amount}
        errors={e.amount} onChange={(x) => setSavings(x.target.value)}
      />
      {kind === "allocate" && (
        <AllocationSummary income={fromIncome?.amount ?? income} already={fromIncome?.saved ?? "0.00"} savings={savings} currency={currency} />
      )}
      <TextField label="Date" name="on" type="date" max={today} defaultValue={v.on ?? today} errors={e.on} />
      {kind === "transfer" ? (
        <>
          <SelectField label="From" name="from" defaultValue={v.from ?? goalId} errors={e.from}><Pots goals={sources} /></SelectField>
          <SelectField label="To" name="to" defaultValue={v.to ?? (goalId ? "" : targets[0]?.id ?? "")} errors={e.to}><Pots goals={targets} /></SelectField>
        </>
      ) : (
        <SelectField
          label={kind === "withdraw" ? "Take it from" : "Put it towards"} name="goal_id"
          defaultValue={v.goal_id ?? goalId} errors={e.goal_id}
        >
          <Pots goals={kind === "withdraw" ? sources : targets} />
        </SelectField>
      )}
      <TextField label="Note (optional)" name="note" maxLength={500} defaultValue={v.note} errors={e.note} />
      <SubmitButton className="w-full">{SUBMIT[kind]}</SubmitButton>
    </form>
  );
}

export function EntryForm({ entry, today, goals }: { entry: SavingsEntry; today: string; goals: GoalOption[] }) {
  const [state, action] = useFormAction(updateEntry);
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormNotice state={state} />
      <input type="hidden" name="kind" value={entry.kind} />
      <input type="hidden" name="id" value={entry.id} />
      {entry.source === "income" && !entry.income_id && (
        <MoneyField label="Income received" name="income" defaultValue={v.income ?? entry.income_amount ?? ""} errors={e.income} />
      )}
      <MoneyField label={entry.source === "income" ? "Amount saved" : "Amount"} name="amount" defaultValue={v.amount ?? entry.amount} errors={e.amount} />
      <TextField label="Date" name="on" type="date" max={today} defaultValue={v.on ?? entry.entry_date} errors={e.on} />
      {entry.kind !== "transfer" && (entry.source === "opening" ? (
        <input type="hidden" name="goal_id" value={entry.goal_id ?? ""} />
      ) : (
        <SelectField label="Goal" name="goal_id" defaultValue={v.goal_id ?? entry.goal_id ?? ""} errors={e.goal_id}>
          <Pots goals={goals} />
        </SelectField>
      ))}
      <TextField label="Note (optional)" name="note" maxLength={500} defaultValue={v.note ?? entry.note} errors={e.note} />
      <SubmitButton className="w-full">Save changes</SubmitButton>
    </form>
  );
}

export function GoalForm({ goal, id, today }: { goal?: Goal; id: string; today: string }) {
  const [state, action] = useFormAction(saveGoal);
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormNotice state={state} />
      <input type="hidden" name="mode" value={goal ? "edit" : "new"} />
      <input type="hidden" name="id" value={useFormId(id)} />
      <TextField label="Goal name" name="name" maxLength={100} defaultValue={v.name ?? goal?.name} errors={e.name} />
      <MoneyField label="Target amount" name="target" defaultValue={v.target ?? goal?.target} errors={e.target} />
      {!goal && (
        <MoneyField label="Starting amount (optional)" name="starting" defaultValue={v.starting} errors={e.starting} hint="Money you've already saved for this. It doesn't affect your savings rate." />
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField label="Start date" name="starts_on" type="date" defaultValue={v.starts_on ?? goal?.starts_on ?? today} errors={e.starts_on} />
        <TextField label="Target date" name="target_date" type="date" defaultValue={v.target_date ?? goal?.target_date} errors={e.target_date} />
        <SelectField label="Priority" name="priority" defaultValue={v.priority ?? goal?.priority ?? "medium"} errors={e.priority}>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </SelectField>
        <SelectField label="Icon" name="icon" defaultValue={v.icon ?? goal?.icon ?? "target"} errors={e.icon}>
          {Object.entries(GOAL_ICONS).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
        </SelectField>
      </div>
      <TextArea label="Description (optional)" name="description" maxLength={1000} defaultValue={v.description ?? goal?.description} errors={e.description} />
      <SubmitButton className="w-full">{goal ? "Save changes" : "Create goal"}</SubmitButton>
    </form>
  );
}
