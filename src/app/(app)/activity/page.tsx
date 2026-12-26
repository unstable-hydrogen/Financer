import type { Metadata } from "next";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { Empty, PageHeader, Panel, RowLink } from "@/components/ui/page";
import { catchUp } from "@/lib/catch-up";
import { read } from "@/lib/db";
import { date as dateField, optionalMoney } from "@/lib/fields";
import { getFormat } from "@/lib/format";
import type { Activity } from "@/lib/types";

export const metadata: Metadata = { title: "Activity" };

const KINDS: Record<Activity["kind"], string> = {
  lent: "Lent", owing: "Owing", interest: "Interest added", repayment: "Repayment", waiver: "Written off", correction: "Correction", saved: "Saved", withdrawn: "Taken from savings",
  moved: "Moved between goals", invested: "Investment", income: "Income", expense: "Expense",
};
const PAGE = 50;
const hrefOf = (a: Activity) => ({
  loan: `/lending/loans/${a.ref_id}`, saving: `/savings/entries/${a.ref_id}`, investment: `/investments/${a.ref_id}`, income: `/income-expenses/income/${a.ref_id}`, expense: `/income-expenses/expenses/${a.ref_id}`,
}[a.ref]);
const control = "h-10 rounded-t-md border-b border-input bg-subtle px-3 text-sm";

export default async function ActivityPage({ searchParams }: PageProps<"/activity">) {
  const [query, { money, date, moment }] = await Promise.all([searchParams, getFormat(), catchUp()]);
  const kind = Object.keys(KINDS).find((k) => k === query.kind);
  const day = (value: unknown) => dateField.safeParse(value).data;
  const [from, to] = [day(query.from), day(query.to)];
  const min = typeof query.min === "string" ? (optionalMoney.safeParse(query.min).data ?? undefined) : undefined;
  const page = Math.min(Math.max(Number(query.page) || 1, 1), 1000);
  const rows = await read<Activity>("activity", { p_kind: kind ?? null, p_from: from ?? null, p_to: to ?? null, p_min: min ?? null, p_limit: PAGE + 1, p_offset: (page - 1) * PAGE });
  const shown = rows.slice(0, PAGE);
  const filtered = kind || from || to || min;
  const href = (n: number) => `/activity?${new URLSearchParams(Object.entries({ kind, from, to, min, page: String(n) }).filter((e): e is [string, string] => Boolean(e[1])))}`;
  const days = Map.groupBy(shown, (a) => a.on_date);
  return (
    <>
      <PageHeader title="Activity" description="Everything that happened to your money, newest first." />
      <form className="mb-12 flex flex-wrap items-end gap-4" aria-label="Filter">
        <label className="grid gap-1.5 text-sm font-medium">What<select name="kind" defaultValue={kind ?? ""} className={control}><option value="">Everything</option>{Object.entries(KINDS).map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select></label>
        <label className="grid gap-1.5 text-sm font-medium">From<input type="date" name="from" defaultValue={from} className={control} /></label>
        <label className="grid gap-1.5 text-sm font-medium">Until<input type="date" name="to" defaultValue={to} className={control} /></label>
        <label className="grid gap-1.5 text-sm font-medium">At least<input name="min" inputMode="decimal" defaultValue={min} placeholder="Any amount" className={`${control} w-32`} /></label>
        <Button variant="outline" className="h-10">Show</Button>
        {filtered && <Button asChild variant="ghost" className="h-10"><Link href="/activity">Clear</Link></Button>}
      </form>
      {shown.length === 0 ? <Empty title={filtered ? "Nothing matches" : "Nothing yet"}>{filtered ? "Try other dates or a smaller amount." : "It fills up as you record loans, repayments, savings and income."}</Empty> : (
        [...days].map(([on, all]) => (
          <Panel key={on} title={date(on)} className="mb-10">
            <ul className="-my-2">
              {all.map((a, i) => (
                <RowLink
                  key={`${a.kind}${a.ref_id}${i}`} href={hrefOf(a)} title={a.name ? `${KINDS[a.kind]}: ${a.name}` : KINDS[a.kind]}
                  detail={[a.note, a.recorded_at && `Recorded ${moment(a.recorded_at)}`].filter(Boolean).join(" · ") || "Added by the loan's terms"}
                  value={a.amount === null ? "" : `${a.amount.startsWith("-") || a.kind === "moved" || a.kind === "waiver" ? "" : "+"}${money(a.amount)}`}
                />
              ))}
            </ul>
          </Panel>
        ))
      )}
      <nav aria-label="Pages" className="flex gap-2">
        {page > 1 && <Button asChild variant="outline"><Link href={href(page - 1)}>Newer</Link></Button>}
        {rows.length > PAGE && <Button asChild variant="outline"><Link href={href(page + 1)}>Older</Link></Button>}
      </nav>
    </>
  );
}
