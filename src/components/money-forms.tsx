"use client";

import { useState } from "react";
import { changeCategory, saveBudgets, saveExpense, saveIncome, saveRecurring } from "@/app/actions/money";
import { FormNotice, MoneyField, Options, SelectField, SubmitButton, TextField, useFormAction, useFormId } from "@/components/ui/form";
import { TextLink } from "@/components/ui/page";
import { INCOME_SOURCES, REPEATS } from "@/lib/labels";
import type { Category, MoneyEntry, RecurringRule } from "@/lib/types";

type CategoryOption = Pick<Category, "id" | "name">;

function CategoryField({ categories, value, errors }: { categories: CategoryOption[]; value?: string | null; errors?: string[] }) {
  return (
    <SelectField
      label="Category" name="category_id" defaultValue={value ?? ""} errors={errors}
      hint={<TextLink href="/income-expenses/categories">Add or change categories</TextLink>}
    >
      <option value="">Choose a category</option>
      {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </SelectField>
  );
}

export function ExpenseForm({ id, entry, categories, today }: { id: string; entry?: MoneyEntry; categories: CategoryOption[]; today: string }) {
  const [state, action] = useFormAction(saveExpense);
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormNotice state={state} />
      <input type="hidden" name="mode" value={entry ? "edit" : "new"} />
      <input type="hidden" name="id" value={useFormId(id)} />
      <MoneyField label="Amount" name="amount" defaultValue={v.amount ?? entry?.amount} errors={e.amount} />
      <CategoryField categories={categories} value={v.category_id ?? entry?.category_id} errors={e.category_id} />
      <TextField label="Date" name="spent_on" type="date" max={today} defaultValue={v.spent_on ?? entry?.entry_date ?? today} errors={e.spent_on} />
      <TextField label="Note (optional)" name="note" maxLength={500} defaultValue={v.note ?? entry?.note} errors={e.note} />
      <SubmitButton className="w-full">{entry ? "Save changes" : "Add expense"}</SubmitButton>
    </form>
  );
}

export function IncomeForm({ id, entry, today }: { id: string; entry?: MoneyEntry; today: string }) {
  const [state, action] = useFormAction(saveIncome);
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormNotice state={state} />
      <input type="hidden" name="mode" value={entry ? "edit" : "new"} />
      <input type="hidden" name="id" value={useFormId(id)} />
      <MoneyField label="Amount" name="amount" defaultValue={v.amount ?? entry?.amount} errors={e.amount} />
      <SelectField label="Source" name="source" defaultValue={v.source ?? entry?.income_source ?? "salary"} errors={e.source}>
        <Options labels={INCOME_SOURCES} />
      </SelectField>
      <TextField label="Date received" name="received_on" type="date" max={today} defaultValue={v.received_on ?? entry?.entry_date ?? today} errors={e.received_on} />
      <TextField label="Note (optional)" name="note" maxLength={500} defaultValue={v.note ?? entry?.note} errors={e.note} />
      <SubmitButton className="w-full">{entry ? "Save changes" : "Add income"}</SubmitButton>
    </form>
  );
}

export function RecurringForm({ id, rule, categories, today }: { id: string; rule?: RecurringRule; categories: CategoryOption[]; today: string }) {
  const [state, action] = useFormAction(saveRecurring);
  const [kind, setKind] = useState(rule?.kind ?? "expense");
  const v = state.values ?? {};
  const e = state.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormNotice state={state} />
      <input type="hidden" name="mode" value={rule ? "edit" : "new"} />
      <input type="hidden" name="id" value={useFormId(id)} />
      {rule ? <input type="hidden" name="kind" value={rule.kind} /> : (
        <SelectField label="Type" name="kind" defaultValue={v.kind ?? kind} onChange={(x) => setKind(x.target.value as typeof kind)} errors={e.kind}>
          <option value="expense">Expense</option>
          <option value="income">Income</option>
        </SelectField>
      )}
      <MoneyField label="Amount" name="amount" defaultValue={v.amount ?? rule?.amount} errors={e.amount} />
      {kind === "expense" ? (
        <CategoryField categories={categories} value={v.category_id ?? rule?.category_id} errors={e.category_id} />
      ) : (
        <SelectField label="Source" name="income_source" defaultValue={v.income_source ?? rule?.income_source ?? "salary"} errors={e.income_source}>
          <Options labels={INCOME_SOURCES} />
        </SelectField>
      )}
      <TextField label="Description (optional)" name="description" maxLength={500} autoComplete="off" defaultValue={v.description ?? rule?.description} errors={e.description} />
      <SelectField label="Repeats" name="frequency" defaultValue={v.frequency ?? rule?.frequency ?? "monthly"} errors={e.frequency}>
        <Options labels={REPEATS} />
      </SelectField>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField label="First date" name="starts_on" type="date" defaultValue={v.starts_on ?? rule?.starts_on ?? today} errors={e.starts_on} />
        <TextField label="Last date (optional)" name="ends_on" type="date" defaultValue={v.ends_on ?? rule?.ends_on ?? ""} errors={e.ends_on} />
      </div>
      <p className="text-sm text-muted">
        {rule ? "Changes apply to future entries. The ones already added stay as they are." : "Each entry is added when its date arrives and you open Financer."}
      </p>
      <SubmitButton className="w-full">{rule ? "Save changes" : "Add recurring entry"}</SubmitButton>
    </form>
  );
}

export function BudgetForm({ total, categories }: { total: string | null; categories: (CategoryOption & { budget: string | null })[] }) {
  const [state, action] = useFormAction(saveBudgets);
  const field = (key: string, label: string, amount: string | null) => {
    const name = `budget-${key}`;
    return <MoneyField key={key} label={label} name={name} defaultValue={state.values?.[name] ?? amount ?? ""} errors={state.fieldErrors?.[name]} />;
  };
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormNotice state={state} />
      {field("all", "All spending", total)}
      <fieldset className="space-y-4 pt-4">
        <legend className="sr-only">Categories</legend>
        {categories.map((c) => field(c.id, c.name, c.budget))}
      </fieldset>
      <SubmitButton className="w-full">Save budgets</SubmitButton>
    </form>
  );
}

export function NewCategoryForm({ id }: { id: string }) {
  const [state, action] = useFormAction(changeCategory);
  return (
    <form action={action} className="space-y-3" noValidate>
      {/* The page sends a new id after each category it adds. */}
      <input type="hidden" name="id" value={id} />
      <div className="flex items-start gap-2">
        <div className="flex-1">
          <TextField label="New category" hideLabel placeholder="New category" name="name" maxLength={60} autoComplete="off" defaultValue={state.values?.name} errors={state.fieldErrors?.name} />
        </div>
        <SubmitButton name="do" value="add">Add</SubmitButton>
      </div>
      <FormNotice state={state} />
    </form>
  );
}

export function CategoryRow({ category: { id, name, archived, in_use } }: { category: Category }) {
  const [state, action] = useFormAction(changeCategory);
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <form action={action} className="flex flex-wrap items-start gap-2" noValidate>
        <input type="hidden" name="id" value={id} />
        <div className="min-w-40 flex-1">
          <TextField
            key={name} id={`name-${id}`} label={`Name of ${name}`} hideLabel name="name" maxLength={60} autoComplete="off"
            defaultValue={state.values?.name ?? name} errors={state.fieldErrors?.name}
          />
        </div>
        <SubmitButton name="do" value="rename" variant="outline" aria-label={`Rename ${name}`}>Rename</SubmitButton>
        {in_use || archived ? (
          <SubmitButton name="do" value={archived ? "restore" : "archive"} variant="ghost" aria-label={`${archived ? "Restore" : "Archive"} ${name}`}>
            {archived ? "Restore" : "Archive"}
          </SubmitButton>
        ) : (
          <SubmitButton name="do" value="delete" variant="ghost" aria-label={`Delete ${name}`}>Delete</SubmitButton>
        )}
      </form>
      <div className="has-[p]:mt-2"><FormNotice state={state} /></div>
    </li>
  );
}
