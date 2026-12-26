import type { Metadata } from "next";
import { deleteInvestment } from "@/app/actions/investments";
import { ValueForm } from "@/components/investment-forms";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/confirm";
import Link from "@/components/ui/link";
import { Figures, PageHeader, Panel } from "@/components/ui/page";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import { getInvestment } from "@/lib/investments";
import { INVESTMENT_CATEGORIES } from "@/lib/labels";
import type { InvestmentChange } from "@/lib/types";

export const metadata: Metadata = { title: "Investment" };

export default async function InvestmentPage({ params }: PageProps<"/investments/[id]">) {
  const investment = await getInvestment((await params).id);
  const [{ money, date, day, gain }, changes] = await Promise.all([
    getFormat(), read<InvestmentChange>("investment_changes", { p_id: investment.id }),
  ]);
  return (
    <>
      <PageHeader title={investment.name} description={INVESTMENT_CATEGORIES[investment.category]} back={{ href: "/investments", label: "Investments" }}>
        <Button asChild variant="outline"><Link href={`/investments/${investment.id}/edit`}>Edit</Link></Button>
      </PageHeader>
      <Figures
        label="Current value" value={money(investment.current_value)} hint={`Entered on ${day(investment.valued_at)}`}
        items={[
          ["Invested", money(investment.invested)],
          ["Profit or loss", gain(investment.profit, investment.profit_percent)],
          ["Purchased on", date(investment.purchased_on)],
        ]}
      />
      <Panel title="Update the value"><div className="max-w-md"><ValueForm id={investment.id} value={investment.current_value} /></div></Panel>
      {investment.notes && <Panel title="Notes"><p className="whitespace-pre-wrap break-words text-sm">{investment.notes}</p></Panel>}
      {changes.length > 0 && (
        <Panel title="Earlier values">
          <ul className="text-sm">
            {changes.map((c) => (
              <li key={c.changed_at} className="flex items-baseline justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
                <span className="text-muted">Until {day(c.changed_at)}</span>
                <span className="text-right tabular-nums">{money(c.current_value)}{c.invested !== investment.invested && <span className="block text-muted">{money(c.invested)} invested</span>}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Confirm action={deleteInvestment} fields={{ id: investment.id }} trigger="Delete investment" title="Delete this investment?" confirm="Delete investment" danger>
        It will be removed from your totals. This can&apos;t be undone.
      </Confirm>
    </>
  );
}
