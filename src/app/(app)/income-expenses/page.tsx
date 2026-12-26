import type { Metadata } from "next";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { BarList } from "@/components/bar-list";
import { MonthlyChart } from "@/components/monthly-panel";
import { PeriodNav } from "@/components/period-nav";
import { Split } from "@/components/split";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { Beside, Empty, Figures, Meter, PageHeader, Panel, RowIcon, RowLink, TextLink } from "@/components/ui/page";
import { catchUp } from "@/lib/catch-up";
import { addDays, monthName, periodRange } from "@/lib/dates";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import { INCOME_SOURCES } from "@/lib/labels";
import { percentOf } from "@/lib/money";
import type { CategoryMonth, MoneyEntry, MoneyMonth, MoneyTrend } from "@/lib/types";

export const metadata: Metadata = { title: "Income & Expenses" };

const hrefOf = (e: MoneyEntry) =>
  e.allocation_id ? `/savings/entries/${e.allocation_id}` : `/income-expenses/${e.kind === "income" ? "income" : "expenses"}/${e.id}`;

export default async function MoneyPage({ searchParams }: PageProps<"/income-expenses">) {
  await catchUp(); // recurring entries that have fallen due count too
  const [{ month: wanted }, { money, date, today }] = await Promise.all([searchParams, getFormat()]);
  const thisMonth = today.slice(0, 7);
  const isPast = typeof wanted === "string" && /^(19|20)\d\d-(0[1-9]|1[0-2])$/.test(wanted) && wanted < thisMonth;
  const { from, to } = periodRange("month", `${isPast ? wanted : thisMonth}-01`);
  const [[m], trend, categories, entries] = await Promise.all([
    read<MoneyMonth>("money_month", { p_month: from }),
    read<MoneyTrend>("money_by_month", { p_months: 6, p_today: from }),
    read<CategoryMonth>("month_categories", { p_month: from }),
    read<MoneyEntry>("money_entries", { p_month: from }),
  ]);
  const href = (day: string) => `/income-expenses?month=${day.slice(0, 7)}`;
  const isOver = (left: string) => left.startsWith("-");
  const budgeted = categories.filter((c) => c.budget && c.budget_left);

  return (
    <>
      <PageHeader title="Income & Expenses">
        <Button asChild><Link href="/income-expenses/expenses/new">Add expense</Link></Button>
        <Button asChild variant="outline"><Link href="/income-expenses/income/new">Add income</Link></Button>
        <Button asChild variant="outline"><Link href="/income-expenses/recurring">Recurring</Link></Button>
        <Button asChild variant="outline"><Link href="/income-expenses/budgets">Budgets</Link></Button>
      </PageHeader>
      <div className="mb-4 flex justify-end">
        <PeriodNav
          name={monthName(from)} unit="month" previous={href(addDays(from, -1))}
          next={isPast ? href(addDays(to, 1)) : undefined} today={isPast ? "/income-expenses" : undefined}
        />
      </div>

      {entries.length === 0 && categories.length === 0 && !m.budget ? (
        <Empty title={`Nothing recorded in ${monthName(from)}`}>Record as much or as little as is useful to you.</Empty>
      ) : (
        <>
          <Beside>
            <Figures
              narrow label="Spent" value={money(m.expenses)}
              items={[["Income", money(m.income)], ["Income minus expenses", money(m.difference)]]}
            >
              <MonthlyChart
                name="Income and expenses" kind="grouped" fill rows={trend}
                series={[
                  { name: "income", tone: "a", value: (r) => r.income },
                  { name: "expenses", tone: "b", value: (r) => r.expenses },
                ]}
              />
            </Figures>
            {m.expenses !== "0.00" && (
              <Panel title="Where it went" center>
                <Split caption="Spent" other="Other categories" parts={categories.map((c) => ({ key: c.category_id, name: c.name, amount: c.spent }))} />
              </Panel>
            )}
          </Beside>
          {m.budget && m.budget_left && m.budget_used && (
            <Panel title="Budget" action={<TextLink href="/income-expenses/budgets" className="text-sm">Change budgets</TextLink>}>
              <Meter label="Budget used" percent={m.budget_used} over={isOver(m.budget_left)} />
              <p className="mt-2 flex flex-wrap justify-between gap-x-4 text-sm tabular-nums">
                <span className="text-muted">{money(m.expenses)} of {money(m.budget)} spent</span>
                {isOver(m.budget_left)
                  ? <span className="font-medium text-danger">{money(m.budget_left.slice(1))} over budget</span>
                  : <span>{money(m.budget_left)} left</span>}
              </p>
            </Panel>
          )}
          {budgeted.length > 0 && (
            <Panel title="Category budgets">
              <ul className="grid gap-x-8 gap-y-5 text-sm sm:grid-cols-2">
                {budgeted.map((c) => (
                  <li key={c.category_id}>
                    <p className="mb-2 flex items-baseline justify-between gap-4 font-medium"><span className="min-w-0 truncate">{c.name}</span><span className="tabular-nums">{money(c.spent)}</span></p>
                    <Meter label={`${c.name} budget used`} percent={percentOf(c.spent, c.budget!)} over={isOver(c.budget_left!)} />
                    <p className="mt-2 text-muted tabular-nums">
                      {isOver(c.budget_left!)
                        ? <span className="text-danger">{money(c.budget_left!.slice(1))} over the {money(c.budget!)} budget</span>
                        : `${money(c.budget_left!)} left of ${money(c.budget!)}`}
                    </p>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          {categories.filter((c) => c.spent !== "0.00").length > 5 && (
            <Panel title="Every category">
              <BarList rows={categories.map((c) => ({ key: c.category_id, title: c.name, value: money(c.spent), bars: [{ tone: "b", value: c.spent }] }))} />
            </Panel>
          )}
          <Panel title="Entries">
            {entries.length === 0 ? <p className="text-sm text-muted">Nothing recorded in this month.</p> : (
              <ul className="-my-2 ">
                {entries.map((e) => (
                  <RowLink
                    key={e.id} href={hrefOf(e)} lead={<RowIcon icon={e.kind === "income" ? ArrowDownLeft : ArrowUpRight} good={e.kind === "income"} />}
                    title={e.income_source ? INCOME_SOURCES[e.income_source] : e.category_name}
                    detail={[date(e.entry_date), e.recurring && "Recurring", e.note].filter(Boolean).join(" · ")}
                    value={`${e.kind === "income" ? "+" : "−"}${money(e.amount)}`} note={e.saved && `${money(e.saved)} saved`}
                  />
                ))}
              </ul>
            )}
            {entries.length === 1000 && <p className="mt-3 text-sm text-muted">Only the latest 1,000 entries are listed. The totals include all of them.</p>}
          </Panel>
        </>
      )}
    </>
  );
}
