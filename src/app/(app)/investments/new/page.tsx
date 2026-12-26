import type { Metadata } from "next";
import { InvestmentForm } from "@/components/investment-forms";
import { FormPage, PageHeader } from "@/components/ui/page";
import { getFormat } from "@/lib/format";

export const metadata: Metadata = { title: "Add investment" };

export default async function NewInvestmentPage() {
  const { today } = await getFormat();
  return (
    <FormPage>
      <PageHeader title="Add investment" back={{ href: "/investments", label: "Investments" }} />
      <InvestmentForm id={crypto.randomUUID()} today={today} />
    </FormPage>
  );
}
