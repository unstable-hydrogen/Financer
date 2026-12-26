import type { Metadata } from "next";
import { BorrowerForm } from "@/components/lending-forms";
import { FormPage, PageHeader } from "@/components/ui/page";
import { requireProfile } from "@/lib/auth";

export const metadata: Metadata = { title: "Add borrower" };

export default async function NewBorrowerPage({ searchParams }: PageProps<"/lending/borrowers/new">) {
  await requireProfile();
  const { then } = await searchParams;
  return (
    <FormPage>
      <PageHeader title="Add borrower" description="Save only the details you need." back={{ href: "/lending", label: "Lending" }} />
      <BorrowerForm id={crypto.randomUUID()} then={then === "loan" ? "loan" : undefined} />
    </FormPage>
  );
}
