import type { Metadata } from "next";
import { ReminderForm } from "@/components/reminder-form";
import { FormPage, PageHeader } from "@/components/ui/page";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import { openLoans } from "@/lib/loans";
import type { BorrowerRow } from "@/lib/types";

export const metadata: Metadata = { title: "Create reminder" };

export default async function NewReminderPage({ searchParams }: PageProps<"/reminders/new">) {
  const [{ loan: loanId }, { today }, loans, borrowers] = await Promise.all([
    searchParams, getFormat(), openLoans(), read<BorrowerRow>("borrowers_overview"),
  ]);
  const loan = loans.find((l) => l.id === loanId);
  const back = loan ? { href: `/lending/loans/${loan.id}`, label: "Loan" } : { href: "/reminders", label: "Reminders" };
  return (
    <FormPage>
      <PageHeader title="Create reminder" back={back} />
      <ReminderForm
        id={crypto.randomUUID()}
        initial={loan && {
          title: `Collect from ${loan.borrower_name}`.slice(0, 150), category: "loan", loan_id: loan.id, borrower_id: loan.borrower_id,
          due_on: loan.due_on && loan.due_on > today ? loan.due_on : today,
        }}
        borrowers={borrowers.map((b) => ({ id: b.id, label: b.name }))}
        loans={loans.map(({ id, label }) => ({ id, label }))}
        today={today}
        returnTo={back.href}
      />
    </FormPage>
  );
}
