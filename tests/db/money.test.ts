import { randomUUID as uuid } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { as, createTestDb, createUser } from "../helpers/db";
import { insertRow } from "../helpers/fixtures";
import { call, rpc, type Json } from "../helpers/rpc";

let db: PGlite;
let u: string;
let today: string;
let categories: Record<string, string>;
let n = 0;

const newUser = async () => {
  const id = await createUser(db, `money${n++}@example.test`);
  await db.query("update public.profiles set expenses_enabled = true where id = $1", [id]);
  return id;
};
beforeAll(async () => {
  db = await createTestDb();
});
beforeEach(async () => {
  u = await newUser();
  today = await call(db, u, "my_today");
  const rows = await rpc<{ id: string; name: string }>(db, u, "categories_overview");
  categories = Object.fromEntries(rows.map((c) => [c.name, c.id]));
});

const plus = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const insert = async (table: string, row: Json) => {
  const id = uuid();
  await as(db, u, (tx) => insertRow(tx, table, { id, user_id: u, ...row }));
  return id;
};
const run = (sql: string, params: unknown[] = []) => as(db, u, (tx) => tx.query(sql, params));
const spend = (category: string, amount: string, on: string) =>
  insert("expenses", { category_id: categories[category], amount, spent_on: on });
const income = (amount: string, on: string) =>
  call(db, u, "record_income", { p_request_id: uuid(), p_amount: amount, p_source: "salary", p_on: on });
const saveFrom = (id: string, amount: string, on = today) =>
  call(db, u, "save_from_income", { p_request_id: uuid(), p_income_id: id, p_amount: amount, p_on: on });
const entries = (args: Json) => rpc(db, u, "money_entries", args);

describe("investments", () => {
  test("profit is current value minus invested, in total and by category", async () => {
    const gold = { category: "gold", purchased_on: "2026-01-01" };
    await insert("investments", { name: "Coins", invested_amount: "10000", current_value: "12500", ...gold });
    await insert("investments", { name: "Bar", invested_amount: "30000", current_value: "28500.50", ...gold });
    await insert("investments", { name: "Fund", category: "mutual_funds", invested_amount: "5000", current_value: "0", purchased_on: "2026-02-01" });
    expect(await rpc(db, u, "investments_summary")).toEqual([
      { holdings: 3, invested: "45000.00", current_value: "41000.50", profit: "-3999.50", profit_percent: "-8.9" },
    ]);
    expect(await rpc(db, u, "investments_by_category")).toEqual([
      { category: "gold", holdings: 2, invested: "40000.00", current_value: "41000.50", profit: "1000.50", profit_percent: "2.5" },
      { category: "mutual_funds", holdings: 1, invested: "5000.00", current_value: "0.00", profit: "-5000.00", profit_percent: "-100.0" },
    ]);
    expect((await rpc(db, u, "investments_overview")).map((i) => [i.name, i.profit, i.profit_percent])).toEqual([
      ["Bar", "-1499.50", "-5.0"], ["Coins", "2500.00", "25.0"], ["Fund", "-5000.00", "-100.0"],
    ]);
  });

  test("a summary of nothing is zero, without a percentage", async () => {
    expect(await rpc(db, u, "investments_summary")).toEqual([
      { holdings: 0, invested: "0.00", current_value: "0.00", profit: "0.00", profit_percent: null },
    ]);
  });

  test("earlier values stay on record, and only a new value counts as an update", async () => {
    const id = await insert("investments", { name: "Fund", category: "stocks", invested_amount: "100", current_value: "100", purchased_on: "2026-01-01" });
    const first = (await rpc(db, u, "investments_overview", { p_id: id }))[0].valued_at;
    await run("update public.investments set name = 'Index fund' where id = $1", [id]);
    expect((await rpc(db, u, "investments_overview", { p_id: id }))[0].valued_at).toBe(first);
    expect(await rpc(db, u, "investment_changes", { p_id: id })).toEqual([]);
    await run("update public.investments set current_value = 120.5 where id = $1", [id]);
    expect((await rpc(db, u, "investments_overview", { p_id: id }))[0].valued_at).not.toBe(first);
    expect((await rpc(db, u, "investment_changes", { p_id: id })).map((c) => [c.invested, c.current_value])).toEqual([["100.00", "100.00"]]);
  });
});

describe("income", () => {
  const summary = async () => (await rpc(db, u, "savings_summary"))[0];

  test("lowers the savings rate until part of it is saved, and is never counted twice", async () => {
    const id = await income("1000", plus(today, -3));
    expect(await summary()).toMatchObject({ total_income: "1000.00", savings_rate: "0.0" });
    await saveFrom(id, "400");
    expect(await summary()).toMatchObject({ total_income: "1000.00", income_linked: "400.00", savings_rate: "40.0", net: "400.00" });
    await saveFrom(id, "600");
    await expect(saveFrom(id, "0.01")).rejects.toThrow(/more than the income/);
    expect(await summary()).toMatchObject({ savings_rate: "100.0" });
  });

  test("savings from it can't be dated before it arrived", async () => {
    const id = await income("1000", plus(today, -3));
    await expect(saveFrom(id, "10", plus(today, -4))).rejects.toThrow(/can't be dated earlier/);
    await saveFrom(id, "10", plus(today, -2));
    const edit = (amount: string, on: string) => call(db, u, "update_income", { p_id: id, p_amount: amount, p_source: "other", p_on: on });
    await expect(edit("1000", plus(today, -1))).rejects.toThrow(/can't be dated earlier/);
    await expect(edit("9.99", plus(today, -3))).rejects.toThrow(/more than the income/);
    await edit("10", plus(today, -5));
    expect(await summary()).toMatchObject({ total_income: "10.00", savings_rate: "100.0" });
  });

  test("stays when savings taken from it are edited or deleted", async () => {
    const id = await income("1000", plus(today, -3));
    const saving = await saveFrom(id, "400");
    const [entry] = await rpc(db, u, "savings_history", { p_entry_id: saving });
    expect(entry).toMatchObject({ source: "income", income_amount: "1000.00", income_id: id });
    await call(db, u, "update_savings_entry", { p_kind: "contribution", p_id: saving, p_amount: "500", p_on: plus(today, -1) });
    expect((await entries({ p_id: id }))[0]).toMatchObject({ entry_date: plus(today, -3), amount: "1000.00", saved: "500.00", allocation_id: null });
    await expect(call(db, u, "delete_income", { p_id: id })).rejects.toThrow(/in your savings/);
    await call(db, u, "delete_savings_entry", { p_kind: "contribution", p_id: saving });
    expect(await summary()).toMatchObject({ total_income: "1000.00", contributions: "0.00" });
    await call(db, u, "delete_income", { p_id: id });
    expect(await summary()).toMatchObject({ total_income: "0.00" });
  });

  test("recorded with an allocation is still edited and deleted with it", async () => {
    const allocation = await call(db, u, "allocate_income", {
      p_request_id: uuid(), p_income: "1000", p_source: "salary", p_savings: "400", p_on: today,
    });
    const [entry] = await entries({ p_month: today });
    expect(entry).toMatchObject({ kind: "income", saved: "400.00", allocation_id: allocation });
    expect((await rpc(db, u, "savings_history"))[0].income_id).toBeNull();
    await saveFrom(entry.id as string, "100"); // a second saving keeps the income alive
    await call(db, u, "delete_savings_entry", { p_kind: "contribution", p_id: allocation });
    expect(await summary()).toMatchObject({ total_income: "1000.00", income_linked: "100.00" });
  });

  test("a monthly rate belongs to the month the income arrived", async () => {
    const id = await income("1000", "2026-01-31");
    await saveFrom(id, "250", "2026-02-02");
    const rows = await rpc(db, u, "savings_by_month", { p_months: 2, p_today: "2026-02-10" });
    expect(rows.map((r) => [r.contributions, r.savings_rate])).toEqual([["0.00", "25.0"], ["250.00", null]]);
  });

  test("repeating a request changes nothing, and a different one with its id is refused", async () => {
    const args = { p_request_id: uuid(), p_amount: "100", p_source: "other", p_on: today };
    expect(await call(db, u, "record_income", args)).toBe(await call(db, u, "record_income", args));
    await expect(call(db, u, "record_income", { ...args, p_amount: "200" })).rejects.toThrow(/already submitted/);
    await expect(call(db, u, "record_income", { ...args, p_request_id: uuid(), p_on: plus(today, 1) })).rejects.toThrow(/in the future/);
    expect(await summary()).toMatchObject({ total_income: "100.00" });
  });
});

describe("recurring entries", () => {
  const rule = (over: Json = {}) =>
    insert("recurring_rules", {
      kind: "expense", amount: "200", category_id: categories.Bills, description: "Internet", frequency: "weekly", starts_on: today, ...over,
    });
  const salary = { kind: "income", category_id: null, income_source: "salary", amount: "45000", description: "" };
  const catchUp = () => call<number>(db, u, "catch_up");
  const posted = async (id: string) =>
    (await run("select spent_on::text as d from public.expenses where recurring_rule_id = $1 union all select received_on::text from public.income_records where recurring_rule_id = $1 order by 1", [id]))
      .rows.map((r) => (r as { d: string }).d);
  const next = async (id: string) => (await rpc(db, u, "recurring_list")).find((r) => r.id === id)!.next_on;

  test("start on their first date and are added once, however often the app is opened", async () => {
    const now = await rule();
    const later = await rule({ ...salary, starts_on: plus(today, 1) });
    expect([await next(now), await next(later)]).toEqual([today, plus(today, 1)]);
    await catchUp();
    await catchUp();
    expect(await posted(now)).toEqual([today]);
    expect(await posted(later)).toEqual([]);
    expect(await next(now)).toBe(plus(today, 7));
    expect((await entries({ p_month: today }))[0]).toMatchObject({ kind: "expense", category_name: "Bills", note: "Internet", amount: "200.00", recurring: true });
  });

  test("fill in every date since the app was last opened, up to the end date", async () => {
    const id = await rule({ starts_on: plus(today, -30), posted_until: plus(today, -23), ends_on: plus(today, -5) });
    await catchUp();
    expect(await posted(id)).toEqual([plus(today, -16), plus(today, -9)]);
    expect(await next(id)).toBeNull();
  });

  test("a new rule doesn't fill in the past", async () => {
    const id = await rule({ starts_on: plus(today, -28) });
    await catchUp();
    expect(await posted(id)).toEqual([today]);
  });

  test("an entry that was deleted or moved isn't added again", async () => {
    const id = await rule({ starts_on: plus(today, -7), posted_until: plus(today, -8) });
    await catchUp();
    await run("delete from public.expenses where recurring_rule_id = $1 and spent_on = $2::text::date", [id, today]);
    await run("update public.expenses set spent_on = spent_on + 1 where recurring_rule_id = $1", [id]);
    await catchUp();
    expect(await posted(id)).toEqual([]);
    expect(await entries({ p_month: plus(today, -6) })).toEqual(
      expect.arrayContaining([expect.objectContaining({ entry_date: plus(today, -6), recurring: false })]),
    );
  });

  test("pausing stops them, and resuming skips the time in between", async () => {
    const id = await rule({ starts_on: plus(today, -21), posted_until: plus(today, -21), frequency: "daily" });
    await call(db, u, "set_recurring", { p_id: id, p_active: false });
    await catchUp();
    expect(await posted(id)).toEqual([]);
    await call(db, u, "set_recurring", { p_id: id, p_active: true });
    await catchUp();
    expect(await posted(id)).toEqual([today]);
    await call(db, u, "set_recurring", { p_id: id, p_active: true });
    expect(await next(id)).toBe(plus(today, 1));
  });

  test("changing the schedule never fills in the past", async () => {
    const id = await rule({ starts_on: plus(today, -60), posted_until: plus(today, -25), ends_on: plus(today, -20) });
    await run("update public.recurring_rules set ends_on = null, frequency = 'daily' where id = $1", [id]);
    await catchUp();
    expect(await posted(id)).toEqual([today]);
    // An entry deleted today doesn't come back either, and other edits leave the schedule alone.
    await run("delete from public.expenses where recurring_rule_id = $1", [id]);
    await run("update public.recurring_rules set frequency = 'weekly', starts_on = $2::text::date where id = $1", [id, today]);
    await run("update public.recurring_rules set amount = 250 where id = $1", [id]);
    await catchUp();
    expect(await posted(id)).toEqual([]);
    expect(await next(id)).toBe(plus(today, 7));
  });

  test("nothing is added while the section is turned off", async () => {
    const id = await rule();
    await run("update public.profiles set expenses_enabled = false");
    await catchUp();
    expect(await posted(id)).toEqual([]);
  });

  test("entries stay when their rule is deleted", async () => {
    const id = await rule(salary);
    await catchUp();
    await run("delete from public.recurring_rules where id = $1", [id]);
    expect(await entries({ p_month: today })).toMatchObject([{ kind: "income", income_source: "salary", amount: "45000.00", recurring: false }]);
  });

  test("only the user's own rules are used", async () => {
    const id = await rule();
    const other = await newUser();
    await call(db, other, "catch_up");
    expect(await posted(id)).toEqual([]);
    expect(await rpc(db, other, "recurring_list")).toEqual([]);
    await call(db, other, "set_recurring", { p_id: id, p_active: false });
    expect((await rpc(db, u, "recurring_list"))[0].active).toBe(true);
  });
});

describe("budgets", () => {
  const save = (items: Json[]) => call(db, u, "save_budgets", { p_items: JSON.stringify(items) });
  const all = (amount: string) => ({ category_id: null, amount });
  const month = async (date: string) => (await rpc(db, u, "money_month", { p_month: date }))[0];

  test("apply every month until they are changed, and zero ends them", async () => {
    await db.query("insert into public.budgets (user_id, category_id, month, amount) values ($1, null, '2026-01-01', 5000), ($1, null, '2026-03-01', 0), ($1, null, '2026-05-01', 7000)", [u]);
    const seen = [];
    for (const m of ["2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"]) seen.push((await month(`${m}-15`)).budget);
    expect(seen).toEqual([null, "5000.00", "5000.00", null, null, "7000.00", "7000.00"]);
  });

  test("compare with what was spent, in total and by category", async () => {
    await save([all("1000"), { category_id: categories.Food, amount: "300" }, { category_id: categories.Travel, amount: "0" }]);
    await spend("Food", "350.50", today);
    await spend("Shopping", "100", today);
    await income("5000", today);
    expect(await month(today)).toEqual({
      income: "5000.00", expenses: "450.50", difference: "4549.50", budget: "1000.00", budget_left: "549.50", budget_used: "45.1",
    });
    expect((await rpc(db, u, "month_categories", { p_month: today })).map((c) => [c.name, c.spent, c.budget, c.budget_left])).toEqual([
      ["Food", "350.50", "300.00", "-50.50"], ["Shopping", "100.00", null, null],
    ]);
  });

  test("can be changed again in the same month, and saving the same amounts writes nothing", async () => {
    await save([all("1000")]);
    await save([all("1200")]);
    await save([all("1200"), { category_id: categories.Food, amount: "0" }]);
    expect((await run("select amount::text from public.budgets")).rows).toEqual([{ amount: "1200.00" }]);
    await save([all("0")]);
    expect((await month(today)).budget).toBeNull();
  });
});

describe("monthly overview and analytics", () => {
  test("months are separate and empty ones are included", async () => {
    await income("1000", "2026-01-31");
    await spend("Food", "300", "2026-01-01");
    await spend("Food", "100", "2026-03-31");
    await spend("Travel", "150", "2026-03-01");
    await spend("Travel", "999", "2025-12-31");
    expect(await rpc(db, u, "money_by_month", { p_months: 3, p_today: "2026-03-15" })).toEqual([
      { month: "2026-01-01", income: "1000.00", expenses: "300.00" },
      { month: "2026-02-01", income: "0.00", expenses: "0.00" },
      { month: "2026-03-01", income: "0.00", expenses: "250.00" },
    ]);
    expect((await rpc(db, u, "spending_by_category", { p_months: 3, p_today: "2026-03-15" })).map((c) => [c.name, c.spent, c.share])).toEqual([
      ["Food", "400.00", "72.7"], ["Travel", "150.00", "27.3"],
    ]);
    expect((await entries({ p_month: "2026-01-20" })).map((e) => [e.kind, e.entry_date])).toEqual([["income", "2026-01-31"], ["expense", "2026-01-01"]]);
  });

  test("a category in use can be archived but not deleted", async () => {
    await spend("Food", "10", today);
    await expect(run("delete from public.expense_categories where id = $1", [categories.Food])).rejects.toThrow(/foreign key/);
    await run("update public.expense_categories set archived_at = now() where id = $1", [categories.Food]);
    const rows = await rpc(db, u, "categories_overview");
    expect(rows[rows.length - 1]).toMatchObject({ name: "Food", archived: true, in_use: true });
    await run("delete from public.expense_categories where id = $1", [categories.Travel]);
    await expect(insert("expense_categories", { name: " food " })).rejects.toThrow(/unique/);
  });

  test("savings and lending work without any of this", async () => {
    await call(db, u, "add_savings", { p_request_id: uuid(), p_amount: "50", p_on: today });
    expect(await month(today)).toEqual({ income: "0.00", expenses: "0.00", difference: "0.00", budget: null, budget_left: null, budget_used: null });
  });
  const month = async (date: string) => (await rpc(db, u, "money_month", { p_month: date }))[0];
});

test("another user sees and changes nothing", async () => {
  const investment = await insert("investments", { name: "Gold", category: "gold", invested_amount: "1", current_value: "2", purchased_on: today });
  const expense = await spend("Food", "10", today);
  const mine = await income("100", today);
  const food = categories.Food;
  await call(db, u, "save_budgets", { p_items: JSON.stringify([{ category_id: null, amount: "5" }]) });
  u = await newUser();
  expect(await rpc(db, u, "investments_overview", { p_id: investment })).toEqual([]);
  expect(await rpc(db, u, "investment_changes", { p_id: investment })).toEqual([]);
  expect(await entries({ p_id: expense })).toEqual([]);
  expect(await entries({ p_id: mine })).toEqual([]);
  expect((await rpc(db, u, "money_month", { p_month: today }))[0]).toMatchObject({ income: "0.00", expenses: "0.00", budget: null });
  expect(await rpc(db, u, "month_categories", { p_month: today })).toEqual([]);
  expect(await rpc(db, u, "spending_by_category")).toEqual([]);
  await expect(saveFrom(mine, "1")).rejects.toThrow(/doesn't exist/);
  await expect(call(db, u, "update_income", { p_id: mine, p_amount: "1", p_source: "other", p_on: today })).rejects.toThrow(/doesn't exist/);
  await expect(call(db, u, "delete_income", { p_id: mine })).rejects.toThrow(/doesn't exist/);
  // Someone else's category can't be used for an expense, a rule or a budget.
  await expect(insert("expenses", { category_id: food, amount: "1", spent_on: today })).rejects.toThrow(/foreign key/);
  await expect(insert("recurring_rules", { kind: "expense", category_id: food, amount: "1", frequency: "daily", starts_on: today })).rejects.toThrow(/foreign key/);
  await expect(call(db, u, "save_budgets", { p_items: JSON.stringify([{ category_id: food, amount: "5" }]) })).rejects.toThrow(/foreign key/);
});
