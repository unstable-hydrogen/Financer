import type { Metadata } from "next";
import { acceptIssue } from "@/app/actions/safety";
import { Breakdown } from "@/components/expand-card";
import { LimitsForm } from "@/components/limits-form";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { PageHeader, Panel, TextLink } from "@/components/ui/page";
import { catchUp } from "@/lib/catch-up";
import { FILL, toSize, type Tone } from "@/lib/chart";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import { getLimits } from "@/lib/limits";
import type { Issue, MoneyPosition } from "@/lib/types";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Money map" };

const zero = (amount: string) => amount === "0.00";

const ISSUES: Record<Issue["kind"], { title: (i: Issue) => string; advice: string }> = {
  books: { title: (i) => `The amounts of ${i.name}'s loan don't add up`, advice: "Open the loan and compare its ledger with what was really paid." },
  same_repayment: { title: (i) => `${i.name} paid the same amount ${i.times} times on one day`, advice: "If it was entered twice, open the loan and remove one of them." },
  same_loan: { title: (i) => `${i.name} has ${i.times} equal entries from one day`, advice: "If one was added by mistake, open it and delete it." },
  same_income: { title: (i) => `${i.name} income was added ${i.times} times on one day`, advice: "If it came in once, delete the other one." },
  same_expense: { title: (i) => `${i.name} was spent ${i.times} times on one day`, advice: "If it was entered twice, delete one of them." },
  same_person: { title: (i) => `${i.name.trim()} is in your list ${i.times} times`, advice: "If it's one person, use one entry from now on, so that their history stays together." },
  promise: { title: (i) => `Nothing on its way covers what ${i.name} asked for`, advice: "Add due dates to your loans, or tell them it won't work out." },
};
const pageOf = (i: Issue) => ({
  loan: `/lending/loans/${i.ref_id}`, borrower: `/lending/borrowers/${i.ref_id}`, income: `/income-expenses/income/${i.ref_id}`, expense: `/income-expenses/expenses/${i.ref_id}`, plan: "/plan",
}[i.ref]);

export default async function MoneyPage() {
  await catchUp();
  const [{ money, date }, [p], issues, limits] = await Promise.all([getFormat(), read<MoneyPosition>("money_position"), read<Issue>("find_issues"), getLimits()]);
  const parts = ([
    ["Can lend now", p.can_lend, "a"], ["Set aside as savings", p.in_savings, "b"], ["Emergency reserve", p.in_reserve, "c"],
    ["Promised to people", p.promised, "d"], ["Bills in the next 30 days", p.for_bills, "e"], ["Out with people", p.principal_out, "context"],
  ] as [string, string, Tone][]).filter(([, amount]) => !zero(amount));
  const total = toSize(p.total) || 1;
  const minus = (amount: string) => (zero(amount) ? money(amount) : `−${money(amount)}`);
  return (
    <>
      <PageHeader title="Money map" description="Where every rupee is, and what it's for.">
        <Button asChild variant="outline"><Link href="/activity">Activity</Link></Button>
      </PageHeader>

      <Panel>
        <p className="text-sm text-muted">You can safely lend</p>
        <p className="mt-1.5 text-5xl font-medium tracking-tight break-words tabular-nums sm:text-7xl"><span className="figure inline-block">{money(p.can_lend)}</span></p>
        <p className="mt-3 max-w-xl text-muted">
          {!zero(p.short) ? `Your cash is ${money(p.short)} short of everything you want to keep or have promised.` : zero(p.can_lend) ? "All of your cash is spoken for." : "After savings, your reserve, coming bills and promises."}
        </p>
        {parts.length > 0 && (
          <>
            <div className="mt-10 flex h-14 gap-1 sm:h-20" aria-hidden>
              {parts.map(([name, amount, tone], i) => (
                <div key={name} className={cn("min-w-1 origin-left animate-stretch forced-color-adjust-none", FILL[tone])} style={{ flexGrow: toSize(amount) / total, flexBasis: 0, animationDelay: `${i * 70}ms` }} />
              ))}
            </div>
            <ul className="mt-6 grid gap-x-16 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {parts.map(([name, amount, tone]) => (
                <li key={name} className="flex items-baseline gap-3">
                  <span className={cn("size-2 shrink-0 forced-color-adjust-none", FILL[tone])} aria-hidden /><span className="flex-1 text-muted">{name}</span><span className="font-medium tabular-nums">{money(amount)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-x-20 lg:grid-cols-2">
        <Panel title="Money you have" className="text-sm">
          <Breakdown
            items={[
              ["Cash balance", money(p.cash)], ["Savings", minus(p.in_savings)], [`Emergency reserve${p.in_reserve === p.reserve_wanted ? "" : ` (of ${money(p.reserve_wanted)})`}`, minus(p.in_reserve)],
              ["Bills in the next 30 days", minus(p.for_bills)], [`Promised to people${p.promised === p.promised_wanted ? "" : ` (of ${money(p.promised_wanted)})`}`, minus(p.promised)], ["Can lend now", money(p.can_lend), true],
            ]}
          />
        </Panel>
        <Panel title="Money with other people" className="text-sm">
          <Breakdown
            items={[
              ["Principal still out", money(p.principal_out)], ["Interest until today, not collected", money(p.interest_due)], ["Total assets", money(p.assets), true],
              ["Of that, past its due date", zero(p.overdue) ? money(p.overdue) : <span className="text-danger">{money(p.overdue)}</span>], ["Interest collected so far", money(p.interest_collected)], ["Principal collected so far", money(p.principal_collected)],
            ]}
          />
          <p className="mt-4 text-muted">What people owe is never counted as cash. What they paid is already in your balance.</p>
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-x-20 lg:grid-cols-2">
        <Panel title="Your limits"><LimitsForm reserve={limits.reserve} person={limits.person} /></Panel>
        <Panel title={issues.length > 0 ? `Worth a look (${issues.length})` : "Worth a look"}>
          {issues.length === 0 ? <p className="text-sm text-muted">Nothing looks wrong. Your records are checked for repeated entries, promises you can&apos;t keep and amounts that don&apos;t add up.</p> : (
            <ul className="space-y-6 text-sm">
              {issues.map((i) => (
                <li key={i.key}>
                  <p className="font-medium"><TextLink href={pageOf(i)}>{ISSUES[i.kind].title(i)}</TextLink></p>
                  <p className="mt-1 text-muted">{[i.amount && money(i.amount), i.on_date && date(i.on_date)].filter(Boolean).join(", ")}{(i.amount || i.on_date) && ". "}{ISSUES[i.kind].advice}</p>
                  <form action={acceptIssue}><input type="hidden" name="key" value={i.key} /><Button variant="ghost" className="-ml-3 h-9 px-3 text-muted" aria-label={`It's fine: ${ISSUES[i.kind].title(i)}`}>It&apos;s fine</Button></form>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
