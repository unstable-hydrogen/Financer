import { BarList } from "@/components/bar-list";
import { Split } from "@/components/split";
import { getFormat } from "@/lib/format";
import { INVESTMENT_CATEGORIES } from "@/lib/labels";
import type { InvestmentGroup } from "@/lib/types";

/** What each category is worth now, as parts of a circle. */
export function InvestmentSplit({ groups, beside }: { groups: InvestmentGroup[]; beside?: boolean }) {
  return <Split beside={beside} caption="Current value" parts={groups.map((g) => ({ key: g.category, name: INVESTMENT_CATEGORIES[g.category], amount: g.current_value }))} />;
}

/** What was invested in each category beside what it is worth now. */
export async function InvestmentBars({ groups }: { groups: InvestmentGroup[] }) {
  const { money, gain } = await getFormat();
  return (
    <BarList
      legend={[{ name: "Invested", tone: "context" }, { name: "Current value", tone: "a" }]}
      rows={groups.map((g) => ({
        key: g.category,
        title: INVESTMENT_CATEGORIES[g.category],
        value: money(g.current_value),
        note: `${money(g.invested)} invested · ${gain(g.profit, g.profit_percent)}`,
        bars: [{ tone: "context", value: g.invested }, { tone: "a", value: g.current_value }],
      }))}
    />
  );
}
