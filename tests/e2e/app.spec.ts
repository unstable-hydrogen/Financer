import { chromium, expect, test, type Page } from "@playwright/test";
import { apiFor, figure, login, outage, shot } from "./helpers";

/** Waits until the offline page has been stored and this tab is covered by it. */
const ready = (page: Page) =>
  page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((done) => navigator.serviceWorker.addEventListener("controllerchange", done, { once: true }));
  });

test("the browser agrees that the app can be installed", async ({ request, baseURL }) => {
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest).toMatchObject({ name: "Financer", display: "standalone", start_url: "/dashboard" });
  for (const icon of manifest.icons) {
    const png = await (await request.get(icon.src)).body();
    expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.src).toBe(icon.sizes);
  }
  for (const path of ["/favicon.ico", "/icon.svg", "/apple-icon.png", "/sw.js", "/offline.html"]) {
    expect((await request.get(path, { maxRedirects: 0 })).status(), path).toBe(200);
  }
  // Private windows can't install apps, so the browser's own check needs a normal profile.
  const context = await chromium.launchPersistentContext("", { channel: "msedge", baseURL });
  try {
    const page = await context.newPage();
    await page.goto("/login");
    const { installabilityErrors } = await (await context.newCDPSession(page)).send("Page.getInstallabilityErrors");
    expect(installabilityErrors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("the install button uses the browser's offer, and gives way to instructions without one", async ({ page }) => {
  await login(page, { url: "/login?next=%2Fsettings" });
  await expect(page.getByText("Open your browser's menu")).toBeVisible();
  // Browsers under automation never make the offer, so it is imitated.
  await page.evaluate(() => {
    const offer = Object.assign(new Event("beforeinstallprompt"), { prompt: async () => { document.title = "asked"; } });
    window.dispatchEvent(offer);
  });
  await page.getByRole("button", { name: "Install Financer" }).click();
  await expect(page).toHaveTitle("asked");
  await expect(page.getByText("Open your browser's menu")).toBeVisible();
});

test("offline: a page explains itself, keeps no records on the device, and recovers", async ({ page, context }) => {
  await login(page);
  await expect(page).toHaveURL("/dashboard");
  await ready(page);
  await context.setOffline(true);
  await page.goto("/lending");
  await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();
  await page.screenshot(shot("offline"));
  const stored = await page.evaluate(async () => {
    const found: string[] = [];
    for (const key of await caches.keys()) for (const r of await (await caches.open(key)).keys()) found.push(new URL(r.url).pathname);
    return found;
  });
  expect(stored).toEqual(["/offline.html"]);
  await context.setOffline(false);
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(page.getByText("No loans yet")).toBeVisible();
});

test("offline: a form that was sent goes through once the connection returns", async ({ page, context }) => {
  await login(page, { url: "/login?next=%2Fsavings%2Fadd" });
  await page.getByLabel("Amount").fill("500");
  await context.setOffline(true);
  await page.getByRole("button", { name: "Add savings" }).click();
  await expect(page.getByText("You're offline.")).toBeVisible();
  await expect(page).toHaveURL("/savings/add");
  await context.setOffline(false);
  await expect(page).toHaveURL("/savings");
  await expect(figure(page, "Total contributions")).toHaveText("₹500");
  await expect(page.getByText("You're offline.")).toHaveCount(0);
});

test("a save whose answer is lost is sent again but recorded once", async ({ page }) => {
  await login(page, { url: "/login?next=%2Fsavings%2Fadd" });
  await page.getByLabel("Amount").fill("500");
  let sent = 0;
  await page.route("**/savings/add", async (route) => {
    if (route.request().method() !== "POST" || ++sent > 1) return route.continue();
    await route.fetch(); // the server saves it...
    await route.abort("connectionreset"); // ...but the browser never hears back
  });
  await page.getByRole("button", { name: "Add savings" }).click();
  await expect(page).toHaveURL("/savings");
  expect(sent).toBe(2);
  await expect(figure(page, "Total contributions")).toHaveText("₹500");
  await expect(page.getByRole("link", { name: /Savings added/ })).toHaveCount(1);
});

test("saved, but the answer was an error: changing the form and sending it again corrects the entry", async ({ page }) => {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  const api = await apiFor(email);
  await api.update("profiles", api.userId, { expenses_enabled: true });
  await page.goto("/income-expenses/expenses/new");
  await page.getByLabel("Amount").fill("350");
  await page.getByLabel("Category").selectOption("Food");
  let sent = 0;
  await page.route("**/expenses/new", async (route) => {
    if (route.request().method() !== "POST" || ++sent > 1) return route.continue();
    await route.fetch(); // the server saves it...
    await route.fulfill({ status: 502, body: "Bad gateway" }); // ...but something in between fails
  });
  const send = page.getByRole("button", { name: "Add expense" });
  await send.click();
  await expect(page.getByText("nothing you typed has been lost")).toBeVisible();
  await page.getByLabel("Amount").fill("400");
  await send.click();
  await expect(page.getByRole("link", { name: /Food/ })).toHaveCount(1);
  await expect(page.getByRole("link", { name: /Food/ })).toContainText("−₹400");
});

test("database down: pages say so, the user stays signed in, and forms keep what was typed", async ({ page }) => {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  await outage(email, true);
  await page.goto("/savings");
  await expect(page.getByRole("heading", { name: "Financer can't be reached" })).toBeVisible();
  await expect(page).toHaveURL("/savings");
  await page.screenshot(shot("outage"));
  await outage(email, false);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("No savings yet")).toBeVisible();

  await page.goto("/savings/add");
  await page.getByLabel("Amount").fill("500");
  await outage(email, true);
  await page.getByRole("button", { name: "Add savings" }).click();
  await expect(page.getByText("nothing you typed has been lost")).toBeVisible();
  await expect(page.getByLabel("Amount")).toHaveValue("500");
  await outage(email, false);
  await page.getByRole("button", { name: "Add savings" }).click();
  await expect(page).toHaveURL("/savings");
  await expect(figure(page, "Total contributions")).toHaveText("₹500");
});
