import type { Metadata } from "next";
import { GoalForm } from "@/components/savings-forms";
import { FormPage, PageHeader } from "@/components/ui/page";
import { getFormat } from "@/lib/format";

export const metadata: Metadata = { title: "Create goal" };

export default async function NewGoalPage() {
  const { today } = await getFormat();
  return (
    <FormPage>
      <PageHeader title="Create goal" back={{ href: "/goals", label: "Goals" }} />
      <GoalForm id={crypto.randomUUID()} today={today} />
    </FormPage>
  );
}
