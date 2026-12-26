"use client";

import { useId, useState, type KeyboardEvent, type PointerEvent } from "react";
import { FILL, smoothPath, type Tick, type Tone } from "@/lib/chart";
import { cn } from "@/lib/utils";

export type ChartSeries = { name: string; tone: Tone; sizes: (number | null)[]; texts: string[]; /** Short versions for the scale. */ tags: string[] };
export type ChartMonth = { key: string; short: string; long: string; year: string };
export type ChartKind = "grouped" | "stacked" | "line";

// Tiny amounts stay visible, and high-contrast modes keep the colors.
const BAR = "min-h-0.5 forced-color-adjust-none";

function Columns({ kind, series, month, top }: { kind: "grouped" | "stacked"; series: ChartSeries[]; month: number; top: number }) {
  const bars = series.filter((s) => s.sizes[month]).map((s) => ({ ...s, height: `${(s.sizes[month]! / top) * 100}%` }));
  if (kind === "stacked") {
    return (
      <div className="flex h-full w-full max-w-6 origin-bottom animate-grow flex-col-reverse gap-0.5">
        {bars.map((b, i) => <div key={b.name} className={cn(BAR, FILL[b.tone], i === bars.length - 1 && "rounded-t-xs")} style={{ height: b.height }} />)}
      </div>
    );
  }
  // Every series keeps its place, so an empty one leaves a gap instead of shifting the others.
  return series.map((s) => {
    const bar = bars.find((b) => b.name === s.name);
    return <div key={s.name} className={cn("max-w-6 flex-1", bar && [BAR, "origin-bottom animate-grow rounded-t-xs", FILL[s.tone]])} style={{ height: bar?.height }} />;
  });
}

function Line({ sizes, top, picked }: { sizes: (number | null)[]; top: number; picked: number | null }) {
  const id = useId();
  const x = (i: number) => ((i + 0.5) / sizes.length) * 100;
  const y = (i: number) => ((sizes[i] ?? 0) / top) * 100;
  const line = smoothPath(sizes.map((_, i) => [x(i), 100 - y(i)]));
  const last = sizes.length - 1;
  const dot = picked ?? last;
  return (
    <>
      {picked !== null && (
        <>
          <span className="absolute inset-y-0 border-l border-dashed border-input" style={{ left: `${x(picked)}%` }} />
          <span className="absolute inset-x-0 border-t border-dashed border-input" style={{ bottom: `${y(picked)}%` }} />
        </>
      )}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full animate-reveal overflow-visible text-chart-a forced-color-adjust-none">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity="0.22" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={`${line} L${x(last)},100 L${x(0)},100 Z`} fill={`url(#${id})`} />
        <path d={line} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <span
        className="absolute size-2.5 -translate-x-1/2 translate-y-1/2 rounded-full bg-chart-a ring-2 ring-card forced-color-adjust-none"
        style={{ left: `${x(dot)}%`, bottom: `${y(dot)}%` }}
      />
    </>
  );
}

function AxisLabels({ months, most, className }: { months: ChartMonth[]; most: number; className: string }) {
  const step = Math.ceil(months.length / most);
  const shown = months.map((m, i) => ({ ...m, i })).filter(({ i }) => (months.length - 1 - i) % step === 0);
  return (
    <div className={className}>
      {shown.map((m, n) => (
        <span key={m.key} className="absolute -translate-x-1/2 text-center" style={{ left: `${((m.i + 0.5) / months.length) * 100}%` }}>
          {m.short}
          {shown[n - 1]?.year !== m.year && <span className="block">{m.year}</span>}
        </span>
      ))}
    </div>
  );
}

/**
 * A chart with one point per month. The figures above it follow the pointer, a tap or the
 * arrow keys, and show the latest month otherwise.
 */
export function MonthChart({ name, kind, months, series, ticks, fill, idle }: {
  name: string; kind: ChartKind; months: ChartMonth[]; series: ChartSeries[]; ticks: Tick[];
  /** Stretches the chart to the height of a panel laid out as a column. */
  fill?: boolean;
  /** Shown above a chart with one series until a month is pointed at, instead of the latest month. */
  idle?: string;
}) {
  const height = fill ? "min-h-52" : "h-44";
  const last = months.length - 1;
  const [choice, setPicked] = useState<number | null>(null);
  const picked = choice === null ? null : Math.min(choice, last);
  const active = picked ?? last;
  const top = ticks[ticks.length - 1].size || 1;

  const pick = (i: number) => setPicked(Math.min(Math.max(i, 0), last));
  const follow = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    pick(Math.floor(((e.clientX - box.left) / box.width) * months.length));
  };
  const step = (e: KeyboardEvent) => {
    const to = { ArrowLeft: active - 1, ArrowDown: active - 1, ArrowRight: active + 1, ArrowUp: active + 1, Home: 0, End: last }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    pick(to);
  };

  return (
    <figure className={cn(fill && "flex flex-1 flex-col")}>
      {idle ? (
        <figcaption className="mb-3 text-sm text-muted">
          {picked === null ? idle : <>{months[picked].long}<span className="ml-2 font-medium text-foreground tabular-nums">{series[0].texts[picked]}</span></>}
        </figcaption>
      ) : (
        <figcaption className="mb-4">
          <p className="text-sm text-muted">{months[active].long}</p>
          <ul className="mt-1 flex flex-wrap gap-x-5 gap-y-1">
            {series.map((s) => (
              <li key={s.name} className="flex items-center gap-2 text-sm">
                {series.length > 1 && <span className={cn("size-2 forced-color-adjust-none", FILL[s.tone])} aria-hidden />}
                <span className="font-medium tabular-nums">{s.texts[active]}</span>
                <span className="text-muted">{s.name}</span>
              </li>
            ))}
          </ul>
        </figcaption>
      )}

      <div className={cn("grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 pt-2 text-xs leading-4 text-muted", fill && "flex-1 grid-rows-[minmax(0,1fr)_auto]")}>
        <div
          role="slider" tabIndex={0} aria-label={`${name}, by month`}
          aria-valuemin={1} aria-valuemax={months.length} aria-valuenow={active + 1}
          aria-valuetext={`${months[active].long}: ${series.map((s) => `${s.name} ${s.texts[active]}`).join(", ")}`}
          onPointerDown={follow} onPointerMove={follow} onKeyDown={step} onBlur={() => setPicked(null)}
          onPointerLeave={(e) => e.pointerType === "mouse" && setPicked(null)}
          className={cn("relative touch-pan-y", height)}
        >
          {kind !== "line" && picked !== null && (
            <span className="absolute inset-y-0 rounded-sm bg-subtle" style={{ left: `${(picked / months.length) * 100}%`, width: `${100 / months.length}%` }} />
          )}
          {ticks.map((t) => <span key={t.size} className={cn("absolute inset-x-0 border-t")} style={{ bottom: `${(t.size / top) * 100}%` }} />)}
          {kind === "line" ? <Line sizes={series[0].sizes} top={top} picked={picked} /> : (
            <div className="absolute inset-0 flex">
              {months.map((m, i) => (
                <div key={m.key} className="flex h-full min-w-0 flex-1 justify-center">
                  <div className="flex h-full w-3/4 items-end justify-center gap-0.5">
                    <Columns kind={kind} series={series} month={i} top={top} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className={cn("relative flex flex-col-reverse justify-between tabular-nums", height)} aria-hidden>
          {ticks.map((t) => <span key={t.size} className="flex h-0 items-center">{t.label}</span>)}
          {kind === "line" && picked !== null && (
            <span className="absolute left-0 translate-y-1/2 rounded bg-tag px-1.5 py-0.5 font-medium whitespace-nowrap text-white" style={{ bottom: `${((series[0].sizes[picked] ?? 0) / top) * 100}%` }}>
              {series[0].tags[picked]}
            </span>
          )}
        </div>
        <div className="relative mt-2 h-8" aria-hidden>
          <AxisLabels months={months} most={6} className="sm:hidden" />
          <AxisLabels months={months} most={12} className="hidden sm:block" />
        </div>
      </div>

      <details className="mt-3 text-sm">
        <summary className="w-fit cursor-pointer py-1 text-muted hover:text-foreground">Show as table</summary>
        <div className="mt-2 overflow-x-auto" role="region" aria-label={`${name} table`} tabIndex={0}>
          <table className="w-full tabular-nums">
            <thead className="text-muted">
              <tr>
                <th scope="col" className="py-2 text-left font-normal">Month</th>
                {series.map((s) => <th key={s.name} scope="col" className="py-2 pl-4 text-right font-normal">{s.name}</th>)}
              </tr>
            </thead>
            <tbody>
              {months.map((m, i) => (
                <tr key={m.key} className="transition-colors hover:bg-subtle">
                  <th scope="row" className="py-2 text-left font-normal whitespace-nowrap">{m.long}</th>
                  {series.map((s) => <td key={s.name} className="py-2 pl-4 text-right whitespace-nowrap">{s.texts[i]}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
