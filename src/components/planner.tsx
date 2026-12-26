"use client";

import { Maximize2 } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  checkLoan, positionOn, saveRequest, settleOn, tryWhatIf, whenCanLend,
  type LendAnswer, type LoanCheck, type Position, type Settlement, type WhatIfAnswer,
} from "@/app/actions/planning";
import { CopyButton } from "@/components/copy-button";
import { Button } from "@/components/ui/button";
import { FormNotice, MoneyField, SelectField, SubmitButton, TextField, useFormAction, useFormId } from "@/components/ui/form";
import { Segments } from "@/components/ui/segments";
import { addDays } from "@/lib/dates";
import { FREQUENCIES, PERIOD, toModel, type ChargeType, type Frequency } from "@/lib/loan-terms";
import { cn } from "@/lib/utils";

/**
 * Asks the server for something shortly after the input stops changing. An answer that arrives
 * after a newer question is ignored. "key" is null when there is nothing to ask.
 */
function useAnswer<T>(key: string | null, ask: () => Promise<T>, wait = 300): { answer: T | null; busy: boolean } {
  const [found, setFound] = useState<{ key: string; answer: T | null } | null>(null);
  const latest = useRef(ask);
  useEffect(() => { latest.current = ask; });
  useEffect(() => {
    if (key === null) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const answer = await latest.current().catch(() => null);
      if (!stale) setFound({ key, answer });
    }, wait);
    return () => { stale = true; clearTimeout(timer); };
  }, [key, wait]);
  // The last answer stays while the next one is on its way, so nothing flickers.
  return { answer: key === null ? null : found?.answer ?? null, busy: key !== null && found?.key !== key };
}

/**
 * For a field whose value React keeps. Someone quick can change it before React has taken over the
 * page, and React would never hear of that change. This tells it, once.
 */
function useEarlyChange(value: string, apply: (typed: string) => void) {
  const field = useRef<HTMLInputElement>(null);
  const latest = useRef({ value, apply });
  useEffect(() => { latest.current = { value, apply }; });
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const typed = field.current?.value;
      if (typed !== undefined && typed !== latest.current.value) latest.current.apply(typed);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return field;
}

/** "Can you lend me money, and if not now, when?" */
export function WhenCanLend({ requestId }: { requestId: string }) {
  const [amount, setAmount] = useState("");
  const typed = amount.trim();
  const field = useEarlyChange(amount, setAmount);
  const { answer, busy } = useAnswer<LendAnswer | { error: string }>(typed || null, () => whenCanLend(typed));
  const [state, action] = useFormAction(saveRequest);
  const formId = useFormId(requestId);
  const good = answer && !("error" in answer) ? answer : null;
  return (
    <div>
      <MoneyField
        ref={field} label="Someone needs" name="ask" id="ask" placeholder="10,000" value={amount} onChange={(e) => setAmount(e.target.value)}
        className="h-14 text-xl tabular-nums sm:text-xl" errors={answer && "error" in answer && !busy ? [answer.error] : undefined}
      />
      <div aria-live="polite" aria-busy={busy} className="pt-6 empty:pt-0 sm:min-h-44">
        {good && (
          <div key={good.headline} className="animate-arrive">
            <p className={cn("text-3xl font-medium tracking-tight sm:text-4xl", good.state === "never" && "text-muted")}>{good.headline}</p>
            <p className="mt-3 max-w-lg text-muted">{good.detail}</p>
            {good.steps.length > 0 && (
              <ul className="mt-4 max-w-md space-y-2 text-sm">
                {good.steps.map((s) => (
                  <li key={s.key} className="flex justify-between gap-4"><span className="min-w-0 truncate">{s.name}</span><span className="text-muted">{s.on}</span><span className="font-medium tabular-nums">{s.amount}</span></li>
                ))}
              </ul>
            )}
            <div className="mt-6"><CopyButton text={good.reply} label="Copy a reply" /></div>
          </div>
        )}
      </div>
      <details className="mt-6">
        <summary className="w-fit cursor-pointer py-1 text-sm text-muted hover:text-foreground">Put them on the waiting list</summary>
        <form action={action} className="mt-4 grid max-w-lg gap-4 sm:grid-cols-2" noValidate>
          <input type="hidden" name="id" value={formId} />
          <TextField label="Who" name="person" maxLength={120} autoComplete="off" defaultValue={state.values?.person} errors={state.fieldErrors?.person} />
          <MoneyField label="How much" name="amount" key={typed} defaultValue={state.values?.amount ?? typed} errors={state.fieldErrors?.amount} />
          <div className="sm:col-span-2"><TextField label="Note (optional)" name="note" maxLength={500} defaultValue={state.values?.note} errors={state.fieldErrors?.note} /></div>
          <div className="space-y-4 sm:col-span-2"><FormNotice state={state} /><SubmitButton variant="outline">Add to the list</SubmitButton></div>
        </form>
      </details>
    </div>
  );
}

const RATES: Record<Exclude<Frequency, "none">, string> = { daily: "1", weekly: "5", monthly: "10" };
const PLANS = FREQUENCIES.filter((f): f is readonly [Exclude<Frequency, "none">, string] & (typeof FREQUENCIES)[number] => f[0] !== "none");

/** Lending a little more, and what it does to the day a goal is reached. */
export function WhatIfSlider({ goals, highest, format }: { goals: { id: string; name: string }[]; highest: number; format: { symbol: string; locale: string } }) {
  const step = highest >= 100_000 ? 5000 : highest >= 20_000 ? 1000 : 500;
  const [amount, setAmount] = useState(Math.max(step, Math.round(highest / 4 / step) * step));
  const field = useEarlyChange(String(amount), (v) => setAmount(Number(v)));
  const [goal, setGoal] = useState("");
  const [frequency, setFrequency] = useState<Exclude<Frequency, "none">>("monthly");
  const [rate, setRate] = useState(RATES.monthly);
  const type: ChargeType = "percent";
  const ready = /^\d{1,3}(\.\d{1,4})?$/.test(rate.trim()) && Number(rate) > 0;
  const values = { principal: String(amount), model: toModel(frequency, type), rate: rate.trim() };
  const { answer, busy } = useAnswer<WhatIfAnswer | null>(ready ? JSON.stringify([goal, values]) : null, () => tryWhatIf(goal || null, values), 180);
  const shown = `${format.symbol}${new Intl.NumberFormat(format.locale).format(amount)}`;
  return (
    <div className="grid gap-x-20 gap-y-10 @4xl:grid-cols-2">
      <div className="space-y-8">
        <div>
          <label htmlFor="extra" className="flex items-baseline justify-between gap-4 text-sm text-muted">
            If I lend this much more <output className="text-3xl font-medium tracking-tight text-foreground tabular-nums">{shown}</output>
          </label>
          <input
            ref={field} id="extra" type="range" min={step} max={highest} step={step} value={amount} onChange={(e) => setAmount(Number(e.target.value))}
            aria-valuetext={shown} className="range mt-5 w-full" style={{ "--at": `${((amount - step) / (highest - step || 1)) * 100}%` } as React.CSSProperties}
          />
        </div>
        <Segments label="How often is interest added?" value={frequency} options={PLANS} onChange={(f) => { setFrequency(f); setRate(RATES[f]); }} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={`Percentage per ${PERIOD[frequency]}`} name="what-rate" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
          {goals.length > 1 && (
            <SelectField label="Goal" name="what-goal" value={goal} onChange={(e) => setGoal(e.target.value)}>
              <option value="">All goals together</option>
              {goals.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </SelectField>
          )}
        </div>
      </div>
      <div aria-live="polite" aria-busy={busy} className="flex flex-col justify-center">
        <p className="text-sm text-muted">The goal is reached</p>
        <p className="mt-2 min-h-14 text-4xl font-medium tracking-tight sm:text-6xl">{answer?.headline ?? "…"}</p>
        <p className="mt-4 min-h-12 max-w-md text-muted">{answer?.detail}</p>
      </div>
    </div>
  );
}

/** Shown under a new loan while it is filled in. */
export function BeforeYouLend({ values }: { values: Record<string, string> | null }) {
  const { answer } = useAnswer<LoanCheck | null>(values ? JSON.stringify([values.principal, values.borrower_id, values.model, values.charge, values.rate, values.on, values.due]) : null, () => checkLoan(values!), 200);
  if (!values || !answer?.lines.length) return null;
  return (
    <section aria-label="Before you lend" className="animate-arrive rounded-lg bg-subtle px-4 py-3 text-sm">
      <p className="font-medium">Before you lend</p>
      <ul className="mt-2 space-y-1.5">
        {answer.lines.map((l) => (
          <li key={l.text} className="flex gap-2.5 text-muted">
            <span className={cn("mt-2 size-1.5 shrink-0 rounded-full", l.warn ? "bg-warning" : "bg-positive")} aria-hidden />
            <span>{l.warn && <span className="sr-only">Take note: </span>}{l.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What closes a loan on a chosen day. */
export function SettleOn({ loanId, today }: { loanId: string; today: string }) {
  const [on, setOn] = useState(today);
  const { answer, busy } = useAnswer<Settlement | { error: string }>(on || null, () => settleOn(loanId, on), 200);
  const good = answer && !("error" in answer) ? answer : null;
  return (
    <div className="grid items-end gap-x-10 gap-y-6 sm:grid-cols-[14rem_1fr]">
      <TextField label="If they pay it all on" name="settle" type="date" min={today} value={on} onChange={(e) => setOn(e.target.value)} errors={answer && "error" in answer ? [answer.error] : undefined} />
      {good && (
        <div aria-live="polite" aria-busy={busy} className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-3xl font-medium tracking-tight tabular-nums">{good.total}</p>
            <p className="text-sm text-muted">{good.principal} of principal and {good.interest} of interest</p>
          </div>
          <CopyButton text={good.reply} label="Copy for them" />
        </div>
      )}
    </div>
  );
}

const BACK = [["Today", 0], ["A week ago", 7], ["A month ago", 30], ["3 months ago", 91], ["A year ago", 365]] as const;

/** Drag back in time, and every figure shows what it was on that day. */
export function Rewind({ first, today, start }: { first: string; today: string; start: Position }) {
  const span = Math.max(Math.round((Date.parse(today) - Date.parse(first)) / 86_400_000), 1);
  const [back, setBack] = useState(0);
  const field = useEarlyChange(String(span - back), (v) => setBack(span - Number(v)));
  const [seen, setSeen] = useState<Record<string, Position>>({ [today]: start });
  const [busy, load] = useTransition();
  const on = addDays(today, -back);
  const wanted = seen[on];
  const [shown, setShown] = useState(start);
  if (wanted && wanted !== shown) setShown(wanted);
  useEffect(() => {
    if (wanted) return;
    const timer = setTimeout(() => load(async () => {
      const position = await positionOn(on).catch(() => null);
      if (position) setSeen((all) => ({ ...all, [on]: position }));
    }), 90);
    return () => clearTimeout(timer);
  }, [on, wanted]);
  const top = Math.max(...Object.values(seen).flatMap((p) => p.sizes), 1);
  return (
    <div>
      <p className="text-4xl font-medium tracking-tight sm:text-6xl" aria-live="polite">{shown.label}</p>
      <input
        ref={field} type="range" min={0} max={span} value={span - back} onChange={(e) => setBack(span - Number(e.target.value))} aria-label="Day"
        aria-valuetext={shown.label} className="range mt-10 w-full" style={{ "--at": `${((span - back) / span) * 100}%` } as React.CSSProperties}
      />
      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1">
        {BACK.filter(([, days]) => days <= span).map(([name, days]) => (
          <button key={name} type="button" onClick={() => setBack(days)} aria-pressed={back === days} className={cn("min-h-9 text-sm transition-colors", back === days ? "text-foreground" : "text-muted hover:text-foreground")}>{name}</button>
        ))}
      </div>
      <dl aria-busy={busy} className="mt-14 grid grid-cols-1 gap-x-16 gap-y-10 @2xl:grid-cols-2">
        {([["Total balance", shown.balance, shown.sizes[0], "bg-chart-b"], ["Owed to you", shown.owed, shown.sizes[1], "bg-chart-a"]] as const).map(([name, text, size, tone]) => (
          <div key={name}>
            <dt className="text-sm text-muted">{name}</dt>
            <dd className="mt-1 text-4xl font-medium tracking-tight tabular-nums">{text}</dd>
            <dd className="mt-4 h-1 bg-subtle" aria-hidden><div className={cn("h-full transition-[width] duration-500 ease-glide", tone)} style={{ width: `${(size / top) * 100}%` }} /></dd>
          </div>
        ))}
        {[["Interest owed", shown.interest], ["Collected until then", shown.collected], ["Open loans", shown.loans]].map(([name, text]) => (
          <div key={name}><dt className="text-sm text-muted">{name}</dt><dd className="mt-1 text-2xl font-medium tracking-tight tabular-nums">{text}</dd></div>
        ))}
      </dl>
    </div>
  );
}

/** Gives the graph the whole screen, for showing it to someone. */
export function PresentButton() {
  const present = () => {
    if (document.fullscreenElement) { document.exitFullscreen(); return; }
    document.querySelector<HTMLElement>("[data-stage]")?.requestFullscreen?.().catch(() => {});
  };
  return <Button type="button" variant="ghost" size="icon" data-present aria-label="Full screen" title="Full screen (F)" onClick={present}><Maximize2 className="size-4" aria-hidden /></Button>;
}
