import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { deleteEntry } from "@/app/actions/money";
import { IncomeForm } from "@/components/money-forms";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/confirm";
import Link from "@/components/ui/link";
import { FormPage, PageHeader } from "@/components/ui/page";
import { monthName } from "@/lib/dates";
import { getFormat } from "@/lib/format";
import { getEntry } from "@/lib/money-entries";

export const metadata: Metadata = { title: "Edit income" };

export default async function IncomePage({ params }: PageProps<"/income-expenses/income/[id]">) {
  const entry = await getEntry("income", (await params).id);
  // Income recorded together with savings is edited together with them.
  if (entry.allocation_id) redirect(`/savings/entries/${entry.allocation_id}`);
  const { today, money } = await getFormat();
  return (
    <FormPage>
      <PageHeader title="Edit income" back={{ href: `/income-expenses?month=${entry.entry_date.slice(0, 7)}`, label: monthName(entry.entry_date) }} />
      <IncomeForm id={entry.id} entry={entry} today={today} />
      <section className="mt-12">
        <h2 className="font-medium">Savings</h2>
        <p className="mb-4 mt-1 text-sm text-muted">
          {entry.saved ? `${money(entry.saved)} of this income is in your savings.` : "None of this income is in your savings yet."}
        </p>
        <div className="flex flex-wrap gap-2">
          {entry.saved !== entry.amount && (
            <Button asChild variant="outline"><Link href={`/savings/allocate?income=${entry.id}`}>Save part of it</Link></Button>
          )}
          <Confirm action={deleteEntry} fields={{ kind: "income", id: entry.id, on: entry.entry_date }} trigger="Delete income" title="Delete this income?" confirm="Delete income" danger>
            Your savings rate and the totals for {monthName(entry.entry_date)} will be recalculated.
          </Confirm>
        </div>
      </section>
    </FormPage>
  );
}
