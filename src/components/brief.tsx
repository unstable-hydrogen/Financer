import { ArrowRight } from "lucide-react";
import Link from "@/components/ui/link";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import { lendingLine } from "@/lib/lending-line";
import type { Brief as Facts } from "@/lib/types";
import { cn } from "@/lib/utils";

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The day in up to three short lines: what is due, what happened, and what is free to lend. */
export async function Brief() {
  const [{ money }, [b], line] = await Promise.all([getFormat(), read<Facts>("daily_brief"), lendingLine()]);
  if (!b.first_record) return null;
  const due = [
    b.overdue_count > 0 && `${money(b.overdue)} is late, from ${count(b.overdue_count, "payment")}`,
    b.due_today_count > 0 && `${money(b.due_today)} is due today`,
    b.reminders_today > 0 && count(b.reminders_today, "reminder"),
  ].filter(Boolean);
  const news = [
    b.received_today !== "0.00" ? `${money(b.received_today)} came in today` : b.received_yesterday !== "0.00" && `${money(b.received_yesterday)} came in yesterday`,
    b.interest_today !== "0.00" && `${money(b.interest_today)} of interest was added today`,
  ].filter(Boolean);
  const items = [
    { name: "Today", href: b.overdue_count > 0 || b.due_today_count > 0 ? "/collections" : "/reminders", text: due.length ? due.join(". ") : "Nothing is due", late: b.overdue_count > 0 },
    { name: "New", href: "/story", text: news.length ? news.join(". ") : "Nothing new since yesterday" },
    { name: "Free to lend", href: "/plan", text: `${line.free}${line.next ? `. Next: ${line.next.amount} ${line.next.on === "today" ? "today" : `on ${line.next.on}`}` : ""}` },
  ];
  return (
    <ul aria-label="Today in short" className="grid gap-x-12 gap-y-1 @3xl:grid-cols-3">
      {items.map((i) => (
        <li key={i.name}>
          <Link href={i.href} className="row group flex items-center gap-3 py-2 text-sm">
            <span className="min-w-0 flex-1"><span className={cn("block text-xs", i.late ? "text-danger" : "text-muted")}>{i.name}</span><span className="block">{i.text}</span></span>
            <ArrowRight className="size-4 shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
