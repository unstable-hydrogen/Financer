import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { deleteDocument, deleteLoan, payInFull } from "@/app/actions/lending";
import { CollectionList } from "@/components/collection-list";
import { DocumentForm } from "@/components/lending-forms";
import { LoanBadge } from "@/components/loan-list";
import { SettleOn } from "@/components/planner";
import { StepChart, type StepPoint } from "@/components/step-chart";
import { LoanCircle } from "@/components/loan-circle";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/confirm";
import { Beside, Figures, PageHeader, Panel, TextLink } from "@/components/ui/page";
import { moneyTicks, toSize } from "@/lib/chart";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import { describeTerms } from "@/lib/loan-terms";
import { getLoan } from "@/lib/loans";
import { percentOf, sumMoney } from "@/lib/money";
import { reminderItems } from "@/lib/reminders";
import { createClient } from "@/lib/supabase/server";
import type { Collection, LedgerLine, Loan, Reminder } from "@/lib/types";

export const metadata: Metadata = { title: "Loan" };

const EVENTS = { loan: "Loan given", charge: "Charge", payment: "Repayment", waiver: "Waiver" };

/** Principal and interest as one circle. Its details say what each charge was for, and when. */
async function Circle({ loan, lines, terms }: { loan: Loan; lines: LedgerLine[]; terms: string }) {
  const { money, date } = await getFormat();
  const added = lines.filter((l) => l.event === "charge");
  const total = sumMoney([loan.principal, loan.charges_accrued]);
  const waived = (v: string): [string, string][] => (v === "0.00" ? [] : [["Waived", money(v)]]);
  const next: [string, string][] = loan.next_charge_on ? [["Next charge", date(loan.next_charge_on)]] : [];
  return (
    <LoanCircle
      total={money(total)}
      left={loan.outstanding === total ? undefined : `${money(loan.outstanding)} left to pay`}
      principal={{
        key: "principal", title: "Principal", amount: money(loan.principal), size: Number(loan.principal),
        facts: [["Given on", date(loan.disbursed_on)], ["Paid back", money(loan.principal_recovered)], ...waived(loan.principal_waived), ["Left", money(loan.principal_left)]],
      }}
      interest={{
        key: "interest", title: "Interest", amount: money(loan.charges_accrued), size: Number(loan.charges_accrued),
        share: percentOf(loan.charges_accrued, total), rest: percentOf(loan.principal, total),
        facts: [
          ["Terms", terms],
          ...(added.length > 0 ? [["Added", added.length === 1 ? date(added[0].event_date) : `${added.length} times, last on ${date(added[added.length - 1].event_date)}`] as [string, string]] : []),
          ["Paid", money(loan.charges_collected)], ...waived(loan.charges_waived), ["Left", money(loan.charges_left)], ...next,
        ],
      }}
      charges={added.map((c, i) => ({
        key: `charge-${c.period_no}`, title: `Interest, charge ${c.period_no}`, amount: money(c.amount), size: Number(c.amount),
        facts: [["Added on", date(c.event_date)], ["For", `${date(i === 0 ? loan.disbursed_on : added[i - 1].event_date)} to ${date(c.event_date)}`], ["Terms", terms]],
      }))}
    />
  );
}

/** The loan's life as one line: it rises with interest and falls with every repayment. */
async function Timeline({ loan, lines }: { loan: Loan; lines: LedgerLine[] }) {
  const { money, date, currency, today } = await getFormat();
  if (lines.length < 2) return null;
  // What a day ends with, because several things can happen on one.
  const points: StepPoint[] = [];
  for (const l of lines) {
    const paid = l.event === "payment" || l.event === "waiver";
    const note = `${EVENTS[l.event]} ${paid ? "−" : "+"}${money(l.amount)}`;
    const point = { key: l.event_date, at: Date.parse(l.event_date), label: date(l.event_date), size: toSize(l.outstanding), text: money(l.outstanding), note, mark: paid ? "in" as const : undefined };
    const before = points[points.length - 1];
    if (before?.key === l.event_date) points[points.length - 1] = { ...point, note: `${before.note}, ${note.toLowerCase()}`, mark: point.mark ?? before.mark };
    else points.push(point);
  }
  const end = loan.status === "closed" ? points[points.length - 1].at : Date.parse(today);
  return (
    <Panel title="Timeline">
      <StepChart name="Debt over the life of the loan" points={points} until={Math.max(end, points[0].at + 86_400_000)} ticks={moneyTicks(Math.max(...points.map((p) => p.size)), currency)} />
    </Panel>
  );
}

const RECENT = 40;

async function Ledger({ loan, lines: every, all }: { loan: Loan; lines: LedgerLine[]; all: boolean }) {
  const { money, date } = await getFormat();
  // A loan charged daily has hundreds of lines within a year.
  const lines = all || every.length <= RECENT + 5 ? every : every.slice(-RECENT);
  const cell = "py-2.5 pl-4 text-right whitespace-nowrap";
  const part = (v: string) => (v === "0.00" ? "—" : money(v));
  return (
    <Panel title="Ledger">
      {lines.length < every.length && (
        <p className="mb-4 text-sm text-muted">
          The latest {RECENT} of {every.length} entries. <TextLink href={`/lending/loans/${loan.id}?ledger=all`} scroll={false}>Show all</TextLink>
        </p>
      )}
      <div className="overflow-x-auto" role="region" aria-label="Loan ledger" tabIndex={0}>
        <table className="w-full text-sm tabular-nums">
          <thead className="text-muted">
            <tr>
              <th scope="col" className="py-2 text-left font-normal">Event</th>
              <th scope="col" className={`${cell} font-normal`}>Amount</th>
              <th scope="col" className={`${cell} font-normal`}>To charges</th>
              <th scope="col" className={`${cell} font-normal`}>To principal</th>
              <th scope="col" className={`${cell} font-normal`}>Principal left</th>
              <th scope="col" className={`${cell} font-normal`}>Charges left</th>
              <th scope="col" className={`${cell} font-normal`}>Total owed</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.line} className="transition-colors hover:bg-subtle">
                <th scope="row" className="py-2.5 text-left font-normal whitespace-nowrap">
                  {l.repayment_id ? (
                    <Link href={`/lending/loans/${loan.id}/repayments/${l.repayment_id}`} className="font-medium underline decoration-primary/60 underline-offset-4 transition-colors hover:decoration-primary">{EVENTS[l.event]}</Link>
                  ) : (
                    <span className="font-medium">{EVENTS[l.event]}{l.period_no && ` ${l.period_no}`}</span>
                  )}
                  <span className="block text-muted">{date(l.event_date)}</span>
                </th>
                <td className={cell}>{l.event === "payment" || l.event === "waiver" ? "−" : "+"}{money(l.amount)}</td>
                <td className={cell}>{part(l.charges_part)}</td>
                <td className={cell}>{part(l.principal_part)}</td>
                <td className={cell}>{money(l.principal_left)}</td>
                <td className={cell}>{money(l.charges_left)}</td>
                <td className={`${cell} font-medium`}>{money(l.outstanding)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

async function Expected({ loan }: { loan: Loan }) {
  const items = await read<Collection>("collections_list", { p_loan_id: loan.id });
  const open = loan.status !== "closed";
  if (!open && items.length === 0) return null;
  return (
    <Panel title="Collections" action={open && <TextLink href={`/collections/new?loan=${loan.id}`} className="text-sm">Schedule collection</TextLink>}>
      {items.length > 0 ? <CollectionList items={items} onLoan /> : (
        <p className="text-sm text-muted">No date set. Add a due date by editing the loan, or schedule an amount.</p>
      )}
    </Panel>
  );
}

async function Reminders({ loan }: { loan: Loan }) {
  const items = await reminderItems(
    (await read<Reminder>("reminders_list", { p_loan_id: loan.id })).filter((r) => r.status === "pending"),
  );
  const open = loan.status !== "closed";
  if (!open && items.length === 0) return null;
  return (
    <Panel title="Reminders" action={open && <TextLink href={`/reminders/new?loan=${loan.id}`} className="text-sm">Add reminder</TextLink>}>
      {items.length > 0 ? (
        <ul className="text-sm">
          {items.map((r) => (
            <li key={r.id} className="py-3 first:pt-0 last:pb-0">
              <TextLink href={`/reminders/${r.id}`}>{r.title}</TextLink>
              <p className="text-muted">{r.when}</p>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted">No reminders for this loan.</p>}
    </Panel>
  );
}

async function Corrections({ loanId }: { loanId: string }) {
  const supabase = await createClient();
  const [{ money, date, day }, corrections, replaced] = await Promise.all([
    getFormat(),
    supabase.from("loan_corrections").select("id,reason,created_at").eq("loan_id", loanId).order("created_at", { ascending: false }),
    supabase.from("repayments").select("id,kind,paid_on,amount::text,voided_by").eq("loan_id", loanId).not("voided_by", "is", null).order("paid_on"),
  ]);
  if (corrections.error || replaced.error) throw new Error("Could not load corrections");
  if (corrections.data.length === 0) return null;
  const entries = replaced.data as unknown as { id: string; kind: "payment" | "waiver"; paid_on: string; amount: string; voided_by: string }[];
  return (
    <Panel title="Corrections">
      <ul className="text-sm">
        {corrections.data.map((c) => (
          <li key={c.id} className="py-3 first:pt-0 last:pb-0">
            <p><span className="font-medium">{c.reason}</span> <span className="text-muted">· {day(c.created_at)}</span></p>
            {entries.filter((e) => e.voided_by === c.id).map((e) => (
              <p key={e.id} className="mt-1 text-muted tabular-nums">Replaced: {EVENTS[e.kind].toLowerCase()} of {money(e.amount)} on {date(e.paid_on)}</p>
            ))}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

async function Documents({ loanId }: { loanId: string }) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("loan_documents").select("id,file_name").eq("loan_id", loanId).order("created_at");
  if (error) throw new Error("Could not load documents", { cause: error });
  return (
    <Panel title="Documents">
      {data.length > 0 && (
        <ul className="mb-5 ">
          {data.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-4 py-2">
              <a href={`/lending/documents/${d.id}`} className="min-w-0 truncate text-sm font-medium underline decoration-primary/60 underline-offset-4 transition-colors hover:decoration-primary">{d.file_name}</a>
              <Confirm action={deleteDocument} fields={{ id: d.id }} trigger="Delete" title="Delete this document?" confirm="Delete document" danger>
                {d.file_name} will be permanently removed.
              </Confirm>
            </li>
          ))}
        </ul>
      )}
      <DocumentForm loanId={loanId} />
    </Panel>
  );
}

export default async function LoanPage({ params, searchParams }: PageProps<"/lending/loans/[id]">) {
  const loan = await getLoan((await params).id);
  const [{ money, date, today }, lines] = await Promise.all([getFormat(), read<LedgerLine>("loan_ledger", { p_loan_id: loan.id })]);
  const charges = describeTerms(loan, money);
  return (
    <>
      <PageHeader title={`${loan.borrower_name}: ${money(loan.principal)}`} description={charges} back={{ href: `/lending/borrowers/${loan.borrower_id}`, label: loan.borrower_name }}>
        {loan.status !== "closed" && <Button asChild><Link href={`/lending/loans/${loan.id}/repay`}>Record repayment</Link></Button>}
        {loan.status !== "closed" && (
          <Confirm
            action={payInFull} fields={{ loan_id: loan.id, request_id: crypto.randomUUID(), amount: loan.outstanding }}
            trigger="Paid in full" title={`Did ${loan.borrower_name} pay everything?`} confirm={`Yes, I got ${money(loan.outstanding)}`}
          >
            This records {money(loan.outstanding)} as received today: {money(loan.principal_left)} of principal and {money(loan.charges_left)} of interest.
            {loan.has_repayments && ` They paid ${money(sumMoney([loan.principal_recovered, loan.charges_collected]))} before.`} The loan closes and moves to your history. If it was paid on another day, use Record repayment instead.
          </Confirm>
        )}
        <Button asChild variant="outline"><Link href={`/lending/loans/${loan.id}/edit`}>Edit</Link></Button>
      </PageHeader>
      <Beside>
        <Figures
          narrow label="Owed today"
          value={money(loan.outstanding)}
          hint={<><LoanBadge status={loan.status} />{loan.status === "closed" && loan.last_repayment_on && ` on ${date(loan.last_repayment_on)}`}</>}
          items={[
            ["Principal left", money(loan.principal_left)],
            ["Charges left", money(loan.charges_left)],
            ["Principal recovered", money(loan.principal_recovered)],
            ["Charges collected", money(loan.charges_collected)],
            ["Charges accrued", money(loan.charges_accrued)],
            ...(loan.principal_waived !== "0.00" ? [["Principal waived", money(loan.principal_waived)] as [string, string]] : []),
            ...(loan.charges_waived !== "0.00" ? [["Charges waived", money(loan.charges_waived)] as [string, string]] : []),
            ["Given on", date(loan.disbursed_on)],
            ["Due on", loan.due_on ? date(loan.due_on) : "Not set"],
            ...(loan.next_charge_on ? [["Next charge", date(loan.next_charge_on)] as [string, string]] : []),
          ]}
        />
        <Panel title="Principal and interest" center>
          <Circle loan={loan} lines={lines} terms={charges} />
        </Panel>
      </Beside>
      {loan.notes && <Panel title="Notes"><p className="whitespace-pre-wrap break-words text-sm">{loan.notes}</p></Panel>}
      <Timeline loan={loan} lines={lines} />
      {loan.status !== "closed" && <Panel title="Settle it"><SettleOn loanId={loan.id} today={today} /></Panel>}
      <Ledger loan={loan} lines={lines} all={(await searchParams).ledger === "all"} />
      <Expected loan={loan} />
      <Reminders loan={loan} />
      <Corrections loanId={loan.id} />
      <Documents loanId={loan.id} />
      {!loan.has_repayments && (
        <Confirm action={deleteLoan} fields={{ id: loan.id }} trigger="Delete loan" title="Delete this loan?" confirm="Delete loan" danger>
          Use this only if the loan was added by mistake. It can&apos;t be deleted after a repayment is recorded.
        </Confirm>
      )}
    </>
  );
}
