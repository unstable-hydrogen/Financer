import type { Metadata } from "next";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { Avatar, Badge, Empty, PageHeader, Panel, RowLink } from "@/components/ui/page";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import { sumMoney } from "@/lib/money";
import type { Loan } from "@/lib/types";

export const metadata: Metadata = { title: "Owing" };

export default async function OwingPage() {
  const [{ money, date }, all] = await Promise.all([getFormat(), read<Loan>("loans_overview", { p_owing: true })]);
  const open = all.filter((o) => o.status !== "closed");
  const settled = all.filter((o) => o.status === "closed").toSorted((a, b) => (b.last_repayment_on ?? "").localeCompare(a.last_repayment_on ?? ""));
  const people = new Set(open.map((o) => o.borrower_id)).size;
  return (
    <>
      <PageHeader title="Owing" description="People who owe you money, without any interest. It's kept apart from Lending.">
        <Button asChild><Link href="/owing/new">Add someone</Link></Button>
      </PageHeader>
      {all.length === 0 ? <Empty title="Nobody owes you anything">Add a friend you gave money to, or paid for. What they owe stays the same until they pay you back.</Empty> : (
        <>
          <Panel>
            <p className="text-sm text-muted">Owed to you</p>
            <p className="mt-1.5 text-5xl font-medium tracking-tight break-words tabular-nums sm:text-7xl"><span className="figure inline-block">{money(sumMoney(open.map((o) => o.outstanding)))}</span></p>
            <p className="mt-3 text-muted">{open.length === 0 ? "Everyone has paid you back." : `By ${people} ${people === 1 ? "person" : "people"}.`}</p>
          </Panel>
          {open.length > 0 && (
            <Panel title="Who owes you">
              <ul className="-my-2">
                {open.map((o) => (
                  <RowLink
                    key={o.id} href={`/owing/${o.id}`} lead={<Avatar name={o.borrower_name} />} title={o.borrower_name}
                    detail={[o.notes, `Since ${date(o.disbursed_on)}`, o.due_on && `Pays by ${date(o.due_on)}`].filter(Boolean).join(" · ")}
                    value={money(o.outstanding)} note={o.status === "overdue" ? <Badge tone="bad">Late</Badge> : o.outstanding !== o.principal ? `of ${money(o.principal)}` : undefined}
                  />
                ))}
              </ul>
            </Panel>
          )}
          {settled.length > 0 && (
            <Panel title={`Settled (${settled.length})`}>
              <ul className="-my-2">
                {settled.map((o) => (
                  <RowLink
                    key={o.id} href={`/owing/${o.id}`} lead={<Avatar name={o.borrower_name} />} title={o.borrower_name}
                    detail={[o.notes, `${date(o.disbursed_on)} to ${date(o.last_repayment_on ?? o.disbursed_on)}`].filter(Boolean).join(" · ")} value={money(o.principal)}
                  />
                ))}
              </ul>
            </Panel>
          )}
        </>
      )}
    </>
  );
}
