import { randomUUID as uuid } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { createTestDb, createUser } from "../helpers/db";
import { call, rpc, type Json } from "../helpers/rpc";

let db: PGlite;
let u: string;
let n = 0;

beforeAll(async () => {
  db = await createTestDb();
});
beforeEach(async () => {
  u = await createUser(db, `s${n++}@example.test`);
});

const D = "2026-01-10";
const add = (amount: string, goal: string | null = null, on = D) =>
  call(db, u, "add_savings", { p_request_id: uuid(), p_amount: amount, p_on: on, p_goal_id: goal });
const allocate = (income: string, savings: string, goal: string | null = null, on = D) =>
  call(db, u, "allocate_income", {
    p_request_id: uuid(), p_income: income, p_source: "salary", p_savings: savings, p_on: on, p_goal_id: goal,
  });
const withdraw = (amount: string, goal: string | null = null, on = D) =>
  call(db, u, "withdraw_savings", { p_request_id: uuid(), p_amount: amount, p_on: on, p_goal_id: goal });
const transfer = (amount: string, from: string | null, to: string | null, on = D) =>
  call(db, u, "transfer_savings", { p_request_id: uuid(), p_amount: amount, p_on: on, p_from: from, p_to: to });
const goal = (over: Json = {}) =>
  call(db, u, "create_goal", {
    p_id: uuid(), p_name: "France trip", p_description: "", p_target: "10000", p_starting: null,
    p_starts_on: "2026-01-01", p_target_date: "2026-04-11", p_priority: "high", p_icon: "plane", ...over,
  });
const summary = async () => (await rpc(db, u, "savings_summary"))[0];
const overview = async (id: string, today = "2026-02-20") =>
  (await rpc(db, u, "goals_overview", { p_today: today })).find((g) => g.id === id)!;

describe("totals", () => {
  test("the example from the brief: 1,000 income, 400 saved is a 40% rate", async () => {
    await allocate("1000", "400");
    expect(await summary()).toEqual({
      total_income: "1000.00", income_linked: "400.00", direct: "0.00", contributions: "400.00",
      withdrawals: "0.00", net: "400.00", unallocated: "400.00", savings_rate: "40.0",
    });
  });

  test("direct savings count towards savings but never the rate", async () => {
    await allocate("1000", "400");
    await add("5000.25");
    await withdraw("100.10");
    expect(await summary()).toMatchObject({
      total_income: "1000.00", income_linked: "400.00", direct: "5000.25",
      contributions: "5400.25", withdrawals: "100.10", net: "5300.15", savings_rate: "40.0",
    });
  });

  test("there is no rate without income", async () => {
    await add("400");
    expect((await summary()).savings_rate).toBeNull();
  });

  test("transfers never change net savings or contributions", async () => {
    const [g1, g2] = [await goal(), await goal()];
    await add("900", g1);
    const before = await summary();
    await transfer("300", g1, g2);
    await transfer("100", g2, null);
    expect(await summary()).toEqual({ ...before, unallocated: "100.00" });
    expect((await overview(g1)).saved).toBe("600.00");
    expect((await overview(g2)).saved).toBe("200.00");
  });
});

describe("rules", () => {
  test("cannot save more than the income", async () => {
    await expect(allocate("1000", "1000.01")).rejects.toThrow(/more than the income/);
    expect((await summary()).total_income).toBe("0.00");
  });

  test.each(["0", "-1", "1.001", "NaN", "Infinity"])("rejects the amount %s", async (v) => {
    await expect(add(v)).rejects.toThrow(/amount above zero/);
  });

  test("dates cannot be in the future", async () => {
    await expect(add("1", null, "2999-01-01")).rejects.toThrow(/future/);
  });

  test("withdrawals are limited per goal, not by total savings", async () => {
    const g = await goal();
    await add("100", g);
    await add("900");
    await expect(withdraw("100.01", g)).rejects.toThrow(/isn't enough in "France trip".*short by 0.01/);
    await withdraw("100", g);
  });

  test("a withdrawal cannot spend money saved later", async () => {
    await add("500", null, "2026-01-10");
    await expect(withdraw("500", null, "2026-01-09")).rejects.toThrow(/09 Jan 2026/);
    await withdraw("500", null, "2026-01-10");
  });

  test("editing or deleting a contribution cannot make past withdrawals impossible", async () => {
    const id = await add("500");
    await withdraw("400");
    const edit = (amount: string) =>
      call(db, u, "update_savings_entry", { p_kind: "contribution", p_id: id, p_amount: amount, p_on: D });
    await expect(edit("399.99")).rejects.toThrow(/isn't enough/);
    await expect(call(db, u, "delete_savings_entry", { p_kind: "contribution", p_id: id })).rejects.toThrow(/isn't enough/);
    await edit("400");
    expect((await summary()).net).toBe("0.00");
  });

  test("a repeated submission is recorded once, and is refused if any detail has changed", async () => {
    await allocate("10000", "1000");
    const [one, two] = [await goal(), await goal()];
    const income = await call(db, u, "record_income", { p_request_id: uuid(), p_amount: "900", p_source: "salary", p_on: D });
    const first = { p_amount: "50", p_on: D, p_note: "a" };
    const changed = { p_amount: "60", p_on: "2026-01-11", p_note: "b" };
    const cases: [string, Json, Json][] = [
      ["add_savings", { ...first, p_goal_id: null }, { ...changed, p_goal_id: one }],
      ["withdraw_savings", { ...first, p_goal_id: null }, { ...changed, p_goal_id: one }],
      ["transfer_savings", { ...first, p_from: null, p_to: one }, { ...changed, p_from: two, p_to: two }],
      ["save_from_income", { ...first, p_income_id: income, p_goal_id: null }, { ...changed, p_goal_id: one }],
      ["record_income", { ...first, p_source: "salary" }, { ...changed, p_source: "business" }],
      ["allocate_income",
        { p_income: "500", p_source: "salary", p_savings: "50", p_on: D, p_goal_id: null, p_note: "a" },
        { p_income: "600", p_source: "business", p_savings: "60", p_on: "2026-01-11", p_goal_id: one, p_note: "b" }],
      ["create_goal",
        { p_name: "A", p_description: "a", p_target: "10000", p_starting: "5", p_starts_on: D, p_target_date: "2026-04-11", p_priority: "high", p_icon: "plane" },
        { p_name: "B", p_description: "b", p_target: "10001", p_starting: "6", p_starts_on: "2026-01-11", p_target_date: "2026-04-12", p_priority: "low", p_icon: "car" }],
    ];
    for (const [fn, args, changes] of cases) {
      const form = { ...args, [fn === "create_goal" ? "p_id" : "p_request_id"]: uuid() };
      expect(await call(db, u, fn, form), fn).toBe(await call(db, u, fn, form));
      for (const [detail, value] of Object.entries(changes)) {
        await expect(call(db, u, fn, { ...form, [detail]: value }), `${fn}, ${detail}`).rejects.toThrow(/already submitted/);
      }
    }
    // 1,000 + 50 added + 50 of the 900 + 50 of the 500 + 5 to start a goal, less 50 withdrawn.
    expect((await summary()).net).toBe("1105.00");
  });

  test("correcting an allocation updates both sides and keeps the old values", async () => {
    const id = await allocate("1000", "400");
    const edit = (income: string, amount: string) =>
      call(db, u, "update_savings_entry", { p_kind: "contribution", p_id: id, p_amount: amount, p_on: D, p_income: income });
    await expect(edit("400", "500")).rejects.toThrow(/more than the income/);
    await edit("2000", "500");
    expect(await summary()).toMatchObject({ total_income: "2000.00", income_linked: "500.00", savings_rate: "25.0" });
    const { rows } = await db.query(
      "select old_data ->> 'amount' as old, new_data ->> 'amount' as new from audit_logs where record_id = $1 and action = 'update'",
      [id],
    );
    expect(rows).toEqual([{ old: "400.00", new: "500.00" }]);
    await call(db, u, "delete_savings_entry", { p_kind: "contribution", p_id: id });
    expect(await summary()).toMatchObject({ total_income: "0.00", contributions: "0.00", savings_rate: null });
  });
});

describe("goals", () => {
  test("a starting amount is a direct contribution", async () => {
    const id = await goal({ p_starting: "1000" });
    expect((await overview(id)).saved).toBe("1000.00");
    expect(await summary()).toMatchObject({ direct: "1000.00", income_linked: "0.00", savings_rate: null });
  });

  test("progress figures, 50 days into a 100-day goal", async () => {
    const id = await goal();
    await add("5000", id);
    expect(await overview(id)).toMatchObject({
      saved: "5000.00", remaining: "5000.00", percent: "50.0", days_left: 50,
      required_daily: "100.00", required_weekly: "700.00", required_monthly: "3043.75",
      pace_monthly: "3043.75", projected_on: "2026-04-11", progress: "on_track",
    });
  });

  test("recalculates when the target or deadline changes", async () => {
    const id = await goal();
    await add("5000", id);
    const update = (target: string, date: string) =>
      call(db, u, "update_goal", {
        p_id: id, p_name: "France", p_description: "", p_target: target, p_starts_on: "2026-01-01",
        p_target_date: date, p_priority: "low", p_icon: "plane",
      });
    await update("20000", "2026-04-11");
    expect(await overview(id)).toMatchObject({ percent: "25.0", required_daily: "300.00", progress: "behind" });
    await update("10000", "2026-12-31");
    expect((await overview(id)).progress).toBe("ahead");
    await update("5000", "2026-12-31");
    expect(await overview(id)).toMatchObject({ progress: "reached", remaining: "0.00", projected_on: null });
  });

  test("required amounts round up, so following them always reaches the target", async () => {
    const id = await goal({ p_target: "100" });
    const g = await overview(id, "2026-04-08"); // 3 days left
    expect(g).toMatchObject({ days_left: 3, required_daily: "33.34", required_weekly: "100.00", required_monthly: "100.00" });
  });

  test("edge dates do not divide by zero", async () => {
    const id = await goal();
    expect(await overview(id, "2026-04-11")).toMatchObject({ days_left: 0, required_daily: null });
    expect(await overview(id, "2026-04-12")).toMatchObject({ days_left: -1, progress: "overdue" });
    expect(await overview(id, "2025-12-01")).toMatchObject({ progress: "not_started", required_daily: "100.00", pace_monthly: null });
  });

  test("cancelling moves the money to unallocated savings", async () => {
    const id = await goal();
    await add("750", id);
    await call(db, u, "set_goal_status", { p_id: id, p_status: "cancelled" });
    expect(await summary()).toMatchObject({ net: "750.00", withdrawals: "0.00", unallocated: "750.00" });
    expect(await overview(id)).toMatchObject({ saved: "0.00", status: "cancelled" });
    await expect(add("1", id)).rejects.toThrow(/cancelled/);
    // Undoing just the transfer would strand money in the cancelled goal.
    const [entry] = await rpc(db, u, "savings_history", { p_goal_id: id });
    await expect(call(db, u, "delete_savings_entry", { p_kind: "transfer", p_id: entry.id })).rejects.toThrow(/cancelled goal/);
    await call(db, u, "set_goal_status", { p_id: id, p_status: "active" });
    await add("1", id);
  });

  test("a paused goal takes no money until resumed", async () => {
    const id = await goal();
    await add("10", id);
    await call(db, u, "set_goal_status", { p_id: id, p_status: "paused" });
    await expect(add("1", id)).rejects.toThrow(/paused/);
    await withdraw("10", id);
    await call(db, u, "set_goal_status", { p_id: id, p_status: "active" });
    await add("1", id);
  });
});

test("another user's goals and entries are out of reach", async () => {
  const owner = u;
  const id = await goal();
  const entry = await add("100", id);
  u = await createUser(db, `intruder${n++}@example.test`);
  await add("100");
  await expect(add("1", id)).rejects.toThrow(/doesn't exist/);
  await expect(withdraw("1", id)).rejects.toThrow(/doesn't exist/);
  await expect(transfer("1", id, null)).rejects.toThrow(/doesn't exist/);
  await expect(transfer("1", null, id)).rejects.toThrow(/doesn't exist/);
  await expect(call(db, u, "set_goal_status", { p_id: id, p_status: "cancelled" })).rejects.toThrow(/doesn't exist/);
  await expect(
    call(db, u, "update_goal", {
      p_id: id, p_name: "x", p_description: "", p_target: "1", p_starts_on: "2026-01-01",
      p_target_date: "2026-02-01", p_priority: "low", p_icon: "x",
    }),
  ).rejects.toThrow(/doesn't exist/);
  await expect(goal({ p_id: id })).rejects.toThrow(/duplicate key/);
  await expect(
    call(db, u, "update_savings_entry", { p_kind: "contribution", p_id: entry, p_amount: "1", p_on: D }),
  ).rejects.toThrow(/doesn't exist/);
  await expect(call(db, u, "delete_savings_entry", { p_kind: "contribution", p_id: entry })).rejects.toThrow(/doesn't exist/);
  expect(await rpc(db, u, "goals_overview")).toEqual([]);
  expect(await rpc(db, u, "savings_history", { p_goal_id: id })).toEqual([]);
  await expect(call(db, null, "savings_summary")).rejects.toThrow(/permission denied/);
  u = owner;
  expect((await summary()).net).toBe("100.00");
});
