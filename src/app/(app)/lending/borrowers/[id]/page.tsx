import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { deleteBorrower } from "@/app/actions/lending";
import { ReceiptList } from "@/components/collection-list";
import { LendingRings } from "@/components/lending-rings";
import { LoanHistory, LoanList } from "@/components/loan-list";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/confirm";
import { Beside, Empty, FigureGrid, Figures, PageHeader, Panel } from "@/components/ui/page";
import { getBorrower } from "@/lib/borrowers";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import { sumMoney } from "@/lib/money";
import { reliability } from "@/lib/habits";
import type { BorrowerRow, Habit, Loan, Receipt } from "@/lib/types";

export const metadata: Metadata = { title: "Borrower" };

export default async function BorrowerPage({ params }: PageProps<"/lending/borrowers/[id]">) {
  const borrower = await getBorrower((await params).id);
  const [{ money }, everyone, loans, receipts, habits] = await Promise.all([
   
    getFormat(),
    read<BorrowerRow>("borrowers_overview"),
    read<Loan>("loans_overview", { p_borrower_id: borrower.id }),
    read<Receipt>("receipts", { p_borrower_id: borrower.id }),
    read<Habit>("borrower_habits"),
  ]);
  const b = everyone.find((x) => x.id === borrower.id);
  const habit = habits.find((h) => h.borrower_id === borrower.id);
  return (
    <>
      <PageHeader title={borrower.name} back={{ href: "/lending", label: "Lending" }}>
        <Button asChild><Link href={`/lending/loans/new?borrower=${borrower.id}`}>Create loan</Link></Button>
        <Button asChild variant="outline"><Link href={`/lending/borrowers/${borrower.id}/edit`}>Edit</Link></Button>
      </PageHeader>
      {b && b.total_loans > 0 && (
        <Beside>
          <Figures
            narrow label="Owes you" value={money(b.outstanding)}
            items={[
              ["Principal lent", money(b.principal_lent)],
              ["Principal recovered", money(b.principal_recovered)],
              ["Principal left", money(b.principal_left)],
              ["Charges accrued", money(b.charges_accrued)],
              ["Charges collected", money(b.charges_collected)],
              ["Charges left", money(b.charges_left)],
            ]}
          />
          <Panel title="Paid back so far" center>
            <LendingRings lent={b.principal_lent} recovered={b.principal_recovered} accrued={b.charges_accrued} collected={b.charges_collected} owed={b.outstanding} />
          </Panel>
        </Beside>
      )}
      {habit && b && b.total_loans > 0 && (
        <Panel title="How they pay">
          <p className="mb-6 max-w-xl text-2xl leading-snug font-medium tracking-tight">{reliability(habit)}</p>
          <FigureGrid
            className="sm:grid-cols-4"
            items={[
              ["Loans", `${b.open_loans} open, ${b.total_loans - b.open_loans} closed`], ["Paid back in total", money(sumMoney([b.principal_recovered, b.charges_collected]))],
              ["Paid late", `${habit.judged - habit.on_time} of ${habit.judged}`], ["Late on average", habit.judged > habit.on_time ? `${habit.average_late} ${habit.average_late === 1 ? "day" : "days"}` : "—"],
            ]}
          />
          <p className="mt-6 max-w-xl text-sm text-muted">A loan counts here once it is repaid, or once its due date has passed. Loans without a due date don&apos;t count.</p>
        </Panel>
      )}
      {borrower.notes && <Panel title="Notes"><p className="whitespace-pre-wrap break-words text-sm">{borrower.notes}</p></Panel>}
      {loans.length > 0 ? (
        <>
          {loans.some((l) => l.status !== "closed") && <Panel title="Loans"><LoanList loans={loans.filter((l) => l.status !== "closed")} showBorrower={false} /></Panel>}
          <LoanHistory loans={loans.filter((l) => l.status === "closed")} showBorrower={false} />
          <Panel title="Repayments received">
            {receipts.length > 0 ? <ReceiptList receipts={receipts} showBorrower={false} /> : <p className="text-sm text-muted">None yet.</p>}
          </Panel>
        </>
      ) : (
        <>
          <Empty title="No loans with this person" />
          <div className="mt-6">
            <Confirm action={deleteBorrower} fields={{ id: borrower.id }} trigger="Delete borrower" title={`Delete ${borrower.name}?`} confirm="Delete borrower" danger>
              Their name and notes will be removed.
            </Confirm>
          </div>
        </>
      )}
    </>
  );
}
