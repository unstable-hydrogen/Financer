import { Avatar, Badge, Panel, RowLink } from "@/components/ui/page";
import { getFormat } from "@/lib/format";
import { sumMoney } from "@/lib/money";
import type { Loan } from "@/lib/types";

export function LoanBadge({ status }: { status: Loan["status"] }) {
  if (status === "closed") return <Badge>Closed</Badge>;
  return status === "overdue" ? <Badge tone="bad">Overdue</Badge> : <Badge tone="good">Active</Badge>;
}

export async function LoanList({ loans, showBorrower = true }: { loans: Loan[]; showBorrower?: boolean }) {
  const { money, date } = await getFormat();
  return (
    <ul className="-my-2 ">
      {loans.map((l) => (
        <RowLink
          key={l.id} href={`/lending/loans/${l.id}`} lead={showBorrower && <Avatar name={l.borrower_name} />}
          title={showBorrower ? l.borrower_name : `${money(l.principal)} loan`}
          detail={`${showBorrower ? `${money(l.principal)} · ` : ""}Given ${date(l.disbursed_on)}${l.due_on ? ` · Due ${date(l.due_on)}` : ""}`}
          value={money(l.outstanding)} note={<LoanBadge status={l.status} />}
        />
      ))}
    </ul>
  );
}

const SHOWN = 5;

/** Loans that are over, with what they brought in. The latest to close comes first. */
export async function LoanHistory({ loans, showBorrower = true }: { loans: Loan[]; showBorrower?: boolean }) {
  const { money, date } = await getFormat();
  if (loans.length === 0) return null;
  const closed = loans.toSorted((a, b) => (b.last_repayment_on ?? "").localeCompare(a.last_repayment_on ?? ""));
  const rows = (some: Loan[]) => some.map((l) => (
    <RowLink
      key={l.id} href={`/lending/loans/${l.id}`} lead={showBorrower && <Avatar name={l.borrower_name} />}
      title={showBorrower ? l.borrower_name : `${money(l.principal)} loan`}
      detail={`${date(l.disbursed_on)} to ${date(l.last_repayment_on ?? l.disbursed_on)}`}
      value={money(l.principal)} note={l.charges_collected === "0.00" ? "No interest" : `+${money(l.charges_collected)} interest`}
    />
  ));
  return (
    <Panel title={`History (${closed.length})`}>
      <p className="-mt-2 mb-4 text-sm text-muted">Fully settled. {money(sumMoney(closed.map((l) => l.principal)))} lent, and {money(sumMoney(closed.map((l) => l.charges_collected)))} of interest received.</p>
      <ul className="-my-2">{rows(closed.slice(0, SHOWN))}</ul>
      {closed.length > SHOWN && (
        <details className="mt-4">
          <summary className="w-fit cursor-pointer py-1 text-sm text-muted hover:text-foreground">Show {closed.length - SHOWN} more</summary>
          <ul className="mt-2">{rows(closed.slice(SHOWN))}</ul>
        </details>
      )}
    </Panel>
  );
}
