import type { Metadata } from "next";
import { BudgetForm } from "@/components/money-forms";
import { FormPage, PageHeader } from "@/components/ui/page";
import { monthName } from "@/lib/dates";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import type { Category, CategoryMonth, MoneyMonth } from "@/lib/types";

export const metadata: Metadata = { title: "Budgets" };

export default async function BudgetsPage() {
  const { today } = await getFormat();
  const [[m], spending, categories] = await Promise.all([
    read<MoneyMonth>("money_month", { p_month: today }),
    read<CategoryMonth>("month_categories", { p_month: today }),
    read<Category>("categories_overview"),
  ]);
  const budgets = new Map(spending.map((c) => [c.category_id, c.budget]));
  // An archived category is listed only while it still has a budget to remove.
  const rows = categories
    .filter((c) => !c.archived || budgets.get(c.id))
    .map(({ id, name }) => ({ id, name, budget: budgets.get(id) ?? null }));
  return (
    <FormPage>
      <PageHeader
        title="Monthly budgets" back={{ href: "/income-expenses", label: "Income & Expenses" }}
        description={`They apply from ${monthName(today)} until you change them. Leave an amount empty for no budget.`}
      />
      <BudgetForm total={m.budget} categories={rows} />
    </FormPage>
  );
}
