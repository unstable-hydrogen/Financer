import type { Metadata } from "next";
import { PeriodNav } from "@/components/period-nav";
import Link from "@/components/ui/link";
import { PageHeader, Panel, TextLink } from "@/components/ui/page";
import { shortMoney, toSize } from "@/lib/chart";
import { addDays, monthName, periodRange, weekday } from "@/lib/dates";
import { read } from "@/lib/db";
import { date as dateField } from "@/lib/fields";
import { getFormat } from "@/lib/format";
import { sumMoney } from "@/lib/money";
import type { Collection, Receipt, Reminder } from "@/lib/types";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Calendar" };

const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export default async function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  const [query, { money, date, today, currency }] = await Promise.all([searchParams, getFormat()]);
  const wanted = dateField.safeParse(query.date);
  const chosen = wanted.success && wanted.data >= "2000-01-01" ? wanted.data : today;
  const { from, to } = periodRange("month", chosen);
  const [first, last] = [periodRange("week", from).from, periodRange("week", to).to];
  const [expected, receipts, reminders] = await Promise.all([
    read<Collection>("collections_list", { p_from: first, p_to: last }), read<Receipt>("receipts", { p_from: first, p_to: last, p_limit: 500 }), read<Reminder>("reminders_list"),
  ]);
  const days: string[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) days.push(d);
  const on = (d: string) => {
    const due = expected.filter((c) => c.expected_on === d && c.pending !== "0.00");
    return { due, late: due.some((c) => c.status === "overdue"), got: receipts.filter((r) => r.paid_on === d), todo: reminders.filter((r) => r.status === "pending" && r.due_on === d) };
  };
  const picked = on(chosen);
  const total = (amounts: string[]) => sumMoney(amounts);
  return (
    <div data-wide>
      <PageHeader title="Calendar" description="Money expected, received and late, day by day." />
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
          {[["bg-chart-a", "Expected"], ["bg-chart-b", "Received"], ["bg-danger", "Late"], ["bg-input", "Reminder"]].map(([tone, name]) => <li key={name} className="flex items-center gap-2"><span className={cn("size-2 forced-color-adjust-none", tone)} aria-hidden />{name}</li>)}
        </ul>
        <PeriodNav
          name={monthName(from)} unit="month" previous={`/calendar?date=${periodRange("month", addDays(from, -1)).from}`} next={`/calendar?date=${addDays(to, 1)}`}
          today={today < from || today > to ? "/calendar" : undefined}
        />
      </div>
      <div className="grid grid-cols-1 gap-x-16 gap-y-12 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <table className="w-full table-fixed border-separate border-spacing-1">
          <caption className="sr-only">{monthName(from)}</caption>
          <thead><tr>{WEEK.map((w) => <th key={w} scope="col" abbr={w} className="pb-2 text-left text-xs font-normal text-muted">{w.slice(0, 3)}</th>)}</tr></thead>
          <tbody>
            {Array.from({ length: days.length / 7 }, (_, w) => (
              <tr key={days[w * 7]}>
                {days.slice(w * 7, w * 7 + 7).map((d) => {
                  const { due, late, got, todo } = on(d);
                  const words = [due.length > 0 && `${money(total(due.map((c) => c.pending)))} ${late ? "late" : "expected"}`, got.length > 0 && `${money(total(got.map((r) => r.amount)))} received`, todo.length > 0 && `${todo.length} ${todo.length === 1 ? "reminder" : "reminders"}`].filter(Boolean);
                  return (
                    <td key={d} className="p-0">
                      <Link
                        href={`/calendar?date=${d}`} scroll={false} aria-current={d === chosen ? "date" : undefined}
                        className={cn("flex h-16 flex-col justify-between rounded-lg p-2 text-xs transition-colors sm:h-24 xl:h-28", d === chosen ? "bg-accent" : "bg-subtle/60 hover:bg-subtle", (d < from || d > to) && "bg-transparent text-muted")}
                      >
                        <span className={cn("tabular-nums", d === today && "font-semibold text-primary")}>{Number(d.slice(8))}<span className="sr-only"> {monthName(d)}, {weekday(d)}{words.length ? `: ${words.join(", ")}` : ""}</span>{todo.length > 0 && <span className="ml-1.5 inline-block size-1.5 rounded-full bg-input align-middle" aria-hidden />}</span>
                        <span className="space-y-0.5" aria-hidden>
                          {[[got.map((r) => r.amount), "bg-chart-b"], [due.map((c) => c.pending), late ? "bg-danger" : "bg-chart-a"]].map(([amounts, tone]) => amounts.length > 0 && (
                            <span key={tone as string} className="flex items-center gap-1.5">
                              <span className={cn("size-2 shrink-0 forced-color-adjust-none", tone)} /><span className="hidden truncate tabular-nums sm:inline">{shortMoney(toSize(total(amounts as string[])), currency)}</span>
                            </span>
                          ))}
                        </span>
                      </Link>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <Panel title={`${weekday(chosen)}, ${date(chosen)}`} className="mb-0">
          {picked.due.length + picked.got.length + picked.todo.length === 0 ? <p className="text-sm text-muted">Nothing on this day.</p> : (
            <ul className="space-y-5 text-sm">
              {picked.due.map((c) => <Entry key={c.collection_id ?? c.loan_id} href={`/lending/loans/${c.loan_id}`} name={c.borrower_name} detail={c.status === "overdue" ? "Late" : "Expected"} amount={money(c.pending)} late={c.status === "overdue"} />)}
              {picked.got.map((r) => <Entry key={r.id} href={`/lending/loans/${r.loan_id}`} name={r.borrower_name} detail="Received" amount={money(r.amount)} />)}
              {picked.todo.map((r) => <Entry key={r.id} href={`/reminders/${r.id}`} name={r.title} detail="Reminder" />)}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

function Entry({ href, name, detail, amount, late }: { href: string; name: string; detail: string; amount?: string; late?: boolean }) {
  return (
    <li className="flex justify-between gap-4">
      <span className="min-w-0"><span className="block truncate"><TextLink href={href}>{name}</TextLink></span><span className={late ? "text-danger" : "text-muted"}>{detail}</span></span>
      {amount && <span className="font-medium tabular-nums">{amount}</span>}
    </li>
  );
}
