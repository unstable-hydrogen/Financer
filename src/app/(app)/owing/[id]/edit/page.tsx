import type { Metadata } from "next";
import { OwingForm } from "@/components/owing-forms";
import { FormPage, PageHeader } from "@/components/ui/page";
import { getFormat } from "@/lib/format";
import { getOwing } from "@/lib/loans";

export const metadata: Metadata = { title: "Edit" };

export default async function EditOwingPage({ params }: PageProps<"/owing/[id]/edit">) {
  const owing = await getOwing((await params).id);
  const { today } = await getFormat();
  return (
    <FormPage>
      <PageHeader title={owing.borrower_name} back={{ href: `/owing/${owing.id}`, label: "Back" }} />
      <OwingForm id={owing.id} owing={owing} today={today} />
    </FormPage>
  );
}
