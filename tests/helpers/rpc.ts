import type { PGlite } from "@electric-sql/pglite";
import { as } from "./db";

export type Json = Record<string, unknown>;

/** Calls a database function as a signed-in user and returns JSON, as the API does. */
export async function rpc<T = Json>(db: PGlite, user: string | null, fn: string, args: Json = {}): Promise<T[]> {
  const names = Object.keys(args);
  const list = names.map((n, i) => `${n} => $${i + 1}`).join(", ");
  return as(db, user, async (tx) => {
    const { rows } = await tx.query<{ j: T }>(`select to_jsonb(t) as j from public.${fn}(${list}) t`, Object.values(args));
    // Check deferred foreign keys here, where a failure is easy to see.
    await tx.exec("set constraints all immediate");
    return rows.map((r) => r.j);
  });
}

export async function call<T = string>(db: PGlite, user: string | null, fn: string, args: Json = {}): Promise<T> {
  return (await rpc<T>(db, user, fn, args))[0];
}
