import type { Metadata } from "next";
import type { ReactNode } from "react";
import { BarList } from "@/components/bar-list";
import { GoalBadge, GoalRing } from "@/components/goal-progress";
import { InvestmentBars, InvestmentSplit } from "@/components/investment-bars";
import { LendingRings } from "@/components/lending-rings";
import { MonthlyPanel } from "@/components/monthly-panel";
import { Split } from "@/components/split";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { Badge, Beside, Empty, Figures, Meter, PageHeader, Panel, Tabs, TextLink } from "@/components/ui/page";
import { requireProfile } from "@/lib/auth";
import { catchUp } from "@/lib/catch-up";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import { habitText } from "@/lib/habits";
import { subtractMoney } from "@/lib/money";
import type {
  BorrowerRow, CategorySpending, Goal, Habit, InvestmentGroup, InvestmentSummary, LendingMonth, LendingSummary, LoanReturn, MoneyTrend,
  SavingsMonth, SavingsSummary,
} from "@/lib/types";

export const metadata: Metadata = { title: "Analytics" };

const RANGES = [6, 12, 24];
type ViewProps = { months: number; range: ReactNode };

function Charts({ range, children }: { range: ReactNode; children: ReactNode }) {
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="font-medium">By month</h2>{range}</div>
      <div className="mb-6 grid grid-cols-1 gap-5 xl:grid-cols-2">{children}</div>
    </>
  );
}

async function SavingsAnalytics({ months, range }: ViewProps) {
  const [{ money, date }, [s], rows, goals] = await Promise.all([
    getFormat(),
    read<SavingsSummary>("savings_summary"),
    read<SavingsMonth>("savings_by_month", { p_months: months }),
    read<Goal>("goals_overview"),
  ]);
  const open = goals.filter((g) => g.status === "active" || g.status === "paused");
  return (
    <>
      <Figures
        title="All time" label="Net savings" value={money(s.net)}
        items={[
          ["Contributions", money(s.contributions)],
          ["Withdrawals", money(s.withdrawals)],
          ["Total income", money(s.total_income)],
          ["Savings rate", s.savings_rate ? `${s.savings_rate}%` : "No income yet"],
        ]}
      />
      <Charts range={range}>
        <MonthlyPanel
          title="Contributions and withdrawals" kind="grouped" rows={rows}
          series={[
            { name: "contributed", tone: "a", value: (r) => r.contributions },
            { name: "withdrawn", tone: "b", value: (r) => r.withdrawals },
          ]}
        />
        <MonthlyPanel title="Savings balance" kind="line" rows={rows} series={[{ name: "at the end of the month", tone: "a", value: (r) => r.balance }]} />
        <MonthlyPanel
          title="Savings rate" kind="grouped" unit="percent" rows={rows}
          series={[{ name: "of that month's income saved", tone: "a", value: (r) => r.savings_rate }]}
        />
        <Panel title="Where your savings are" className="mb-0" center>
          {s.net === "0.00" ? <p className="text-sm text-muted">There is nothing in your savings right now.</p> : (
            <Split
              beside caption="In goals" total={subtractMoney(s.net, s.unallocated) ?? s.net} other="Other goals"
              parts={[
                ...goals.map((g) => ({ key: g.id, name: g.name, amount: g.saved, href: `/goals/${g.id}` })),
                { key: "unallocated", name: "Not in a goal", amount: s.unallocated, rest: true },
              ]}
            />
          )}
        </Panel>
      </Charts>
      <Panel title="Goal progress">
        {open.length === 0 ? <p className="text-sm text-muted">No goals in progress. <TextLink href="/goals/new">Create a goal</TextLink>.</p> : (
          <ul className="grid gap-6 text-sm sm:grid-cols-2 xl:grid-cols-3">
            {open.map((g) => (
              <li key={g.id} className="flex items-center gap-5">
                <GoalRing goal={g} size="big" />
                <div className="min-w-0">
                  <p className="truncate"><TextLink href={`/goals/${g.id}`}>{g.name}</TextLink></p>
                  <p className="mb-1.5 text-muted tabular-nums">{money(g.remaining)} left by {date(g.target_date)}</p>
                  <GoalBadge goal={g} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}

async function LendingAnalytics({ months, range }: ViewProps) {
  const [{ money }, [s], rows, borrowers] = await Promise.all([
    getFormat(),
    read<LendingSummary>("lending_summary"),
    read<LendingMonth>("lending_by_month", { p_months: months }),
    read<BorrowerRow>("borrowers_overview"),
  ]);
  const cell = "py-2.5 pl-4 text-right whitespace-nowrap";
  const lentTo = borrowers.filter((b) => b.total_loans > 0);
  return (
    <>
      <Beside>
        <Figures
          narrow title="All time" label="Owed to you" value={money(s.outstanding)}
          items={[
            ["Principal lent", money(s.principal_lent)],
            ["Principal recovered", money(s.principal_recovered)],
            ["Principal left", money(s.principal_left)],
            ["Charges accrued", money(s.charges_accrued)],
            ["Charges collected", money(s.charges_collected)],
            ["Charges left", money(s.charges_left)],
          ]}
        />
        {s.principal_lent !== "0.00" && (
          <Panel title="Recovered so far" center>
            <LendingRings lent={s.principal_lent} recovered={s.principal_recovered} accrued={s.charges_accrued} collected={s.charges_collected} owed={s.outstanding} />
          </Panel>
        )}
      </Beside>
      <Charts range={range}>
        <MonthlyPanel
          title="Collected" kind="stacked" rows={rows}
          series={[
            { name: "principal", tone: "a", value: (r) => r.principal_recovered },
            { name: "charges", tone: "b", value: (r) => r.charges_collected },
          ]}
        />
        <MonthlyPanel
          title="Principal lent and recovered" kind="grouped" rows={rows}
          series={[
            { name: "lent", tone: "context", value: (r) => r.lent },
            { name: "recovered", tone: "a", value: (r) => r.principal_recovered },
          ]}
        />
        <MonthlyPanel
          title="Charges accrued and collected" kind="grouped" rows={rows}
          series={[
            { name: "accrued", tone: "context", value: (r) => r.charges_accrued },
            { name: "collected", tone: "b", value: (r) => r.charges_collected },
          ]}
        />
        {s.outstanding !== "0.00" && (
          <Panel title="Who owes you" className="mb-0" center>
            <Split beside caption="Owed to you" other="Others" parts={borrowers.map((b) => ({ key: b.id, name: b.name, amount: b.outstanding, href: `/lending/borrowers/${b.id}` }))} />
          </Panel>
        )}
      </Charts>
      {lentTo.length > 0 && (
        <Panel title="By borrower">
          <div className="overflow-x-auto" role="region" aria-label="Lending by borrower" tabIndex={0}>
            <table className="w-full text-sm tabular-nums">
              <thead className="text-muted">
                <tr>
                  <th scope="col" className="py-2 text-left font-normal">Borrower</th>
                  {["Lent", "Recovered", "Charges accrued", "Charges collected", "Owed now"].map((h) => (
                    <th key={h} scope="col" className={`${cell} font-normal`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lentTo.map((b) => (
                  <tr key={b.id} className="transition-colors hover:bg-subtle">
                    <th scope="row" className="max-w-48 truncate py-2.5 text-left font-normal"><TextLink href={`/lending/borrowers/${b.id}`}>{b.name}</TextLink></th>
                    <td className={cell}>{money(b.principal_lent)}</td>
                    <td className={cell}>{money(b.principal_recovered)}</td>
                    <td className={cell}>{money(b.charges_accrued)}</td>
                    <td className={cell}>{money(b.charges_collected)}</td>
                    <td className={`${cell} font-medium`}>{money(b.outstanding)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </>
  );
}

async function InvestmentAnalytics() {
  const [{ money, gain }, [s], groups] = await Promise.all([
    getFormat(),
    read<InvestmentSummary>("investments_summary"),
    read<InvestmentGroup>("investments_by_category"),
  ]);
  if (!s.profit_percent) {
    return <Empty title="No investments yet"><TextLink href="/investments/new">Add an investment</TextLink> to see how it&apos;s doing.</Empty>;
  }
  return (
    <>
      <Beside>
        <Figures
          narrow title="All investments" action={<TextLink href="/investments" className="text-sm">View investments</TextLink>}
          label="Current value" value={money(s.current_value)}
          items={[["Invested", money(s.invested)], ["Profit or loss", gain(s.profit, s.profit_percent)], ["Investments", String(s.holdings)]]}
        >
          <InvestmentBars groups={groups} />
        </Figures>
        <Panel title="How it's split" center><InvestmentSplit groups={groups} beside /></Panel>
      </Beside>
    </>
  );
}

async function MoneyAnalytics({ months, range }: ViewProps) {
  const [{ money }, rows, categories] = await Promise.all([
    getFormat(),
    read<MoneyTrend>("money_by_month", { p_months: months }),
    read<CategorySpending>("spending_by_category", { p_months: months }),
  ]);
  return (
    <Charts range={range}>
      <MonthlyPanel
        title="Income and expenses" kind="grouped" rows={rows}
        series={[
          { name: "income", tone: "a", value: (r) => r.income },
          { name: "expenses", tone: "b", value: (r) => r.expenses },
        ]}
      />
      <Panel title="Spending by category" className="mb-0" center>
        {categories.length === 0 ? <p className="text-sm text-muted">Nothing recorded in these months.</p> : (
          <Split beside caption="Spent" other="Other categories" parts={categories.map((c) => ({ key: c.category_id, name: c.name, amount: c.spent }))} />
        )}
      </Panel>
      {categories.length > 5 && (
        <Panel title="Every category" className="mb-0">
          <BarList
            rows={categories.map((c) => ({
              key: c.category_id, title: c.name, value: money(c.spent), note: `${c.share}% of spending in these months`,
              bars: [{ tone: "b", value: c.spent }],
            }))}
          />
        </Panel>
      )}
    </Charts>
  );
}

/** How people pay, where the risk is, and which loans have been worth it. */
async function PeopleAnalytics() {
  const [{ money, date }, habits, returns] = await Promise.all([getFormat(), read<Habit>("borrower_habits"), read<LoanReturn>("loan_returns")]);
  if (habits.length === 0) return <Empty title="No loans yet">Add a loan in <TextLink href="/lending">Lending</TextLink>, and what you learn from it appears here.</Empty>;
  const [most] = habits;
  const owing = habits.filter((h) => h.owed !== "0.00");
  const judged = habits.filter((h) => h.judged > 0).toSorted((x, y) => y.on_time / y.judged - x.on_time / x.judged || x.average_late - y.average_late);
  const cell = "py-3 pl-4 text-right whitespace-nowrap";
  return (
    <>
      <Beside>
        <Panel title="Where the risk is">
          {owing.length === 0 ? <p className="text-sm text-muted">Nobody owes you anything right now.</p> : (
            <>
              <p className="max-w-xl text-3xl leading-tight font-medium tracking-tight sm:text-4xl">{owing.length === 1 ? `Everything you're owed is with ${most.name}.` : `${most.share}% of what you're owed is with ${most.name}.`}</p>
              <p className="mt-4 max-w-md text-sm text-muted">
                {owing.length === 1 || Number(most.share) >= 50 ? "If they can't pay, more than half of your lent money is affected. Spreading it over more people makes that less likely to hurt." : "No single person holds more than half of it, so one late payment does less harm."}
              </p>
              <div className="mt-10"><BarList rows={owing.map((h) => ({ key: h.borrower_id, title: <TextLink href={`/lending/borrowers/${h.borrower_id}`}>{h.name}</TextLink>, value: money(h.owed), note: `${h.share}%`, bars: [{ tone: "a", value: h.owed }] }))} /></div>
            </>
          )}
        </Panel>
        <Panel title="Who keeps to their dates">
          {judged.length === 0 ? <p className="text-sm text-muted">This appears once a loan reaches its due date.</p> : (
            <ul className="space-y-6 text-sm">
              {judged.map((h) => (
                <li key={h.borrower_id}>
                  <p className="flex justify-between gap-4"><TextLink href={`/lending/borrowers/${h.borrower_id}`}>{h.name}</TextLink>{h.late_now > 0 && <Badge tone="bad">Late now</Badge>}</p>
                  <p className="mb-2 mt-1 text-muted">{habitText(h)}</p>
                  <Meter label={`${h.name}: due dates kept`} percent={String(Math.round((h.on_time / h.judged) * 100))} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </Beside>
      <Panel title="What each loan has earned">
        <p className="-mt-2 mb-5 max-w-xl text-sm text-muted">Interest you have received, as a percentage a month of the money that was out. It allows for loans of different sizes and lengths.</p>
        <div className="overflow-x-auto" role="region" aria-label="Loan returns" tabIndex={0}>
          <table className="w-full text-sm tabular-nums">
            <thead className="text-muted">
              <tr>
                <th scope="col" className="py-2 text-left font-normal">Loan</th>
                {["Given", "Days out", "Interest received", "A month"].map((h) => <th key={h} scope="col" className={`${cell} font-normal`}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {returns.map((r) => (
                <tr key={r.loan_id} className="transition-colors hover:bg-subtle">
                  <th scope="row" className="py-3 text-left font-normal whitespace-nowrap"><TextLink href={`/lending/loans/${r.loan_id}`}>{r.borrower_name}: {money(r.principal)}</TextLink>{r.status === "closed" && <span className="ml-2 text-muted">closed</span>}</th>
                  <td className={cell}>{date(r.disbursed_on)}</td><td className={cell}>{r.days_out}</td><td className={cell}>{money(r.interest_paid)}</td>
                  <td className={`${cell} font-medium`}>{r.monthly_percent ? `${r.monthly_percent}%` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}

const VIEWS: { key: string; label: string; optional?: boolean; View: (props: ViewProps) => Promise<ReactNode> }[] = [
  { key: "savings", label: "Savings", View: SavingsAnalytics },
  { key: "lending", label: "Lending", View: LendingAnalytics },
  { key: "people", label: "People & returns", View: PeopleAnalytics },
  { key: "investments", label: "Investments", View: InvestmentAnalytics },
  { key: "expenses", label: "Income & Expenses", optional: true, View: MoneyAnalytics },
];

export default async function AnalyticsPage({ searchParams }: PageProps<"/analytics">) {
  const [query, profile] = await Promise.all([searchParams, requireProfile(), catchUp()]);
  const views = VIEWS.filter((v) => !v.optional || profile.expenses_enabled);
  const { key, View } = views.find((v) => v.key === query.view) ?? views[0];
  const months = RANGES.find((n) => String(n) === query.months) ?? 12;
  const href = (view: string, n: number) => `/analytics?view=${view}&months=${n}`;
  return (
    <div data-wide>
      <PageHeader title="Analytics">
        <Button asChild variant="outline"><Link href="/activity">Activity</Link></Button>
        <Button asChild variant="outline"><Link href="/rewind">Time machine</Link></Button>
        <Button asChild variant="outline"><Link href="/story">Monthly story</Link></Button>
      </PageHeader>
      <div className="mb-6"><Tabs label="Section" items={views.map((v) => ({ href: href(v.key, months), label: v.label, active: v.key === key }))} /></div>
      <View months={months} range={<Tabs label="Months shown" items={RANGES.map((n) => ({ href: href(key, n), label: `${n} months`, active: n === months }))} />} />
    </div>
  );
}
