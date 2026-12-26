import "server-only";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { read } from "@/lib/db";
import { id as idField } from "@/lib/fields";
import { getFormat } from "@/lib/format";
import type { Loan } from "@/lib/types";

/** Loads one of the user's loans, or shows the not-found page. */
export async function getLoan(rawId: string): Promise<Loan> {
  await requireUser();
  const id = idField.safeParse(rawId);
  if (!id.success) notFound();
  const [loan] = await read<Loan>("loans_overview", { p_loan_id: id.data });
  if (!loan) notFound();
  return loan;
}

/** Loans that aren't fully repaid, labeled for choosing from a list. */
export async function openLoans() {
  const [{ money, date }, loans] = await Promise.all([getFormat(), read<Loan>("loans_overview")]);
  return loans
    .filter((l) => l.status !== "closed")
    .map((l) => ({ ...l, label: `${l.borrower_name}: ${money(l.principal)}, given ${date(l.disbursed_on)}` }));
}
