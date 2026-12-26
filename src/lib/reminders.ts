import "server-only";
import type { ReminderItem } from "@/components/reminder-board";
import { formatTime } from "@/lib/dates";
import { getFormat } from "@/lib/format";
import { REPEATS } from "@/lib/labels";
import type { Reminder } from "@/lib/types";

/** Prepares reminders for display, in the user's formats. */
export async function reminderItems(reminders: Reminder[]): Promise<ReminderItem[]> {
  const { date, money, moment } = await getFormat();
  return reminders.map((r) => {
    const due = `${date(r.due_on)}${r.due_time ? `, ${formatTime(r.due_time)}` : ""}`;
    const parts = r.status === "pending"
      ? [
          r.snoozed_until ? `Snoozed until ${moment(r.snoozed_until)}` : `Due ${due}`,
          r.repeat !== "none" && `Repeats ${REPEATS[r.repeat].toLowerCase()}`,
        ]
      : [r.status === "completed" ? "Completed" : "Dismissed", `was due ${due}`];
    return {
      id: r.id, dueOn: r.due_on, title: r.title, description: r.description, high: r.priority === "high",
      when: [...parts, r.borrower_name].filter(Boolean).join(" · "),
      canSnooze: r.bucket === "overdue" || r.bucket === "today",
      loan: r.loan_id && r.loan_principal
        ? { href: `/lending/loans/${r.loan_id}`, label: `${money(r.loan_principal)} loan` }
        : null,
    };
  });
}
