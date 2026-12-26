import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoanForm } from "@/components/lending-forms";
import { FormPage, PageHeader } from "@/components/ui/page";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import type { BorrowerRow } from "@/lib/types";

export const metadata: Metadata = { title: "Create loan" };

export default async function NewLoanPage({ searchParams }: PageProps<"/lending/loans/new">) {
  const [{ borrower }, { today, currency, dateFormat }, borrowers] = await Promise.all([
    searchParams, getFormat(), read<BorrowerRow>("borrowers_overview"),
  ]);
  // A loan needs someone to lend to, so collect that first.
  if (borrowers.length === 0) redirect("/lending/borrowers/new?then=loan");
  return (
    <FormPage>
      <PageHeader title="Create loan" back={{ href: "/lending", label: "Lending" }} />
      <LoanForm
        borrowers={borrowers.map(({ id, name }) => ({ id, name }))}
        borrowerId={borrowers.find((b) => b.id === borrower)?.id}
        requestId={crypto.randomUUID()}
        today={today} currency={currency} dateFormat={dateFormat}
      />
    </FormPage>
  );
}
