"use client";

import { useState, type CSSProperties, type PointerEvent } from "react";
import { FILL, type Tone } from "@/lib/chart";
import { cn } from "@/lib/utils";

/** size is only for the height of the bar. Every amount shown was formatted from its exact value. */
export type SolidBar = { key: string; name: string; tone: Tone; size: number; text: string;
  facts: { name: string; value: string; tone?: Tone }[];
  /** An amount that stands on top of the rest of the bar, and is part of its size. */
  upper?: { tone: Tone; size: number };
};

const color = (tone: Tone) => `var(--chart-${tone})`;
/** Mixed instead of using a filter or opacity, which would press the bar flat. */
const quiet = (tone: Tone) => `color-mix(in srgb, ${color(tone)} 38%, var(--background))`;
const TALLEST = 60; // percent of the stage, which leaves room for the details above the bars

/**
 * A few amounts as solid bars, built from real faces in CSS 3D. They share one scale and one
 * angle, so their heights can be compared. The scene turns a little with the pointer.
 */
export function BalanceBars({ label, bars }: { label: string; bars: SolidBar[] }) {
  const [active, setActive] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const top = Math.max(...bars.map((b) => b.size)) || 1;
  const shown = bars.find((b) => b.key === active);
  const follow = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const box = e.currentTarget.getBoundingClientRect();
    setTurn(((e.clientX - box.left) / box.width - 0.5) * 16);
  };
  return (
    <figure aria-label={label} className="relative">
      <div
        onPointerMove={follow} onPointerLeave={(e) => { if (e.pointerType === "mouse") { setTurn(0); setActive(null); } }}
        className="grid h-[27rem] lg:h-[clamp(27rem,calc(100svh-15rem),42rem)]" style={{ gridTemplateColumns: `repeat(${bars.length}, minmax(0, 1fr))` }}
      >
        {bars.map((b) => {
          const height = Math.max((b.size / top) * TALLEST, 0.8);
          const paint = active && active !== b.key ? quiet : color;
          const upper = b.upper && b.upper.size > 0 && { "--upper": paint(b.upper.tone), "--split": `${(b.upper.size / b.size) * 100}%` };
          return (
            <button
              key={b.key} type="button" aria-label={`${b.name}: ${b.text}`} aria-describedby={active === b.key ? "bar-details" : undefined}
              onPointerEnter={() => setActive(b.key)} onFocus={() => setActive(b.key)} onBlur={() => setActive(null)} onClick={() => setActive(b.key)}
              className="relative flex h-full flex-col items-center justify-end rounded-lg pb-24"
              style={{ "--w": "clamp(3.25rem, 17cqw, 7.5rem)", "--tone": paint(b.tone), "--turn": `${turn}deg`, ...upper } as CSSProperties}
            >
              <span className="flex w-full flex-1 items-end justify-center [perspective-origin:50%_100%] [perspective:5000px]" aria-hidden>
                <span data-bar={b.key} className="solid forced-color-adjust-none" style={{ height: `${height}%` }}>
                  <span className="solid-shade" /><span className="solid-side" /><span className="solid-top" /><span className="solid-front" />
                </span>
              </span>
              <span className="absolute inset-x-0 bottom-0 text-center">
                <span className="flex items-center justify-center gap-1.5 text-xs text-muted sm:gap-2 sm:text-sm">
                  <span className="flex shrink-0 flex-col" aria-hidden>
                    {b.upper && <span className={cn("size-2 forced-color-adjust-none", FILL[b.upper.tone])} />}
                    <span className={cn("size-2 forced-color-adjust-none", FILL[b.tone])} />
                  </span>
                  {b.name}
                </span>
                <span className="mt-0.5 block text-base font-medium tracking-tight tabular-nums sm:text-lg">{b.text}</span>
              </span>
            </button>
          );
        })}
      </div>
      {shown && (
        <div
          id="bar-details" role="tooltip" data-testid="bar-details"
          className={cn("pointer-events-none absolute top-0 z-10 w-60 animate-fade-in rounded-lg bg-card p-4 text-sm shadow-float", { 0: "left-0", [bars.length - 1]: "right-0" }[bars.indexOf(shown)] ?? "left-1/2 -translate-x-1/2")}
        >
          <p className="mb-2 font-medium">{shown.name}</p>
          <dl className="space-y-1.5 tabular-nums">
            {shown.facts.map(({ name, value, tone }) => (
              <div key={name} className="flex items-center gap-2">
                {tone && <span className={cn("size-2 shrink-0 forced-color-adjust-none", FILL[tone])} aria-hidden />}
                <dt className="flex-1 text-muted">{name}</dt><dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </figure>
  );
}
