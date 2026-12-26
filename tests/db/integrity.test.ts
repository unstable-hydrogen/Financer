import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, test } from "vitest";
import { bundle } from "../../supabase/bundle.mjs";
import { as, createTestDb, createUser, deleteUser } from "../helpers/db";
import { buildFixture, insertRow, seed, type Fixture, type Row } from "../helpers/fixtures";

let db: PGlite;
let user: string;
let f: Fixture;

beforeAll(async () => {
  db = await createTestDb();
  user = await createUser(db, "u@example.test", "  Asha  ");
  f = buildFixture(user);
  await seed(db, f);
});

const count = async (table: string, owner = user) =>
  (
    await db.query<{ n: number }>(
      `select count(*)::int as n from public.${table} where ${table === "profiles" ? "id" : "user_id"} = $1`,
      [owner],
    )
  ).rows[0].n;

describe("new accounts", () => {
  test("get a profile with defaults and the standard expense categories", async () => {
    const id = await createUser(db, "new@example.test", "  Asha  ");
    const { rows } = await db.query("select * from public.profiles where id = $1", [id]);
    expect(rows[0]).toMatchObject({
      display_name: "Asha", currency: "INR", timezone: "Asia/Kolkata", expenses_enabled: false,
    });
    expect(await count("expense_categories", id)).toBe(7);
  });

  test("an oversized name from sign-up cannot block registration", async () => {
    const id = await createUser(db, "long@example.test", "x".repeat(500));
    expect(await count("profiles", id)).toBe(1);
  });

  test("an unknown timezone is rejected", async () => {
    await expect(
      as(db, user, (tx) => tx.query("update public.profiles set timezone = 'Mars/Base'")),
    ).rejects.toThrow(/Unknown timezone/);
  });
});

describe("money columns", () => {
  test("no floating-point columns exist", async () => {
    const { rows } = await db.query(
      `select table_name, column_name from information_schema.columns
       where table_schema = 'public' and data_type in ('real', 'double precision', 'money')`,
    );
    expect(rows).toEqual([]);
  });

  test.each(["0", "-1", "NaN", "Infinity", "1000000000000"])("rejects %s", async (amount) => {
    await expect(
      insertRow(db, "investments", { ...buildFixture(user).investments, invested_amount: amount }),
    ).rejects.toThrow();
  });

  test("stores paise exactly", async () => {
    const row: Row = { ...buildFixture(user).investments, invested_amount: "999999999999.99" };
    await insertRow(db, "investments", row);
    const { rows } = await db.query("select invested_amount::text as v from public.investments where id = $1", [row.id]);
    expect(rows).toEqual([{ v: "999999999999.99" }]);
  });
});

test("every link between tables has an index, so deleting an account stays fast", async () => {
  const { rows } = await db.query(
    `select c.conrelid::regclass::text as table_name, a.attname from pg_constraint c
     join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f' and c.connamespace = 'public'::regnamespace
       and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1])`,
  );
  expect(rows).toEqual([]);
});

test("the one-file setup creates exactly the same database", async () => {
  const contents = async (from: PGlite) => (await from.query(`
    select 'table ' || relname || ' ' || relrowsecurity || ' ' || relacl::text as item from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
    union all select 'column ' || table_name || '.' || column_name || ' ' || data_type || coalesce(column_default, '') from information_schema.columns where table_schema = 'public'
    union all select 'function ' || oid::regprocedure || md5(prosrc) || coalesce(proacl::text, '') from pg_proc where pronamespace in ('public'::regnamespace, 'private'::regnamespace)
    union all select 'policy ' || tablename || '.' || policyname || coalesce(qual, '') || coalesce(with_check, '') from pg_policies
    union all select 'index ' || indexdef from pg_indexes where schemaname = 'public'
    union all select 'trigger ' || pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
    union all select 'constraint ' || conrelid::regclass || ' ' || pg_get_constraintdef(oid) from pg_constraint where connamespace = 'public'::regnamespace
    order by 1`)).rows;
  const expected = await contents(await createTestDb());
  expect(expected.length).toBeGreaterThan(300);
  expect(await contents(await createTestDb(bundle()))).toEqual(expected);
});

describe("ledger", () => {
  test.each(["loan_corrections", "loan_charge_events", "repayments", "repayment_allocations"])(
    "%s rows cannot be changed or deleted, even by the database owner",
    async (table) => {
      await expect(
        db.query(`update public.${table} set created_at = now() + interval '1 day' where id = $1`, [f[table].id]),
      ).rejects.toThrow(/cannot be changed/);
      await expect(db.query(`delete from public.${table} where id = $1`, [f[table].id])).rejects.toThrow(
        /cannot be deleted/,
      );
    },
  );

  test("a period cannot be charged twice, but can be reposted after a correction", async () => {
    const again = { ...f.loan_charge_events, id: randomUUID() };
    await expect(insertRow(db, "loan_charge_events", again)).rejects.toThrow(/loan_charge_events_period_idx/);
    const voidSql = "update public.loan_charge_events set voided_by = $1 where id = $2";
    // Voiding must not smuggle in another change.
    await expect(
      db.query("update public.loan_charge_events set voided_by = $1, amount = 1 where id = $2", [
        f.loan_corrections.id, f.loan_charge_events.id,
      ]),
    ).rejects.toThrow(/cannot be changed/);
    await db.query(voidSql, [f.loan_corrections.id, f.loan_charge_events.id]);
    await expect(
      db.query("update public.loan_charge_events set voided_by = null where id = $1", [f.loan_charge_events.id]),
    ).rejects.toThrow(/cannot be changed/);
    await insertRow(db, "loan_charge_events", again);
  });

  test("an allocation that pays principal before charges is impossible", async () => {
    const repayment = { ...f.repayments, id: randomUUID() };
    await insertRow(db, "repayments", repayment);
    await expect(
      insertRow(db, "repayment_allocations", {
        ...f.repayment_allocations, id: randomUUID(), repayment_id: repayment.id,
        charges_paid: "500.00", principal_paid: "500.00", charges_after: "500.00",
      }),
    ).rejects.toThrow(/check constraint/);
  });

  test("the same submission cannot be recorded twice", async () => {
    const row = { ...f.repayments, id: randomUUID(), request_id: randomUUID() };
    await insertRow(db, "repayments", row);
    await expect(insertRow(db, "repayments", { ...row, id: randomUUID() })).rejects.toThrow(/request_id/);
  });

  test("a loan stores only the parameter its charge model uses", async () => {
    const loan = buildFixture(user).loans;
    await expect(
      insertRow(db, "loans", { ...loan, borrower_id: f.borrowers.id, rate_percent: "40" }),
    ).rejects.toThrow(/check constraint/);
  });
});

test("a direct contribution cannot be linked to income", async () => {
  await expect(
    insertRow(db, "savings_contributions", { ...f.savings_contributions, id: randomUUID(), source: "direct" }),
  ).rejects.toThrow(/check constraint/);
});

test("edits keep an audit trail the user can read but not alter", async () => {
  await as(db, user, (tx) =>
    tx.query("update public.investments set current_value = 150 where id = $1", [f.investments.id]),
  );
  const { rows } = await as(db, user, (tx) =>
    tx.query<{ o: string; n: string }>(
      `select old_data ->> 'current_value' as o, new_data ->> 'current_value' as n
       from public.audit_logs where record_id = $1 and action = 'update'`,
      [f.investments.id],
    ),
  );
  expect(rows).toEqual([{ o: "120.00", n: "150.00" }]);
});

test("deleting an account removes all of that user's data and nobody else's", async () => {
  const other = await createUser(db, "other@example.test");
  await seed(db, buildFixture(other));
  const tables = [...Object.keys(f), "profiles"];
  await deleteUser(db, user);
  for (const table of tables) {
    expect(await count(table), table).toBe(0);
    expect(await count(table, other), table).toBeGreaterThan(0);
  }
});
