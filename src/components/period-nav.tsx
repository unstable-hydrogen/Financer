import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import type { Period } from "@/lib/dates";

const CURRENT = { day: "Today", week: "This week", month: "This month" };

/** Moves a page to the previous or next day, week or month. */
export function PeriodNav({ name, unit, previous, next, today }: {
  name: string; unit: Period; previous: string;
  /** Left out when there is nothing to see in the future. */
  next?: string;
  /** Link back to the current period, when another one is shown. */
  today?: string;
}) {
  return (
    <div className="flex items-center gap-1">
      <Button asChild variant="ghost" size="icon">
        <Link href={previous} aria-label={`Previous ${unit}`}><ChevronLeft className="size-5" aria-hidden /></Link>
      </Button>
      <h2 className="text-center text-sm font-medium tabular-nums" aria-live="polite">{name}</h2>
      {next ? (
        <Button asChild variant="ghost" size="icon">
          <Link href={next} aria-label={`Next ${unit}`}><ChevronRight className="size-5" aria-hidden /></Link>
        </Button>
      ) : <Button variant="ghost" size="icon" disabled aria-label={`Next ${unit}`}><ChevronRight className="size-5" aria-hidden /></Button>}
      {today && <Button asChild variant="outline"><Link href={today}>{CURRENT[unit]}</Link></Button>}
    </div>
  );
}
