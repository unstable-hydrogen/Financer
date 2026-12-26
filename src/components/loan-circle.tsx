"use client";

import { useId, useState, type PointerEvent } from "react";
import { FILL, INK } from "@/lib/chart";
import { cn } from "@/lib/utils";

export type CircleDetail = { title: string; amount: string; facts: [string, string][] };
/** size is only for drawing. Every amount shown is text that was formatted from the exact value. */
export type CirclePart = CircleDetail & { key: string; size: number };

const GAP = 0.9; // percent of the circle left open between two pieces
const SMALLEST = 2.5; // percent of the circle a charge needs to be easy to point at

/**
 * What a loan adds up to: principal in one color, interest in the other, with the total inside.
 * Each charge is its own piece while there is room. Pointing at a piece shows what it is and when
 * it was added. The ledger lists the same charges as text, so the drawing itself is hidden from
 * screen readers.
 */
export function LoanCircle({ total, left, principal, interest, charges }: {
  total: string; left?: string; principal: CirclePart; interest: CirclePart & { share: string; rest: string }; charges: CirclePart[];
}) {
  const [active, setActive] = useState<string | null>(null);
  const mask = useId();
  const whole = principal.size + interest.size || 1;
  const apart = charges.length > 0 && charges.every((c) => (c.size / whole) * 100 >= SMALLEST);
  const drawn = [
    { ...principal, tone: "a" as const },
    ...(apart ? charges : interest.size > 0 ? [interest] : []).map((c) => ({ ...c, tone: "b" as const })),
  ];
  const pieces = drawn.map((p, i) => {
    const length = (p.size / whole) * 100;
    return {
      ...p, length: drawn.length === 1 ? 100 : Math.max(length - GAP, 0.6),
      start: (drawn.slice(0, i).reduce((sum, x) => sum + x.size, 0) / whole) * 100,
    };
  });
  const shown = [principal, interest, ...charges].find((p) => p.key === active);
  const lit = (p: { key: string; tone: "a" | "b" }) => active === p.key || (active === interest.key && p.tone === "b");
  // A finger leaves the screen after every tap, so only a mouse clears the details.
  const point = (key: string) => ({
    onPointerEnter: () => setActive(key),
    onPointerLeave: (e: PointerEvent) => { if (e.pointerType === "mouse") setActive(null); },
  });
  return (
    <div className="flex flex-col items-center gap-5">
      <div className="relative size-56 shrink-0">
        <svg viewBox="0 0 120 120" className="size-full -rotate-90 forced-color-adjust-none" aria-hidden data-testid="loan-circle">
          {/* Uncovers the whole circle in one turn, so it fills up like a loading ring. */}
          <mask id={mask} maskUnits="userSpaceOnUse" x="0" y="0" width="120" height="120">
            <circle cx="60" cy="60" r="52" fill="none" stroke="white" strokeWidth="16" pathLength="100" strokeDasharray="100 100" className="animate-sweep" />
          </mask>
          <circle cx="60" cy="60" r="52" fill="none" strokeWidth="8" className="stroke-subtle" />
          <g mask={`url(#${mask})`}>
            {pieces.map((p) => (
              <circle
                key={p.key} cx="60" cy="60" r="52" fill="none" stroke="currentColor" strokeWidth={lit(p) ? 11 : 8} pathLength="100"
                strokeDasharray={`${p.length} ${100 - p.length}`} strokeDashoffset={-p.start} {...point(p.key)}
                className={cn("transition-[opacity,stroke-width] duration-200", INK[p.tone], active && !lit(p) && "opacity-30")}
              />
            ))}
          </g>
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-9 text-center">
          <span className="text-xs text-muted">Total so far</span>
          <span className={cn("mt-0.5 font-medium", total.length > 13 ? "text-base" : total.length > 9 ? "text-xl" : "text-3xl")}>{total}</span>
          {left && <span className="mt-0.5 text-xs text-muted">{left}</span>}
        </div>
      </div>
      <ul className="w-full text-sm">
        {([[principal, "a", interest.rest], [interest, "b", interest.share]] as const).map(([p, tone, share]) => (
          <li key={p.key}>
            <button
              type="button" {...point(p.key)} onFocus={() => setActive(p.key)} onBlur={() => setActive(null)} onClick={() => setActive(p.key)}
              className={cn("flex min-h-10 w-full row items-center gap-3 text-left")}
            >
              <span className={cn("size-2 shrink-0 forced-color-adjust-none", FILL[tone])} aria-hidden />
              <span className="flex-1">{p.title}</span>
              <span className="font-medium tabular-nums">{p.amount}</span>
              <span className="w-12 text-right text-muted tabular-nums">{share}%</span>
            </button>
          </li>
        ))}
      </ul>
      {/* Tall enough for the longest details, so that the page doesn't jump. */}
      <div className="min-h-44 w-full py-3 text-sm" aria-live="polite" data-testid="loan-circle-details">
        {shown ? (
          <>
            <p className="flex justify-between gap-4 font-medium"><span>{shown.title}</span><span className="tabular-nums">{shown.amount}</span></p>
            <dl className="mt-2 space-y-1">
              {shown.facts.map(([name, value]) => (
                <div key={name} className="flex justify-between gap-4"><dt className="shrink-0 text-muted">{name}</dt><dd className="text-right">{value}</dd></div>
              ))}
            </dl>
          </>
        ) : <p className="text-muted">Point at or tap a part of the circle to see its details.</p>}
      </div>
    </div>
  );
}
