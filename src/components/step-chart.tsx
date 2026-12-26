"use client";

import { useId, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Tick } from "@/lib/chart";
import { cn } from "@/lib/utils";

/** A moment at which an amount changed. "at" and "size" are only for drawing. */
export type StepPoint = { key: string; at: number; label: string; size: number; text: string; note: string; mark?: "in" | "out" };

/** An amount that stays the same until something happens, so the line has steps and never a slope. */
export function StepChart({ name, points, ticks, until, className }: { name: string; points: StepPoint[]; ticks: Tick[]; until: number; className?: string }) {
  const [choice, setChoice] = useState<number | null>(null);
  const id = useId();
  const last = points.length - 1;
  const picked = choice === null ? null : Math.min(choice, last);
  const active = points[picked ?? last];
  const top = ticks[ticks.length - 1].size || 1;
  const from = points[0].at;
  const x = (at: number) => ((at - from) / (until - from || 1)) * 100;
  const y = (size: number) => 100 - (Math.max(size, 0) / top) * 100;
  const line = `${points.map((p, i) => (i ? `H${x(p.at).toFixed(3)} V${y(p.size).toFixed(3)}` : `M0,${y(p.size).toFixed(3)}`)).join(" ")} H100`;
  const pick = (i: number) => setChoice(Math.min(Math.max(i, 0), last));
  const follow = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const at = from + ((e.clientX - box.left) / box.width) * (until - from);
    pick(points.findLastIndex((p) => p.at <= at));
  };
  const step = (e: KeyboardEvent) => {
    const now = picked ?? last;
    const to = { ArrowLeft: now - 1, ArrowDown: now - 1, ArrowRight: now + 1, ArrowUp: now + 1, Home: 0, End: last }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    pick(to);
  };
  return (
    <figure className={cn("flex flex-col", className)}>
      <figcaption className="mb-6 min-h-16">
        <p className="text-sm text-muted">{active.label}</p>
        <p className="mt-0.5 text-2xl font-medium tracking-tight tabular-nums">{active.text}</p>
        <p className="text-sm text-muted">{active.note}</p>
      </figcaption>
      <div className="grid min-h-56 flex-1 grid-cols-[minmax(0,1fr)_auto] gap-x-2 text-xs text-muted">
        <div
          role="slider" tabIndex={0} aria-label={name} aria-valuemin={1} aria-valuemax={points.length} aria-valuenow={(picked ?? last) + 1}
          aria-valuetext={`${active.label}: ${active.text}. ${active.note}`} className="relative touch-pan-y"
          onPointerDown={follow} onPointerMove={follow} onKeyDown={step} onBlur={() => setChoice(null)}
          onPointerLeave={(e) => e.pointerType === "mouse" && setChoice(null)}
        >
          {ticks.map((t) => <span key={t.size} className="absolute inset-x-0 border-t" style={{ bottom: `${(t.size / top) * 100}%` }} />)}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full animate-reveal overflow-visible text-chart-a forced-color-adjust-none" aria-hidden>
            <defs>
              <linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity="0.22" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient>
            </defs>
            <path d={`${line} V100 H0 Z`} fill={`url(#${id})`} />
            <path d={line} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </svg>
          {picked !== null && <span className="absolute inset-y-0 border-l border-dashed border-input" style={{ left: `${x(active.at)}%` }} />}
          {points.map((p, i) => (p.mark || i === picked) && (
            <span
              key={p.key} style={{ left: `${x(p.at)}%`, top: `${y(p.size)}%` }}
              className={cn("absolute -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-background forced-color-adjust-none", i === picked ? "size-3" : "size-2", p.mark === "in" ? "bg-chart-b" : "bg-chart-a")}
            />
          ))}
        </div>
        <div className="relative flex w-12 flex-col-reverse justify-between tabular-nums" aria-hidden>
          {ticks.map((t) => <span key={t.size} className="flex h-0 items-center">{t.label}</span>)}
        </div>
      </div>
    </figure>
  );
}
