import type { Metadata } from "next";
import { ExpenseForm } from "@/components/money-forms";
import { FormPage, PageHeader } from "@/components/ui/page";
import { getFormat } from "@/lib/format";
import { categoryOptions } from "@/lib/money-entries";

export const metadata: Metadata = { title: "Add expense" };

export default async function NewExpensePage() {
  const { today } = await getFormat();
  return (
    <FormPage>
      <PageHeader title="Add expense" back={{ href: "/income-expenses", label: "Income & Expenses" }} />
      <ExpenseForm id={crypto.randomUUID()} categories={await categoryOptions()} today={today} />
    </FormPage>
  );
}
