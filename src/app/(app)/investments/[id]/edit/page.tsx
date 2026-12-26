import type { Metadata } from "next";
import { InvestmentForm } from "@/components/investment-forms";
import { FormPage, PageHeader } from "@/components/ui/page";
import { getFormat } from "@/lib/format";
import { getInvestment } from "@/lib/investments";

export const metadata: Metadata = { title: "Edit investment" };

export default async function EditInvestmentPage({ params }: PageProps<"/investments/[id]/edit">) {
  const investment = await getInvestment((await params).id);
  const { today } = await getFormat();
  return (
    <FormPage>
      <PageHeader title="Edit investment" back={{ href: `/investments/${investment.id}`, label: investment.name }} />
      <InvestmentForm id={investment.id} investment={investment} today={today} />
    </FormPage>
  );
}
