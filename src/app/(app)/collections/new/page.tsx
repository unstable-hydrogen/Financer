import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CollectionForm } from "@/components/collection-form";
import { FormPage, PageHeader } from "@/components/ui/page";
import { getFormat } from "@/lib/format";
import { openLoans } from "@/lib/loans";

export const metadata: Metadata = { title: "Schedule collection" };

export default async function NewCollectionPage({ searchParams }: PageProps<"/collections/new">) {
  const [{ loan }, { today }, loans] = await Promise.all([searchParams, getFormat(), openLoans()]);
  if (loans.length === 0) redirect("/collections");
  const chosen = loans.find((l) => l.id === loan);
  const back = chosen ? { href: `/lending/loans/${chosen.id}`, label: "Loan" } : { href: "/collections", label: "Collections" };
  return (
    <FormPage>
      <PageHeader
        title="Schedule collection"
        description="Record an amount a borrower has promised to pay. The loan changes only when you record a repayment."
        back={back}
      />
      <CollectionForm id={crypto.randomUUID()} loans={loans.map(({ id, label }) => ({ id, label }))} loanId={chosen?.id} today={today} returnTo={back.href} />
    </FormPage>
  );
}
