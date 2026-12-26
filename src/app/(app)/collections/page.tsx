import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { CollectionList, ReceiptList } from "@/components/collection-list";
import { LoanList } from "@/components/loan-list";
import { PeriodNav } from "@/components/period-nav";
import { Ring } from "@/components/ring";
import { Button } from "@/components/ui/button";
import { Empty, Figures, PageHeader, Panel, Tabs, TextLink } from "@/components/ui/page";
import { addDays, monthName, periodRange, PERIODS, weekday, type Period } from "@/lib/dates";
import { read } from "@/lib/db";
import { date as dateField } from "@/lib/fields";
import { getFormat } from "@/lib/format";
import { percentOf } from "@/lib/money";
import type { Collection, CollectionTotals, Loan, Receipt } from "@/lib/types";

export const metadata: Metadata = { title: "Collections" };

const VIEWS: Record<Period, string> = { day: "Day", week: "Week", month: "Month" };

export default async function CollectionsPage({ searchParams }: PageProps<"/collections">) {
  const [query, { money, date, today }] = await Promise.all([searchParams, getFormat()]);
  const view = PERIODS.find((p) => p === query.view) ?? "week";
  const wanted = dateField.safeParse(query.date);
  const anchor = wanted.success && wanted.data >= "2000-01-01" && wanted.data < "2100-01-01" ? wanted.data : today;
  const { from, to } = periodRange(view, anchor);

  const [[totals], open, planned, receipts, loans] = await Promise.all([
    read<CollectionTotals>("collections_totals", { p_from: from, p_to: to }),
    read<Collection>("collections_list", { p_open: true }),
    read<Collection>("collections_list", { p_from: from, p_to: to }),
    read<Receipt>("receipts", { p_from: from, p_to: to }),
    read<Loan>("loans_overview"),
  ]);
  const inPeriod = (c: Collection) => c.expected_on >= from && c.expected_on <= to;
  const overdue = open.filter((c) => c.status === "overdue" && !inPeriod(c));
  const undated = loans.filter((l) => l.status !== "closed" && !open.some((c) => c.loan_id === l.id));
  const settled = totals.expected === "0.00" ? null : percentOf(totals.settled, totals.expected);

  const href = (period: Period, day: string) => `/collections?view=${period}&date=${day}`;
  const name = view === "day" ? `${weekday(from)}, ${date(from)}` : view === "week" ? `${date(from)} – ${date(to)}` : monthName(from);

  return (
    <>
      <PageHeader title="Collections" description="Payments you're expecting, worked out from Lending and Owing.">
        {loans.some((l) => l.status !== "closed") && <Button asChild><Link href="/collections/new">Schedule collection</Link></Button>}
      </PageHeader>
      {loans.length + open.length + receipts.length === 0 ? (
        <Empty title="Nothing to collect yet">
          Add a loan in <TextLink href="/lending">Lending</TextLink>, and its payments will appear here.
        </Empty>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <Tabs label="Period length" items={PERIODS.map((p) => ({ href: href(p, anchor), label: VIEWS[p], active: p === view }))} />
            <PeriodNav
              name={name} unit={view} previous={href(view, addDays(from, -1))} next={href(view, addDays(to, 1))}
              today={today < from || today > to ? href(view, today) : undefined}
            />
          </div>

          <Figures
            label="Still to collect in this period"
            value={money(totals.pending)}
            aside={settled && (
              <Ring label="Already received" percent={settled} className="size-24">
                <span className="font-medium tracking-tight">{settled}%</span>
                <span className="text-[0.6875rem] text-muted">received</span>
              </Ring>
            )}
            items={[
              ["Expected", money(totals.expected)],
              ["Already received", money(totals.settled)],
              ["Total overdue", money(totals.overdue)],
            ]}
          />
          {overdue.length > 0 && <Panel title="Overdue from other dates"><CollectionList items={overdue} /></Panel>}
          <Panel title="Expected">
            {planned.length > 0 ? <CollectionList items={planned} /> : <p className="text-sm text-muted">No payments are expected in this period.</p>}
          </Panel>
          <Panel title="Received in this period" action={<span className="font-medium tabular-nums">{money(totals.received)}</span>}>
            {receipts.length > 0 ? <ReceiptList receipts={receipts} /> : <p className="text-sm text-muted">No repayments were recorded in this period.</p>}
          </Panel>
          {undated.length > 0 && (
            <Panel title="No date set">
              <p className="-mt-3 mb-2 text-sm text-muted">Give these loans a due date or schedule a collection to see them above.</p>
              <LoanList loans={undated} />
            </Panel>
          )}
        </>
      )}
    </>
  );
}
