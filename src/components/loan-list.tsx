import { Avatar, Badge, RowLink } from "@/components/ui/page";
import { getFormat } from "@/lib/format";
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
