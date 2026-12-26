import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RepaymentForm } from "@/components/lending-forms";
import { FormPage, PageHeader } from "@/components/ui/page";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import { getEntry } from "@/lib/loans";
import type { LedgerLine } from "@/lib/types";

export const metadata: Metadata = { title: "Correct repayment" };

export default async function RepaymentPage({ params }: PageProps<"/lending/loans/[id]/repayments/[repayment]">) {
  const { id, repayment } = await params;
  const loan = await getEntry(id);
  const line = (await read<LedgerLine>("loan_ledger", { p_loan_id: loan.id })).find((l) => l.repayment_id === repayment);
  if (!line || (line.event !== "payment" && line.event !== "waiver")) notFound();
  const { today, currency, dateFormat, money, date } = await getFormat();
  const shared = {
    loanId: loan.id, today, currency, dateFormat, start: loan.disbursed_on, lastRepaymentOn: loan.last_repayment_on,
    existing: { id: repayment, kind: line.event, amount: line.amount, date: line.event_date, note: line.note },
  };
  return (
    <FormPage>
      <PageHeader
        title="Correct repayment"
        description={`${money(line.amount)} on ${date(line.event_date)}${loan.is_owing ? "" : `: ${money(line.charges_part)} to charges, ${money(line.principal_part)} to principal`}.`}
        back={loan.is_owing ? { href: `/owing/${loan.id}`, label: loan.borrower_name } : { href: `/lending/loans/${loan.id}`, label: "Loan" }}
      />
      <RepaymentForm {...shared} mode="replace" requestId={crypto.randomUUID()} />
      <section className="mt-14">
        <h2 className="font-medium">Remove this repayment</h2>
        <p className="mb-4 mt-1 text-sm text-muted">Use this if the money was never received. Later repayments are split again.</p>
        <RepaymentForm {...shared} mode="remove" requestId={crypto.randomUUID()} />
      </section>
    </FormPage>
  );
}
