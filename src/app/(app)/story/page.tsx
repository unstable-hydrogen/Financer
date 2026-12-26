import type { Metadata } from "next";
import type { ReactNode } from "react";
import { CountUp } from "@/components/count-up";
import { Scene, SceneRail, Seen } from "@/components/motion";
import { PeriodNav } from "@/components/period-nav";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { requireUser } from "@/lib/auth";
import { addDays, monthName, periodRange } from "@/lib/dates";
import { read } from "@/lib/db";
import { date as dateField } from "@/lib/fields";
import { getFormat } from "@/lib/format";
import { subtractMoney, sumMoney } from "@/lib/money";
import type { LendingMonth, Receipt, SavingsMonth } from "@/lib/types";

export const metadata: Metadata = { title: "Monthly story" };

function Slide({ id, before, figure, children }: { id: string; before: string; figure: ReactNode; children: ReactNode }) {
  return (
    <Scene id={id}>
      <Seen>
        <p className="text-lg text-muted sm:text-2xl">{before}</p>
        <p className="mt-4 text-6xl font-medium tracking-tight break-words tabular-nums sm:text-8xl"><span className="figure inline-block">{figure}</span></p>
        <p className="mt-8 max-w-2xl text-lg leading-8 text-muted sm:text-2xl sm:leading-9">{children}</p>
      </Seen>
    </Scene>
  );
}

/** One month, told a figure at a time. */
export default async function StoryPage({ searchParams }: PageProps<"/story">) {
  const [query, { money, today, currency }, user] = await Promise.all([searchParams, getFormat(), requireUser()]);
  const wanted = dateField.safeParse(query.month);
  const { from, to } = periodRange("month", wanted.success && wanted.data >= "2000-01-01" && wanted.data <= today ? wanted.data : today);
  // Two months, so that this one can be compared with the one before it.
  const [lending, savings, receipts] = await Promise.all([
    read<LendingMonth>("lending_by_month", { p_months: 2, p_today: to < today ? to : today }),
    read<SavingsMonth>("savings_by_month", { p_months: 2, p_today: to < today ? to : today }),
    read<Receipt>("receipts", { p_from: from, p_to: to, p_limit: 500 }),
  ]);
  const [[before, now], [, saved]] = [lending, savings];
  const change = (a: string, b: string) => {
    const [more, less] = [subtractMoney(a, b), subtractMoney(b, a)];
    return a === b ? "the same as the month before" : more !== null ? `${money(more)} more than the month before` : `${money(less!)} less than the month before`;
  };
  const people = new Map<string, string[]>();
  for (const r of receipts) people.set(r.borrower_name, [...(people.get(r.borrower_name) ?? []), r.amount]);
  const best = [...people].map(([name, amounts]) => ({ name, total: sumMoney(amounts), times: amounts.length })).sort((x, y) => Number(y.total) - Number(x.total))[0];
  const id = (name: string) => `${user.id}:story:${from}:${name}`;
  const scenes = [
    { id: "collected", name: "collected" }, { id: "interest", name: "interest" }, ...(best ? [{ id: "person", name: "who paid most" }] : []),
    { id: "lent", name: "lent" }, { id: "saved", name: "saved" },
  ];
  return (
    <div data-wide>
      <SceneRail scenes={scenes} />
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-medium tracking-tight sm:text-3xl">{monthName(from)}</h1>
        <PeriodNav name="Your month" unit="month" previous={`/story?month=${periodRange("month", addDays(from, -1)).from}`} next={to < today ? `/story?month=${addDays(to, 1)}` : undefined} />
      </header>
      <Slide id="collected" before="People paid you back" figure={<CountUp id={id("collected")} value={now.collected} currency={currency} />}>
        {receipts.length === 0 ? "No repayments were recorded." : `In ${receipts.length} ${receipts.length === 1 ? "repayment" : "repayments"}. That is ${change(now.collected, before.collected)}.`}
      </Slide>
      <Slide id="interest" before="Of that, interest was" figure={<CountUp id={id("interest")} value={now.charges_collected} currency={currency} />}>
        Your loans added {money(now.charges_accrued)} of interest in this month, whether it has been paid yet or not.
      </Slide>
      {best && <Slide id="person" before="Most of it came from" figure={best.name}>{money(best.total)}, in {best.times} {best.times === 1 ? "repayment" : "repayments"}.</Slide>}
      <Slide id="lent" before="You lent out" figure={<CountUp id={id("lent")} value={now.lent} currency={currency} />}>That is {change(now.lent, before.lent)}.</Slide>
      <Slide id="saved" before="And you set aside" figure={<CountUp id={id("saved")} value={saved.contributions} currency={currency} />}>
        {saved.savings_rate ? `${saved.savings_rate}% of what you earned in this month went into savings. ` : ""}Your savings stood at {money(saved.balance)} at the end.
      </Slide>
      <div className="flex gap-2"><Button asChild variant="outline"><Link href="/dashboard">Back to the dashboard</Link></Button></div>
    </div>
  );
}
