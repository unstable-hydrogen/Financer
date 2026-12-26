import { createDecipheriv, createECDH, createHmac, createPublicKey, randomBytes, randomUUID, verify } from "node:crypto";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { apiFor, day, login, pushedTo } from "./helpers";

const SECRET = process.env.CRON_SECRET!;
const hmac = (key: Buffer, ...parts: (Buffer | string)[]) => {
  const h = createHmac("sha256", key);
  for (const p of parts) h.update(p);
  return h.digest();
};

/** A device as the browser would create it. It can read messages meant for it (RFC 8291). */
function makeDevice(kind = "") {
  const keys = createECDH("prime256v1");
  const publicKey = keys.generateKeys();
  const auth = randomBytes(16);
  const endpoint = `https://fcm.googleapis.com/fcm/send/${kind}${randomUUID()}`;
  const read = (body: Buffer) => {
    const [salt, senderKey] = [body.subarray(0, 16), body.subarray(21, 21 + body[20])];
    const shared = hmac(auth, keys.computeSecret(senderKey));
    const secret = hmac(salt, hmac(shared, "WebPush: info\0", publicKey, senderKey, "\x01"));
    const key = hmac(secret, "Content-Encoding: aes128gcm\0\x01").subarray(0, 16);
    const nonce = hmac(secret, "Content-Encoding: nonce\0\x01").subarray(0, 12);
    const sealed = body.subarray(21 + body[20]);
    const decipher = createDecipheriv("aes-128-gcm", key, nonce).setAuthTag(sealed.subarray(-16));
    const plain = Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()]);
    return plain.subarray(0, plain.lastIndexOf(2)).toString();
  };
  return { endpoint, p256dh: publicKey.toString("base64url"), auth: auth.toString("base64url"), read };
}

/** Browsers get their address from their maker's servers, so only that step is imitated. */
async function imitateBrowserPush(context: BrowserContext, device: ReturnType<typeof makeDevice>) {
  await context.grantPermissions(["notifications"]);
  await context.addInitScript(({ endpoint, p256dh, auth }) => {
    const subscription = {
      endpoint, toJSON: () => ({ endpoint, keys: { p256dh, auth } }),
      // The key it was made with, in the form browsers use.
      get options() {
        const key = (localStorage.getItem("push") ?? "").replaceAll("-", "+").replaceAll("_", "/");
        return { applicationServerKey: Uint8Array.from(atob(key), (c) => c.charCodeAt(0)).buffer };
      },
      unsubscribe: async () => { localStorage.removeItem("push"); return true; },
    } as unknown as PushSubscription;
    PushManager.prototype.getSubscription = async () => (localStorage.getItem("push") ? subscription : null);
    PushManager.prototype.subscribe = async (options) => {
      localStorage.setItem("push", String(options?.applicationServerKey));
      return subscription;
    };
  }, { endpoint: device.endpoint, p256dh: device.p256dh, auth: device.auth });
}
const run = (page: Page, secret = SECRET) => page.request.post("/api/push", { headers: { authorization: `Bearer ${secret}` } });

test("push: a due reminder reaches the device and is shown; logging out ends it", async ({ page, context }) => {
  const device = makeDevice();
  await imitateBrowserPush(context, device);
  const email = await login(page, { url: "/login?next=%2Fsettings" });
  await page.getByRole("button", { name: "Turn on for this device" }).click();
  await expect(page.getByText("On for this device.")).toBeVisible();
  const [first] = await pushedTo(device.endpoint);
  expect(JSON.parse(device.read(first.body))).toMatchObject({ title: "Notifications are on" });

  // The message is signed with the site's own key, for the service it is sent to.
  const [, token, key] = first.headers.authorization.match(/^vapid t=([^,]+), ?k=(.+)$/)!;
  const point = Buffer.from(key, "base64url");
  const jwk = { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") };
  const [head, claims, signature] = token.split(".");
  const valid = verify("sha256", Buffer.from(`${head}.${claims}`), { key: createPublicKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"));
  expect(valid).toBe(true);
  expect(JSON.parse(Buffer.from(claims, "base64url").toString())).toMatchObject({ aud: "https://fcm.googleapis.com" });

  // The scheduler needs the right secret.
  await (await apiFor(email)).insert("reminders", { title: "Call the bank", due_on: day(0), due_time: "00:00" });
  expect((await run(page, "wrong")).status()).toBe(401);
  expect((await page.request.post("/api/push")).status()).toBe(401);
  expect(await pushedTo(device.endpoint)).toHaveLength(1);
  expect((await run(page)).status()).toBe(200);
  await expect.poll(async () => (await pushedTo(device.endpoint)).length).toBe(2);
  const text = device.read((await pushedTo(device.endpoint))[1].body);
  expect(JSON.parse(text)).toMatchObject({ title: "Call the bank", link: "/reminders" });

  // Hand the message to the app's real service worker, as the browser would.
  const cdp = await context.newCDPSession(page);
  const registered = new Promise<string>((done) => cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
    if (registrations[0]) done(registrations[0].registrationId);
  }));
  await cdp.send("ServiceWorker.enable");
  await cdp.send("ServiceWorker.deliverPushMessage", { origin: new URL(page.url()).origin, registrationId: await registered, data: text });
  const shown = () => page.evaluate(async () =>
    (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ title: n.title, body: n.body, link: n.data?.link })));
  await expect.poll(shown).toEqual([{ title: "Call the bank", body: expect.stringMatching(/^Due /), link: "/reminders" }]);

  await page.reload();
  await expect(page.getByText("On for this device.")).toBeVisible();
  // If the site's keys have changed since, the device gets nothing, so it must not look turned on.
  const madeWith = await page.evaluate(() => {
    const key = localStorage.getItem("push")!;
    localStorage.setItem("push", `${key.slice(0, -4)}AAAA`);
    return key;
  });
  await page.reload();
  await expect(page.getByRole("button", { name: "Turn on for this device" })).toBeVisible();
  await page.evaluate((key) => localStorage.setItem("push", key), madeWith);
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL("/login");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("push"))).toBeNull();
});

test("push: can be turned off, is removed when the browser drops it, and is refused if nothing can be sent", async ({ page, context }) => {
  const device = makeDevice();
  await imitateBrowserPush(context, device);
  const email = await login(page, { url: "/login?next=%2Fsettings" });
  const on = page.getByRole("button", { name: "Turn on for this device" });
  await on.click();
  await page.getByRole("button", { name: "Turn off on this device" }).click();
  await expect(on).toBeVisible();
  const api = await apiFor(email);
  await expect(api.first("push_devices")).rejects.toThrow("No push_devices");

  // For this device, the stand-in for the push service answers that it is gone.
  const leaving = makeDevice("leaving-");
  await api.rpc("save_push_device", { p_endpoint: leaving.endpoint, p_p256dh: leaving.p256dh, p_auth: leaving.auth });
  await api.insert("reminders", { title: "One", due_on: day(0), due_time: "00:00" });
  await run(page);
  await expect.poll(async () => (await pushedTo(leaving.endpoint)).length).toBe(1);
  await expect.poll(() => api.first("push_devices").catch(() => "none")).toBe("none");
});

test("push: a device that can't be reached isn't shown as on", async ({ page, context }) => {
  const device = makeDevice("leaving-");
  await imitateBrowserPush(context, device);
  await login(page, { url: "/login?next=%2Fsettings" });
  await page.getByRole("button", { name: "Turn on for this device" }).click();
  await expect(page.getByText("Notifications couldn't be turned on for this device.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Turn on for this device" })).toBeVisible();
});
