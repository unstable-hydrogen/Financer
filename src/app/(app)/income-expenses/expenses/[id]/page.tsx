import type { Metadata } from "next";
import { deleteEntry } from "@/app/actions/money";
import { ExpenseForm } from "@/components/money-forms";
import { Confirm } from "@/components/ui/confirm";
import { FormPage, PageHeader } from "@/components/ui/page";
import { monthName } from "@/lib/dates";
import { getFormat } from "@/lib/format";
import { categoryOptions, getEntry } from "@/lib/money-entries";

export const metadata: Metadata = { title: "Edit expense" };

export default async function ExpensePage({ params }: PageProps<"/income-expenses/expenses/[id]">) {
  const entry = await getEntry("expense", (await params).id);
  const [{ today }, categories] = await Promise.all([getFormat(), categoryOptions(entry.category_id)]);
  return (
    <FormPage>
      <PageHeader title="Edit expense" back={{ href: `/income-expenses?month=${entry.entry_date.slice(0, 7)}`, label: monthName(entry.entry_date) }} />
      <ExpenseForm id={entry.id} entry={entry} categories={categories} today={today} />
      <div className="mt-12">
        <Confirm action={deleteEntry} fields={{ kind: "expense", id: entry.id, on: entry.entry_date }} trigger="Delete expense" title="Delete this expense?" confirm="Delete expense" danger>
          Your totals for {monthName(entry.entry_date)} will be recalculated.
        </Confirm>
      </div>
    </FormPage>
  );
}
