import type { Metadata } from "next";
import { CategoryRow, NewCategoryForm } from "@/components/money-forms";
import { FormPage, PageHeader, Panel } from "@/components/ui/page";
import { requireUser } from "@/lib/auth";
import { read } from "@/lib/db";
import type { Category } from "@/lib/types";

export const metadata: Metadata = { title: "Expense categories" };

export default async function CategoriesPage() {
  await requireUser();
  const categories = await read<Category>("categories_overview");
  const active = categories.filter((c) => !c.archived);
  const archived = categories.filter((c) => c.archived);
  return (
    <FormPage>
      <PageHeader title="Expense categories" back={{ href: "/income-expenses", label: "Income & Expenses" }} />
      <Panel title="Add a category"><NewCategoryForm id={crypto.randomUUID()} /></Panel>
      {active.length > 0 && (
        <Panel title="Your categories"><ul>{active.map((c) => <CategoryRow key={c.id} category={c} />)}</ul></Panel>
      )}
      {archived.length > 0 && (
        <Panel title="Archived">
          <p className="-mt-3 mb-4 text-sm text-muted">Past expenses keep these categories. New ones can&apos;t use them.</p>
          <ul>{archived.map((c) => <CategoryRow key={c.id} category={c} />)}</ul>
        </Panel>
      )}
    </FormPage>
  );
}
