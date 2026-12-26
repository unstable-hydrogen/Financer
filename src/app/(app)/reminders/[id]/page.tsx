import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { deleteReminder } from "@/app/actions/reminders";
import { ReminderForm } from "@/components/reminder-form";
import { Confirm } from "@/components/ui/confirm";
import { FormPage, PageHeader } from "@/components/ui/page";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import { openLoans } from "@/lib/loans";
import type { BorrowerRow, Reminder } from "@/lib/types";

export const metadata: Metadata = { title: "Edit reminder" };

export default async function EditReminderPage({ params }: PageProps<"/reminders/[id]">) {
  const { id } = await params;
  const [reminders, { today, money }, open, borrowers] = await Promise.all([
    read<Reminder>("reminders_list"), getFormat(), openLoans(), read<BorrowerRow>("borrowers_overview"),
  ]);
  const reminder = reminders.find((r) => r.id === id);
  if (!reminder) notFound();
  const loans = open.map((l) => ({ id: l.id, label: l.label }));
  // A repaid loan stays selectable on a reminder that is already about it.
  if (reminder.loan_id && reminder.loan_principal && !loans.some((l) => l.id === reminder.loan_id)) {
    loans.push({ id: reminder.loan_id, label: `${reminder.borrower_name}: ${money(reminder.loan_principal)} (repaid)` });
  }
  return (
    <FormPage>
      <PageHeader title="Edit reminder" back={{ href: "/reminders", label: "Reminders" }} />
      <ReminderForm
        id={reminder.id} reminder={reminder} loans={loans} today={today} returnTo="/reminders"
        borrowers={borrowers.map((b) => ({ id: b.id, label: b.name }))}
      />
      <div className="mt-10">
        <Confirm action={deleteReminder} fields={{ id: reminder.id }} trigger="Delete reminder" title="Delete this reminder?" confirm="Delete reminder" danger>
          {reminder.repeat === "none" ? "It will be permanently removed." : "It will be permanently removed and won't repeat again."}
        </Confirm>
      </div>
    </FormPage>
  );
}
