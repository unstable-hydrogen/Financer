import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { as, createTestDb, createUser } from "../helpers/db";
import { insertRow } from "../helpers/fixtures";
import { call } from "../helpers/rpc";

let db: PGlite;
let u: string;
let today: string;
let n = 0;
const KEYS = { p_p256dh: "B".repeat(87), p_auth: "a".repeat(22) };
const address = () => `https://fcm.googleapis.com/fcm/send/${randomUUID()}`;

/** A timezone in which it is now about the given hour. */
function zoneAt(hour: number) {
  let ahead = (hour - new Date().getUTCHours() + 24) % 24;
  if (ahead > 14) ahead -= 24;
  // These names count hours behind Greenwich, so the sign is the other way round.
  return ahead === 0 ? "Etc/GMT" : `Etc/GMT${ahead > 0 ? "-" : "+"}${Math.abs(ahead)}`;
}
const liveIn = (timezone: string, user = u) => db.query("update public.profiles set timezone = $1 where id = $2", [timezone, user]);
const turnOn = async (endpoint = address(), user = u) => {
  await call(db, user, "save_push_device", { p_endpoint: endpoint, ...KEYS });
  return endpoint;
};
const devices = async (user = u) =>
  (await as(db, user, (tx) => tx.query<{ endpoint: string }>("select endpoint from public.push_devices"))).rows.map((r) => r.endpoint);
type Message = { endpoint: string; title: string; body: string; link: string; tag: string };
const takeBatch = (after: string | null, users: number) =>
  db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    const { rows } = await tx.query<{ j: { messages: Message[]; next: string | null } }>("select public.take_push_messages($1, $2) as j", [after, users]);
    return rows[0].j;
  });
const take = async () => (await takeBatch(null, 200)).messages;
const remind = async (over: Record<string, unknown> = {}, user = u) => {
  const id = randomUUID();
  await as(db, user, (tx) => insertRow(tx, "reminders", { id, user_id: user, title: "Pay insurance", due_on: today, ...over }));
  return id;
};

beforeAll(async () => { db = await createTestDb(); });
beforeEach(async () => {
  u = await createUser(db, `push${n++}@example.test`);
  await liveIn(zoneAt(12));
  today = await call(db, u, "my_today");
});

describe("devices", () => {
  test("only the browsers' own push services are accepted", async () => {
    for (const good of [
      "https://fcm.googleapis.com/fcm/send/x", "https://updates.push.services.mozilla.com/wpush/v2/x",
      "https://wns2-par02p.notify.windows.com/w/?token=x", "https://web.push.apple.com/x",
    ]) await turnOn(good);
    expect(await devices()).toHaveLength(4);
    for (const bad of [
      "http://fcm.googleapis.com/x", "https://evil.test/x", "https://evil.test/https://fcm.googleapis.com/", "https://fcm.googleapis.com@evil.test/",
      "https://fcm.googleapis.com.evil.test/x", "https://127.0.0.1/x", "https://evilfcm.googleapis.com.test/", "https://fcm.googleapis.com:8080/x",
    ]) await expect(turnOn(bad), bad).rejects.toThrow(/check constraint/);
  });

  test("a browser belongs to whoever turned push on last", async () => {
    const other = await createUser(db, `push-other${n}@example.test`);
    const shared = await turnOn();
    await turnOn(shared, other);
    expect(await devices()).toEqual([]);
    expect(await devices(other)).toEqual([shared]);
    // The first user can't remove it from the second.
    expect(await call(db, u, "remove_push_devices", { p_endpoint: shared })).toBe(0);
    expect(await call(db, u, "remove_push_devices")).toBe(0);
    expect(await devices(other)).toEqual([shared]);
    expect(await call(db, other, "remove_push_devices", { p_endpoint: shared })).toBe(1);
  });

  test("the ten most recent are kept", async () => {
    const all: string[] = [];
    for (let i = 0; i < 12; i++) all.push(await turnOn());
    expect((await devices()).sort()).toEqual(all.slice(2).sort());
  });

  test("they can't be written directly, and only the server can collect messages", async () => {
    const row = { user_id: u, endpoint: address(), p256dh: KEYS.p_p256dh, auth: KEYS.p_auth };
    await expect(as(db, u, (tx) => insertRow(tx, "push_devices", row))).rejects.toThrow(/permission denied/);
    await expect(as(db, u, (tx) => tx.query("select * from public.take_push_messages()"))).rejects.toThrow(/permission denied/);
    await expect(as(db, null, (tx) => tx.query("select * from public.take_push_messages()"))).rejects.toThrow(/permission denied/);
  });
});

describe("messages", () => {
  test("a due reminder goes to each device, once", async () => {
    const [phone, laptop] = [await turnOn(), await turnOn()];
    const id = await remind();
    await remind({ title: "Later", due_on: "2099-01-01" });
    await remind({ title: "Silent", notify: false });
    const messages = await take();
    expect(messages.map((m) => m.endpoint).sort()).toEqual([phone, laptop].sort());
    expect(messages[0]).toMatchObject({ title: "Pay insurance", link: "/reminders", tag: id });
    expect(messages[0].body).toMatch(/^Due /);
    expect(await take()).toEqual([]);
  });

  test("an overdue payment is announced without saying whose it is", async () => {
    await turnOn();
    const borrower = randomUUID();
    await as(db, u, (tx) => insertRow(tx, "borrowers", { id: borrower, user_id: u, name: "Rahul" }));
    await call(db, u, "create_loan", {
      p_request_id: randomUUID(), p_borrower_id: borrower, p_principal: "5000", p_on: "2026-01-01", p_model: "none", p_due: "2026-02-01",
    });
    const [message] = await take();
    expect(message).toMatchObject({ title: "A payment is overdue", link: "/notifications", tag: "overdue" });
    expect(JSON.stringify(message)).not.toMatch(/Rahul|5,?000/);
  });

  test("nothing from before push was turned on, and nothing already read", async () => {
    await remind({ title: "Old" });
    await call(db, u, "refresh_notifications");
    await turnOn();
    expect(await take()).toEqual([]);
    await remind({ title: "Seen" });
    await call(db, u, "refresh_notifications");
    await as(db, u, (tx) => tx.query("update public.notifications set read_at = now()"));
    expect(await take()).toEqual([]);
  });

  test("reminders without a time wait until 9 am; a chosen time is kept", async () => {
    await liveIn(zoneAt(3));
    await turnOn();
    const night: string = await call(db, u, "my_today");
    const dayBefore = new Date(Date.parse(night) - 86_400_000).toISOString().slice(0, 10);
    await remind({ title: "All day", due_on: dayBefore }); // so it is due in both timezones
    await remind({ title: "At one", due_on: night, due_time: "01:00" });
    expect((await take()).map((m) => m.title)).toEqual(["At one"]);
    // A chosen time is another moment in another timezone, so only the other one is looked at.
    await db.query("delete from public.reminders where user_id = $1 and title = 'At one'", [u]);
    await liveIn(zoneAt(12));
    expect((await take()).map((m) => m.title)).toEqual(["All day"]);
  });

  test("turning notifications off in settings stops push as well", async () => {
    await turnOn();
    await as(db, u, (tx) => tx.query("update public.profiles set notify_reminders = false"));
    await remind();
    expect(await take()).toEqual([]);
  });

  test("works through everyone in batches", async () => {
    const people = [u];
    for (let i = 0; i < 4; i++) people.push(await createUser(db, `push-batch${n}-${i}@example.test`));
    const mine: string[] = [];
    for (const person of people) {
      await liveIn(zoneAt(12), person);
      mine.push(await turnOn(address(), person));
      await remind({}, person);
    }
    const seen: string[] = [];
    let after: string | null = null;
    let calls = 0;
    do {
      const batch = await takeBatch(after, 2);
      expect(new Set(batch.messages.map((m) => m.endpoint)).size).toBeLessThanOrEqual(2);
      seen.push(...batch.messages.map((m) => m.endpoint));
      after = batch.next;
      calls++;
    } while (after);
    expect(calls).toBeGreaterThan(2);
    expect(seen.filter((e) => mine.includes(e)).sort()).toEqual([...mine].sort());
  });

  test("each user gets only their own", async () => {
    const other = await createUser(db, `push-two${n}@example.test`);
    await liveIn(zoneAt(12), other);
    const mine = await turnOn();
    const theirs = await turnOn(address(), other);
    await remind({ title: "Mine" });
    await remind({ title: "Theirs" }, other);
    const messages = await take();
    expect(messages.filter((m) => [mine, theirs].includes(m.endpoint)).map((m) => [m.endpoint, m.title]).sort())
      .toEqual([[mine, "Mine"], [theirs, "Theirs"]].sort());
  });
});
