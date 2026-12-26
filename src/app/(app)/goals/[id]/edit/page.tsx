import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GoalForm } from "@/components/savings-forms";
import { FormPage, PageHeader } from "@/components/ui/page";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import type { Goal } from "@/lib/types";

export const metadata: Metadata = { title: "Edit goal" };

export default async function EditGoalPage({ params }: PageProps<"/goals/[id]/edit">) {
  const { id } = await params;
  const [{ today }, goals] = await Promise.all([getFormat(), read<Goal>("goals_overview")]);
  const goal = goals.find((g) => g.id === id);
  if (!goal) notFound();
  return (
    <FormPage>
      <PageHeader title="Edit goal" back={{ href: `/goals/${goal.id}`, label: goal.name }} />
      <GoalForm goal={goal} id={goal.id} today={today} />
    </FormPage>
  );
}
