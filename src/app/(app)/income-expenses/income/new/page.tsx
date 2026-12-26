import type { Metadata } from "next";
import { IncomeForm } from "@/components/money-forms";
import { FormPage, PageHeader, TextLink } from "@/components/ui/page";
import { getFormat } from "@/lib/format";

export const metadata: Metadata = { title: "Add income" };

export default async function NewIncomePage() {
  const { today } = await getFormat();
  return (
    <FormPage>
      <PageHeader
        title="Add income" back={{ href: "/income-expenses", label: "Income & Expenses" }}
        description={<>It counts towards your savings rate. To save part of it straight away, use <TextLink href="/savings/allocate">Allocate income</TextLink> instead.</>}
      />
      <IncomeForm id={crypto.randomUUID()} today={today} />
    </FormPage>
  );
}
