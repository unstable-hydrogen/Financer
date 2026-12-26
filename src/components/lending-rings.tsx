import { Rings } from "@/components/ring";
import { FILL } from "@/lib/chart";
import { getFormat } from "@/lib/format";
import { percentOf } from "@/lib/money";
import { cn } from "@/lib/utils";

/** How much of the money lent has come back, and how much of the charges, with what is still owed. */
export async function LendingRings({ lent, recovered, accrued, collected, owed, big, className }: {
  lent: string; recovered: string; accrued: string; collected: string; owed: string; big?: boolean; className?: string;
}) {
  const { money } = await getFormat();
  const rings = [
    { tone: "a" as const, name: "Principal recovered", percent: percentOf(recovered, lent) },
    ...(accrued === "0.00" ? [] : [{ tone: "b" as const, name: "Charges collected", percent: percentOf(collected, accrued) }]),
  ];
  return (
    <div className={cn("flex flex-wrap items-center justify-center gap-x-8 gap-y-5", className)}>
      <Rings rings={rings} className={big ? "size-64 sm:size-96" : undefined}>
        <span className="text-xs text-muted">Still owed</span>
        <span className={cn("mt-0.5 font-medium", big ? "text-3xl sm:text-4xl" : "max-w-28 text-lg leading-6")}>{money(owed)}</span>
      </Rings>
      <ul className="space-y-3 text-sm">
        {rings.map((r) => (
          <li key={r.name} className="flex items-start gap-3">
            <span className={cn("mt-2.5 size-2 forced-color-adjust-none", FILL[r.tone])} aria-hidden />
            <span><span className="block text-lg font-medium">{r.percent}%</span><span className="text-muted">{r.name}</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}
