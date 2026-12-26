import type { Metadata } from "next";
import { PocketList } from "@/components/pocket-list";
import Link from "@/components/ui/link";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import { lendingLine } from "@/lib/lending-line";
import type { BorrowerRow, Loan } from "@/lib/types";

export const metadata: Metadata = { title: "Pocket" };

/** The few things worth knowing away from the desk, on one phone screen. */
export default async function PocketPage() {
  const [{ money }, line, borrowers, owing] = await Promise.all([
    getFormat(), lendingLine(), read<BorrowerRow>("borrowers_overview"), read<Loan>("loans_overview", { p_owing: true }),
  ]);
  return (
    <div className="mx-auto max-w-md">
      <h1 className="sr-only">Pocket</h1>
      <p className="text-sm text-muted">Total balance</p>
      <p className="mt-1 text-5xl font-medium tracking-tight tabular-nums">{money(line.room.available)}</p>
      <Link href="/plan" className="row mt-6 block py-3 text-sm">
        <span className="block font-medium">Free to lend: {line.free}</span>
        <span className="text-muted">{line.next ? `Next: ${line.next.amount} ${line.next.on === "today" ? "today" : `on ${line.next.on}`}, from ${line.next.name}` : "Nothing with a date is on its way"}</span>
      </Link>
      <PocketList people={[
        ...borrowers.filter((b) => !b.only_owing).map((b) => ({ href: `/lending/borrowers/${b.id}`, name: b.name, owes: money(b.outstanding), detail: b.outstanding === "0.00" ? "Nothing owed" : "Lending" })),
        ...owing.filter((o) => o.status !== "closed").map((o) => ({ href: `/owing/${o.id}`, name: o.borrower_name, owes: money(o.outstanding), detail: "Owing, no interest" })),
      ]} />
    </div>
  );
}
