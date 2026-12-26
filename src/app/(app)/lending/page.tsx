import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { LendingRings } from "@/components/lending-rings";
import { LoanHistory, LoanList } from "@/components/loan-list";
import { MonthlyChart } from "@/components/monthly-panel";
import { Split } from "@/components/split";
import { Button } from "@/components/ui/button";
import { Avatar, Beside, Empty, Figures, PageHeader, Panel, RowLink, Stack } from "@/components/ui/page";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import type { BorrowerRow, LendingMonth, LendingSummary, Loan } from "@/lib/types";

export const metadata: Metadata = { title: "Lending" };

export default async function LendingPage() {
  const [{ money }, [s], months, loans, people] = await Promise.all([
    getFormat(),
    read<LendingSummary>("lending_summary"),
    read<LendingMonth>("lending_by_month", { p_months: 12 }),
    read<Loan>("loans_overview"),
    read<BorrowerRow>("borrowers_overview"),
  ]);
  const borrowers = people.filter((b) => !b.only_owing);
  const open = loans.filter((l) => l.status !== "closed");
  return (
    <>
      <PageHeader title="Lending" description="Private to you. Borrowers can't see these records.">
        <Button asChild><Link href="/lending/loans/new">Create loan</Link></Button>
        <Button asChild variant="outline"><Link href="/lending/borrowers/new">Add borrower</Link></Button>
      </PageHeader>
      {borrowers.length === 0 ? (
        <Empty title="No loans yet">Add the person you&apos;ve lent money to, then record the loan.</Empty>
      ) : (
        <>
          <Beside>
            <Figures
              narrow label="Owed to you"
              value={money(s.outstanding)}
              hint={s.overdue_loans > 0 ? <span className="text-danger">{s.overdue_loans} overdue {s.overdue_loans === 1 ? "loan" : "loans"}</span> : undefined}
              items={[
                ["Principal lent", money(s.principal_lent)],
                ["Principal recovered", money(s.principal_recovered)],
                ["Principal left", money(s.principal_left)],
                ["Charges accrued", money(s.charges_accrued)],
                ["Charges collected", money(s.charges_collected)],
                ["Charges left", money(s.charges_left)],
                ...(s.principal_waived !== "0.00" ? [["Principal waived", money(s.principal_waived)] as [string, string]] : []),
                ...(s.charges_waived !== "0.00" ? [["Charges waived", money(s.charges_waived)] as [string, string]] : []),
              ]}
            >
              {months.some((m) => m.collected !== "0.00") && (
                <>
                  <h2 className="mb-2 text-sm font-medium">Collected by month</h2>
                  <MonthlyChart
                    name="Collected" kind="stacked" fill rows={months}
                    series={[
                      { name: "principal", tone: "a", value: (r) => r.principal_recovered },
                      { name: "charges", tone: "b", value: (r) => r.charges_collected },
                    ]}
                  />
                </>
              )}
            </Figures>
            {s.principal_lent !== "0.00" && (
              <Stack>
                <Panel title="Recovered so far" center>
                  <LendingRings lent={s.principal_lent} recovered={s.principal_recovered} accrued={s.charges_accrued} collected={s.charges_collected} owed={s.outstanding} />
                </Panel>
                {borrowers.filter((b) => b.outstanding !== "0.00").length > 1 && (
                  <Panel title="Who owes you" center>
                    <Split caption="Owed to you" other="Others" parts={borrowers.map((b) => ({ key: b.id, name: b.name, amount: b.outstanding, href: `/lending/borrowers/${b.id}` }))} />
                  </Panel>
                )}
              </Stack>
            )}
          </Beside>
          {open.length > 0 && <Panel title="Loans"><LoanList loans={open} /></Panel>}
          <Panel title="Borrowers">
            <ul className="-my-2 ">
              {borrowers.map((b) => (
                <RowLink
                  key={b.id} href={`/lending/borrowers/${b.id}`} lead={<Avatar name={b.name} />} title={b.name}
                  detail={`${b.open_loans} open ${b.open_loans === 1 ? "loan" : "loans"}`} value={money(b.outstanding)}
                />
              ))}
            </ul>
          </Panel>
          <LoanHistory loans={loans.filter((l) => l.status === "closed")} />
        </>
      )}
    </>
  );
}
