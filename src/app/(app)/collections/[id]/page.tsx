import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { deleteCollection } from "@/app/actions/collections";
import { CollectionForm } from "@/components/collection-form";
import { Confirm } from "@/components/ui/confirm";
import { FormPage, PageHeader } from "@/components/ui/page";
import { id as idField } from "@/lib/fields";
import { getFormat } from "@/lib/format";
import { getLoan } from "@/lib/loans";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Edit collection" };

export default async function EditCollectionPage({ params, searchParams }: PageProps<"/collections/[id]">) {
  const [{ id: rawId }, { from }, { today, money }] = await Promise.all([params, searchParams, getFormat()]);
  const id = idField.safeParse(rawId);
  if (!id.success) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("collections").select("loan_id,expected_on,expected_amount::text,note").eq("id", id.data).maybeSingle();
  if (error) throw new Error("Could not load the collection", { cause: error });
  if (!data) notFound();
  const collection = data as { loan_id: string; expected_on: string; expected_amount: string; note: string };
  const loan = await getLoan(collection.loan_id);
  const back = from === "loan" ? { href: `/lending/loans/${loan.id}`, label: "Loan" } : { href: "/collections", label: "Collections" };
  return (
    <FormPage>
      <PageHeader title="Edit collection" description={`${loan.borrower_name}, ${money(loan.principal)} loan`} back={back} />
      <CollectionForm id={id.data} loans={[]} today={today} existing={collection} returnTo={back.href} />
      <div className="mt-10">
        <Confirm
          action={deleteCollection} fields={{ id: id.data, return_to: back.href }} trigger="Delete collection"
          title="Delete this scheduled collection?" confirm="Delete collection" danger
        >
          Only the schedule is removed. The loan and its repayments stay as they are.
        </Confirm>
      </div>
    </FormPage>
  );
}
