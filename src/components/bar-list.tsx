import type { ReactNode } from "react";
import { FILL, toSize, type Tone } from "@/lib/chart";
import { cn } from "@/lib/utils";

export type BarRow = {
  key: string; title: ReactNode; value: string; note?: ReactNode;
  bars: { tone: Tone; value: string }[];
};

/** Compares amounts. Every value is also written out, so nothing depends on color or hovering. */
export function BarList({ rows, legend }: { rows: BarRow[]; legend?: { name: string; tone: Tone }[] }) {
  const top = Math.max(...rows.flatMap((r) => r.bars.map((b) => toSize(b.value)))) || 1;
  return (
    <div className="text-sm">
      {legend && (
        <ul className="mb-4 flex flex-wrap gap-x-5 gap-y-1 text-muted">
          {legend.map((l) => (
            <li key={l.name} className="flex items-center gap-2">
              <span className={cn("size-2.5 rounded-sm forced-color-adjust-none", FILL[l.tone])} aria-hidden />{l.name}
            </li>
          ))}
        </ul>
      )}
      <ul className="space-y-5">
        {rows.map((r) => (
          <li key={r.key}>
            <div className="flex items-baseline justify-between gap-4">
              <span className="min-w-0 truncate font-medium">{r.title}</span>
              <span className="shrink-0 font-medium tabular-nums">{r.value}</span>
            </div>
            <div className="my-1.5 space-y-0.5" aria-hidden>
              {r.bars.map((b, i) => (
                <div
                  key={i} className={cn("h-2 rounded-r forced-color-adjust-none", toSize(b.value) > 0 && "min-w-0.5", FILL[b.tone])}
                  style={{ width: `${(toSize(b.value) / top) * 100}%` }}
                />
              ))}
            </div>
            {r.note && <p className="text-muted tabular-nums">{r.note}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}
