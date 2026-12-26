import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { deleteEntry } from "@/app/actions/savings";
import { EntryForm } from "@/components/savings-forms";
import { Confirm } from "@/components/ui/confirm";
import { FormPage, PageHeader, TextLink } from "@/components/ui/page";
import { read } from "@/lib/db";
import { id as idField } from "@/lib/fields";
import { getFormat } from "@/lib/format";
import type { EntryChange, Goal, SavingsEntry } from "@/lib/types";

export const metadata: Metadata = { title: "Edit entry" };
const TITLES = { contribution: "Edit savings entry", withdrawal: "Edit withdrawal", transfer: "Edit transfer" };

export default async function EntryPage({ params }: PageProps<"/savings/entries/[id]">) {
  const id = idField.safeParse((await params).id);
  if (!id.success) notFound();
  const [format, [entry], changes, goals] = await Promise.all([
    getFormat(),
    read<SavingsEntry>("savings_history", { p_entry_id: id.data }),
    read<EntryChange>("entry_changes", { p_id: id.data }),
    read<Goal>("goals_overview"),
  ]);
  if (!entry) notFound();
  const income = entry.income_amount && format.money(entry.income_amount);
  // The current goal stays selectable even if it no longer accepts new money.
  const options = goals
    .filter((g) => g.id === entry.goal_id || (entry.kind === "withdrawal" ? g.saved !== "0.00" : g.status === "active"))
    .map((g) => ({ id: g.id, name: g.name, available: g.saved }));
  return (
    <FormPage>
      <PageHeader
        title={TITLES[entry.kind]}
        description={
          entry.kind === "transfer" ? `${entry.goal_name ?? "Unallocated savings"} → ${entry.to_goal_name ?? "Unallocated savings"}`
          : entry.income_id ? <>Saved from <TextLink href={`/income-expenses/income/${entry.income_id}`}>{income} income</TextLink></>
          : undefined
        }
        back={{ href: "/savings", label: "Savings" }}
      />
      <EntryForm entry={entry} today={format.today} goals={options} />
      {changes.length > 0 && (
        <section className="mt-8">
          <h2 className="font-medium">Previous versions</h2>
          <ul className="mt-2  text-sm">
            {changes.map((c) => (
              <li key={c.changed_at} className="py-2">
                <span className="tabular-nums">{format.money(c.old_amount)} on {format.date(c.old_date)}</span>
                <span className="text-muted"> · changed {format.day(c.changed_at)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="mt-12">
        <Confirm action={deleteEntry} fields={{ kind: entry.kind, id: entry.id }} trigger="Delete entry" title="Delete this entry?" confirm="Delete entry" danger>
          {entry.income_id ? `Your savings totals will be recalculated. The ${income} income it came from stays recorded.`
            : income ? `This also removes the ${income} income it came from.`
            : "Your savings totals will be recalculated."}
        </Confirm>
      </div>
    </FormPage>
  );
}
