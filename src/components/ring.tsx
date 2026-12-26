import type { ReactNode } from "react";
import { INK, type Tone as ChartTone } from "@/lib/chart";
import { cn } from "@/lib/utils";

/** White is for rings on a colored card. */
type Tone = ChartTone | "white";
const clamp = (percent: string) => Math.min(Math.max(Number(percent), 0), 100); // for layout, not money

function Arc({ percent, tone, radius, width }: { percent: string; tone: Tone; radius: number; width: number }) {
  const length = clamp(percent);
  const circle = { cx: 50, cy: 50, r: radius, fill: "none", stroke: "currentColor", strokeWidth: width };
  return (
    <g className={tone === "white" ? "text-white" : INK[tone]}>
      <circle {...circle} opacity="0.16" />
      {length > 0 && <circle {...circle} pathLength="100" strokeDasharray={`${length} 100`} strokeLinecap="round" className="animate-sweep transition-[stroke-dasharray] duration-700" />}
    </g>
  );
}

/** Progress towards a whole, as a circle. The figure it stands for must also appear as text. */
export function Ring({ label, percent, tone = "a", className = "size-16", width = 6, children }: {
  label: string; percent: string; tone?: Tone; className?: string; width?: number; children?: ReactNode;
}) {
  return (
    <div
      role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={clamp(percent)}
      className={cn("relative shrink-0", className)}
    >
      <svg viewBox="0 0 100 100" className="size-full -rotate-90 forced-color-adjust-none" aria-hidden>
        <Arc percent={percent} tone={tone} radius={50 - width / 2} width={width} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}

/** Two or three measures of the same thing, one circle inside the other. Each also appears as text. */
export function Rings({ rings, className = "size-44", children }: {
  rings: { percent: string; tone: Tone }[]; className?: string; children?: ReactNode;
}) {
  const width = 5;
  return (
    <div className={cn("relative shrink-0", className)}>
      <svg viewBox="0 0 100 100" className="size-full -rotate-90 forced-color-adjust-none" aria-hidden>
        {rings.map((r, i) => <Arc key={i} percent={r.percent} tone={r.tone} radius={50 - width / 2 - i * (width + 3)} width={width} />)}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}
