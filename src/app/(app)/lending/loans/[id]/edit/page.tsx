import type { Metadata } from "next";
import { LoanForm } from "@/components/lending-forms";
import { FormPage, PageHeader } from "@/components/ui/page";
import { getFormat } from "@/lib/format";
import { getLoan } from "@/lib/loans";

export const metadata: Metadata = { title: "Edit loan" };

export default async function EditLoanPage({ params }: PageProps<"/lending/loans/[id]/edit">) {
  const loan = await getLoan((await params).id);
  const { today, currency, dateFormat } = await getFormat();
  return (
    <FormPage>
      <PageHeader title="Edit loan" back={{ href: `/lending/loans/${loan.id}`, label: "Loan" }} />
      <LoanForm loan={loan} today={today} currency={currency} dateFormat={dateFormat} />
    </FormPage>
  );
}
