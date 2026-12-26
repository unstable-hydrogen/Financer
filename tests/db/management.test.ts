import { randomUUID as uuid } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { as, createTestDb, createUser } from "../helpers/db";
import { insertRow } from "../helpers/fixtures";
import { call, rpc, type Json } from "../helpers/rpc";

let db: PGlite;
let u: string;
let borrower: string;
let today: string;
let n = 0;

beforeAll(async () => {
  db = await createTestDb();
});
beforeEach(async () => {
  u = await createUser(db, `m${n++}@example.test`);
  borrower = uuid();
  await insertRow(db, "borrowers", { id: borrower, user_id: u, name: "Rahul" });
  today = await call(db, u, "my_today");
});

const plus = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const loan = (over: Json = {}) =>
  call(db, u, "create_loan", {
    p_request_id: uuid(), p_borrower_id: borrower, p_principal: "5000", p_on: plus(today, -15),
    p_model: "weekly_fixed", p_charge: "1000", ...over,
  });
const pay = (id: string, amount: string, on = today, kind = "payment") =>
  call(db, u, "record_repayment", { p_request_id: uuid(), p_loan_id: id, p_amount: amount, p_on: on, p_kind: kind });
const schedule = (loanId: string, amount: string, on: string, from = plus(today, -30)) =>
  as(db, u, (tx) =>
    insertRow(tx, "collections", { user_id: u, loan_id: loanId, expected_on: on, expected_amount: amount, counts_from: from }),
  );
const list = async (args: Json = {}) =>
  (await rpc(db, u, "collections_list", args)).map((c) => [c.source, c.expected_on, c.expected, c.received, c.pending, c.status]);

describe("collections", () => {
  test("a due date expects everything that will be owed by then", async () => {
    await loan({ p_due: plus(today, 6) }); // day 21: a third charge will have been added
    expect(await list()).toEqual([["due", plus(today, 6), "8000.00", "0.00", "8000.00", "pending"]]);
  });

  test("after the due date it follows the actual balance", async () => {
    const id = await loan({ p_due: plus(today, -2) });
    await pay(id, "3000");
    expect(await list()).toEqual([["due", plus(today, -2), "7000.00", "3000.00", "4000.00", "overdue"]]);
    const [t] = await rpc(db, u, "collections_totals", { p_from: today, p_to: today });
    expect(t).toEqual({ expected: "0.00", settled: "0.00", pending: "0.00", received: "3000.00", overdue: "4000.00", overdue_count: 1 });
    // Over the due date itself, expected = settled + pending, although nothing arrived that day.
    const [due] = await rpc(db, u, "collections_totals", { p_from: plus(today, -2), p_to: plus(today, -2) });
    expect(due).toMatchObject({ expected: "7000.00", settled: "3000.00", pending: "4000.00", received: "0.00" });
  });

  test("repayments fill scheduled amounts in date order, and the rest stays on the due date", async () => {
    const id = await loan({ p_due: plus(today, 6) });
    await schedule(id, "1000", plus(today, -1));
    await schedule(id, "2000", plus(today, 3));
    await pay(id, "1500");
    expect(await list()).toEqual([
      ["scheduled", plus(today, -1), "1000.00", "1000.00", "0.00", "received"],
      ["scheduled", plus(today, 3), "2000.00", "500.00", "1500.00", "pending"],
      // 8,000 by the due date, less 1,500 repaid and 1,500 still scheduled.
      ["due", plus(today, 6), "5000.00", "0.00", "5000.00", "pending"],
    ]);
  });

  test("repayments from before the plan was made don't count towards it", async () => {
    const id = await loan();
    await pay(id, "1000", plus(today, -5));
    await schedule(id, "500", plus(today, 5), today);
    expect((await list())[0]).toEqual(["scheduled", plus(today, 5), "500.00", "0.00", "500.00", "pending"]);
  });

  test("on the day a plan is made, only repayments recorded after it count, even once corrected", async () => {
    const id = await loan();
    const before = await pay(id, "300");
    await schedule(id, "1000", plus(today, 5), today);
    await pay(id, "200");
    const planned = async () => (await list())[0].slice(2, 5);
    expect(await planned()).toEqual(["1000.00", "200.00", "800.00"]);
    await call(db, u, "correct_repayment", {
      p_request_id: uuid(), p_loan_id: id, p_action: "replace", p_reason: "x", p_repayment_id: before, p_amount: "400", p_on: today,
    });
    expect(await planned()).toEqual(["1000.00", "200.00", "800.00"]);
  });

  test("a loan never has more pending than is owed", async () => {
    const id = await loan({ p_model: "none", p_charge: null, p_due: plus(today, 10) });
    await schedule(id, "3000", plus(today, 2));
    await schedule(id, "1500", plus(today, 4));
    await schedule(id, "700", plus(today, 20)); // after the due date, when everything is already expected
    await pay(id, "1000", today, "waiver");
    expect(await list()).toEqual([
      ["scheduled", plus(today, 2), "3000.00", "0.00", "3000.00", "pending"],
      ["scheduled", plus(today, 4), "1500.00", "0.00", "1000.00", "pending"],
      ["scheduled", plus(today, 20), "700.00", "0.00", "0.00", "closed"],
    ]);
    const [t] = await rpc(db, u, "collections_totals", { p_from: today, p_to: plus(today, 30) });
    expect(t).toMatchObject({ expected: "4000.00", pending: "4000.00" });
  });

  test("waivers are not money received, and nothing is pending on a settled loan", async () => {
    const id = await loan();
    await schedule(id, "500", plus(today, -1));
    await pay(id, "7000", today, "waiver");
    expect(await list()).toEqual([["scheduled", plus(today, -1), "500.00", "0.00", "0.00", "closed"]]);
    expect(await rpc(db, u, "receipts")).toEqual([]);
  });

  test("date and status filters", async () => {
    const id = await loan({ p_due: plus(today, 40) });
    await schedule(id, "500", today);
    expect(await list({ p_from: today, p_to: plus(today, 7) })).toHaveLength(1);
    expect(await list({ p_open: true })).toHaveLength(2);
    await pay(id, "500");
    expect(await list({ p_open: true })).toHaveLength(1);
    expect(await list({ p_loan_id: uuid() })).toEqual([]);
  });

  test("corrected repayments are not counted twice", async () => {
    const id = await loan();
    const first = await pay(id, "3000");
    await call(db, u, "correct_repayment", {
      p_request_id: uuid(), p_loan_id: id, p_action: "replace", p_reason: "x", p_repayment_id: first, p_amount: "2500", p_on: today,
    });
    expect((await rpc(db, u, "receipts")).map((r) => r.amount)).toEqual(["2500.00"]);
  });
});

describe("reminders", () => {
  const remind = async (over: Json = {}) => {
    const id = uuid();
    await as(db, u, (tx) => insertRow(tx, "reminders", { id, user_id: u, title: "Collect", due_on: today, ...over }));
    return id;
  };
  const reminders = () => rpc(db, u, "reminders_list");
  const resolve = (id: string, status = "completed", on = today) =>
    call(db, u, "resolve_reminder", { p_id: id, p_status: status, p_due_on: on });

  test("are sorted into overdue, today and upcoming", async () => {
    await remind({ title: "a", due_on: plus(today, -1) });
    await remind({ title: "b" });
    await remind({ title: "c", due_on: plus(today, 1), due_time: "00:00" });
    expect((await reminders()).map((r) => [r.title, r.bucket])).toEqual([["a", "overdue"], ["b", "today"], ["c", "upcoming"]]);
  });

  test("completing one never touches the loan it is about", async () => {
    const id = await loan();
    const reminder = await remind({ loan_id: id, borrower_id: borrower });
    const before = await rpc(db, u, "loan_ledger", { p_loan_id: id });
    await resolve(reminder);
    expect(await rpc(db, u, "loan_ledger", { p_loan_id: id })).toEqual(before);
    expect((await reminders())[0]).toMatchObject({ status: "completed", bucket: "done", borrower_name: "Rahul" });
    await expect(resolve(reminder)).resolves.toBeNull(); // the same request again
    await expect(resolve(reminder, "dismissed")).rejects.toThrow(/already been dealt with/);
  });

  test("a repeating one is logged and moves on, skipping missed dates", async () => {
    const id = await remind({ due_on: plus(today, -16), anchor_on: plus(today, -16), repeat: "weekly" });
    // Sent twice, as after a lost connection: the next date must not be used up as well.
    expect(await resolve(id, "completed", plus(today, -16))).toBe(plus(today, 5));
    expect(await resolve(id, "completed", plus(today, -16))).toBe(plus(today, 5));
    const rows = await reminders();
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.id === id)).toMatchObject({ status: "pending", due_on: plus(today, 5) });
    expect(rows.find((r) => r.id !== id)).toMatchObject({ status: "completed", repeat: "none", due_on: plus(today, -16) });
    // Completing the next one ahead of time is still possible.
    expect(await resolve(id, "completed", plus(today, 5))).toBe(plus(today, 12));
  });

  test.each([
    ["monthly", "2026-01-31", "2026-01-31", "2026-02-28"],
    ["monthly", "2026-01-31", "2026-02-28", "2026-03-31"],
    ["monthly", "2026-01-31", "2026-06-15", "2026-06-30"],
    ["yearly", "2024-02-29", "2024-02-29", "2025-02-28"],
    ["yearly", "2024-02-29", "2027-03-01", "2028-02-29"],
    ["weekly", "2026-01-01", "2026-01-08", "2026-01-15"],
    ["daily", "2026-01-01", "2026-03-01", "2026-03-02"],
  ])("%s from %s, after %s, is next due on %s", async (repeat, anchor, after, next) => {
    const { rows } = await db.query("select private.next_occurrence($1, $2::text::date, $3::text::date)::text as d", [repeat, anchor, after]);
    expect(rows).toEqual([{ d: next }]);
  });

  test("snoozing moves it out of overdue until then", async () => {
    const id = await remind({ due_on: plus(today, -3) });
    await call(db, u, "snooze_reminder", { p_id: id, p_for: "tomorrow" });
    expect((await reminders())[0]).toMatchObject({ bucket: "upcoming", due_on: plus(today, -3) });
    await expect(call(db, u, "snooze_reminder", { p_id: id, p_for: "forever" })).rejects.toThrow(/how long/);
    const later = await remind({ due_on: plus(today, 9) });
    await expect(call(db, u, "snooze_reminder", { p_id: later, p_for: "week" })).rejects.toThrow(/nothing to snooze/);
  });

  test("notifications are created once, follow the settings and respect snoozing", async () => {
    const refresh = () => call<number>(db, u, "refresh_notifications");
    const id = await remind({ due_on: plus(today, -1) });
    await remind({ due_on: plus(today, 1) });
    await remind({ notify: false });
    await loan({ p_due: plus(today, -1) });
    expect(await refresh()).toBe(2);
    expect(await refresh()).toBe(2);
    await as(db, u, (tx) => tx.query("update public.notifications set read_at = now()"));
    expect(await refresh()).toBe(0);
    await call(db, u, "snooze_reminder", { p_id: id, p_for: "hour" });
    expect(await refresh()).toBe(0);
    await as(db, u, (tx) => tx.query("update public.profiles set notify_reminders = false, notify_overdue_loans = false"));
    await remind();
    expect(await refresh()).toBe(0);
  });
});

test("notifications clear themselves once the reminder or loan is dealt with", async () => {
  const refresh = () => call<number>(db, u, "refresh_notifications");
  const reminder = uuid();
  await as(db, u, (tx) => insertRow(tx, "reminders", { id: reminder, user_id: u, title: "x", due_on: today }));
  const id = await loan({ p_due: plus(today, -1) });
  const other = await loan();
  await schedule(other, "500", plus(today, -1));
  expect(await refresh()).toBe(3);
  await call(db, u, "resolve_reminder", { p_id: reminder, p_status: "completed", p_due_on: today });
  expect(await refresh()).toBe(2);
  await pay(other, "500");
  expect(await refresh()).toBe(1);
  await pay(id, "7000");
  expect(await refresh()).toBe(0);
});

describe("analytics", () => {
  test("savings by month includes empty months and carries the balance", async () => {
    await call(db, u, "allocate_income", {
      p_request_id: uuid(), p_income: "1000", p_source: "salary", p_savings: "400", p_on: "2026-01-31",
    });
    await call(db, u, "add_savings", { p_request_id: uuid(), p_amount: "50", p_on: "2026-01-01" });
    await call(db, u, "withdraw_savings", { p_request_id: uuid(), p_amount: "100", p_on: "2026-03-01" });
    const rows = await rpc(db, u, "savings_by_month", { p_months: 3, p_today: "2026-03-15" });
    expect(rows.map((r) => [r.month, r.contributions, r.withdrawals, r.net, r.balance, r.savings_rate])).toEqual([
      ["2026-01-01", "450.00", "0.00", "450.00", "450.00", "40.0"],
      ["2026-02-01", "0.00", "0.00", "0.00", "450.00", null],
      ["2026-03-01", "0.00", "100.00", "-100.00", "350.00", null],
    ]);
  });

  test("lending by month separates principal from charges and matches the totals", async () => {
    const id = await loan({ p_on: "2026-01-01" });
    await pay(id, "3000", "2026-01-15");
    const rows = await rpc(db, u, "lending_by_month", { p_months: 2, p_today: "2026-02-10" });
    // January: charges on 8, 15, 22 and 29. February, up to the 10th: one on the 5th.
    expect(rows).toEqual([
      { month: "2026-01-01", lent: "5000.00", principal_recovered: "1000.00", charges_collected: "2000.00", collected: "3000.00", charges_accrued: "4000.00" },
      { month: "2026-02-01", lent: "0.00", principal_recovered: "0.00", charges_collected: "0.00", collected: "0.00", charges_accrued: "1000.00" },
    ]);
    const [s] = await rpc(db, u, "lending_summary", { p_as_of: "2026-02-10" });
    expect(s.charges_accrued).toBe("5000.00");
  });
});

test("another user sees and changes nothing", async () => {
  const id = await loan({ p_due: plus(today, -1) });
  await pay(id, "100");
  const reminder = uuid();
  await as(db, u, (tx) => insertRow(tx, "reminders", { id: reminder, user_id: u, title: "x", due_on: today, loan_id: id }));
  u = await createUser(db, `other${n++}@example.test`);
  expect(await list()).toEqual([]);
  expect(await list({ p_loan_id: id })).toEqual([]);
  expect(await rpc(db, u, "receipts", { p_borrower_id: borrower })).toEqual([]);
  expect(await rpc(db, u, "reminders_list")).toEqual([]);
  expect(await rpc(db, u, "reminders_list", { p_loan_id: id })).toEqual([]);
  expect(await call(db, u, "refresh_notifications")).toBe(0);
  expect((await db.query("select 1 from public.notifications where user_id = $1", [u])).rows).toEqual([]);
  await expect(call(db, u, "resolve_reminder", { p_id: reminder, p_status: "completed", p_due_on: today })).rejects.toThrow(/doesn't exist/);
  await expect(call(db, u, "snooze_reminder", { p_id: reminder, p_for: "week" })).rejects.toThrow(/doesn't exist/);
  await expect(schedule(id, "1", today)).rejects.toThrow(/foreign key/);
  const [t] = await rpc(db, u, "collections_totals", { p_from: "2000-01-01", p_to: "2100-01-01" });
  expect(t).toMatchObject({ expected: "0.00", received: "0.00" });
});
