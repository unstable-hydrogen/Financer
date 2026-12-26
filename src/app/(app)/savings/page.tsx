import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { MonthlyChart, MonthlyPanel } from "@/components/monthly-panel";
import { Ring } from "@/components/ring";
import { SavingsHistory } from "@/components/savings-history";
import { Split } from "@/components/split";
import { Button } from "@/components/ui/button";
import { Beside, Empty, Figures, PageHeader, Panel, Stack } from "@/components/ui/page";
import { catchUp } from "@/lib/catch-up";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import { subtractMoney } from "@/lib/money";
import type { Goal, SavingsEntry, SavingsMonth, SavingsSummary } from "@/lib/types";

export const metadata: Metadata = { title: "Savings" };
const PAGE = 50;

export default async function SavingsPage({ searchParams }: PageProps<"/savings">) {
  await catchUp(); // recurring income counts towards the savings rate
  const page = Math.min(Math.max(Math.trunc(Number((await searchParams).page)) || 1, 1), 100_000);
  const [{ money }, [s], goals, months, rows] = await Promise.all([
    getFormat(),
    read<SavingsSummary>("savings_summary"),
    read<Goal>("goals_overview"),
    read<SavingsMonth>("savings_by_month", { p_months: 12 }),
    // One extra row tells us whether there is another page.
    read<SavingsEntry>("savings_history", { p_limit: PAGE + 1, p_offset: (page - 1) * PAGE }),
  ]);
  const entries = rows.slice(0, PAGE);
  const started = months.some((m) => m.balance !== "0.00" || m.contributions !== "0.00");
  return (
    <>
      <PageHeader title="Savings" description="Only money you choose to set aside is counted here.">
        <Button asChild><Link href="/savings/add">Add savings</Link></Button>
        <Button asChild variant="outline"><Link href="/savings/allocate">Allocate income</Link></Button>
        <Button asChild variant="outline"><Link href="/savings/withdraw">Withdraw</Link></Button>
        <Button asChild variant="outline"><Link href="/savings/transfer">Transfer</Link></Button>
      </PageHeader>
      <Beside>
        <Figures
          narrow label="Net savings"
          value={money(s.net)}
          hint={s.savings_rate ? `You save ${s.savings_rate}% of the income you've recorded` : undefined}
          items={[
            ["Total contributions", money(s.contributions)],
            ["From income", money(s.income_linked)],
            ["Added directly", money(s.direct)],
            ["Withdrawals", money(s.withdrawals)],
            ["Recorded income", money(s.total_income)],
            ["Not in a goal", money(s.unallocated)],
          ]}
        >
          {started && (
            <MonthlyChart
              name="Savings balance" kind="line" fill idle="Balance at the end of each month" rows={months}
              series={[{ name: "at the end of the month", tone: "a", value: (r) => r.balance }]}
            />
          )}
        </Figures>
        {(s.net !== "0.00" || s.savings_rate) && (
          <Stack>
            {s.net !== "0.00" && (
              <Panel title="Where your savings are" center>
                <Split
                  caption="In goals" total={subtractMoney(s.net, s.unallocated) ?? s.net} other="Other goals"
                  parts={[
                    ...goals.map((g) => ({ key: g.id, name: g.name, amount: g.saved, href: `/goals/${g.id}` })),
                    { key: "unallocated", name: "Not in a goal", amount: s.unallocated, rest: true },
                  ]}
                />
              </Panel>
            )}
            {s.savings_rate && (
              <Panel title="Savings rate" center>
                <div className="flex items-center gap-5">
                  <Ring label="Savings rate" percent={s.savings_rate} className="size-28"><span className="text-xl font-medium">{s.savings_rate}%</span></Ring>
                  <p className="min-w-0 text-sm leading-6 text-muted">
                    <span className="font-medium text-foreground tabular-nums">{money(s.income_linked)}</span> saved from <span className="font-medium text-foreground tabular-nums">{money(s.total_income)}</span> of income
                  </p>
                </div>
              </Panel>
            )}
          </Stack>
        )}
      </Beside>
      {entries.length === 0 && page === 1 ? (
        <Empty title="No savings yet">
          Add an amount directly, or allocate part of your income to see your savings rate.
        </Empty>
      ) : (
        <>
        {started && page === 1 && (
          <MonthlyPanel
            title="Saved and withdrawn by month" kind="grouped" rows={months} className="mb-6"
            series={[
              { name: "saved", tone: "a", value: (r) => r.contributions },
              { name: "withdrawn", tone: "b", value: (r) => r.withdrawals },
            ]}
          />
        )}
        <Panel title="History">
          <SavingsHistory entries={entries} />
          {(page > 1 || rows.length > PAGE) && (
            <nav aria-label="History pages" className="mt-4 flex justify-between">
              {page > 1 ? <Button asChild variant="outline"><Link href={`/savings?page=${page - 1}`}>Newer</Link></Button> : <span />}
              {rows.length > PAGE && <Button asChild variant="outline"><Link href={`/savings?page=${page + 1}`}>Older</Link></Button>}
            </nav>
          )}
        </Panel>
        </>
      )}
    </>
  );
}
