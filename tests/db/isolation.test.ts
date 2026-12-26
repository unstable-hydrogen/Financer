import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, test } from "vitest";
import { as, createTestDb, createUser } from "../helpers/db";
import { buildFixture, insertRow, seed, type Fixture } from "../helpers/fixtures";

// User A attacks user B's data in every table.
const template = buildFixture(randomUUID());
const TABLES = Object.keys(template);
const WRITABLE = [
  "borrowers", "collections", "investments", "expenses",
  "expense_categories", "budgets", "recurring_rules", "reminders", "lend_requests", "accepted_checks",
];
const DENIED = /permission denied|row-level security/;
/** Functions that cover every user. Only the server's secret key may run them. */
const SERVER_ONLY = ["take_push_messages"];

let db: PGlite;
let a: string;
let b: string;
let fa: Fixture;
let fb: Fixture;

beforeAll(async () => {
  db = await createTestDb();
  a = await createUser(db, "a@example.test", "A");
  b = await createUser(db, "b@example.test", "B");
  fa = buildFixture(a);
  fb = buildFixture(b);
  await seed(db, fa);
  await seed(db, fb);
});

const snapshot = async (table: string, id: unknown) =>
  (await db.query(`select * from public.${table} where id = $1`, [id])).rows[0];

describe("every table is covered", () => {
  test("fixtures include every public table, so a new table cannot be forgotten", async () => {
    const { rows } = await db.query<{ relname: string }>(
      "select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','p') order by 1",
    );
    expect(rows.map((r) => r.relname)).toEqual([...TABLES, "profiles"].sort());
  });

  test("RLS is enabled everywhere and there are no views that could bypass it", async () => {
    const { rows } = await db.query(
      `select relname from pg_class where relnamespace = 'public'::regnamespace
       and ((relkind in ('r','p') and not relrowsecurity)
         or (relkind = 'v' and not coalesce(reloptions::text ilike '%security_invoker=true%', false))
         or relkind = 'm')`,
    );
    expect(rows).toEqual([]);
  });

  test("anon has no privileges on any table", async () => {
    const { rows } = await db.query(
      `select c.relname, p.priv from pg_class c,
         unnest(array['select','insert','update','delete','truncate']) as p(priv)
       where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p','v')
         and has_table_privilege('anon', c.oid, p.priv)`,
    );
    expect(rows).toEqual([]);
  });

  test("anon cannot execute any public function; signed-in users cannot reach internals", async () => {
    const { rows } = await db.query(
      `select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
         and has_function_privilege('anon', p.oid, 'execute')
       union all
       select p.proname from pg_proc p where p.pronamespace = 'private'::regnamespace
         and has_function_privilege('authenticated', p.oid, 'execute')`,
    );
    expect(rows).toEqual([]);
  });

  test("every function that bypasses RLS identifies the caller and fixes its search path", async () => {
    const { rows } = await db.query<{ proname: string }>(
      `select proname from pg_proc where pronamespace = 'public'::regnamespace and prosecdef
         and (prosrc !~ 'private\\.require_user\\(\\)|auth\\.uid\\(\\)' and proname <> all ($1)
           or not coalesce(proconfig::text like '%search_path=%', false))`,
      [SERVER_ONLY],
    );
    expect(rows).toEqual([]);
  });

  test("functions that cover every user can't be run by a signed-in user", async () => {
    const { rows } = await db.query<{ proname: string }>(
      `select proname from pg_proc where pronamespace = 'public'::regnamespace and proname = any ($1)
         and not has_function_privilege('authenticated', oid, 'execute')
         and not has_function_privilege('anon', oid, 'execute')`,
      [SERVER_ONLY],
    );
    expect(rows.map((r) => r.proname)).toEqual(SERVER_ONLY);
  });

  test("a function added by a later migration is not callable by default", async () => {
    await db.exec("set role migrator; create function public.probe() returns int language sql as 'select 1'; reset role");
    try {
      await expect(as(db, a, (tx) => tx.query("select public.probe()"))).rejects.toThrow(DENIED);
      await expect(as(db, null, (tx) => tx.query("select public.probe()"))).rejects.toThrow(DENIED);
    } finally {
      await db.exec("drop function public.probe()");
    }
  });
});

describe.each(TABLES)("%s", (table) => {
  test("A sees only A's rows; anon sees nothing", async () => {
    const owners = await as(db, a, (tx) =>
      tx.query<{ user_id: string }>(`select distinct user_id from public.${table}`),
    );
    expect(owners.rows).toEqual([{ user_id: a }]);
    const direct = await as(db, a, (tx) =>
      tx.query(`select * from public.${table} where id = $1`, [fb[table].id]),
    );
    expect(direct.rows).toEqual([]);
    await expect(as(db, null, (tx) => tx.query(`select * from public.${table}`))).rejects.toThrow(DENIED);
  });

  test("A cannot update, take over or delete B's row", async () => {
    const before = await snapshot(table, fb[table].id);
    for (const sql of [
      `update public.${table} set user_id = '${a}' where id = $1`,
      `delete from public.${table} where id = $1`,
    ]) {
      const affected = await as(db, a, (tx) => tx.query(sql, [fb[table].id])).then(
        (r) => r.affectedRows ?? 0,
        (e: Error) => {
          expect(e.message).toMatch(DENIED);
          return 0;
        },
      );
      expect(affected).toBe(0);
    }
    expect(await snapshot(table, fb[table].id)).toEqual(before);
  });

  test("A cannot insert a row owned by B", async () => {
    const row = buildFixture(b)[table];
    await expect(as(db, a, (tx) => insertRow(tx, table, row))).rejects.toThrow(DENIED);
  });

  if (!WRITABLE.includes(table)) {
    test("cannot be written directly, even by its owner", async () => {
      const row = buildFixture(a)[table];
      await expect(as(db, a, (tx) => insertRow(tx, table, row))).rejects.toThrow(DENIED);
    });
  } else {
    test("A cannot give a row away to B", async () => {
      await expect(
        as(db, a, (tx) => tx.query(`update public.${table} set user_id = $1 where id = $2`, [b, fa[table].id])),
      ).rejects.toThrow(DENIED);
    });
  }
});

// Every link from one user-owned table to another, attempted across users with RLS
// bypassed: the constraint itself must refuse it.
const LINKS = TABLES.flatMap((table) =>
  Object.keys(template[table])
    .filter((c) => c.endsWith("_id") && !["user_id", "record_id"].includes(c))
    .map((column) => [table, column] as const),
);

test.each(LINKS)("%s.%s cannot point to another user's record", async (table, column) => {
  await expect(
    db.transaction(async (tx) => {
      // Ledger rows refuse updates outright, so switch that guard off to reach the constraint.
      await tx.exec(`alter table public.${table} disable trigger user`);
      // Clear other constraints out of the way, so only the foreign key can object.
      if (["loan_charge_events", "repayment_allocations", "expenses"].includes(table)) {
        await tx.query(`delete from public.${table} where id = $1`, [fb[table].id]);
      }
      if (table === "repayments") {
        await tx.exec("alter table public.repayment_allocations disable trigger user; delete from public.repayment_allocations");
      }
      const path = table === "loan_documents" ? `, storage_path = '${a}/${fb.loans.id}/z.pdf'` : "";
      await tx.query(`update public.${table} set ${column} = $1${path} where id = $2`, [fb[table][column], fa[table].id]);
      await tx.exec("set constraints all immediate");
    }),
  ).rejects.toThrow(new RegExp(`foreign key constraint "${table}_\\w*${column}_`));
});

describe("profiles", () => {
  test("A reads and updates only their own profile", async () => {
    const seen = await as(db, a, (tx) => tx.query<{ id: string }>("select id from public.profiles"));
    expect(seen.rows).toEqual([{ id: a }]);
    const hit = await as(db, a, (tx) =>
      tx.query("update public.profiles set display_name = 'x' where id = $1", [b]),
    );
    expect(hit.affectedRows).toBe(0);
    await expect(
      as(db, a, (tx) => tx.query("update public.profiles set id = $1", [randomUUID()])),
    ).rejects.toThrow(DENIED);
  });
});

describe("loan documents in storage", () => {
  const put = (user: string, name: string) =>
    as(db, user, (tx) =>
      tx.query("insert into storage.objects (bucket_id, name) values ('loan-documents', $1)", [name]),
    );

  test("files can be stored only under the user's own folder and own loan", async () => {
    await put(b, `${b}/${fb.loans.id}/x.pdf`);
    await expect(put(a, `${b}/${fb.loans.id}/x.pdf`)).rejects.toThrow(DENIED);
    await expect(put(a, `${a}/${fb.loans.id}/x.pdf`)).rejects.toThrow(DENIED);
    await expect(put(a, "x.pdf")).rejects.toThrow(DENIED);
    await put(a, `${a}/${fa.loans.id}/x.pdf`);
  });

  test("A cannot list, rename or delete B's files", async () => {
    const { rows } = await as(db, a, (tx) => tx.query<{ name: string }>("select name from storage.objects"));
    expect(rows).toEqual([{ name: `${a}/${fa.loans.id}/x.pdf` }]);
    for (const sql of ["delete from storage.objects where name like $1", "update storage.objects set name = 'y' where name like $1"]) {
      expect((await as(db, a, (tx) => tx.query(sql, [`${b}/%`]))).affectedRows).toBe(0);
    }
  });

  test("the bucket is private", async () => {
    const { rows } = await db.query("select public from storage.buckets where id = 'loan-documents'");
    expect(rows).toEqual([{ public: false }]);
  });
});
