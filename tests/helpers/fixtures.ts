import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";

export type Row = Record<string, unknown>;
export type Fixture = Record<string, Row>;

/** One valid row per table for a user. Column values double as insert payloads. */
export function buildFixture(userId: string): Fixture {
  const id = randomUUID;
  const ids = {
    category: id(), rule: id(), income: id(), goal: id(), goal2: id(),
    borrower: id(), loan: id(), correction: id(), repayment: id(), reminder: id(),
  };
  const own = { user_id: userId };
  const d = "2026-01-01";
  return {
    expense_categories: { ...own, id: ids.category, name: "Pets" },
    recurring_rules: { ...own, id: ids.rule, kind: "expense", amount: "10.00", category_id: ids.category, frequency: "monthly", starts_on: d },
    income_records: { ...own, id: ids.income, amount: "1000.00", received_on: d },
    savings_goals: { ...own, id: ids.goal, name: "France trip", target_amount: "50000.00", starts_on: d, target_date: "2026-12-31" },
    savings_contributions: { ...own, id: id(), amount: "400.00", source: "income", income_id: ids.income, goal_id: ids.goal, contributed_on: d },
    savings_withdrawals: { ...own, id: id(), amount: "50.00", goal_id: ids.goal, withdrawn_on: d },
    goal_transfers: { ...own, id: id(), from_goal_id: ids.goal, amount: "20.00", transferred_on: d },
    borrowers: { ...own, id: ids.borrower, name: "Rahul", phone: "9999999999" },
    loans: { ...own, id: ids.loan, borrower_id: ids.borrower, principal: "5000.00", disbursed_on: d, charge_model: "weekly_fixed", charge_amount: "1000.00", due_on: "2026-02-01" },
    loan_corrections: { ...own, id: ids.correction, loan_id: ids.loan, reason: "Wrong date" },
    loan_charge_events: { ...own, id: id(), loan_id: ids.loan, period_no: 1, accrued_on: "2026-01-08", amount: "1000.00" },
    repayments: { ...own, id: ids.repayment, loan_id: ids.loan, amount: "1500.00", paid_on: "2026-01-08" },
    repayment_allocations: { ...own, id: id(), loan_id: ids.loan, repayment_id: ids.repayment, charges_before: "1000.00", principal_before: "5000.00", charges_paid: "1000.00", principal_paid: "500.00", charges_after: "0.00", principal_after: "4500.00" },
    loan_documents: { ...own, id: id(), loan_id: ids.loan, storage_path: `${userId}/${ids.loan}/note.pdf`, file_name: "note.pdf", mime_type: "application/pdf", size_bytes: 100 },
    collections: { ...own, id: id(), loan_id: ids.loan, expected_on: "2026-01-15", expected_amount: "500.00" },
    investments: { ...own, id: id(), name: "Gold", category: "gold", invested_amount: "100.00", current_value: "120.00", purchased_on: d },
    expenses: { ...own, id: id(), category_id: ids.category, amount: "30.00", spent_on: d, recurring_rule_id: ids.rule },
    budgets: { ...own, id: id(), category_id: ids.category, month: d, amount: "300.00" },
    reminders: { ...own, id: ids.reminder, title: "Collect from Rahul", borrower_id: ids.borrower, loan_id: ids.loan, due_on: "2026-01-15" },
    lend_requests: { ...own, id: id(), person: "Kiran", amount: "2000.00" },
    accepted_checks: { ...own, id: id(), key: "loan:x" },
    notifications: { ...own, id: id(), reminder_id: ids.reminder, title: "Due today", dedupe_key: ids.reminder },
    audit_logs: { ...own, id: id(), table_name: "loans", record_id: ids.loan, action: "update" },
    push_devices: { ...own, id: id(), endpoint: `https://fcm.googleapis.com/fcm/send/${id()}`, p256dh: "B".repeat(87), auth: "a".repeat(22) },
  };
}

type Queryable = Pick<PGlite, "query">;

export function insertRow(q: Queryable, table: string, row: Row) {
  const cols = Object.keys(row);
  return q.query(
    `insert into public.${table} (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")})`,
    Object.values(row),
  );
}

/** Seeds as the database owner, bypassing RLS. */
export async function seed(db: PGlite, fixture: Fixture) {
  await db.transaction(async (tx) => {
    for (const [table, row] of Object.entries(fixture)) await insertRow(tx, table, row);
  });
}
