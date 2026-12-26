import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite, type Transaction } from "@electric-sql/pglite";

const MIGRATIONS = path.resolve(import.meta.dirname, "../../supabase/migrations");

/**
 * The parts of a Supabase project our migrations rely on. The broad default grants
 * are deliberate: they mimic Supabase, so tests prove that we revoke them.
 *
 * "migrator" stands for Supabase's "postgres" role, which runs migrations and owns what they
 * create. It is not a superuser there, so a migration that needs more fails here first.
 */
const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create role migrator nologin createrole createdb bypassrls;
  grant anon, authenticated, service_role to migrator;
  do $$ begin execute format('alter database %I owner to migrator', current_database()); end $$;
  alter schema public owner to pg_database_owner;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges for role migrator in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges for role migrator in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges for role migrator in schema public grant all on functions to anon, authenticated, service_role;

  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text unique,
    raw_user_meta_data jsonb default '{}'
  );
  alter table auth.users enable row level security;
  grant usage on schema auth to migrator;
  grant select, references, trigger on auth.users to migrator;
  -- Supabase's login service owns the users and has no rights in our tables.
  create role auth_service nologin;
  grant usage on schema auth to auth_service;
  alter table auth.users owner to auth_service;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
  $$;

  create schema storage;
  grant usage on schema storage to anon, authenticated, service_role;
  create table storage.buckets (
    id text primary key, name text not null, public boolean default false,
    file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id), name text,
    unique (bucket_id, name)
  );
  grant usage on schema storage to migrator;
  grant select, insert, update on storage.buckets to migrator;
  -- Supabase lets "postgres" add policies to this table without owning it.
  create role storage_owner nologin;
  grant storage_owner to migrator;
  alter table storage.objects owner to storage_owner;
  alter table storage.objects enable row level security;
  grant all on storage.objects to anon, authenticated, service_role;
  create function storage.foldername(name text) returns text[] language sql immutable as $$
    select (string_to_array(name, '/'))[1:cardinality(string_to_array(name, '/')) - 1]
  $$;
`;

/** A database with every migration applied, or with the given SQL instead. */
export async function createTestDb(setup?: string) {
  const db = await PGlite.create();
  await db.exec(SUPABASE_STUB);
  await db.exec("set role migrator");
  if (setup) await db.exec(setup);
  else for (const file of readdirSync(MIGRATIONS).sort()) {
    if (!file.endsWith(".sql")) continue;
    try {
      await db.exec(readFileSync(path.join(MIGRATIONS, file), "utf8"));
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${(error as Error).message}`, { cause: error });
    }
  }
  await db.exec("reset role");
  return db;
}

/** Runs as Supabase's login service, which adds and deletes users. */
export function asAuthService<T>(db: PGlite, run: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec("set local role auth_service");
    return run(tx);
  });
}

export async function createUser(db: PGlite, email: string, displayName = "") {
  const { rows } = await asAuthService(db, (tx) => tx.query<{ id: string }>(
    "insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id",
    [email, { display_name: displayName }],
  ));
  return rows[0].id;
}

export const deleteUser = (db: PGlite, id: string) =>
  asAuthService(db, (tx) => tx.query("delete from auth.users where id = $1", [id]));

/** Runs as a signed-in user (or anon when userId is null), exactly as the API would. */
export async function as<T>(
  db: PGlite,
  userId: string | null,
  run: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    const claims = userId ? JSON.stringify({ sub: userId, role: "authenticated" }) : "";
    await tx.query("select set_config('request.jwt.claims', $1, true)", [claims]);
    await tx.exec(`set local role ${userId ? "authenticated" : "anon"}`);
    return run(tx);
  });
}
