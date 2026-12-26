import { randomUUID as uuid } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { createTestDb, createUser } from "../helpers/db";
import { insertRow } from "../helpers/fixtures";
import { call, rpc, type Json } from "../helpers/rpc";

let db: PGlite;
let u: string;
let borrower: string;
let n = 0;

async function newUser() {
  u = await createUser(db, `l${n++}@example.test`);
  borrower = uuid();
  await insertRow(db, "borrowers", { id: borrower, user_id: u, name: "Rahul" });
}
beforeAll(async () => {
  db = await createTestDb();
});
beforeEach(newUser);

const START = "2026-01-01";
const loan = (over: Json = {}) =>
  call(db, u, "create_loan", {
    p_request_id: uuid(), p_borrower_id: borrower, p_principal: "5000", p_on: START,
    p_model: "weekly_fixed", p_charge: "1000", ...over,
  });
const monthly = (over: Json = {}) =>
  loan({ p_principal: "10000", p_model: "monthly_percent", p_charge: null, p_rate: "40", ...over });
const pay = (id: string, amount: string, on: string, over: Json = {}) =>
  call(db, u, "record_repayment", { p_request_id: uuid(), p_loan_id: id, p_amount: amount, p_on: on, ...over });
const correct = (id: string, action: string, over: Json = {}) =>
  call(db, u, "correct_repayment", { p_request_id: uuid(), p_loan_id: id, p_action: action, p_reason: "Typo", ...over });
const position = async (id: string, asOf: string) =>
  (await rpc(db, u, "loans_overview", { p_as_of: asOf, p_loan_id: id }))[0];
const ledger = (id: string, asOf: string) => rpc(db, u, "loan_ledger", { p_loan_id: id, p_as_of: asOf });
const allocation = async (repayment: string) =>
  (
    await db.query(
      "select charges_paid::text, principal_paid::text, charges_after::text, principal_after::text from repayment_allocations where repayment_id = $1",
      [repayment],
    )
  ).rows[0];

describe("daily, weekly and monthly charges", () => {
  // [terms, date, total owed on that date]
  test.each<[string, Json, [string, string][]]>([
    ["100 a day", { p_model: "daily_fixed", p_charge: "100" }, [["2026-01-01", "1000.00"], ["2026-01-02", "1100.00"], ["2026-01-11", "2000.00"]]],
    ["10% a day", { p_model: "daily_percent", p_charge: null, p_rate: "10" }, [["2026-01-01", "1000.00"], ["2026-01-02", "1100.00"], ["2026-01-11", "2000.00"]]],
    ["1,000 a week", {}, [["2026-01-07", "1000.00"], ["2026-01-08", "2000.00"], ["2026-01-22", "4000.00"]]],
    ["10% a week", { p_model: "weekly_percent", p_charge: null, p_rate: "10" }, [["2026-01-07", "1000.00"], ["2026-01-08", "1100.00"], ["2026-01-22", "1300.00"]]],
    ["1,000 a month", { p_principal: "10000", p_model: "monthly_fixed" }, [["2026-01-31", "10000.00"], ["2026-02-01", "11000.00"], ["2026-04-30", "13000.00"]]],
    ["10% a month", { p_principal: "10000", p_model: "monthly_percent", p_charge: null, p_rate: "10" }, [["2026-01-31", "10000.00"], ["2026-02-01", "11000.00"], ["2026-04-30", "13000.00"]]],
  ])("%s", async (_, terms, totals) => {
    const id = await loan({ p_principal: "1000", ...terms });
    for (const [on, total] of totals) expect((await position(id, on)).outstanding, on).toBe(total);
  });

  test("a percentage stays on the original principal after part of it is repaid", async () => {
    const id = await loan({ p_principal: "1000", p_model: "daily_percent", p_charge: null, p_rate: "10" });
    const repayment = await pay(id, "700", "2026-01-03"); // 200 of charges, then 500 of principal
    expect(await allocation(repayment)).toMatchObject({ charges_paid: "200.00", principal_paid: "500.00", charges_after: "0.00", principal_after: "500.00" });
    expect(await position(id, "2026-01-05")).toMatchObject({ principal_left: "500.00", charges_left: "200.00", per_period: "100.00", next_charge_on: "2026-01-06" });
  });

  test("a fixed monthly charge given on the 31st falls on the last day of shorter months", async () => {
    const id = await loan({ p_on: "2026-01-31", p_model: "monthly_fixed" });
    const dates = (await ledger(id, "2026-04-30")).filter((l) => l.event === "charge").map((l) => l.event_date);
    expect(dates).toEqual(["2026-02-28", "2026-03-31", "2026-04-30"]);
  });

  test("the preview on the form matches the loan it leads to", async () => {
    const terms = { p_principal: "333.33", p_on: START, p_model: "daily_percent", p_charge: null, p_rate: "3.35" };
    const rows = await rpc(db, u, "preview_loan", terms);
    const id = await loan(terms);
    expect(rows).toHaveLength(3);
    for (const r of rows) expect((await position(id, r.charged_on as string)).outstanding).toBe(r.owed);
    expect(await rpc(db, u, "preview_loan", { ...terms, p_model: "none", p_rate: null })).toEqual([]);
    await expect(rpc(db, u, "preview_loan", { ...terms, p_rate: "0" })).rejects.toThrow(/rate above 0/);
  });

  test("only the parameter that belongs to the terms is kept, and it is required", async () => {
    const id = await loan({ p_model: "monthly_fixed", p_charge: "500", p_rate: "40" });
    expect(await position(id, START)).toMatchObject({ charge_model: "monthly_fixed", charge_amount: "500.00", rate_percent: null });
    await expect(loan({ p_model: "daily_fixed", p_charge: null })).rejects.toThrow(/amount above zero/);
    await expect(loan({ p_model: "daily_percent", p_charge: "100" })).rejects.toThrow(/rate above 0/);
  });
});

describe("examples from the brief", () => {
  test("Person A: 5,000 with 1,000 a week is 7,000 after two completed weeks", async () => {
    const id = await loan();
    expect(await position(id, "2026-01-15")).toMatchObject({
      principal_left: "5000.00", charges_left: "2000.00", outstanding: "7000.00",
    });
  });

  test.each([
    ["2026-02-01", "14000.00"], ["2026-03-01", "18000.00"], ["2026-04-01", "22000.00"],
  ])("Person B: 10,000 at 40%% a month, on %s, is %s", async (on, total) => {
    expect((await position(await monthly(), on)).outstanding).toBe(total);
  });

  test("a 3,000 repayment against 2,000 of charges", async () => {
    const id = await loan();
    expect(await allocation(await pay(id, "3000", "2026-01-15"))).toEqual({
      charges_paid: "2000.00", principal_paid: "1000.00", charges_after: "0.00", principal_after: "4000.00",
    });
    expect((await position(id, "2026-01-15")).outstanding).toBe("4000.00");
  });
});

describe("accrual", () => {
  test("only completed periods count, including one that ends today", async () => {
    const id = await loan();
    expect((await position(id, "2026-01-07")).charges_accrued).toBe("0.00");
    expect((await position(id, "2026-01-08")).charges_accrued).toBe("1000.00");
    expect((await position(id, "2026-01-14")).charges_accrued).toBe("1000.00");
  });

  test.each([
    ["2025-01-31", ["2025-02-28", "2025-03-31", "2025-04-30", "2025-05-31"]],
    ["2024-01-31", ["2024-02-29", "2024-03-31", "2024-04-30", "2024-05-31"]],
    ["2024-01-30", ["2024-02-29", "2024-03-30", "2024-04-30", "2024-05-30"]],
    ["2025-12-15", ["2026-01-15", "2026-02-15"]],
  ])("a loan from %s has its anniversaries on %j", async (start, dates) => {
    const id = await monthly({ p_on: start });
    const rows = await ledger(id, dates.at(-1)!);
    expect(rows.filter((r) => r.event === "charge").map((r) => r.event_date)).toEqual(dates);
  });

  test("29 February repeats on 28 February in ordinary years", async () => {
    const id = await monthly({ p_on: "2024-02-29" });
    expect((await position(id, "2025-02-27")).charges_accrued).toBe("44000.00");
    expect((await position(id, "2025-02-28")).charges_accrued).toBe("48000.00");
  });

  test("charges stay the same size after part of the principal is repaid", async () => {
    const id = await monthly();
    await pay(id, "9000", "2026-02-01"); // 4,000 charges + 5,000 principal
    expect(await position(id, "2026-03-01")).toMatchObject({ principal_left: "5000.00", charges_left: "4000.00" });
  });

  test("a loan without charges stays flat", async () => {
    const id = await loan({ p_model: "none", p_charge: null });
    expect(await position(id, "2030-01-01")).toMatchObject({ outstanding: "5000.00", next_charge_on: null });
  });

  test("percentages round to the nearest paisa", async () => {
    const id = await monthly({ p_principal: "333.33", p_rate: "3.35" });
    expect((await position(id, "2026-02-01")).charges_accrued).toBe("11.17");
  });
});

describe("repayments", () => {
  test("a repayment smaller than the charges leaves principal untouched", async () => {
    const id = await loan();
    expect(await allocation(await pay(id, "1500.50", "2026-01-15"))).toEqual({
      charges_paid: "1500.50", principal_paid: "0.00", charges_after: "499.50", principal_after: "5000.00",
    });
  });

  test("charges stop for good once principal reaches zero", async () => {
    const id = await loan();
    await pay(id, "7000", "2026-01-15");
    expect(await position(id, "2030-01-01")).toMatchObject({
      status: "closed", outstanding: "0.00", charges_accrued: "2000.00", next_charge_on: null,
    });
    await expect(pay(id, "1", "2026-01-20")).rejects.toThrow(/already fully repaid/);
  });

  test("more than the amount owed is refused and nothing is recorded", async () => {
    const id = await loan();
    await expect(pay(id, "7000.01", "2026-01-15")).rejects.toThrow(/more than the 7000.00 owed/);
    expect((await ledger(id, "2026-01-01")).length).toBe(1);
    expect((await db.query("select 1 from loan_charge_events where loan_id = $1", [id])).rows).toEqual([]);
  });

  test("a waiver reduces the debt but is never counted as collected", async () => {
    const id = await loan();
    await pay(id, "2500", "2026-01-15", { p_kind: "waiver" });
    expect(await position(id, "2026-01-15")).toMatchObject({
      charges_waived: "2000.00", principal_waived: "500.00", charges_collected: "0.00",
      principal_recovered: "0.00", outstanding: "4500.00",
    });
  });

  test("a repeated submission is recorded once", async () => {
    const id = await loan();
    const request = { p_request_id: uuid() };
    expect(await pay(id, "100", "2026-01-15", request)).toBe(await pay(id, "100", "2026-01-15", request));
    expect((await position(id, "2026-01-15")).charges_collected).toBe("100.00");
    await expect(pay(id, "200", "2026-01-15", request)).rejects.toThrow(/already submitted/);
    await expect(pay(id, "100", "2026-01-16", request)).rejects.toThrow(/already submitted/);
    await expect(pay(id, "100", "2026-01-15", { ...request, p_kind: "waiver" })).rejects.toThrow(/already submitted/);
    await expect(pay(id, "100", "2026-01-15", { ...request, p_note: "x" })).rejects.toThrow(/already submitted/);
  });

  test("a repeated loan is recorded once, and is refused if any detail has changed", async () => {
    const other = uuid();
    await insertRow(db, "borrowers", { id: other, user_id: u, name: "Meera" });
    const form = { p_request_id: uuid(), p_due: "2026-03-01", p_notes: "a" };
    const id = await loan(form);
    expect(await loan(form)).toBe(id);
    for (const change of [
      { p_borrower_id: other }, { p_principal: "5001" }, { p_on: "2026-01-02" }, { p_charge: "900" }, { p_due: null }, { p_notes: "b" },
      { p_model: "monthly_percent", p_charge: null, p_rate: "40" },
    ]) await expect(loan({ ...form, ...change }), JSON.stringify(change)).rejects.toThrow(/already submitted/);
    const monthlyForm = { p_request_id: uuid() };
    expect(await monthly(monthlyForm)).toBe(await monthly(monthlyForm));
    await expect(monthly({ ...monthlyForm, p_rate: "41" })).rejects.toThrow(/already submitted/);
  });

  test("impossible dates are refused", async () => {
    const id = await loan();
    await expect(pay(id, "1", "2025-12-31")).rejects.toThrow(/before the loan/);
    await expect(pay(id, "1", "2999-01-01")).rejects.toThrow(/future/);
  });

  test("a past balance is not affected by later repayments", async () => {
    const id = await loan();
    await pay(id, "7000", "2026-01-15");
    expect((await position(id, "2026-01-10")).outstanding).toBe("6000.00");
  });
});

describe("corrections", () => {
  test("an earlier repayment needs a reason, and later ones are allocated again", async () => {
    const id = await loan();
    await pay(id, "3000", "2026-01-15"); // 2,000 charges, 1,000 principal
    await expect(pay(id, "1000", "2026-01-08")).rejects.toThrow(/later repayment exists on 15 Jan 2026/);
    await correct(id, "add", { p_amount: "1500", p_on: "2026-01-08" });
    const rows = (await ledger(id, "2026-01-15")).filter((r) => r.event === "payment");
    expect(rows.map((r) => [r.event_date, r.charges_part, r.principal_part, r.outstanding])).toEqual([
      ["2026-01-08", "1000.00", "500.00", "4500.00"],
      ["2026-01-15", "1000.00", "2000.00", "2500.00"],
    ]);
    // The original stays on record, marked as replaced, with its own allocation.
    const old = await db.query<{ id: string; reason: string }>(
      "select r.id, c.reason from repayments r join loan_corrections c on c.id = r.voided_by where r.loan_id = $1", [id],
    );
    expect(old.rows.map((r) => r.reason)).toEqual(["Typo"]);
    expect(await allocation(old.rows[0].id)).toMatchObject({ charges_paid: "2000.00", principal_paid: "1000.00" });
  });

  test("removing the final repayment reopens the loan and charges resume", async () => {
    const id = await loan();
    const last = await pay(id, "7000", "2026-01-15");
    await correct(id, "remove", { p_repayment_id: last });
    expect(await position(id, "2026-01-22")).toMatchObject({ status: "active", outstanding: "8000.00" });
    // A new repayment dated before the removed one must not see its charges.
    expect(await allocation(await pay(id, "1200", "2026-01-08"))).toMatchObject({
      charges_paid: "1000.00", principal_paid: "200.00",
    });
  });

  test("replacing changes amount, date and kind", async () => {
    const id = await loan();
    const first = await pay(id, "3000", "2026-01-15");
    await correct(id, "replace", { p_repayment_id: first, p_amount: "1200", p_on: "2026-01-08", p_kind: "waiver" });
    expect(await position(id, "2026-01-15")).toMatchObject({
      charges_waived: "1000.00", principal_waived: "200.00", outstanding: "5800.00",
    });
    await expect(correct(id, "remove", { p_repayment_id: first })).rejects.toThrow(/already replaced/);
  });

  test("a correction that would overpay a later repayment is refused as a whole", async () => {
    const id = await loan();
    await pay(id, "7000", "2026-01-15");
    const before = await ledger(id, "2026-02-01");
    await expect(correct(id, "add", { p_amount: "500", p_on: "2026-01-08" })).rejects.toThrow(/7000.00 on 15 Jan 2026 is more than/);
    expect(await ledger(id, "2026-02-01")).toEqual(before);
  });

  test("a preview shows exactly what will be recorded and records nothing", async () => {
    const id = await loan();
    await pay(id, "3000", "2026-01-15");
    const before = await db.query("select count(*) from repayments");
    const args = { p_amount: "1500", p_on: "2026-01-08" };
    const preview = await call<{ entries: Json[] }>(db, u, "preview_repayment", { p_loan_id: id, p_action: "add", ...args });
    expect((await db.query("select count(*) from repayments")).rows).toEqual(before.rows);
    await correct(id, "add", args);
    const rows = (await ledger(id, "2026-01-15")).filter((r) => r.event === "payment");
    expect(preview.entries.map((e) => [e.paid_on, e.charges_paid, e.principal_paid, e.outstanding_after])).toEqual(
      rows.map((r) => [r.event_date, r.charges_part, r.principal_part, r.outstanding]),
    );
    await expect(call(db, u, "preview_repayment", { p_loan_id: id, p_action: "record", p_amount: "99999", p_on: "2026-01-20" }))
      .rejects.toThrow(/more than/);
  });
});

describe("loan terms", () => {
  const update = (id: string, over: Json = {}) =>
    call(db, u, "update_loan", {
      p_id: id, p_principal: "5000", p_on: START, p_model: "weekly_fixed", p_charge: "1000", ...over,
    });

  test("can be corrected until the first repayment, then lock", async () => {
    const id = await loan();
    await update(id, { p_charge: "900" });
    expect((await position(id, "2026-01-08")).charges_accrued).toBe("900.00");
    await pay(id, "100", "2026-01-08");
    for (const change of [{ p_principal: "1" }, { p_on: "2026-01-02" }, { p_charge: "1" }, { p_model: "none" }]) {
      await expect(update(id, { p_charge: "900", ...change })).rejects.toThrow(/locked/);
    }
    await update(id, { p_charge: "900", p_due: "2026-03-01", p_notes: "Extended" });
    expect(await position(id, "2026-03-02")).toMatchObject({ due_on: "2026-03-01", notes: "Extended", status: "overdue" });
    await expect(call(db, u, "delete_loan", { p_id: id })).rejects.toThrow(/can't be deleted/);
  });

  test("a mistaken loan can be deleted before any repayment", async () => {
    const id = await loan();
    await call(db, u, "delete_loan", { p_id: id });
    expect(await position(id, "2026-01-08")).toBeUndefined();
  });

  test("missing or meaningless charges are refused", async () => {
    await expect(loan({ p_charge: null })).rejects.toThrow(/amount above zero/);
    await expect(monthly({ p_rate: "0" })).rejects.toThrow(/rate above 0/);
    await expect(monthly({ p_principal: "0.01", p_rate: "1" })).rejects.toThrow(/too small/);
    await expect(loan({ p_due: "2025-12-31" })).rejects.toThrow(/due date/);
  });
});

test("summaries add up across loans and borrowers", async () => {
  const a = await loan();
  await monthly();
  await pay(a, "3000", "2026-01-15");
  const [s] = await rpc(db, u, "lending_summary", { p_as_of: "2026-02-01" });
  // A: 4,000 principal + charges on 22 and 29 Jan. B: 10,000 + 4,000.
  expect(s).toEqual({
    principal_lent: "15000.00", principal_recovered: "1000.00", principal_waived: "0.00", principal_left: "14000.00",
    charges_accrued: "8000.00", charges_collected: "2000.00", charges_waived: "0.00", charges_left: "6000.00",
    outstanding: "20000.00", open_loans: 2, overdue_loans: 0,
  });
  const [b] = await rpc(db, u, "borrowers_overview", { p_as_of: "2026-02-01" });
  expect(b).toMatchObject({ name: "Rahul", open_loans: 2, outstanding: "20000.00" });
});

test("another user's loans are out of reach", async () => {
  const [owner, theirBorrower] = [u, borrower];
  const id = await loan();
  const payment = await pay(id, "100", "2026-01-15");
  await newUser();
  await expect(loan({ p_borrower_id: theirBorrower })).rejects.toThrow(/doesn't exist/);
  for (const attempt of [
    () => pay(id, "1", "2026-01-20"),
    () => correct(id, "remove", { p_repayment_id: payment }),
    () => call(db, u, "preview_repayment", { p_loan_id: id, p_action: "record", p_amount: "1", p_on: "2026-01-20" }),
    () => call(db, u, "delete_loan", { p_id: id }),
    () => call(db, u, "update_loan", { p_id: id, p_principal: "1", p_on: START, p_model: "none" }),
    () => call(db, u, "add_loan_document", { p_loan_id: id, p_path: `${u}/${id}/x`, p_name: "x", p_mime: "image/png", p_size: 1 }),
  ]) {
    await expect(attempt()).rejects.toThrow(/doesn't exist/);
  }
  // Using a payment id from another user's loan inside your own loan fails too.
  const mine = await loan();
  await expect(correct(mine, "remove", { p_repayment_id: payment })).rejects.toThrow(/doesn't exist/);
  expect(await ledger(id, "2026-02-01")).toEqual([]);
  expect(await rpc(db, u, "loan_positions", { p_as_of: "2026-02-01" })).toHaveLength(1);
  u = owner;
  expect((await position(id, "2026-01-15")).charges_collected).toBe("100.00");
});
