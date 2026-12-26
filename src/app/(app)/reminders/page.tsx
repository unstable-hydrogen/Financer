import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { ReminderBoard } from "@/components/reminder-board";
import { Button } from "@/components/ui/button";
import { Empty, PageHeader } from "@/components/ui/page";
import { read } from "@/lib/db";
import { reminderItems } from "@/lib/reminders";
import type { Reminder } from "@/lib/types";

export const metadata: Metadata = { title: "Reminders" };

const GROUPS = [["overdue", "Overdue"], ["today", "Today"], ["upcoming", "Upcoming"]] as const;

export default async function RemindersPage() {
  const reminders = await read<Reminder>("reminders_list");
  const inBucket = (bucket: Reminder["bucket"]) => reminderItems(reminders.filter((r) => r.bucket === bucket));
  const [done, ...groups] = await Promise.all([
    inBucket("done"),
    ...GROUPS.map(async ([bucket, title]) => ({ title, items: await inBucket(bucket) })),
  ]);
  const shown = groups.filter((g) => g.items.length > 0);
  return (
    <>
      <PageHeader title="Reminders"><Button asChild><Link href="/reminders/new">Create reminder</Link></Button></PageHeader>
      {shown.length === 0 && (
        <div className="mb-6">
          <Empty title={done.length > 0 ? "You're all caught up" : "No reminders yet"}>
            Set one for a collection, a savings habit or any date you don&apos;t want to miss.
          </Empty>
        </div>
      )}
      <ReminderBoard groups={shown} done={done.slice(0, 50)} />
    </>
  );
}
