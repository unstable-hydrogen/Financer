import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { redirect } from "next/navigation";
import { Badge, Empty, PageHeader, Panel, TextLink } from "@/components/ui/page";
import { getFormat } from "@/lib/format";
import { openLoans } from "@/lib/loans";

export const metadata: Metadata = { title: "Record repayment" };

/** Chooses the loan a repayment is for. */
export default async function ChooseLoanPage() {
  const [{ money, date }, loans] = await Promise.all([getFormat(), openLoans()]);
  if (loans.length === 1) redirect(`/lending/loans/${loans[0].id}/repay`);
  return (
    <>
      <PageHeader title="Record repayment" description="Which loan is it for?" back={{ href: "/lending", label: "Lending" }} />
      {loans.length === 0 ? (
        <Empty title="No open loans">There&apos;s nothing to repay. <TextLink href="/lending/loans/new">Create a loan</TextLink> first.</Empty>
      ) : (
        <Panel>
          <ul>
            {loans.map((l) => (
              <li key={l.id}>
                <Link href={`/lending/loans/${l.id}/repay`} className="row flex items-center justify-between gap-4 py-3 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{l.borrower_name}</span>
                    <span className="block text-muted">{money(l.principal)} given {date(l.disbursed_on)}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span className="font-medium tabular-nums">{money(l.outstanding)}</span>
                    {l.status === "overdue" && <Badge tone="bad">Overdue</Badge>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}
