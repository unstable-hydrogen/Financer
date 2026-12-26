import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { BalanceOverview, ProgressGraph } from "@/components/financial-progress";
import { GoalBadge, GoalRing } from "@/components/goal-progress";
import { Brief } from "@/components/brief";
import { CountUp } from "@/components/count-up";
import { LendingRings } from "@/components/lending-rings";
import { Scene, SceneRail } from "@/components/motion";
import { MonthlyChart, MonthlyPanel } from "@/components/monthly-panel";
import { QuickActions } from "@/components/quick-actions";
import { Split } from "@/components/split";
import Link from "@/components/ui/link";
import { Avatar, Badge, FigureGrid, OpenLink, Panel, TextLink } from "@/components/ui/page";
import { requireProfile } from "@/lib/auth";
import { catchUp } from "@/lib/catch-up";
import { fromToday, monthName } from "@/lib/dates";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import { INVESTMENT_CATEGORIES } from "@/lib/labels";
import { subtractMoney, sumMoney } from "@/lib/money";
import { id as idField } from "@/lib/fields";
import { reminderItems } from "@/lib/reminders";
import type {
  CategoryMonth, Collection, Goal, InvestmentGroup, InvestmentSummary, LendingMonth, LendingSummary, Loan, MoneyPosition, ProgressPoint, ProgressSummary, Reminder, SavingsMonth, SavingsSummary,
} from "@/lib/types";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Dashboard" };

const isZero = (amount: string) => amount === "0.00";

type CardProps = { title?: string; action?: ReactNode; className?: string; children: ReactNode };
function Card({ className, ...props }: CardProps) {
  return <Panel {...props} className={cn("mb-0", className)} />;
}

/** For something the user hasn't started using. */
function Start({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  return <Card title={title} className={className}><p className="max-w-xs text-sm leading-6 text-muted">{children}</p></Card>;
}

async function Savings({ s, months, activeGoals, owner }: { s: SavingsSummary; months: SavingsMonth[]; activeGoals: number; owner: string }) {
  const { money, currency } = await getFormat();
  const now = months[months.length - 1];
  const change = now.net.startsWith("-") ? money(now.net) : `+${money(now.net)}`;
  return (
    <Card title="Savings" action={<OpenLink href="/savings">View savings</OpenLink>} className={"flex min-h-[34rem] flex-col"}>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted">Net savings</p>
          <p className="mt-1.5 text-4xl font-medium tracking-tight tabular-nums sm:text-6xl"><CountUp id={`${owner}:net`} value={s.net} currency={currency} /></p>
        </div>
        <Badge tone={isZero(now.net) || now.net.startsWith("-") ? "neutral" : "good"}>
          {isZero(now.net) ? `No change in ${monthName(now.month)}` : `${change} in ${monthName(now.month)}`}
        </Badge>
      </div>
      <MonthlyChart
        name="Savings balance" kind="line" fill idle="Balance at the end of each month" rows={months}
        series={[{ name: "at the end of the month", tone: "a", value: (r) => r.balance }]}
      />
      <FigureGrid
        className="mt-8 @2xl:grid-cols-5"
        items={[
          ["Contributions", money(s.contributions)],
          ["Withdrawals", money(s.withdrawals)],
          ["Total income", money(s.total_income)],
          ["Savings rate", s.savings_rate ? `${s.savings_rate}%` : "No income yet"],
          ["Active goals", String(activeGoals)],
        ]}
      />
    </Card>
  );
}

async function WhereSavingsAre({ s, goals }: { s: SavingsSummary; goals: Goal[] }) {
  return (
    <Card title="Where your savings are" >
      {isZero(s.net) ? <p className="text-sm text-muted">There is nothing in your savings right now.</p> : (
        <Split
          caption="In goals" total={subtractMoney(s.net, s.unallocated) ?? s.net} other="Other goals"
          parts={[
            ...goals.map((g) => ({ key: g.id, name: g.name, amount: g.saved, href: `/goals/${g.id}` })),
            { key: "unallocated", name: "Not in a goal", amount: s.unallocated, rest: true },
          ]}
        />
      )}
    </Card>
  );
}

/** The goals with the nearest deadlines. */
async function Goals({ goals, className }: { goals: Goal[]; className?: string }) {
  const { money, date } = await getFormat();
  if (goals.length === 0) {
    return <Start title="Goals" className={className}>No active goals. <TextLink href="/goals/new">Create a savings goal</TextLink>.</Start>;
  }
  const next = goals.toSorted((a, b) => a.target_date.localeCompare(b.target_date)).slice(0, 3);
  return (
    <Card title="Goals" action={<OpenLink href="/goals">View goals</OpenLink>} className={className}>
      <ul className="-my-2">
        {next.map((g) => (
          <li key={g.id}>
            <Link href={`/goals/${g.id}`} className="row flex items-center gap-4 py-2.5">
              <GoalRing goal={g} size="small" />
              <span className="min-w-0 flex-1 text-sm">
                <span className="block truncate font-medium">{g.name}</span>
                <span className="block truncate text-muted tabular-nums">{money(g.saved)} of {money(g.target)}</span>
                <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-muted"><GoalBadge goal={g} /> {date(g.target_date)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

async function Lending({ s, owner }: { s: LendingSummary; owner: string }) {
  const { money, currency } = await getFormat();
  return (
    <div className="grid grid-cols-1 items-center gap-x-24 gap-y-14 @4xl:grid-cols-2">
      <Card title="Lending" action={<OpenLink href="/lending">View lending</OpenLink>} className="from-left">
        <p className="text-sm text-muted">Owed to you</p>
        <p className="mb-10 mt-1.5 text-5xl font-medium tracking-tight tabular-nums sm:text-7xl"><CountUp id={`${owner}:owed`} value={s.outstanding} currency={currency} /></p>
        <FigureGrid
          className="gap-y-7 @2xl:grid-cols-3"
          items={[
            ["Principal lent", money(s.principal_lent)],
            ["Principal recovered", money(s.principal_recovered)],
            ["Principal left", money(s.principal_left)],
            ["Charges accrued", money(s.charges_accrued)],
            ["Charges collected", money(s.charges_collected)],
            ["Overdue loans", <span key="overdue" className={s.overdue_loans > 0 ? "text-danger" : undefined}>{s.overdue_loans}</span>],
          ]}
        />
      </Card>
      <Card className="from-depth">
        <LendingRings
          big lent={s.principal_lent} recovered={s.principal_recovered} accrued={s.charges_accrued} collected={s.charges_collected} owed={s.outstanding}
        />
      </Card>
    </div>
  );
}

async function Collections({ open, most, className }: { open: Collection[]; most: number; className?: string }) {
  const { money, date, today } = await getFormat();
  return (
    <Card title="Upcoming collections" action={<OpenLink href="/collections">View all</OpenLink>} className={className}>
      {open.length === 0 ? <p className="text-sm text-muted">No payments are expected. They appear when a loan has a due date or a scheduled collection.</p> : (
        <ul className="-my-1 text-sm">
          {open.slice(0, most).map((c) => (
            <li key={c.collection_id ?? c.loan_id} className="row group flex items-center">
              <Link href={`/lending/loans/${c.loan_id}`} className="flex min-w-0 flex-1 items-center gap-3 py-2.5">
                <Avatar name={c.borrower_name} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{c.borrower_name}</span>
                  <span className="block text-muted">{fromToday(c.expected_on, today)}, {date(c.expected_on)}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span className="font-medium tabular-nums">{money(c.pending)}</span>
                  {c.status === "overdue" && <Badge tone="bad">Overdue</Badge>}
                </span>
              </Link>
              <Link
                href={`/lending/loans/${c.loan_id}/repay`} aria-label={`Record a repayment from ${c.borrower_name}`} title="Record repayment"
                className="flex size-9 shrink-0 items-center justify-center rounded-lg text-muted transition-colors group-hover:text-primary"
              >
                <ArrowRight className="size-4 transition-transform duration-300 ease-glide group-hover:translate-x-0.5" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

async function Investments({ s, groups, className }: { s: InvestmentSummary; groups: InvestmentGroup[]; className?: string }) {
  const { money, gain } = await getFormat();
  if (!s.profit_percent) {
    return (
      <Start title="Investments" className={className}>
        Nothing recorded yet. <TextLink href="/investments/new">Add an investment</TextLink> to follow its value.
      </Start>
    );
  }
  return (
    <Card title="Investments" action={<OpenLink href="/investments">View investments</OpenLink>} className={className}>
      <Split beside caption="Current value" parts={groups.map((g) => ({ key: g.category, name: INVESTMENT_CATEGORIES[g.category], amount: g.current_value }))} />
      <FigureGrid className="mt-8" items={[["Invested", money(s.invested)], ["Profit or loss", gain(s.profit, s.profit_percent)]]} />
    </Card>
  );
}

/** Only shown while the user has Income & Expenses turned on. */
function Spending({ categories, className }: { categories: CategoryMonth[]; className?: string }) {
  return (
    <Card title="Spent this month" action={<OpenLink href="/income-expenses">View spending</OpenLink>} className={className}>
      <Split beside caption="Spent" other="Other categories" parts={categories.map((c) => ({ key: c.category_id, name: c.name, amount: c.spent }))} />
    </Card>
  );
}

/** People who owe money without interest. Left out while there are none. */
async function Owing({ owing, most }: { owing: Loan[]; most: number }) {
  const { money, date } = await getFormat();
  return (
    <Card title="Owing" action={<OpenLink href="/owing">View all</OpenLink>}>
      <p className="mb-5 text-3xl font-medium tracking-tight tabular-nums">{money(sumMoney(owing.map((o) => o.outstanding)))}</p>
      <ul className="-my-1 text-sm">
        {owing.slice(0, most).map((o) => (
          <li key={o.id}>
            <Link href={`/owing/${o.id}`} className="row flex items-center justify-between gap-4 py-2.5">
              <span className="min-w-0"><span className="block truncate font-medium">{o.borrower_name}</span><span className="block truncate text-muted">{o.notes || `Since ${date(o.disbursed_on)}`}</span></span>
              <span className="shrink-0 font-medium tabular-nums">{money(o.outstanding)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

async function Reminders({ reminders, most, className }: { reminders: Reminder[]; most: number; className?: string }) {
  if (reminders.length === 0) {
    return <Start title="Reminders" className={className}>Nothing to remember right now. <TextLink href="/reminders/new">Create a reminder</TextLink>.</Start>;
  }
  const count = (bucket: Reminder["bucket"]) => reminders.filter((r) => r.bucket === bucket).length;
  const next = reminders.slice(0, most);
  const items = await reminderItems(next);
  return (
    <Card title="Reminders" action={<OpenLink href="/reminders">View reminders</OpenLink>} className={className}>
      <dl className="mb-4 grid grid-cols-3 gap-2 text-sm">
        {([["Overdue", "overdue"], ["Today", "today"], ["Upcoming", "upcoming"]] as const).map(([label, bucket]) => (
          <div key={bucket} className="min-w-0">
            <dt className="text-muted">{label}</dt>
            <dd className={cn("mt-0.5 text-2xl font-medium tracking-tight", bucket === "overdue" && count(bucket) > 0 && "text-danger")}>{count(bucket)}</dd>
          </div>
        ))}
      </dl>
      <ul className="-mb-1  text-sm">
        {items.map((r, i) => (
          <li key={r.id} className="flex items-start justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate"><Link href={`/reminders/${r.id}`} className="font-medium underline-offset-4 hover:underline">{r.title}</Link></p>
              <p className="text-muted">{r.when}</p>
            </div>
            {next[i].bucket === "overdue" && <Badge tone="bad">Overdue</Badge>}
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  await catchUp(); // recurring income counts towards the savings figures
  const [profile, { today, date }, { goal: asked }] = await Promise.all([requireProfile(), getFormat(), searchParams]);
  const month = `${today.slice(0, 7)}-01`;
  const goals = await read<Goal>("goals_overview");
  const active = goals.filter((g) => g.status === "active");
  // An address with a goal that has since been finished or deleted shows all of them instead.
  const goal = active.length > 1 ? active.find((g) => g.id === idField.safeParse(asked).data) : undefined;
  const [progress] = await read<ProgressSummary>("progress_summary", { p_goal_id: goal?.id ?? null });
  const [points, [savings], savingsMonths, [lending], lendingMonths, open, reminders, [investments], groups, categories, everyOwing, [position]] = await Promise.all([
    read<ProgressPoint>("progress_series", { p_goal_id: goal?.id ?? null, p_reach: progress.reach_on }),
    read<SavingsSummary>("savings_summary"),
    read<SavingsMonth>("savings_by_month", { p_months: 12 }),
    read<LendingSummary>("lending_summary"),
    read<LendingMonth>("lending_by_month", { p_months: 12 }),
    read<Collection>("collections_list", { p_open: true }),
    read<Reminder>("reminders_list"),
    read<InvestmentSummary>("investments_summary"),
    read<InvestmentGroup>("investments_by_category"),
    profile.expenses_enabled ? read<CategoryMonth>("month_categories", { p_month: month }) : [],
    read<Loan>("loans_overview", { p_owing: true }),
    read<MoneyPosition>("money_position"),
  ]);
  const owing = everyOwing.filter((o) => o.status !== "closed");
  const saves = !isZero(savings.contributions) || !isZero(savings.total_income);
  const lends = !isZero(lending.principal_lent);
  const spends = categories.some((c) => !isZero(c.spent));
  const pending = reminders.filter((r) => r.status === "pending");
  const shared = { s: progress, goals: active, goal };
  const scenes = [
    { id: "path", name: "your path to the goal" }, { id: "balance", name: "balance, collections and assets" }, { id: "lending", name: "lending" },
    { id: "next", name: "what is next" }, { id: "savings", name: "savings" }, { id: "more", name: lends ? "collected and invested" : "investments" },
  ];
  return (
    <div data-wide className="@container">
      <SceneRail scenes={scenes} />
      <Scene id="path" className="min-h-[calc(100svh-2.5rem)] justify-start pb-6 pt-0 lg:pb-6 lg:pt-0">
        <header className="leaves mb-6 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h1 className="text-2xl font-medium tracking-tight">{profile.display_name ? `Welcome, ${profile.display_name}` : "Welcome"}</h1>
          <p className="text-sm text-muted">{date(today)}</p>
        </header>
        <div className="leaves mb-6"><Brief /></div>
        <ProgressGraph {...shared} points={points} className="leaves" />
        <div className="mt-6"><QuickActions /></div>
      </Scene>

      <Scene id="balance"><BalanceOverview {...shared} owner={profile.id} spending={profile.expenses_enabled} position={position} /></Scene>

      <Scene id="lending">
        {lends ? <Lending s={lending} owner={profile.id} /> : (
          <Start title="Lending">
            No loans yet. <TextLink href="/lending/loans/new">Create a loan</TextLink> to track what you&apos;re owed.
          </Start>
        )}
      </Scene>

      <Scene id="next">
        <div className={cn("grid grid-cols-1 gap-y-16", owing.length > 0 ? "gap-x-16 @3xl:grid-cols-2 @5xl:grid-cols-3" : "gap-x-24 @3xl:grid-cols-2")}>
          <Collections open={open} most={6} className="from-left" />
          {owing.length > 0 && <Owing owing={owing} most={5} />}
          <Reminders reminders={pending} most={5} className="from-right" />
        </div>
      </Scene>

      <Scene id="savings">
        {saves ? (
          <div className="grid grid-cols-1 gap-x-20 gap-y-16 @4xl:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]">
            <Savings s={savings} months={savingsMonths} activeGoals={active.length} owner={profile.id} />
            <div className="grid grid-cols-1 content-center gap-x-16 gap-y-14 @2xl:grid-cols-2 @4xl:grid-cols-1">
              <WhereSavingsAre s={savings} goals={goals} /><Goals goals={active} />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-x-24 gap-y-16 @3xl:grid-cols-2">
            <Start title="Savings">
              Nothing saved yet. <TextLink href="/savings/add">Add savings</TextLink> or <TextLink href="/savings/allocate">allocate income</TextLink>.
            </Start>
            <Goals goals={active} />
          </div>
        )}
      </Scene>

      <Scene id="more" className="gap-20">
        {lends && (
          <MonthlyPanel
            title="Collected by month" kind="stacked" rows={lendingMonths} className="min-h-[24rem]"
            series={[
              { name: "principal", tone: "a", value: (r) => r.principal_recovered },
              { name: "charges", tone: "b", value: (r) => r.charges_collected },
            ]}
          />
        )}
        <div className={cn("grid grid-cols-1 gap-x-24 gap-y-16", spends && "@3xl:grid-cols-2")}>
          <Investments s={investments} groups={groups} className="from-left" />
          {spends && <Spending categories={categories} className="from-right" />}
        </div>
      </Scene>
    </div>
  );
}
