import { randomUUID as uuid } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, expect, test } from "vitest";
import { createTestDb, createUser } from "./db";
import { insertRow } from "./fixtures";
import { call, rpc, type Json } from "./rpc";

/**
 * Compares the database with a separate, deliberately simple model that walks one day at
 * a time. The two share no code, so a mistake in either one shows up as a difference.
 */

const SEQUENCES = 250;
const HORIZON = 400;
const BASE_SEED = Number(process.env.TEST_SEED ?? 20261225);

type Payment = { day: number; amount: bigint; order: number; kind: "payment" | "waiver" };
const MODELS = ["daily_fixed", "daily_percent", "weekly_fixed", "weekly_percent", "monthly_fixed", "monthly_percent", "none"] as const;
type Terms = { model: (typeof MODELS)[number]; principal: bigint; charge: bigint; start: string };

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const dateOf = (start: string, day: number) => {
  const [y, m, d] = start.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + day));
};
const iso = (d: Date) => d.toISOString().slice(0, 10);
const money = (p: bigint) => `${p / 100n}.${(p % 100n).toString().padStart(2, "0")}`;

function isChargeDay(terms: Terms, day: number) {
  if (day === 0 || terms.model === "none") return false;
  if (terms.model.startsWith("daily")) return true;
  if (terms.model.startsWith("weekly")) return day % 7 === 0;
  const date = dateOf(terms.start, day);
  const anchor = Number(terms.start.slice(8));
  const lastOfMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  const sameMonth = iso(date).slice(0, 7) === terms.start.slice(0, 7);
  return !sameMonth && date.getUTCDate() === Math.min(anchor, lastOfMonth);
}

/** Returns null if any payment is larger than the debt on its day. */
function simulate(terms: Terms, payments: Payment[], until: number) {
  let principal = terms.principal;
  let charges = 0n;
  let accrued = 0n;
  const parts: [string, string, string][] = [];
  const sorted = [...payments].sort((a, b) => a.day - b.day || a.order - b.order);
  for (let day = 0; day <= until; day++) {
    if (isChargeDay(terms, day) && principal > 0n) {
      charges += terms.charge;
      accrued += terms.charge;
    }
    for (const p of sorted.filter((x) => x.day === day)) {
      if (principal === 0n || p.amount > principal + charges) return null;
      const c = p.amount < charges ? p.amount : charges;
      charges -= c;
      principal -= p.amount - c;
      parts.push([money(c), money(p.amount - c), money(principal + charges)]);
    }
  }
  return { principal, charges, accrued, parts };
}

/** Split over several files, which Vitest runs in parallel. */
export function randomLoanHistories(part: number) {
const SEED = BASE_SEED + part * 1_000_003;
let db: PGlite;
let u: string;
let borrower: string;
let today: string;
beforeAll(async () => {
  db = await createTestDb();
  u = await createUser(db, "random@example.test");
  today = await call(db, u, "my_today");
  borrower = uuid();
  await insertRow(db, "borrowers", { id: borrower, user_id: u, name: "R" });
});

test(`${SEQUENCES} random loan histories match an independent model`, { timeout: 120_000 }, async () => {
  const random = rng(SEED);
  const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  const outcomes = { accepted: 0, refused: 0, corrections: 0, closed: 0 };

  for (let i = 0; i < SEQUENCES; i++) {
    const start = iso(dateOf("2023-12-25", int(0, 420))); // spans a leap February
    const model = MODELS[int(0, MODELS.length - 1)];
    const principal = BigInt(int(10_000, 2_000_000));
    const rate = BigInt(int(1, 60));
    const weekly = BigInt(int(1, 150_000));
    const fixed = model.endsWith("fixed");
    const terms: Terms = {
      model, principal, start,
      charge: fixed ? weekly : (principal * rate + 50n) / 100n,
    };
    const context = `seed ${SEED}, sequence ${i}, ${JSON.stringify({ start, model, principal: money(principal), rate: String(rate), weekly: money(weekly) })}`;
    const loan = await call(db, u, "create_loan", {
      p_request_id: uuid(), p_borrower_id: borrower, p_principal: money(principal), p_on: start, p_model: model,
      p_charge: fixed ? money(weekly) : null, p_rate: model.endsWith("percent") ? String(rate) : null,
    });

    let payments: Payment[] = [];
    let order = 0;
    for (let step = 0; step < 4; step++) {
      const latest = Math.max(-1, ...payments.map((p) => p.day));
      const roll = random();
      const day = roll < 0.7 && latest >= 0 ? int(latest, Math.min(latest + 60, HORIZON)) : int(0, HORIZON / 2);
      const owed = simulate(terms, payments.filter((p) => p.day <= day), day);
      const max = owed ? owed.principal + owed.charges : 0n;
      const amount =
        random() < 0.15 && max > 0n ? max // exactly clears the debt
        : random() < 0.1 ? max + 1n // one paisa too much
        : (max * BigInt(int(1, 70))) / 100n + 1n;
      const kind = random() < 0.15 ? "waiver" : "payment";
      const args: Json = { p_amount: money(amount), p_on: iso(dateOf(start, day)), p_kind: kind };

      let next: Payment[];
      let run: () => Promise<unknown>;
      if (payments.length && random() < 0.3) {
        // Repayments are identified by their position in the ledger.
        const rows = (await rpc(db, u, "loan_ledger", { p_loan_id: loan, p_as_of: iso(dateOf(start, HORIZON)) }))
          .filter((r) => r.repayment_id);
        const sorted = [...payments].sort((a, b) => a.day - b.day || a.order - b.order);
        const k = int(0, sorted.length - 1);
        const action = random() < 0.5 ? "remove" : "replace";
        const rest = sorted.filter((_, j) => j !== k);
        // A replacement moved to another day goes after what is already there.
        const position = day === sorted[k].day ? sorted[k].order : order++;
        next = action === "remove" ? rest : [...rest, { day, amount, order: position, kind }];
        run = () => call(db, u, "correct_repayment", {
          p_request_id: uuid(), p_loan_id: loan, p_action: action, p_reason: "x", p_repayment_id: rows[k].repayment_id,
          ...(action === "replace" ? args : {}),
        });
        outcomes.corrections++;
      } else {
        next = [...payments, { day, amount, order: order++, kind }];
        run = day < latest
          ? () => call(db, u, "correct_repayment", { p_request_id: uuid(), p_loan_id: loan, p_action: "add", p_reason: "x", ...args })
          : () => call(db, u, "record_repayment", { p_request_id: uuid(), p_loan_id: loan, ...args });
      }

      const allowed = simulate(terms, next, HORIZON) !== null;
      const failure = await run().then(() => null, (e: Error) => e.message);
      expect(failure === null, `${context}, step ${step}: ${failure}`).toBe(allowed);
      if (allowed) {
        payments = next;
        outcomes.accepted++;
      } else {
        expect(failure, context).toMatch(/more than the|already fully repaid/);
        outcomes.refused++;
      }
    }

    const asOf = int(0, HORIZON);
    const visible = payments.filter((p) => p.day <= asOf);
    const expected = simulate(terms, visible, asOf)!;
    const p_as_of = iso(dateOf(start, asOf));
    const [actual] = await rpc(db, u, "loans_overview", { p_as_of, p_loan_id: loan });
    const lines = await rpc(db, u, "loan_ledger", { p_loan_id: loan, p_as_of });
    expect(
      {
        principal: actual.principal_left, charges: actual.charges_left, accrued: actual.charges_accrued,
        parts: lines.filter((r) => r.repayment_id).map((r) => [r.charges_part, r.principal_part, r.outstanding]),
        last: lines.at(-1)!.outstanding,
      },
      context,
    ).toEqual({
      principal: money(expected.principal), charges: money(expected.charges), accrued: money(expected.accrued),
      parts: expected.parts, last: money(expected.principal + expected.charges),
    });
    if (expected.principal === 0n) outcomes.closed++;

    // What Collections expects on a due date, in the past or still to come.
    if (i % 3 === 0) {
      const now = Math.round((Date.parse(today) - Date.parse(start)) / 86_400_000);
      const due = int(0, now + 90);
      await db.query("update public.loans set due_on = $1 where id = $2", [iso(dateOf(start, due)), loan]);
      const [row] = await rpc(db, u, "collections_list", { p_loan_id: loan });
      const then = simulate(terms, payments, Math.max(due, now))!;
      expect(row?.pending ?? "0.00", `${context}, due on day ${due} of ${now}`).toBe(money(then.principal + then.charges));
    }
  }

  // Guards against the generator drifting into testing nothing interesting.
  expect(outcomes.accepted).toBeGreaterThan(SEQUENCES);
  expect(outcomes.refused).toBeGreaterThan(SEQUENCES / 20);
  expect(outcomes.corrections).toBeGreaterThan(SEQUENCES / 5);
  expect(outcomes.closed).toBeGreaterThan(SEQUENCES / 20);
});
}
