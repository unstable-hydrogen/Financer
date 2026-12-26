import type { ReactNode } from "react";
import { CountUp } from "@/components/count-up";
import { BalanceBars } from "@/components/balance-bars";
import { Breakdown, ExpandRow } from "@/components/expand-card";
import { Seen } from "@/components/motion";
import { ProjectionChart, type ProjectionView } from "@/components/projection-chart";
import Link from "@/components/ui/link";
import { Panel, TextLink } from "@/components/ui/page";
import { toSize } from "@/lib/chart";
import { roughlyFromToday } from "@/lib/dates";
import { getFormat } from "@/lib/format";
import { subtractMoney, sumMoney } from "@/lib/money";
import type { Goal, MoneyPosition, ProgressPoint, ProgressSummary, ProgressUnit } from "@/lib/types";
import { cn } from "@/lib/utils";

type Props = { s: ProgressSummary; goals: Goal[]; goal?: Goal };
const zero = (amount: string) => amount === "0.00";
const UNITS: ProgressUnit[] = ["day", "week", "month", "year"];

const goalName = (goals: Goal[], goal?: Goal) => goal?.name ?? (goals.length === 1 ? goals[0].name : "All goals together");

/** When the goal should be reached, or why that can't be said, in a few words and in a sentence. */
async function outlook({ s, goals, goal }: Props): Promise<{ short: string; long: ReactNode }> {
  const { money, date, today } = await getFormat();
  const target = s.target && money(s.target);
  const one = goal ?? (goals.length === 1 ? goals[0] : undefined);
  switch (s.status) {
    case "no_goal":
      return { short: "No goal yet", long: <><TextLink href="/goals/new">Create a savings goal</TextLink> to see when you could reach it.</> };
    case "reached":
      return { short: "Reached", long: <>You already have the {target} you need. {one ? "Set it aside in the goal to complete it." : "Set it aside in your goals to complete them."}</> };
    case "collect":
      return { short: "Once collected", long: <>You get to {target} as soon as people pay the {money(s.difference)} of interest they owe so far.</> };
    case "projected":
      return {
        short: date(s.reach_on!),
        long: (
          <>
            At their current terms, your loans take you to {target} around <b className="font-medium text-foreground">{date(s.reach_on!)}</b> ({roughlyFromToday(s.reach_on!, today)}).
            {s.target_date !== null && (s.reach_on! > s.target_date ? ` That is after your target date, ${date(s.target_date)}.` : ` That is in time for your target date, ${date(s.target_date)}.`)}
          </>
        ),
      };
    case "far":
      return { short: "Over 10 years", long: <>Your current loans are unlikely to reach {target}. In ten years they would take you to about {money(s.most!)}.</> };
    case "short":
      return { short: "Not on current loans", long: <>Your current loans won&apos;t reach {target}. They take you to {money(s.most!)} at most, because none of them adds more interest after that.</> };
    case "no_loans":
      return { short: "No active loans", long: <>There is nothing to project without an active loan. You still need {money(s.remaining!)}.</> };
  }
}

/** What the user has, as solid bars, beside the figures behind them. Each figure opens to show its parts. */
export async function BalanceOverview(props: Props & { owner: string; spending: boolean; position: MoneyPosition }) {
  const { s, goals, goal, owner, spending, position: p } = props;
  const { money, currency } = await getFormat();
  const view = await outlook(props);
  const minus = (v: string) => (zero(v) ? money(v) : `−${money(v)}`);
  const plus = (v: string) => (zero(v) ? money(v) : `+${money(v)}`);
  // Money out on loans: what is left of the principal, with the interest worked out until today.
  const interest = sumMoney([s.charges_due, s.matured]); // not due yet, and past its due date
  const assets = sumMoney([s.lent_out, interest]);
  const collected = sumMoney([s.principal_paid, s.interest_paid]);
  const nothing = [s.available, assets, collected].every(zero);
  return (
    <div className="grid grid-cols-1 items-center gap-x-20 gap-y-12 @4xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <Seen className="from-depth @container">
        <h2 className="mb-6 text-base font-medium">Balance, collections and assets</h2>
        {nothing ? <p className="max-w-sm text-sm text-muted">Record income, savings or a loan, and your balance, collections and assets are compared here.</p> : (
          <BalanceBars
            label="Total balance, total collected and total assets"
            bars={[
              {
                key: "balance", name: "Total balance", tone: "b", size: toSize(s.available), text: money(s.available),
                facts: [{ name: "Set aside as savings", value: money(s.set_aside) }],
              },
              {
                key: "collected", name: "Total collected", tone: "c", size: toSize(collected), text: money(collected),
                facts: [{ name: "Principal", value: money(s.principal_paid) }, { name: "Interest", value: money(s.interest_paid) }],
              },
              {
                key: "assets", name: "Total assets", tone: "e", size: toSize(assets), text: money(assets),
                upper: { tone: "a", size: toSize(interest) },
                facts: [{ name: "Interest until today", value: money(interest), tone: "a" }, { name: "Principal", value: money(s.lent_out), tone: "e" }],
              },
            ]}
          />
        )}
      </Seen>

      <div className="part from-right">
        <ExpandRow
          title="Total balance" value={<CountUp id={`${owner}:available`} value={s.available} currency={currency} />}
          hint={zero(s.set_aside) ? "From what you've recorded" : `${money(s.set_aside)} is set aside as savings`}
        >
          <Breakdown
            items={[
              ...(zero(s.had_before) ? [] : [["Money you had before", plus(s.had_before)] as [string, string]]),
              ["Income", plus(s.income)], ["Savings added directly", plus(s.direct)],
              ["Repayments received", plus(s.principal_paid)], ["Interest received", plus(s.interest_paid)],
              ["Lent out", minus(s.lent)], ["Expenses", minus(s.spent)], ["Investments bought", minus(s.invested)],
              ["Total balance", money(s.available), true],
            ]}
          />
          <p className="mt-4 text-muted">
            {!zero(s.had_before) && "You lent or spent more than the income you recorded, so the difference must have been yours already. "}
            This is worked out from your records, not from a bank.
            {!spending && <> Spending isn&apos;t recorded, so the real amount may be lower. <TextLink href="/settings">Turn on Income &amp; Expenses</TextLink></>}
          </p>
        </ExpandRow>

        <ExpandRow title="Can lend now" value={<CountUp id={`${owner}:lend`} value={p.can_lend} currency={currency} />} hint={zero(p.short) ? "What is free of your total balance" : `${money(p.short)} short of what you want to keep`}>
          <Breakdown
            items={[
              ["Total balance", money(p.cash)], ["Savings", minus(p.in_savings)], ["Emergency reserve", minus(p.in_reserve)], ["Bills in the next 30 days", minus(p.for_bills)],
              ["Promised to people", minus(p.promised)], ["Can lend now", money(p.can_lend), true],
            ]}
          />
          <p className="mt-4 text-muted"><TextLink href="/money">Open the money map</TextLink> to set your reserve and limits.</p>
        </ExpandRow>

        <ExpandRow title="Total collected" value={<CountUp id={`${owner}:collected`} value={collected} currency={currency} />} hint="Everything people have paid back">
          <Breakdown items={[["Principal", money(s.principal_paid)], ["Interest", plus(s.interest_paid)], ["Total collected", money(collected), true]]} />
          <p className="mt-4 text-muted">This money is already part of your total balance.</p>
        </ExpandRow>

        <ExpandRow title="Total assets" value={<CountUp id={`${owner}:assets`} value={assets} currency={currency} />} hint="Owed to you, with interest until today">
          <Breakdown items={[["Principal", money(s.lent_out)], ["Interest until today", plus(interest)], ["Total assets", money(assets), true]]} />
          <p className="mt-4 text-muted">What people still owe you today. Repayments move from here to your total balance.</p>
        </ExpandRow>

        <ExpandRow
          title="Goal progress" value={s.percent ? `${s.percent}%` : "No goal yet"}
          hint={s.target ? `${goalName(goals, goal)}: ${money(s.target)}` : "Nothing to aim for yet"}
        >
          {s.target ? (
            <>
              <Breakdown
                items={[
                  ["Total balance", money(s.available)], ["Principal still lent out", plus(s.lent_out)],
                  ["Interest on loans past their due date", plus(s.matured)],
                  ...(zero(s.reserved) ? [] : [["Set aside for other goals", minus(s.reserved)]] as [string, string][]),
                  ["Counted towards this", money(s.actual), true],
                  ["Goal", money(s.target)], ["Still needed", money(s.remaining!), true],
                ]}
              />
              <p className="mt-4 text-muted">A loan counts with its interest from its due date. Before that, or without one, interest counts when it is paid. <TextLink href="/goals">Your goals</TextLink> show what is set aside for each.</p>
            </>
          ) : <p className="text-muted"><TextLink href="/goals/new">Create a savings goal</TextLink> to measure your progress.</p>}
        </ExpandRow>

        <ExpandRow
          title="Projected goal date" value={view.short}
          hint={s.open_loans > 0 ? `Based on ${s.open_loans} active ${s.open_loans === 1 ? "loan" : "loans"}` : "Based on active loans"}
        >
          <p className="text-muted">{view.long}</p>
          <p className="mt-3 text-muted">
            This assumes nobody repays early and nothing else changes. A loan with a due date stops adding interest on that date.
          </p>
        </ExpandRow>
      </div>
    </div>
  );
}

/** Goal, actual and projected amounts over time. */
export async function ProgressGraph({ points, className, ...props }: Props & { points: ProgressPoint[]; className?: string }) {
  const { s, goals, goal } = props;
  const { money, date, today, currency } = await getFormat();
  const view = await outlook(props);
  const views: ProjectionView[] = UNITS.map((unit) => ({
    unit,
    points: points.filter((p) => p.unit === unit).map((p) => ({
      on: p.on_date, label: date(p.on_date),
      actual: p.actual === null ? null : { size: toSize(p.actual), text: money(p.actual) },
      expected: { size: toSize(p.expected), text: money(p.expected) },
      gap: money(subtractMoney(p.expected, p.actual ?? s.actual) ?? "0.00"),
    })),
  }));
  const empty = zero(s.actual) && s.open_loans === 0;
  // The closest view that still shows the day the goal is reached.
  const start = UNITS.slice(1).find((unit) => {
    const all = points.filter((p) => p.unit === unit);
    return !s.reach_on || (all.length > 0 && all[all.length - 1].on_date >= s.reach_on);
  }) ?? "year";
  return (
    <Panel title="Your path to the goal" className={cn("@container mb-0 flex flex-1 flex-col", className)}>
      {goals.length > 1 && (
        <nav aria-label="Goal shown" className="-mt-2 mb-6 flex flex-wrap gap-x-6 text-sm">
          {[undefined, ...goals].map((g) => (
            <Link
              key={g?.id ?? "all"} href={g ? `/dashboard?goal=${g.id}` : "/dashboard"} scroll={false} aria-current={g?.id === goal?.id ? "true" : undefined}
              className={cn("relative max-w-48 truncate py-2 transition-colors", g?.id === goal?.id ? "after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-primary" : "text-muted hover:text-foreground")}
            >
              {g?.name ?? "All goals"}
            </Link>
          ))}
        </nav>
      )}
      <p className="mb-6 max-w-5xl text-lg leading-7 text-muted sm:text-2xl sm:leading-9">{view.long}</p>
      {empty ? (
        <div className="py-10 text-sm text-muted">
          <p className="font-medium text-foreground">Your graph starts with your first record</p>
          <p className="mt-1 max-w-md">Record a loan, savings or income, and this shows how you move towards your goal.</p>
        </div>
      ) : (
        <ProjectionChart
          key={goal?.id ?? "all"} views={views} start={start} today={today} currency={currency}
          goal={s.target ? { size: toSize(s.target), text: money(s.target) } : null}
          reach={s.reach_on ? { on: s.reach_on, label: `Goal: ${date(s.reach_on)}` } : null}
        />
      )}
    </Panel>
  );
}
