import type { Metadata } from "next";
import { RecurringForm } from "@/components/money-forms";
import { FormPage, PageHeader } from "@/components/ui/page";
import { getFormat } from "@/lib/format";
import { categoryOptions } from "@/lib/money-entries";

export const metadata: Metadata = { title: "Add recurring entry" };

export default async function NewRecurringPage() {
  const { today } = await getFormat();
  return (
    <FormPage>
      <PageHeader title="Add recurring entry" back={{ href: "/income-expenses/recurring", label: "Recurring entries" }} />
      <RecurringForm id={crypto.randomUUID()} categories={await categoryOptions()} today={today} />
    </FormPage>
  );
}
