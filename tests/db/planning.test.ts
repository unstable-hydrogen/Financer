import { randomUUID as uuid } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { as, createTestDb, createUser } from "../helpers/db";
import { insertRow } from "../helpers/fixtures";
import { call, rpc, type Json } from "../helpers/rpc";

let db: PGlite;
let u: string;
let today: string;
let n = 0;
beforeAll(async () => { db = await createTestDb(); });
beforeEach(async () => {
  u = await createUser(db, `plan${n++}@example.test`);
  today = await call(db, u, "my_today");
});

const plus = (days: number) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);
const person = async (name: string) => { const id = uuid(); await insertRow(db, "borrowers", { id, user_id: u, name }); return id; };
const loan = async (name: string, principal: string, on: number, over: Json = {}) => call(db, u, "create_loan", {
  p_request_id: uuid(), p_borrower_id: await person(name), p_principal: principal, p_on: plus(on), p_model: "none", ...over,
});
const repay = (id: string, amount: string, on: number) => call(db, u, "record_repayment", { p_request_id: uuid(), p_loan_id: id, p_amount: amount, p_on: plus(on) });
const income = (amount: string, on: number) => call(db, u, "record_income", { p_request_id: uuid(), p_amount: amount, p_source: "salary", p_on: plus(on), p_note: "" });
const ask = (name: string, amount: string, created: number, user = u) =>
  insertRow(db, "lend_requests", { id: uuid(), user_id: user, person: name, amount, created_at: `${plus(created)}T10:00:00Z` });
const one = async (fn: string, args: Json = {}) => (await rpc(db, u, fn, args))[0];

test("the balance is the same one the dashboard shows, whatever was recorded", async () => {
  const same = async (label: string) => {
    const [[a], [b]] = await Promise.all([rpc(db, u, "lending_room"), rpc(db, u, "progress_summary")]);
    expect([a.available, a.set_aside], label).toEqual([b.available, b.set_aside]);
  };
  await same("nothing");
  const id = await loan("Rahul", "3000", -40, { p_model: "weekly_fixed", p_charge: "100" });
  await same("lent before any income");
  await income("2000", -35);
  await call(db, u, "allocate_income", { p_request_id: uuid(), p_income: "1000", p_source: "salary", p_savings: "400", p_on: plus(-33), p_goal_id: null });
  await call(db, u, "add_savings", { p_request_id: uuid(), p_amount: "250", p_on: plus(-33), p_goal_id: null, p_note: "" });
  await call(db, u, "withdraw_savings", { p_request_id: uuid(), p_amount: "100", p_on: plus(-32) });
  await same("income and savings");
  await repay(id, "700", -20);
  await call(db, u, "record_repayment", { p_request_id: uuid(), p_loan_id: id, p_amount: "50", p_on: plus(-19), p_kind: "waiver" });
  const { rows } = await db.query<{ id: string }>("select id from public.repayments where user_id = $1 and kind = 'payment' and voided_by is null", [u]);
  await call(db, u, "correct_repayment", { p_request_id: uuid(), p_loan_id: id, p_action: "replace", p_reason: "x", p_repayment_id: rows[0].id, p_amount: "650", p_on: plus(-21) });
  await same("a corrected repayment and a waiver");
  await insertRow(db, "investments", { id: uuid(), user_id: u, name: "Fund", category: "stocks", invested_amount: "9000", current_value: "9999", purchased_on: plus(-10) });
  const category = await db.query<{ id: string }>("select id from public.expense_categories where user_id = $1 limit 1", [u]);
  await insertRow(db, "expenses", { id: uuid(), user_id: u, category_id: category.rows[0].id, amount: "75", spent_on: plus(-2) });
  await income("500", 0);
  await same("everything");
});

describe("when can I lend", () => {
  /** 2,000 free now, 6,500 in 4 days and 5,000 in 7. */
  async function example() {
    await income("13500", -30);
    await loan("Rahul", "6500", -10, { p_due: plus(4) });
    await loan("Imran", "5000", -10, { p_due: plus(7) });
  }

  test("gives the first day on which enough has come in", async () => {
    await example();
    expect(await one("when_can_lend", { p_amount: "2000" })).toMatchObject({ ready_on: today, free: "2000.00", missing: null });
    expect((await one("when_can_lend", { p_amount: "2000.01" })).ready_on).toBe(plus(4));
    expect((await one("when_can_lend", { p_amount: "8500" })).ready_on).toBe(plus(4));
    expect((await one("when_can_lend", { p_amount: "10000" })).ready_on).toBe(plus(7));
    expect(await one("when_can_lend", { p_amount: "14000" })).toMatchObject({ ready_on: null, missing: "500.00" });
    expect((await rpc(db, u, "expected_money")).map((e) => [e.borrower_name, e.expected_on, Number(e.free_after)]))
      .toEqual([["Rahul", plus(4), 8500], ["Imran", plus(7), 13500]]);
    await expect(one("when_can_lend", { p_amount: "0" })).rejects.toThrow(/above zero/);
  });

  test("interest due with the loan is counted, up to the due date", async () => {
    await loan("Rahul", "1000", -7, { p_model: "weekly_fixed", p_charge: "100", p_due: plus(14) });
    expect((await one("when_can_lend", { p_amount: "1300" })).ready_on).toBe(plus(14));
    expect((await one("when_can_lend", { p_amount: "1301" })).ready_on).toBeNull();
  });

  test("savings, late money and loans without a date aren't counted on", async () => {
    await income("20000", -30);
    await call(db, u, "add_savings", { p_request_id: uuid(), p_amount: "3000", p_on: plus(-20), p_goal_id: null, p_note: "" });
    await loan("Late", "4000", -20, { p_due: plus(-2) });
    await loan("Undated", "5000", -20);
    expect(await one("lending_room")).toMatchObject({ available: "14000.00", set_aside: "3000.00", free: "11000.00", late: "4000.00", undated: "5000.00", expected: "0.00" });
    expect((await one("when_can_lend", { p_amount: "11001" })).ready_on).toBeNull();
  });

  test("people who asked earlier come first, and nothing is promised twice", async () => {
    await example();
    await ask("Second", "3000", -1);
    await ask("First", "7000", -2);
    expect((await rpc(db, u, "lending_queue")).map((q) => [q.person, q.ready_on])).toEqual([["First", plus(4)], ["Second", plus(7)]]);
    // 10,000 is promised, so 3,500 is what is left of everything expected.
    expect(await one("when_can_lend", { p_amount: "3500" })).toMatchObject({ ready_on: plus(7), promised: "10000.00" });
    expect((await one("when_can_lend", { p_amount: "3501" })).ready_on).toBeNull();
    await db.query("update public.lend_requests set status = 'declined' where user_id = $1 and person = 'First'", [u]);
    expect((await rpc(db, u, "lending_queue")).map((q) => [q.person, q.ready_on])).toEqual([["Second", plus(4)]]);
  });

  test("the margin moves dates that depend on others, but not money that is here", async () => {
    await example();
    await as(db, u, (tx) => tx.query("update public.profiles set lend_margin_days = 3"));
    expect((await one("when_can_lend", { p_amount: "1000" })).ready_on).toBe(today);
    expect((await one("when_can_lend", { p_amount: "10000" })).ready_on).toBe(plus(10));
  });

  test("another user's money and requests play no part", async () => {
    await example();
    await ask("First", "7000", -2);
    u = await createUser(db, `plan-other${n++}@example.test`);
    expect(await one("lending_room")).toMatchObject({ free: "0.00", promised: "0.00", expected: "0.00", monthly_rate: null });
    for (const fn of ["expected_money", "lending_queue", "cash_flow", "borrower_habits", "loan_returns"]) expect(await rpc(db, u, fn), fn).toEqual([]);
  });
});

test("no figure changes when another user has the same kind of records", async () => {
  const records = async () => {
    await income("9000", -30);
    await loan("Rahul", "3000", -10, { p_model: "weekly_fixed", p_charge: "100", p_due: plus(5) });
    await ask("Kiran", "7000", -1);
    await as(db, u, (tx) => tx.query("update public.profiles set expenses_enabled = true"));
    await insertRow(db, "recurring_rules", { id: uuid(), user_id: u, kind: "income", amount: "100", income_source: "other", frequency: "daily", starts_on: plus(1) });
  };
  const FIGURES: [string, Json][] = [
    ["lending_room", {}], ["when_can_lend", { p_amount: "500" }], ["expected_money", {}], ["lending_queue", {}], ["cash_flow", {}], ["daily_brief", {}],
    ["borrower_habits", {}], ["loan_returns", {}], ["progress_summary", {}], ["what_if", { p_goal_id: null, p_principal: "500", p_model: "none" }],
  ];
  const all = () => Promise.all(FIGURES.map(([fn, args]) => rpc(db, u, fn, args)));
  await records();
  const before = await all();
  const first = u;
  u = await createUser(db, `plan-second${n++}@example.test`);
  await records();
  u = first;
  expect(await all()).toEqual(before);
});

test("the next days bring expected payments and recurring entries, in order", async () => {
  await income("10000", -30);
  await loan("Rahul", "6000", -10, { p_due: plus(5) });
  await as(db, u, (tx) => tx.query("update public.profiles set expenses_enabled = true"));
  const { rows } = await db.query<{ id: string }>("select id from public.expense_categories where user_id = $1 and name = 'Bills'", [u]);
  await insertRow(db, "recurring_rules", { id: uuid(), user_id: u, kind: "expense", amount: "500", category_id: rows[0].id, frequency: "weekly", starts_on: plus(2) });
  await insertRow(db, "recurring_rules", { id: uuid(), user_id: u, kind: "income", amount: "9000", income_source: "salary", frequency: "monthly", starts_on: plus(9), ends_on: plus(9) });
  expect((await rpc(db, u, "cash_flow", { p_days: 16 })).map((f) => [f.on_date, f.name, f.kind, f.amount, f.balance])).toEqual([
    [plus(2), "Bills", "expense", "-500.00", "3500.00"], [plus(5), "Rahul", "payment", "6000.00", "9500.00"],
    [plus(9), "Salary", "income", "9000.00", "18500.00"], [plus(9), "Bills", "expense", "-500.00", "18000.00"], [plus(16), "Bills", "expense", "-500.00", "17500.00"],
  ]);
});

test("what if: the date is the one the goal really gets once that loan exists", async () => {
  await call(db, u, "create_goal", {
    p_id: uuid(), p_name: "Phone", p_description: "", p_target: "40000", p_starts_on: plus(-5), p_target_date: plus(900), p_priority: "medium", p_icon: "target", p_starting: null,
  });
  await income("9000", -30);
  await loan("Rahul", "3000", 0, { p_model: "weekly_fixed", p_charge: "700" });
  await loan("Meera", "1000", -3, { p_model: "daily_percent", p_rate: "1.5" });
  const terms = { p_principal: "4000", p_model: "monthly_percent", p_rate: "12" };
  const guess = await one("what_if", { p_goal_id: null, ...terms });
  const before = await one("progress_summary");
  expect(guess).toMatchObject({ status: "projected", reach_on: before.reach_on, new_status: "projected", per_period: "480.00" });
  await loan("Imran", "4000", 0, terms.p_rate ? { p_model: terms.p_model, p_rate: terms.p_rate } : {});
  expect((await one("progress_summary")).reach_on).toBe(guess.new_reach_on);
  expect(String(guess.new_reach_on) < String(guess.reach_on)).toBe(true);
});

test("habits: on time, late and still late are told apart", async () => {
  const good = await loan("Good", "1000", -60, { p_due: plus(-30) });
  await repay(good, "1000", -30);
  const slow = await loan("Slow", "1000", -60, { p_due: plus(-30) });
  await repay(slow, "1000", -20);
  await loan("Slow again", "500", -40, { p_due: plus(-6) });
  await loan("Unknown", "1500", -40);
  const rows = Object.fromEntries((await rpc(db, u, "borrower_habits")).map((r) => [r.name, r]));
  expect(rows.Good).toMatchObject({ judged: 1, on_time: 1, average_late: 0, late_now: 0, share: "0.0" });
  expect(rows.Slow).toMatchObject({ judged: 1, on_time: 0, average_late: 10, longest_late: 10, late_now: 0 });
  expect(rows["Slow again"]).toMatchObject({ judged: 1, on_time: 0, average_late: 6, late_now: 1, share: "25.0" });
  expect(rows.Unknown).toMatchObject({ judged: 0, share: "75.0" });
});

test("returns: interest received for the money and time it took", async () => {
  // 1,000 out for 30 days, then 500 for 30: 45,000 rupee-days, or 1,478.44 rupee-months.
  const id = await loan("Rahul", "1000", -60, { p_model: "monthly_fixed", p_charge: "50" });
  await repay(id, "550", -29);
  const [row] = await rpc(db, u, "loan_returns");
  const moneyDays = 1000 * 60 - 500 * 29;
  expect(row).toMatchObject({ interest_paid: "50.00", days_out: 60, monthly_percent: ((50 * 100 * 30.4375) / moneyDays).toFixed(1) });
});

test("stays quick with a hundred loans and twenty people waiting", async () => {
  const borrower = await person("Rahul");
  await db.query(
    `insert into public.loans (user_id, borrower_id, principal, disbursed_on, charge_model, charge_amount, due_on)
     select $1, $2, 1000, $3::date - 700 + n, (array['daily_fixed', 'weekly_fixed', 'monthly_fixed'])[n % 3 + 1]::public.charge_model, 10, $3::date + n
     from generate_series(1, 100) n`, [u, borrower, today]);
  for (let i = 0; i < 20; i++) await ask(`P${i}`, "3000", -30 + i);
  const slow: string[] = [];
  for (const [fn, args] of [
    ["lending_room", {}], ["when_can_lend", { p_amount: "500" }], ["expected_money", {}], ["lending_queue", {}], ["cash_flow", {}], ["daily_brief", {}],
    ["money_position", {}], ["find_issues", {}], ["activity", {}], ["borrower_habits", {}], ["loan_returns", {}], ["what_if", { p_goal_id: null, p_principal: "500", p_model: "weekly_fixed", p_charge: "5" }],
  ] as [string, Json][]) {
    const begun = performance.now();
    await rpc(db, u, fn, args);
    const took = Math.round(performance.now() - begun);
    if (took > 1200) slow.push(`${fn}: ${took} ms`);
  }
  expect(slow).toEqual([]);
});

test("the brief says what happened and what is due", async () => {
  const late = await loan("Late", "1000", -20, { p_due: plus(-2) });
  await loan("Now", "2000", -14, { p_model: "weekly_fixed", p_charge: "100", p_due: today });
  await repay(late, "300", -1);
  await insertRow(db, "reminders", { id: uuid(), user_id: u, title: "Call", due_on: today });
  expect(await one("daily_brief")).toMatchObject({
    due_today: "2200.00", due_today_count: 1, overdue: "700.00", overdue_count: 1, interest_today: "100.00",
    received_today: "0.00", received_yesterday: "300.00", reminders_today: 1, first_record: plus(-20),
  });
});
