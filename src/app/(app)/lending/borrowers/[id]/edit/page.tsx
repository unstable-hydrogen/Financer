import type { Metadata } from "next";
import { BorrowerForm } from "@/components/lending-forms";
import { FormPage, PageHeader } from "@/components/ui/page";
import { getBorrower } from "@/lib/borrowers";

export const metadata: Metadata = { title: "Edit borrower" };

export default async function EditBorrowerPage({ params }: PageProps<"/lending/borrowers/[id]/edit">) {
  const borrower = await getBorrower((await params).id);
  return (
    <FormPage>
      <PageHeader title="Edit borrower" back={{ href: `/lending/borrowers/${borrower.id}`, label: borrower.name }} />
      <BorrowerForm borrower={borrower} id={borrower.id} />
    </FormPage>
  );
}
