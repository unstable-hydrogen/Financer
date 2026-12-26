import type { Metadata } from "next";
import { OwingForm } from "@/components/owing-forms";
import { FormPage, PageHeader } from "@/components/ui/page";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import type { BorrowerRow } from "@/lib/types";

export const metadata: Metadata = { title: "Add to Owing" };

export default async function NewOwingPage() {
  const [{ today }, people] = await Promise.all([getFormat(), read<BorrowerRow>("borrowers_overview")]);
  return (
    <FormPage>
      <PageHeader title="Who owes you?" description="No interest is ever added." back={{ href: "/owing", label: "Owing" }} />
      <OwingForm id={crypto.randomUUID()} people={[...new Set(people.map((p) => p.name))]} today={today} />
    </FormPage>
  );
}
