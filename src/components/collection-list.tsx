import { Avatar, Badge, QuietLink, TextLink } from "@/components/ui/page";
import Link from "@/components/ui/link";
import { getFormat } from "@/lib/format";
import type { Collection, Receipt } from "@/lib/types";

const STATUS = {
  pending: ["Expected", "neutral"],
  overdue: ["Overdue", "bad"],
  received: ["Received", "good"],
  closed: ["No longer needed", "neutral"],
} as const;

/** Expected payments. onLoan leaves out what the loan's own page already shows. */
export async function CollectionList({ items, onLoan = false }: { items: Collection[]; onLoan?: boolean }) {
  const { money, date } = await getFormat();
  return (
    <ul>
      {items.map((c) => {
        const open = c.pending !== "0.00";
        const [label, tone] = STATUS[c.status];
        const back = onLoan ? `?from=loan` : "";
        return (
          <li key={c.collection_id ?? `due-${c.loan_id}`} className="flex items-start gap-3 py-3.5 text-sm first:pt-0 last:pb-0">
            {!onLoan && <Avatar name={c.borrower_name} />}
            <div className="min-w-0 flex-1">
              {onLoan ? (
                <p className="font-medium">{date(c.expected_on)}</p>
              ) : (
                <>
                  <p className="truncate"><Link href={`/lending/borrowers/${c.borrower_id}`} className="font-medium underline-offset-4 hover:underline">{c.borrower_name}</Link></p>
                  <p className="text-muted">
                    {date(c.expected_on)} · <QuietLink href={`/lending/loans/${c.loan_id}`}>{money(c.loan_principal)} loan</QuietLink>
                  </p>
                </>
              )}
              <p className="text-muted">
                {c.source === "due" ? "Full amount due" : "Scheduled amount"}
                {open && c.received !== "0.00" && `, ${money(c.received)} of ${money(c.expected)} received`}
                {c.note && ` · ${c.note}`}
              </p>
              <p className="mt-1 flex flex-wrap gap-x-4 empty:hidden">
                {open && !onLoan && <TextLink href={`/lending/loans/${c.loan_id}/repay`} className="inline-flex min-h-7 items-center">Record repayment</TextLink>}
                {c.collection_id && <TextLink href={`/collections/${c.collection_id}${back}`} className="inline-flex min-h-7 items-center">Edit</TextLink>}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <span className="font-medium tabular-nums">{money(open ? c.pending : c.expected)}</span>
              <Badge tone={tone}>{label}</Badge>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Money that has actually been received. */
export async function ReceiptList({ receipts, showBorrower = true }: { receipts: Receipt[]; showBorrower?: boolean }) {
  const { money, date } = await getFormat();
  return (
    <ul>
      {receipts.map((r) => (
        <li key={r.id} className="flex items-start gap-3 py-3.5 text-sm first:pt-0 last:pb-0">
          {showBorrower && <Avatar name={r.borrower_name} />}
          <div className="min-w-0 flex-1">
            {showBorrower && <p className="truncate"><Link href={`/lending/borrowers/${r.borrower_id}`} className="font-medium underline-offset-4 hover:underline">{r.borrower_name}</Link></p>}
            <p className="text-muted">
              {date(r.paid_on)} · <QuietLink href={`/lending/loans/${r.loan_id}`}>{money(r.loan_principal)} loan</QuietLink>
            </p>
            <p className="text-muted">{money(r.charges_part)} charges, {money(r.principal_part)} principal{r.note && ` · ${r.note}`}</p>
          </div>
          <span className="shrink-0 font-medium tabular-nums">{money(r.amount)}</span>
        </li>
      ))}
    </ul>
  );
}
