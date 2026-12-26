import type { Metadata } from "next";
import { closeRequest, saveMargin } from "@/app/actions/planning";
import { Scene, SceneRail } from "@/components/motion";
import { WhatIfSlider, WhenCanLend } from "@/components/planner";
import { StepChart, type StepPoint } from "@/components/step-chart";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { PageHeader, Panel, TextLink } from "@/components/ui/page";
import { catchUp } from "@/lib/catch-up";
import { moneyTicks, toSize } from "@/lib/chart";
import { addDays, weekday } from "@/lib/dates";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import { lendingLine } from "@/lib/lending-line";
import { HIDDEN } from "@/lib/privacy";
import type { FlowEntry, Goal, LendRequest } from "@/lib/types";

export const metadata: Metadata = { title: "Plan" };

const DAYS = 30;
const SCENES = [{ id: "when", name: "when you can lend" }, { id: "days", name: "the next 30 days" }, { id: "what-if", name: "what if" }];

export default async function PlanPage() {
  await catchUp();
  const [{ money, date, today, currency }, line, queue, flow, goals] = await Promise.all([
    getFormat(), lendingLine(), read<LendRequest>("lending_queue"), read<FlowEntry>("cash_flow", { p_days: DAYS }), read<Goal>("goals_overview"),
  ]);
  const { room, next } = line;
  const day = (iso: string) => `${weekday(iso).slice(0, 3)}, ${date(iso)}`;
  const active = goals.filter((g) => g.status === "active");
  const at = (iso: string) => Date.parse(iso);
  const points: StepPoint[] = [
    { key: "now", at: at(today), label: "Today", size: toSize(room.available), text: money(room.available), note: "Your total balance now" },
    ...flow.map((f, i) => ({
      key: `${f.on_date}${i}`, at: at(f.on_date), label: day(f.on_date), size: toSize(f.balance), text: money(f.balance),
      note: `${f.name}: ${f.kind === "expense" ? "" : "+"}${money(f.amount)}`, mark: f.kind === "expense" ? "out" as const : "in" as const,
    })),
  ];
  const highest = Math.max(20_000, Math.ceil((toSize(room.available) + toSize(room.expected)) / 10_000) * 10_000);
  const symbol = currency === HIDDEN ? "" : new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency }).formatToParts(0).find((p) => p.type === "currency")!.value;
  return (
    <div data-wide className="@container">
      <SceneRail scenes={SCENES} />
      <Scene id="when" className="min-h-[calc(100svh-2.5rem)] justify-start pt-0 lg:pt-0">
        <PageHeader title="When can I lend?" description="Type an amount, and see the first day you could give it to someone." />
        <div className="grid grid-cols-1 gap-x-24 gap-y-16 @4xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <div className="order-last @4xl:order-none"><WhenCanLend requestId={crypto.randomUUID()} /></div>
          <div>
            <p className="text-sm text-muted">Free to lend today</p>
            <p className="mt-1.5 text-5xl font-medium tracking-tight tabular-nums sm:text-6xl">{line.free}</p>
            <p className="mt-4 text-muted">
              {next ? <>Next: <span className="font-medium text-foreground">{next.amount}</span> {next.on === "today" ? "today" : `on ${next.on}`}, from {next.name}.</> : "Nothing with a date is on its way."}
            </p>
            <ul className="mt-6 space-y-2 text-sm text-muted">
              {room.set_aside !== "0.00" && <li>{money(room.set_aside)} is set aside as savings, so it isn&apos;t counted.</li>}
              {room.reserve !== "0.00" && <li>{money(room.reserve)} is your emergency reserve. <TextLink href="/money">Change it</TextLink></li>}
              {room.bills !== "0.00" && <li>{money(room.bills)} is for bills in the next 30 days.</li>}
              {room.promised !== "0.00" && <li>{money(room.promised)} is kept for the people who are waiting.</li>}
              {room.late !== "0.00" && <li><span className="text-danger">{money(room.late)} is late</span>, so it isn&apos;t counted on. <TextLink href="/collections">Collections</TextLink></li>}
              {room.undated !== "0.00" && <li>{money(room.undated)} is owed to you without a date. Add dates in <TextLink href="/lending">Lending</TextLink> or <TextLink href="/owing">Owing</TextLink> to count it.</li>}
              {room.can_lend !== "0.00" && room.monthly_rate && Number(room.monthly_rate) > 0 && <li>Your current loans add {room.monthly_rate}% a month on average. Money that stays here adds nothing.</li>}
            </ul>
            <form action={saveMargin} className="mt-8 flex flex-wrap items-center gap-3 text-sm">
              <label htmlFor="margin" className="text-muted">Extra days, in case someone pays late</label>
              <select id="margin" name="days" key={room.margin_days} defaultValue={room.margin_days} className="h-9 rounded-t-md border-b border-input bg-subtle px-2">
                {[0, 1, 2, 3, 5, 7, 14].map((n) => <option key={n} value={n}>{n === 0 ? "None" : `${n} ${n === 1 ? "day" : "days"}`}</option>)}
              </select>
              <Button variant="ghost" className="h-9 px-3">Save</Button>
            </form>
          </div>
        </div>
        {queue.length > 0 && (
          <Panel title={`Waiting (${queue.length})`} className="mb-0 mt-16">
            <ol>
              {queue.map((q, i) => (
                <li key={q.id} className="row flex flex-wrap items-center gap-x-6 gap-y-2 py-3">
                  <span className="w-6 text-sm text-muted tabular-nums">{i + 1}</span>
                  <span className="min-w-32 flex-1">
                    <span className="block font-medium break-words">{q.person}</span>
                    <span className="block text-sm text-muted">Asked on {date(q.asked_on)}{q.note && ` · ${q.note}`}</span>
                  </span>
                  <span className="font-medium tabular-nums">{money(q.amount)}</span>
                  <span className="w-44 text-sm">{q.ready_on === null ? <span className="text-muted">Not enough expected</span> : q.ready_on === today ? <span className="text-positive">Ready now</span> : `From ${day(q.ready_on)}`}</span>
                  <form action={closeRequest} className="flex gap-1">
                    <input type="hidden" name="id" value={q.id} />
                    <Button variant="outline" className="h-9 px-3" name="status" value="lent" aria-label={`Given to ${q.person}`}>Given</Button>
                    <Button variant="ghost" className="h-9 px-3 text-muted" name="status" value="declined" aria-label={`Remove ${q.person}`}>Remove</Button>
                  </form>
                </li>
              ))}
            </ol>
            <p className="mt-4 text-sm text-muted">First come, first served. The same money is never promised twice.</p>
          </Panel>
        )}
      </Scene>

      <Scene id="days">
        <div className="grid grid-cols-1 gap-x-24 gap-y-14 @4xl:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]">
          <Panel title={`The next ${DAYS} days`} className="mb-0 flex min-h-[30rem] flex-col">
            {flow.length === 0 ? (
              <p className="max-w-md text-sm text-muted">Nothing is expected yet. Loans with a due date, scheduled collections and recurring entries appear here.</p>
            ) : (
              <StepChart name="Total balance over the next days" className="flex-1" points={points} until={at(addDays(today, DAYS))} ticks={moneyTicks(Math.max(...points.map((p) => p.size), 1), currency)} />
            )}
          </Panel>
          {flow.length > 0 && (
            <Panel title="What is coming" className="from-right mb-0">
              <ul className="space-y-4 text-sm">
                {flow.slice(0, 9).map((f, i) => (
                  <li key={i} className="flex justify-between gap-4">
                    <span className="min-w-0"><span className="block truncate font-medium">{f.name}</span><span className="text-muted">{day(f.on_date)}</span></span>
                    <span className="font-medium tabular-nums">{f.kind === "expense" ? "" : "+"}{money(f.amount)}</span>
                  </li>
                ))}
              </ul>
              {flow.length > 9 && <p className="mt-4 text-sm text-muted">And {flow.length - 9} more.</p>}
              <p className="mt-6 text-sm text-muted">If everyone pays on time and nothing else changes. <Link href="/calendar" className="underline decoration-primary/60 underline-offset-4">Open the calendar</Link></p>
            </Panel>
          )}
        </div>
      </Scene>

      <Scene id="what-if">
        <Panel title="What if I lent more?" className="mb-0">
          <WhatIfSlider goals={active.map(({ id, name }) => ({ id, name }))} highest={highest} format={{ symbol, locale: currency === "INR" ? "en-IN" : "en-US" }} />
        </Panel>
      </Scene>
    </div>
  );
}
