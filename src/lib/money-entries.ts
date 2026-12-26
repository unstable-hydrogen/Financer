import "server-only";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { catchUp } from "@/lib/catch-up";
import { addDays, periodRange } from "@/lib/dates";
import { read } from "@/lib/db";
import { id as idField } from "@/lib/fields";
import type { Category, MoneyEntry, RecurringRule } from "@/lib/types";

/** Loads one of the user's income or expense entries, or shows the not-found page. */
export async function getEntry(kind: MoneyEntry["kind"], rawId: string): Promise<MoneyEntry> {
  await requireUser();
  const id = idField.safeParse(rawId);
  if (!id.success) notFound();
  const [entry] = await read<MoneyEntry>("money_entries", { p_id: id.data });
  if (entry?.kind !== kind) notFound();
  return entry;
}

/** Loads one of the user's recurring entries, or shows the not-found page. */
export async function getRule(id: string): Promise<RecurringRule> {
  await catchUp();
  const rule = (await read<RecurringRule>("recurring_list")).find((r) => r.id === id);
  if (!rule) notFound();
  return rule;
}

export const ruleStatus = (rule: RecurringRule, date: (iso: string) => string) =>
  !rule.active ? "Paused" : rule.next_on ? `Next on ${date(rule.next_on)}` : "Ended";

/** Categories to choose from. An archived one stays available where it is already used. */
export async function categoryOptions(current?: string | null) {
  const categories = await read<Category>("categories_overview");
  return categories.filter((c) => !c.archived || c.id === current).map(({ id, name }) => ({ id, name }));
}

/** Income of this month and last month that was recorded on its own and isn't fully saved yet. */
export async function unsavedIncome(today: string): Promise<MoneyEntry[]> {
  await catchUp();
  const { from } = periodRange("month", today);
  const months = await Promise.all([from, addDays(from, -1)].map((day) => read<MoneyEntry>("money_entries", { p_month: day })));
  return months.flat().filter((e) => e.kind === "income" && !e.allocation_id && e.saved !== e.amount).slice(0, 4);
}
