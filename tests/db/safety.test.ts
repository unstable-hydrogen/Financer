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
  u = await createUser(db, `safe${n++}@example.test`);
  today = await call(db, u, "my_today");
});
const plus = (days: number) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);
const person = async (name: string) => { const id = uuid(); await insertRow(db, "borrowers", { id, user_id: u, name }); return id; };
const loan = (borrower: string, principal: string, on: number, over: Json = {}) =>
  call(db, u, "create_loan", { p_request_id: uuid(), p_borrower_id: borrower, p_principal: principal, p_on: plus(on), p_model: "none", ...over });
const repay = (id: string, amount: string, on: number) => call(db, u, "record_repayment", { p_request_id: uuid(), p_loan_id: id, p_amount: amount, p_on: plus(on) });
const income = (amount: string, on: number) => call(db, u, "record_income", { p_request_id: uuid(), p_amount: amount, p_source: "salary", p_on: plus(on), p_note: "" });
const save = (amount: string) => call(db, u, "add_savings", { p_request_id: uuid(), p_amount: amount, p_on: plus(-20), p_goal_id: null, p_note: "" });
const ask = (name: string, amount: string) => insertRow(db, "lend_requests", { id: uuid(), user_id: u, person: name, amount });
const settings = (row: string) => as(db, u, (tx) => tx.query(`update public.profiles set ${row}`));
const one = async (fn: string, args: Json = {}) => (await rpc(db, u, fn, args))[0];
const bill = async (amount: string, starts: number, frequency = "monthly") => {
  await settings("expenses_enabled = true");
  const { rows } = await db.query<{ id: string }>("select id from public.expense_categories where user_id = $1 and name = 'Bills'", [u]);
  await insertRow(db, "recurring_rules", { id: uuid(), user_id: u, kind: "expense", amount, category_id: rows[0].id, frequency, starts_on: plus(starts) });
};

describe("what can be lent", () => {
  test("savings, the reserve, coming bills and promises each come off once", async () => {
    await income("20000", -30);
    await save("3000"); // extra money, set aside: 23,000 in cash
    await settings("reserve_amount = 5000");
    await bill("1500", 10);
    await bill("9999", 45); // too far away to matter
    await ask("Kiran", "4000");
    expect(await one("lending_room")).toMatchObject({ available: "23000.00", set_aside: "3000.00", reserve: "5000.00", bills: "1500.00", free: "13500.00", promised: "4000.00", can_lend: "9500.00" });
    expect(await one("when_can_lend", { p_amount: "9500" })).toMatchObject({ ready_on: today });
    expect((await one("when_can_lend", { p_amount: "9500.01" })).ready_on).toBeNull();
    expect(await one("money_position")).toMatchObject({
      cash: "23000.00", in_savings: "3000.00", in_reserve: "5000.00", for_bills: "1500.00", promised: "4000.00", can_lend: "9500.00", short: "0.00",
    });
  });

  test("money that isn't there is never divided, and the parts always add up to the cash", async () => {
    await income("6000", -30);
    await save("2000");
    await settings("reserve_amount = 5000");
    await ask("Kiran", "4000");
    const p = await one("money_position");
    expect(p).toMatchObject({ cash: "8000.00", in_savings: "2000.00", in_reserve: "5000.00", promised: "1000.00", promised_wanted: "4000.00", can_lend: "0.00", short: "3000.00" });
    const parts = ["in_savings", "in_reserve", "for_bills", "promised", "can_lend"].map((k) => Number(p[k]));
    expect(parts.reduce((a, b) => a + b)).toBe(Number(p.cash));
  });

  test("lent money, unpaid interest and collected interest stay apart", async () => {
    await income("10000", -40);
    const id = await loan(await person("Rahul"), "4000", -21, { p_model: "weekly_fixed", p_charge: "100", p_due: plus(-1) });
    await repay(id, "250", -7); // two weeks of interest, and 50 of principal
    expect(await one("money_position")).toMatchObject({
      cash: "6250.00", principal_out: "3950.00", interest_due: "100.00", interest_collected: "200.00", principal_collected: "50.00", assets: "4050.00", overdue: "4050.00", total: "10200.00",
    });
  });
});

test("a settlement on the due date agrees with the loan itself", async () => {
  const terms = { p_principal: "5000", p_on: plus(-30), p_model: "weekly_percent", p_rate: "2.5" };
  const [{ interest, total }] = await rpc(db, u, "preview_settlement", { ...terms, p_due: plus(12) });
  const id = await loan(await person("Rahul"), "5000", -30, { p_model: terms.p_model, p_rate: terms.p_rate });
  const [then] = await rpc(db, u, "loans_overview", { p_loan_id: id, p_as_of: plus(12) });
  expect({ interest, total }).toEqual({ interest: then.charges_left, total: then.outstanding });
});

test("the history has everything once, with filters, and leads to each record", async () => {
  await income("9000", -30);
  await save("500");
  const id = await loan(await person("Rahul"), "2000", -14, { p_model: "weekly_fixed", p_charge: "100" });
  await repay(id, "300", -3);
  await call(db, u, "create_owing", { p_request_id: uuid(), p_person: "Kiran", p_amount: "700", p_on: plus(-2) });
  const rows = await rpc(db, u, "activity");
  expect(rows.map((r) => [r.kind, r.on_date, r.amount, r.name])).toEqual([
    ["interest", today, "100.00", "Rahul"], ["owing", plus(-2), "-700.00", "Kiran"], ["repayment", plus(-3), "300.00", "Rahul"], ["interest", plus(-7), "100.00", "Rahul"],
    ["lent", plus(-14), "-2000.00", "Rahul"], ["saved", plus(-20), "500.00", ""], ["income", plus(-30), "9000.00", "Salary"],
  ]);
  expect(rows[2]).toMatchObject({ ref: "loan", ref_id: id });
  expect((await rpc(db, u, "activity", { p_kind: "repayment" }))).toHaveLength(1);
  expect((await rpc(db, u, "activity", { p_from: plus(-7), p_to: plus(-2) })).map((r) => r.kind)).toEqual(["owing", "repayment", "interest"]);
  expect((await rpc(db, u, "activity", { p_min: "700" })).map((r) => r.kind)).toEqual(["owing", "lent", "income"]);
  expect((await rpc(db, u, "activity", { p_limit: 2, p_offset: 2 })).map((r) => r.kind)).toEqual(["repayment", "interest"]);
  // Replacing a repayment shows the new one and that it was corrected.
  await call(db, u, "correct_repayment", { p_request_id: uuid(), p_loan_id: id, p_action: "replace", p_reason: "Typo", p_repayment_id: (await rpc(db, u, "loan_ledger", { p_loan_id: id })).find((l) => l.repayment_id)!.repayment_id, p_amount: "250", p_on: plus(-3) });
  expect((await rpc(db, u, "activity", { p_kind: "repayment" })).map((r) => r.amount)).toEqual(["250.00"]);
  expect((await rpc(db, u, "activity", { p_kind: "correction" }))[0]).toMatchObject({ note: "Typo", amount: null });
});

describe("likely mistakes", () => {
  test("nothing is reported for ordinary records", async () => {
    await income("9000", -30);
    const rahul = await person("Rahul");
    const id = await loan(rahul, "2000", -14, { p_model: "daily_percent", p_rate: "1" });
    await loan(rahul, "2000", -13);
    await repay(id, "300", -3);
    await repay(id, "300", -2);
    expect(await rpc(db, u, "find_issues")).toEqual([]);
  });

  test("records that look the same are found, accepted, and found again if there is one more", async () => {
    await income("9000", -30);
    await income("9000", -30);
    const rahul = await person("Rahul");
    await person(" rahul");
    const id = await loan(rahul, "2000", -14);
    await loan(rahul, "2000", -14);
    await repay(id, "300", -3);
    await repay(id, "300", -3);
    await ask("Kiran", "99999");
    const found = await rpc(db, u, "find_issues");
    expect(found.map((f) => f.kind).sort()).toEqual(["promise", "same_income", "same_loan", "same_person", "same_repayment"]);
    const twice = found.find((f) => f.kind === "same_repayment")!;
    expect(twice).toMatchObject({ name: "Rahul", amount: "300.00", times: 2, ref: "loan", ref_id: id });
    await as(db, u, (tx) => insertRow(tx, "accepted_checks", { user_id: u, key: twice.key }));
    expect((await rpc(db, u, "find_issues")).map((f) => f.kind)).not.toContain("same_repayment");
    await repay(id, "300", -3);
    expect((await rpc(db, u, "find_issues")).find((f) => f.kind === "same_repayment")).toMatchObject({ times: 3 });
  });
});

test("another user's records play no part in any of it", async () => {
  const fill = async () => {
    await income("9000", -30); await income("9000", -30); await settings("reserve_amount = 100");
    await repay(await loan(await person("Rahul"), "2000", -14, { p_model: "weekly_fixed", p_charge: "100" }), "300", -3);
    await ask("Kiran", "500"); await bill("50", 3);
  };
  const all = () => Promise.all(["lending_room", "money_position", "activity", "find_issues"].map((fn) => rpc(db, u, fn)));
  await fill();
  const before = await all();
  const first = u;
  u = await createUser(db, `safe-other${n++}@example.test`);
  await fill();
  u = first;
  expect(await all()).toEqual(before);
});
