import type { Metadata } from "next";
import { RepaymentForm } from "@/components/lending-forms";
import { FormPage, PageHeader } from "@/components/ui/page";
import { getFormat } from "@/lib/format";
import { getLoan } from "@/lib/loans";

export const metadata: Metadata = { title: "Record repayment" };

export default async function RepayPage({ params }: PageProps<"/lending/loans/[id]/repay">) {
  const loan = await getLoan((await params).id);
  const { today, currency, dateFormat, money } = await getFormat();
  return (
    <FormPage>
      <PageHeader
        title="Record repayment"
        description={`${loan.borrower_name} owes ${money(loan.outstanding)} today. Charges are paid first, then principal.`}
        back={{ href: `/lending/loans/${loan.id}`, label: "Loan" }}
      />
      <RepaymentForm
        mode="record" loanId={loan.id} requestId={crypto.randomUUID()} today={today} start={loan.disbursed_on}
        lastRepaymentOn={loan.last_repayment_on} currency={currency} dateFormat={dateFormat}
      />
    </FormPage>
  );
}
