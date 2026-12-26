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

beforeAll(async () => { db = await createTestDb(); });
beforeEach(async () => {
  u = await createUser(db, `p${n++}@example.test`);
  borrower = uuid();
  await insertRow(db, "borrowers", { id: borrower, user_id: u, name: "Rahul" });
});

const START = "2026-01-01";
const plus = (iso: string, days: number) => new Date(Date.parse(iso) + days * 86_400_000).toISOString().slice(0, 10);
const loan = (over: Json = {}) => call(db, u, "create_loan", {
  p_request_id: uuid(), p_borrower_id: borrower, p_principal: "1000", p_on: START, p_model: "weekly_fixed", p_charge: "1000", ...over,
});
const repay = (id: string, amount: string, on: string, kind = "payment") =>
  call(db, u, "record_repayment", { p_request_id: uuid(), p_loan_id: id, p_amount: amount, p_on: on, p_kind: kind });
const goal = async (target: string, over: Json = {}) => {
  const id = uuid();
  await call(db, u, "create_goal", {
    p_id: id, p_name: `Goal ${id}`, p_description: "", p_target: target, p_starts_on: START, p_target_date: "2027-01-01",
    p_priority: "medium", p_icon: "target", p_starting: null, ...over,
  });
  return id;
};
const income = (amount: string, on: string) =>
  call(db, u, "record_income", { p_request_id: uuid(), p_amount: amount, p_source: "salary", p_on: on, p_note: "" });
const save = (amount: string, on: string, goalId: string | null = null) =>
  call(db, u, "add_savings", { p_request_id: uuid(), p_amount: amount, p_on: on, p_goal_id: goalId, p_note: "" });
const summary = async (on: string, goalId: string | null = null) => (await rpc(db, u, "progress_summary", { p_goal_id: goalId, p_today: on }))[0];
const series = async (unit: string, on: string, goalId: string | null = null, reach: string | null = null) =>
  (await rpc(db, u, "progress_series", { p_goal_id: goalId, p_reach: reach, p_today: on }))
    .filter((r) => r.unit === unit).map((r) => [r.on_date, r.actual, r.expected]);

describe("the example from the brief", () => {
  test("1,000 lent at 1,000 a week meets a goal of 4,000 in week 3", async () => {
    await goal("4000");
    await loan();
    expect(await summary(START)).toMatchObject({ target: "4000.00", actual: "1000.00", expected: "1000.00", status: "projected", reach_on: "2026-01-22" });
    expect((await series("week", START)).slice(0, 4)).toEqual([
      ["2026-01-01", "1000.00", "1000.00"], ["2026-01-08", null, "2000.00"], ["2026-01-15", null, "3000.00"], ["2026-01-22", null, "4000.00"],
    ]);
  });

  test("two weeks later, unpaid interest is expected but not actual", async () => {
    await goal("4000");
    await loan();
    expect(await summary("2026-01-15")).toMatchObject({
      available: "0.00", had_before: "1000.00", lent_out: "1000.00", charges_due: "2000.00",
      actual: "1000.00", expected: "3000.00", difference: "2000.00", remaining: "3000.00", percent: "25.0", reach_on: "2026-01-22",
    });
    expect((await series("week", "2026-01-15")).slice(0, 4)).toEqual([
      ["2026-01-01", "1000.00", "1000.00"], ["2026-01-08", "1000.00", "2000.00"], ["2026-01-15", "1000.00", "3000.00"], ["2026-01-22", null, "4000.00"],
    ]);
  });

  test("interest becomes actual when it is paid, and the total doesn't change", async () => {
    await goal("4000");
    const id = await loan();
    await repay(id, "1500", "2026-01-15"); // all of it interest
    expect(await summary("2026-01-15")).toMatchObject({
      available: "1500.00", lent_out: "1000.00", charges_due: "500.00", actual: "2500.00", expected: "3000.00", reach_on: "2026-01-22", interest_paid: "1500.00",
    });
  });
});

describe("a loan that has reached its due date", () => {
  test("2,000 lent that comes to 3,000 is an asset of 3,000 from that day", async () => {
    await goal("4000");
    await loan({ p_principal: "2000", p_charge: "500", p_due: "2026-01-15" });
    expect(await summary("2026-01-14")).toMatchObject({ actual: "2000.00", expected: "2500.00", matured: "0.00" });
    expect(await summary("2026-01-15")).toMatchObject({ available: "0.00", lent_out: "2000.00", matured: "1000.00", actual: "3000.00", expected: "3000.00", percent: "75.0" });
    // The graph steps up on that day, and what came before stays as it was.
    expect((await series("day", "2026-01-16")).filter(([on]) => on! >= "2026-01-13" && on! <= "2026-01-16")).toEqual([
      ["2026-01-13", "2000.00", "2500.00"], ["2026-01-14", "2000.00", "2500.00"], ["2026-01-15", "3000.00", "3000.00"], ["2026-01-16", "3000.00", "3000.00"],
    ]);
  });

  test("being paid afterwards moves the money without counting it again", async () => {
    const id = await loan({ p_principal: "2000", p_charge: "500", p_due: "2026-01-15" });
    await repay(id, "600", "2026-01-10"); // 500 interest, 100 principal
    expect((await summary("2026-01-15")).actual).toBe("3000.00");
    await repay(id, "1000", "2026-01-16"); // 500 interest, 500 principal
    expect(await summary("2026-01-16")).toMatchObject({ available: "1600.00", lent_out: "1400.00", matured: "0.00", actual: "3000.00" });
    await repay(id, "1400", "2026-01-17");
    expect(await summary("2026-01-17")).toMatchObject({ available: "3000.00", lent_out: "0.00", actual: "3000.00" });
  });
});

describe("available money", () => {
  test("counts each amount once", async () => {
    await income("10000", "2026-01-01");
    await call(db, u, "allocate_income", { p_request_id: uuid(), p_income: "5000", p_source: "salary", p_savings: "2000", p_on: "2026-01-02", p_goal_id: null });
    await save("700", "2026-01-03");
    await call(db, u, "withdraw_savings", { p_request_id: uuid(), p_amount: "300", p_on: "2026-01-04" });
    const id = await loan({ p_principal: "4000", p_on: "2026-01-05" });
    await repay(id, "1500", "2026-01-12"); // 1,000 interest and 500 principal
    await insertRow(db, "investments", { id: uuid(), user_id: u, name: "Fund", category: "stocks", invested_amount: "1000", current_value: "9999", purchased_on: "2026-01-06" });
    const { rows } = await db.query<{ id: string }>("select id from public.expense_categories where user_id = $1 limit 1", [u]);
    await insertRow(db, "expenses", { id: uuid(), user_id: u, category_id: rows[0].id, amount: "250", spent_on: "2026-01-07" });
    expect(await summary("2026-01-12")).toMatchObject({
      income: "15000.00", direct: "700.00", spent: "250.00", invested: "1000.00", lent: "4000.00", principal_paid: "500.00", interest_paid: "1000.00",
      available: "11950.00", had_before: "0.00", set_aside: "2400.00", lent_out: "3500.00", actual: "15450.00",
    });
  });

  test("money lent before any income was recorded was the user's own", async () => {
    await loan();
    await income("5000", "2026-01-10");
    await loan({ p_principal: "2000", p_on: "2026-01-11" }); // paid from that income
    expect(await summary("2026-01-11")).toMatchObject({ had_before: "1000.00", available: "3000.00", lent_out: "3000.00", actual: "6000.00" });
  });

  test("a waiver is a loss, not a repayment", async () => {
    const id = await loan();
    await repay(id, "1400", "2026-01-08", "waiver"); // 1,000 interest and 400 principal
    expect(await summary("2026-01-08")).toMatchObject({ available: "0.00", lent_out: "600.00", charges_due: "0.00", actual: "600.00" });
  });

  test("another user's records are never included", async () => {
    await goal("4000");
    await loan();
    const first = u;
    u = await createUser(db, `other${n++}@example.test`);
    expect(await summary(START)).toMatchObject({ actual: "0.00", open_loans: 0, status: "no_goal", target: null });
    for (const [, , expected] of await series("week", START)) expect(expected).toBe("0.00");
    u = first;
  });
});

describe("goals", () => {
  test("money set aside for another goal isn't counted, but all of it is for all goals together", async () => {
    const trip = await goal("4000");
    const laptop = await goal("3000");
    await save("1200", "2026-01-02", laptop);
    await save("500", "2026-01-02", trip);
    await save("300", "2026-01-02");
    expect(await summary("2026-01-03", trip)).toMatchObject({ target: "4000.00", target_date: "2027-01-01", actual: "800.00", reserved: "1200.00" });
    expect(await summary("2026-01-03", laptop)).toMatchObject({ target: "3000.00", actual: "1500.00" });
    expect(await summary("2026-01-03")).toMatchObject({ target: "7000.00", target_date: null, actual: "2000.00", reserved: "0.00" });
  });

  test("each situation is told apart", async () => {
    expect((await summary(START)).status).toBe("no_goal");
    const id = await goal("4000");
    expect((await summary(START)).status).toBe("no_loans");
    await loan({ p_principal: "1000", p_model: "none", p_charge: null });
    expect(await summary(START)).toMatchObject({ status: "short", most: "1000.00", reach_on: null });
    const small = await loan({ p_principal: "1", p_charge: "0.01" });
    expect(await summary(START)).toMatchObject({ status: "far" });
    await loan();
    expect((await summary(START)).status).toBe("projected");
    // 2,001 lent and 2,000 of interest still to collect.
    expect((await summary("2026-01-15")).status).toBe("collect");
    await save("2000", "2026-01-15");
    expect((await summary("2026-01-15")).status).toBe("reached");
    expect((await summary("2026-01-15", id)).percent).toBe("100.0");
    expect(small).toBeTruthy();
  });

  test("a loan stops adding interest on its due date, but not once that has passed", async () => {
    await goal("10000");
    await loan({ p_due: "2026-01-20" });
    expect(await summary(START)).toMatchObject({ status: "short", most: "3000.00" });
    expect(await summary("2026-01-21")).toMatchObject({ status: "projected", reach_on: "2026-03-05" });
  });
});

describe("the graph", () => {
  test("starts at the first record, goes on past the goal, and has today in every view", async () => {
    await goal("40000");
    await loan({ p_on: "2026-01-10" });
    const { reach_on } = await summary("2026-02-01");
    expect(reach_on).toBe("2026-10-10");
    for (const unit of ["day", "week", "month", "year"]) {
      const points = await series(unit, "2026-02-01", null, reach_on as string);
      expect(points[0][0], unit).toBe("2026-01-10");
      expect(points.find(([on]) => on === "2026-02-01"), unit).toEqual(["2026-02-01", "1000.00", "4000.00"]);
      if (unit !== "day") expect(String(points.at(-1)![0]) > String(reach_on), unit).toBe(true);
    }
  });
});

test("expected totals for several loans match a separate day-by-day model", async () => {
  type Terms = { model: string; principal: number; charge: number; on: number; due: number | null; paid: [day: number, amount: number][] };
  // Amounts are in paise. Days count from START.
  const LOANS: Terms[] = [
    { model: "daily_fixed", principal: 100_000, charge: 1_050, on: 0, due: null, paid: [[10, 5_000], [30, 60_000]] },
    { model: "daily_percent", principal: 333_33, charge: 1_117, on: 5, due: 90, paid: [] }, // 3.35% rounded
    { model: "weekly_fixed", principal: 500_000, charge: 100_000, on: 3, due: null, paid: [[17, 300_000]] },
    { model: "monthly_fixed", principal: 1_000_000, charge: 100_000, on: 30, due: null, paid: [] },
    { model: "monthly_percent", principal: 1_000_000, charge: 400_000, on: 12, due: 40, paid: [[45, 100_000]] }, // overdue today
    { model: "weekly_fixed", principal: 20_000, charge: 1_000, on: 1, due: null, paid: [[8, 21_000]] }, // closed
    { model: "none", principal: 70_000, charge: 0, on: 2, due: null, paid: [[20, 10_000]] },
  ];
  const TODAY = 60;
  const rupees = (p: number) => (p / 100).toFixed(2);
  for (const l of LOANS) {
    const id = await loan({
      p_principal: rupees(l.principal), p_on: plus(START, l.on), p_model: l.model, p_due: l.due === null ? null : plus(START, l.due),
      p_charge: l.model.endsWith("fixed") ? rupees(l.charge) : null, p_rate: { daily_percent: "3.35", monthly_percent: "40" }[l.model] ?? null,
    });
    for (const [on, amount] of l.paid) await repay(id, rupees(amount), plus(START, on));
  }
  const isChargeDay = (l: Terms, day: number) => {
    if (day <= l.on || l.model === "none") return false;
    if (l.model.startsWith("daily")) return true;
    if (l.model === "weekly_fixed") return (day - l.on) % 7 === 0;
    const [from, to] = [new Date(Date.parse(plus(START, l.on))), new Date(Date.parse(plus(START, day)))];
    const last = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 1, 0)).getUTCDate();
    return to.toISOString().slice(0, 7) !== from.toISOString().slice(0, 7) && to.getUTCDate() === Math.min(from.getUTCDate(), last);
  };
  /** What the user has and what they are owed, at the end of a day. */
  const model = (day: number) => {
    let [cash, had, out, due, matured] = [0, 0, 0, 0, 0];
    const state = LOANS.map(() => ({ principal: 0, charges: 0 }));
    for (let d = 0; d <= day; d++) {
      LOANS.forEach((l, i) => {
        const s = state[i];
        if (d === l.on) { s.principal = l.principal; cash -= l.principal; }
        const settled = d > TODAY && l.due !== null && l.due >= TODAY && d > l.due;
        if (isChargeDay(l, d) && s.principal > 0 && !settled) s.charges += l.charge;
        for (const [, amount] of l.paid.filter(([on]) => on === d)) {
          const interest = Math.min(amount, s.charges);
          s.charges -= interest;
          s.principal -= amount - interest;
          cash += amount;
        }
      });
      had = Math.max(had, -cash);
    }
    state.forEach((s, i) => {
      out += s.principal;
      due += s.charges;
      if (LOANS[i].due !== null && LOANS[i].due <= day) matured += s.charges;
    });
    return { actual: rupees(cash + had + out + matured), expected: rupees(cash + had + out + due) };
  };
  await goal("150000");
  const today = plus(START, TODAY);
  const top = await summary(today);
  expect(top).toMatchObject({ ...model(TODAY), open_loans: 6, status: "projected" });
  // The first day on which the model has enough is the day given.
  let reach = TODAY;
  while (Number(model(reach).expected) < 150_000) reach++;
  expect(top.reach_on).toBe(plus(START, reach));
  for (const unit of ["day", "week", "month", "year"]) {
    for (const [on, actual, expected] of await series(unit, today, null, top.reach_on as string)) {
      const day = Math.round((Date.parse(on as string) - Date.parse(START)) / 86_400_000);
      if (day > 900) continue;
      const m = model(day);
      expect([on, expected]).toEqual([on, m.expected]);
      expect(actual).toBe(day > TODAY ? null : m.actual);
    }
  }
});

test("stays quick with a hundred loans and years of history", async () => {
  await goal("99999999");
  await db.query(
    `insert into public.loans (user_id, borrower_id, principal, disbursed_on, charge_model, charge_amount)
     select $1, $2, 1000, date '2024-01-01' + n, (array['daily_fixed', 'weekly_fixed', 'monthly_fixed'])[n % 3 + 1]::public.charge_model, 10
     from generate_series(1, 100) n`, [u, borrower]);
  const begun = performance.now();
  await summary("2026-01-01");
  await rpc(db, u, "progress_series", { p_today: "2026-01-01" });
  const took = performance.now() - begun;
  console.log(`dashboard progress for 100 loans: ${Math.round(took)} ms`);
  expect(took).toBeLessThan(4000);
});
