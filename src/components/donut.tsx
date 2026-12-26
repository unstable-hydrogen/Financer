"use client";

import { useState } from "react";
import Link from "@/components/ui/link";
import { FILL, INK, ROUND_ORDER, type Tone } from "@/lib/chart";
import { cn } from "@/lib/utils";

export type DonutSlice = { key: string; name: string; tone: Tone; size: number; text: string; share: string; href?: string };

const GAP = 0.9; // percent of the circle left open between two parts

/**
 * A circle split into parts. The list beside it gives every name, amount and share as text, so
 * the circle only adds the picture. Pointing at a part, in either place, shows it in the middle.
 */
export function Donut({ slices, total, caption, beside = false }: {
  slices: DonutSlice[]; total: string; caption: string;
  /** Puts the list next to the circle where there is room. */
  beside?: boolean;
}) {
  const [active, setActive] = useState<string | null>(null);
  const shown = slices.find((s) => s.key === active);
  const whole = slices.reduce((sum, s) => sum + s.size, 0) || 1;
  // The list goes by size. The circle goes by color, so that similar ones never touch.
  const round = slices.toSorted((x, y) => ROUND_ORDER.indexOf(x.tone) - ROUND_ORDER.indexOf(y.tone));
  const parts = round.map((s, i) => {
    const before = round.slice(0, i).reduce((sum, x) => sum + x.size, 0);
    const length = (s.size / whole) * 100;
    return { ...s, start: (before / whole) * 100, length: slices.length === 1 ? 100 : Math.max(length - GAP, 0.6) };
  });
  const middle = shown?.text ?? total;
  return (
    <div className="@container">
      <div className={cn("flex flex-col items-center gap-6", beside && "@md:flex-row @md:gap-8")}>
        <div className="relative size-44 shrink-0">
          <svg viewBox="0 0 120 120" className="size-full -rotate-90 forced-color-adjust-none" aria-hidden>
            <circle cx="60" cy="60" r="52" fill="none" strokeWidth="9" className="stroke-subtle" />
            {parts.map((p) => (
              <circle
                key={p.key} cx="60" cy="60" r="52" fill="none" stroke="currentColor" strokeWidth={active === p.key ? 12 : 9} pathLength="100"
                strokeDasharray={`${p.length} ${100 - p.length}`} strokeDashoffset={-p.start}
                onPointerEnter={() => setActive(p.key)} onPointerLeave={() => setActive(null)}
                className={cn("animate-sweep transition-[opacity,stroke-width] duration-200", INK[p.tone], active && active !== p.key && "opacity-30")}
              />
            ))}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-7 text-center">
            <span className="max-w-full truncate text-xs text-muted">{shown?.name ?? caption}</span>
            <span className={cn("mt-0.5 font-medium", middle.length > 13 ? "text-sm" : middle.length > 10 ? "text-base" : "text-lg")}>{middle}</span>
            {shown && <span className="text-xs text-muted">{shown.share}%</span>}
          </div>
        </div>
        <ul className="w-full min-w-0 flex-1 text-sm">
          {slices.map((s) => (
            <li
              key={s.key} onPointerEnter={() => setActive(s.key)} onPointerLeave={() => setActive(null)}
              className={cn("row flex min-h-9 items-center gap-3", active && active !== s.key && "text-muted")}
            >
              <span className={cn("size-2 shrink-0 forced-color-adjust-none", FILL[s.tone])} aria-hidden />
              <span className="min-w-0 flex-1 truncate">
                {s.href ? <Link href={s.href} className="underline-offset-4 hover:underline">{s.name}</Link> : s.name}
              </span>
              <span className="shrink-0 font-medium tabular-nums">{s.text}</span>
              <span className="w-12 shrink-0 text-right text-muted tabular-nums">{s.share}%</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
