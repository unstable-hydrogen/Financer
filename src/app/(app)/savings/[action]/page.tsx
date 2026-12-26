import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { SavingsForm, type SavingsKind } from "@/components/savings-forms";
import { FormPage, PageHeader, Panel, RowLink } from "@/components/ui/page";
import { requireProfile } from "@/lib/auth";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import { INCOME_SOURCES } from "@/lib/labels";
import { getEntry, unsavedIncome } from "@/lib/money-entries";
import type { Goal } from "@/lib/types";

const COPY: Record<SavingsKind, [title: string, description: string]> = {
  add: ["Add savings", "Record money you've set aside, without entering your income."],
  allocate: ["Allocate income", "Record income and the part you're saving. The rest isn't tracked."],
  withdraw: ["Withdraw savings", "Record money you've taken out of your savings."],
  transfer: ["Transfer between goals", "Your total savings stay the same."],
};
const isKind = (v: string): v is SavingsKind => Object.hasOwn(COPY, v);

export async function generateMetadata({ params }: PageProps<"/savings/[action]">): Promise<Metadata> {
  const { action } = await params;
  return { title: isKind(action) ? COPY[action][0] : "Page not found" };
}

export default async function SavingsActionPage({ params, searchParams }: PageProps<"/savings/[action]">) {
  const [{ action }, { goal, income: incomeId }] = await Promise.all([params, searchParams]);
  if (!isKind(action)) notFound();
  const income = action === "allocate" && typeof incomeId === "string" ? await getEntry("income", incomeId) : null;
  // Income recorded together with savings is edited together with them.
  if (income?.allocation_id) redirect(`/savings/entries/${income.allocation_id}`);

  const [format, profile, goals] = await Promise.all([getFormat(), requireProfile(), read<Goal>("goals_overview")]);
  const recorded = action === "allocate" && !income && profile.expenses_enabled ? await unsavedIncome(format.today) : [];
  const option = (g: Goal) => ({ id: g.id, name: `${g.name} (${format.money(g.saved)} saved)`, available: g.saved });
  const chosen = goals.find((g) => g.id === goal);
  const back = chosen ? { href: `/goals/${chosen.id}`, label: chosen.name } : { href: "/savings", label: "Savings" };
  return (
    <FormPage>
      {income ? (
        <PageHeader
          title="Save from income" back={back}
          description={`${INCOME_SOURCES[income.income_source!]} of ${format.money(income.amount)}, received on ${format.date(income.entry_date)}.${income.saved ? ` You've already saved ${format.money(income.saved)} of it.` : ""}`}
        />
      ) : <PageHeader title={COPY[action][0]} description={COPY[action][1]} back={back} />}
      {recorded.length > 0 && (
        <Panel title="Income you've already recorded">
          <p className="-mt-3 mb-2 text-sm text-muted">Choose it here to save part of it, so that it isn&apos;t counted twice.</p>
          <ul>
            {recorded.map((e) => (
              <RowLink
                key={e.id} href={`/savings/allocate?income=${e.id}`} title={INCOME_SOURCES[e.income_source!]} detail={format.date(e.entry_date)}
                value={format.money(e.amount)} note={e.saved && `${format.money(e.saved)} saved`}
              />
            ))}
          </ul>
        </Panel>
      )}
      <SavingsForm
        kind={action}
        requestId={crypto.randomUUID()}
        today={format.today}
        currency={format.currency}
        sources={goals.filter((g) => g.saved !== "0.00").map(option)}
        targets={goals.filter((g) => g.status === "active").map(option)}
        goalId={chosen?.id}
        fromIncome={income ? { id: income.id, amount: income.amount, saved: income.saved ?? "0.00" } : undefined}
        returnTo={back.href}
      />
    </FormPage>
  );
}
