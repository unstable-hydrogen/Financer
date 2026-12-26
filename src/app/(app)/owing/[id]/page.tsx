import type { Metadata } from "next";
import { deleteLoan } from "@/app/actions/lending";
import { settleOwing } from "@/app/actions/owing";
import { PaidBackForm } from "@/components/owing-forms";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/confirm";
import Link from "@/components/ui/link";
import { Beside, Figures, Meter, PageHeader, Panel, TextLink } from "@/components/ui/page";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import { getOwing } from "@/lib/loans";
import { percentOf, sumMoney } from "@/lib/money";
import type { LedgerLine } from "@/lib/types";

export const metadata: Metadata = { title: "Owing" };

export default async function OwingDetailPage({ params }: PageProps<"/owing/[id]">) {
  const owing = await getOwing((await params).id);
  const [{ money, date, today }, lines] = await Promise.all([getFormat(), read<LedgerLine>("loan_ledger", { p_loan_id: owing.id })]);
  const open = owing.status !== "closed";
  const paid = lines.filter((l) => l.repayment_id).toReversed();
  const settled = percentOf(sumMoney([owing.principal_recovered, owing.principal_waived]), owing.principal);
  const rest = { loan_id: owing.id, amount: owing.outstanding, on: today };
  return (
    <>
      <PageHeader title={owing.borrower_name} description={owing.notes || undefined} back={{ href: "/owing", label: "Owing" }}>
        {open && (
          <Confirm
            action={settleOwing} fields={{ ...rest, kind: "payment", request_id: crypto.randomUUID() }}
            trigger="Paid me everything" title={`Did ${owing.borrower_name} pay you back?`} confirm={`Yes, I got ${money(owing.outstanding)}`}
          >
            This records {money(owing.outstanding)} as received today. It stays in your settled list.
          </Confirm>
        )}
        <Button asChild variant="outline"><Link href={`/owing/${owing.id}/edit`}>Edit</Link></Button>
      </PageHeader>
      <Beside>
        <Figures
          narrow label={open ? "Still owes you" : "All settled"} value={money(owing.outstanding)}
          hint={owing.status === "overdue" ? <span className="text-danger">Was due on {date(owing.due_on!)}</span> : !open && owing.last_repayment_on ? `Since ${date(owing.last_repayment_on)}` : undefined}
          items={[
            ["In total", money(owing.principal)], ["Paid back", money(owing.principal_recovered)],
            ...(owing.principal_waived !== "0.00" ? [["Let go", money(owing.principal_waived)] as [string, string]] : []),
            ["Since", date(owing.disbursed_on)], ["Pays by", owing.due_on ? date(owing.due_on) : "Not set"],
          ]}
        >
          <Meter label="Settled so far" percent={settled} />
        </Figures>
        {open ? (
          <Panel title="Got something back?"><PaidBackForm id={owing.id} requestId={crypto.randomUUID()} today={today} start={owing.disbursed_on} /></Panel>
        ) : <Panel title="Done"><p className="text-sm text-muted">{owing.borrower_name} doesn&apos;t owe you anything for this any more.</p></Panel>}
      </Beside>
      {paid.length > 0 && (
        <Panel title="Payments">
          <ul className="space-y-3 text-sm">
            {paid.map((l) => (
              <li key={l.line} className="flex items-center justify-between gap-4">
                <span><span className="block font-medium">{l.event === "waiver" ? "Let go" : "Paid back"}</span><span className="text-muted">{date(l.event_date)}</span></span>
                <span className="flex items-center gap-5"><span className="font-medium tabular-nums">{money(l.amount)}</span><TextLink href={`/lending/loans/${owing.id}/repayments/${l.repayment_id}`} aria-label={`Correct ${money(l.amount)} on ${date(l.event_date)}`}>Correct</TextLink></span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <div className="flex flex-wrap gap-2">
        {open && (
          <Confirm action={settleOwing} fields={{ ...rest, kind: "waiver", request_id: crypto.randomUUID() }} trigger="Let it go" title={`Let ${owing.borrower_name} off?`} confirm="Yes, let it go">
            They won&apos;t owe you the remaining {money(owing.outstanding)}. It isn&apos;t counted as money you received.
          </Confirm>
        )}
        {!owing.has_repayments && (
          <Confirm action={deleteLoan} fields={{ id: owing.id }} trigger="Delete" title="Delete this?" confirm="Delete" danger>
            Use this only if it was added by mistake.
          </Confirm>
        )}
      </div>
    </>
  );
}
