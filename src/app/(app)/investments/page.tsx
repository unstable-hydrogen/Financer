import type { Metadata } from "next";
import { InvestmentBars, InvestmentSplit } from "@/components/investment-bars";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { Beside, Empty, Figures, PageHeader, Panel, RowLink } from "@/components/ui/page";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import { INVESTMENT_CATEGORIES } from "@/lib/labels";
import type { Investment, InvestmentGroup, InvestmentSummary } from "@/lib/types";

export const metadata: Metadata = { title: "Investments" };

export default async function InvestmentsPage() {
  const [{ money, day, gain }, [s], groups, investments] = await Promise.all([
    getFormat(),
    read<InvestmentSummary>("investments_summary"),
    read<InvestmentGroup>("investments_by_category"),
    read<Investment>("investments_overview"),
  ]);
  return (
    <>
      <PageHeader title="Investments" description="You enter the values yourself. Nothing is fetched or estimated.">
        <Button asChild><Link href="/investments/new">Add investment</Link></Button>
      </PageHeader>
      {investments.length === 0 ? (
        <Empty title="No investments yet">Add stocks, mutual funds, gold or deposits to see what they&apos;re worth together.</Empty>
      ) : (
        <>
          <Beside>
            <Figures
              narrow label="Current value"
              value={money(s.current_value)}
              items={[["Invested", money(s.invested)], ["Profit or loss", gain(s.profit, s.profit_percent!)], ["Investments", String(s.holdings)]]}
            >
              <InvestmentBars groups={groups} />
            </Figures>
            <Panel title="How it's split" center><InvestmentSplit groups={groups} /></Panel>
          </Beside>
          <Panel title="All investments">
            <ul className="-my-2 ">
              {investments.map((i) => (
                <RowLink
                  key={i.id} href={`/investments/${i.id}`} title={i.name}
                  detail={`${INVESTMENT_CATEGORIES[i.category]} · value from ${day(i.valued_at)}`}
                  value={money(i.current_value)} note={gain(i.profit, i.profit_percent)}
                />
              ))}
            </ul>
          </Panel>
        </>
      )}
    </>
  );
}
