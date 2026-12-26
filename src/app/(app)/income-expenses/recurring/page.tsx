import type { Metadata } from "next";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { Empty, PageHeader, Panel, RowLink } from "@/components/ui/page";
import { catchUp } from "@/lib/catch-up";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import { INCOME_SOURCES, REPEATS } from "@/lib/labels";
import { ruleStatus } from "@/lib/money-entries";
import type { RecurringRule } from "@/lib/types";

export const metadata: Metadata = { title: "Recurring entries" };

export default async function RecurringPage() {
  await catchUp();
  const [{ money, date }, rules] = await Promise.all([getFormat(), read<RecurringRule>("recurring_list")]);
  return (
    <>
      <PageHeader title="Recurring entries" description="Each one is added on its date, when you open Financer." back={{ href: "/income-expenses", label: "Income & Expenses" }}>
        <Button asChild><Link href="/income-expenses/recurring/new">Add recurring entry</Link></Button>
      </PageHeader>
      {rules.length === 0 ? (
        <Empty title="No recurring entries">Useful for amounts that stay the same, such as a salary, rent or a subscription.</Empty>
      ) : (
        <Panel>
          <ul>
            {rules.map((r) => {
              const type = r.income_source ? INCOME_SOURCES[r.income_source] : r.category_name;
              return (
                <RowLink
                  key={r.id} href={`/income-expenses/recurring/${r.id}`} title={r.description || type}
                  detail={[r.description && type, ruleStatus(r, date)].filter(Boolean).join(" · ")}
                  value={`${r.kind === "income" ? "+" : "−"}${money(r.amount)}`} note={REPEATS[r.frequency]}
                />
              );
            })}
          </ul>
        </Panel>
      )}
    </>
  );
}
