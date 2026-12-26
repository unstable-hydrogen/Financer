import { randomUUID as uuid } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { createTestDb, createUser } from "../helpers/db";
import { buildFixture, insertRow, seed } from "../helpers/fixtures";
import { call, rpc, type Json } from "../helpers/rpc";

let db: PGlite;
let u: string;
let today: string;
let n = 0;
beforeAll(async () => { db = await createTestDb(); });
beforeEach(async () => {
  u = await createUser(db, `owing${n++}@example.test`);
  today = await call(db, u, "my_today");
});
const plus = (days: number) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);
const owe = (person: string, amount: string, over: Json = {}) =>
  call(db, u, "create_owing", { p_request_id: uuid(), p_person: person, p_amount: amount, p_on: plus(-30), ...over });
const one = async (fn: string, args: Json = {}) => (await rpc(db, u, fn, args))[0];
const pay = (id: string, amount: string, kind = "payment") =>
  call(db, u, "record_repayment", { p_request_id: uuid(), p_loan_id: id, p_amount: amount, p_on: today, p_kind: kind });

test("40,000 stays 40,000, and closes when it is paid back", async () => {
  const id = await owe("Kiran", "40000", { p_on: plus(-400) });
  const [o] = await rpc(db, u, "loans_overview", { p_owing: true });
  expect(o).toMatchObject({ id, is_owing: true, borrower_name: "Kiran", outstanding: "40000.00", charges_accrued: "0.00", next_charge_on: null, status: "active" });
  await pay(id, "10000");
  expect(await one("loans_overview", { p_loan_id: id })).toMatchObject({ outstanding: "30000.00", is_owing: true });
  await pay(id, "30000");
  expect(await one("loans_overview", { p_loan_id: id })).toMatchObject({ outstanding: "0.00", status: "closed" });
});

test("nothing about lending changes, but the money itself is counted", async () => {
  await call(db, u, "record_income", { p_request_id: uuid(), p_amount: "50000", p_source: "salary", p_on: plus(-40), p_note: "" });
  const borrower = uuid();
  await insertRow(db, "borrowers", { id: borrower, user_id: u, name: "Rahul" });
  await call(db, u, "create_loan", { p_request_id: uuid(), p_borrower_id: borrower, p_principal: "1000", p_on: plus(-14), p_model: "weekly_fixed", p_charge: "100" });
  const lending = () => Promise.all((["lending_summary", "loans_overview", "lending_by_month", "borrower_habits", "loan_returns"]).map((fn) => rpc(db, u, fn)));
  const before = await lending();
  const { monthly_rate } = await one("lending_room");
  const id = await owe("Kiran", "4000", { p_due: plus(5) });
  await owe("rahul ", "500");
  await pay(id, "1000");
  expect(await lending()).toEqual(before);
  expect(await one("lending_room")).toMatchObject({ monthly_rate, available: "45500.00", undated: "1700.00", expected: "3000.00" });
  expect(await one("progress_summary")).toMatchObject({ lent_out: "4500.00", open_loans: 1, charges_due: "200.00", actual: "50000.00" });
  // It is expected on its day like any other payment.
  expect((await rpc(db, u, "expected_money")).map((e) => [e.borrower_name, e.expected_on])).toEqual([["Kiran", plus(5)]]);
  // "rahul " is the Rahul who is known already. Kiran only owes money, so Lending can leave them out.
  expect((await rpc(db, u, "borrowers_overview")).map((b) => [b.name, b.total_loans, b.outstanding, b.only_owing]))
    .toEqual([["Rahul", 1, "1200.00", false], ["Kiran", 0, "0.00", true]]);
  expect(await rpc(db, u, "receipts", { p_borrower_id: borrower })).toEqual([]);
});

test("it can never have interest, and sending the form twice adds it once", async () => {
  const request = uuid();
  const args = { p_request_id: request, p_person: "Kiran", p_amount: "100", p_on: today };
  const id = await call(db, u, "create_owing", args);
  expect(await call(db, u, "create_owing", args)).toBe(id);
  expect(await rpc(db, u, "loans_overview", { p_owing: true })).toHaveLength(1);
  await expect(call(db, u, "update_loan", { p_id: id, p_principal: "100", p_on: today, p_model: "daily_fixed", p_charge: "5" })).rejects.toThrow(/loans_owing_check/);
  await expect(owe(" ", "100")).rejects.toThrow(/Enter a name/);
  await expect(owe("Kiran", "0")).rejects.toThrow(/amount above zero/);
});

test("a late one is announced in its own words", async () => {
  await owe("Kiran", "100", { p_due: plus(-1) });
  await call(db, u, "refresh_notifications");
  const { rows } = await db.query<{ title: string }>("select title from public.notifications where user_id = $1", [u]);
  expect(rows.map((r) => r.title)).toEqual(["Kiran hasn't paid you back yet"]);
});

test("the update keeps every record of a database that is already in use", async () => {
  const folder = path.resolve(import.meta.dirname, "../../supabase/migrations");
  const files = readdirSync(folder).filter((f) => f.endsWith(".sql")).sort();
  const at = files.findIndex((f) => f.endsWith("_owing.sql"));
  const sql = (some: string[]) => some.map((f) => readFileSync(path.join(folder, f), "utf8")).join("\n");
  const old = await createTestDb(sql(files.slice(0, at)));
  const user = await createUser(old, "old@example.test");
  const { accepted_checks: later, ...then } = buildFixture(user); // a table that came afterwards
  expect(later).toBeTruthy();
  await seed(old, then);
  const read = async () => ({
    loans: (await rpc(old, user, "loans_overview")).map((l) => ({ ...l, is_owing: undefined })), lending: await rpc(old, user, "lending_summary"),
    ledger: (await old.query("select * from public.repayments")).rows, progress: await rpc(old, user, "progress_summary"),
  });
  const before = await read();
  await old.exec("set role migrator");
  await old.exec(sql(files.slice(at)));
  await old.exec("reset role");
  expect(before.loans).toHaveLength(1);
  expect(await read()).toEqual(before);
});
