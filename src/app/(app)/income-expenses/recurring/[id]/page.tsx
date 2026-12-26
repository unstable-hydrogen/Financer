import type { Metadata } from "next";
import { deleteRecurring, setRecurring } from "@/app/actions/money";
import { RecurringForm } from "@/components/money-forms";
import { Confirm } from "@/components/ui/confirm";
import { FormPage, PageHeader } from "@/components/ui/page";
import { getFormat } from "@/lib/format";
import { categoryOptions, getRule, ruleStatus } from "@/lib/money-entries";

export const metadata: Metadata = { title: "Edit recurring entry" };

export default async function RecurringEntryPage({ params }: PageProps<"/income-expenses/recurring/[id]">) {
  const rule = await getRule((await params).id);
  const [{ today, date }, categories] = await Promise.all([getFormat(), categoryOptions(rule.category_id)]);
  return (
    <FormPage>
      <PageHeader
        title={`Edit recurring ${rule.kind}`} description={ruleStatus(rule, date)}
        back={{ href: "/income-expenses/recurring", label: "Recurring entries" }}
      />
      <RecurringForm id={rule.id} rule={rule} categories={categories} today={today} />
      <div className="mt-8 flex flex-wrap gap-2 pt-8">
        {rule.active ? (
          <Confirm action={setRecurring} fields={{ id: rule.id, active: "false" }} trigger="Pause" title="Pause this recurring entry?" confirm="Pause">
            Nothing is added while it&apos;s paused. If you resume it, the dates in between are skipped.
          </Confirm>
        ) : (
          <Confirm action={setRecurring} fields={{ id: rule.id, active: "true" }} trigger="Resume" title="Resume this recurring entry?" confirm="Resume">
            Entries are added again from today. Dates that passed while it was paused are skipped.
          </Confirm>
        )}
        <Confirm action={deleteRecurring} fields={{ id: rule.id }} trigger="Delete" title="Delete this recurring entry?" confirm="Delete" danger>
          Nothing more will be added. Entries that are already recorded stay.
        </Confirm>
      </div>
    </FormPage>
  );
}
