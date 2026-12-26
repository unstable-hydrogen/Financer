import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { apiFor, day, login, seedMoney, seedYear, WEEKLY } from "./helpers";

/** The page's user gets a year of records. The other user, in a separate browser, has none. */
async function twoUsers(page: Page, browser: Browser) {
  const other = await (await browser.newContext()).newPage();
  const [email, otherEmail] = await Promise.all([login(page), login(other)]);
  await Promise.all([page, other].map((p) => expect(p).toHaveURL("/dashboard")));
  const { api, weekly } = await seedYear(email);
  const money = await seedMoney(email);
  const otherApi = await apiFor(otherEmail);
  await otherApi.update("profiles", otherApi.userId, { expenses_enabled: true });
  return { other, api, weekly, ...money };
}

test("no address opens another user's record", async ({ page, browser }) => {
  const { other, api, weekly, investment, expense, rule } = await twoUsers(page, browser);
  await page.goto(`/lending/loans/${weekly}`);
  await page.getByRole("main").getByLabel("Add a document").setInputFiles({ name: "note.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 x") });
  await page.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByRole("link", { name: "note.pdf" })).toBeVisible();

  const [goal, entry, income, borrower, repayment, collection, reminder, document] = await Promise.all([
    api.first("savings_goals"), api.first("savings_contributions"), api.first("income_records", "source=eq.salary"), api.first("borrowers"),
    api.first("repayments", `loan_id=eq.${weekly}`), api.first("collections"), api.first("reminders"), api.first("loan_documents"),
  ]);
  const owing = await api.rpc("create_owing", { p_request_id: randomUUID(), p_person: "Kiran", p_amount: "400", p_on: day(-2) });
  const withId: Record<string, string> = {
    "/goals/[id]": `/goals/${goal}`,
    "/goals/[id]/edit": `/goals/${goal}/edit`,
    "/savings/entries/[id]": `/savings/entries/${entry}`,
    "/lending/borrowers/[id]": `/lending/borrowers/${borrower}`,
    "/lending/borrowers/[id]/edit": `/lending/borrowers/${borrower}/edit`,
    "/lending/loans/[id]": `/lending/loans/${weekly}`,
    "/lending/loans/[id]/edit": `/lending/loans/${weekly}/edit`,
    "/lending/loans/[id]/repay": `/lending/loans/${weekly}/repay`,
    "/lending/loans/[id]/repayments/[repayment]": `/lending/loans/${weekly}/repayments/${repayment}`,
    "/lending/documents/[id]": `/lending/documents/${document}`,
    "/owing/[id]": `/owing/${owing}`,
    "/owing/[id]/edit": `/owing/${owing}/edit`,
    "/collections/[id]": `/collections/${collection}`,
    "/reminders/[id]": `/reminders/${reminder}`,
    "/investments/[id]": `/investments/${investment}`,
    "/investments/[id]/edit": `/investments/${investment}/edit`,
    "/income-expenses/expenses/[id]": `/income-expenses/expenses/${expense}`,
    "/income-expenses/income/[id]": `/income-expenses/income/${income}`,
    "/income-expenses/recurring/[id]": `/income-expenses/recurring/${rule}`,
  };
  // A new page that takes an id must be added above. "/savings/[action]" takes a word instead.
  const routes: string[] = Object.values(JSON.parse(readFileSync(".next/app-path-routes-manifest.json", "utf8")));
  expect(routes.filter((r) => r.includes("[") && r !== "/savings/[action]").sort()).toEqual(Object.keys(withId).sort());

  for (const [route, address] of Object.entries(withId)) {
    if (route.includes("documents")) {
      expect((await page.request.get(address)).status(), route).toBe(200);
      expect((await other.request.get(address)).status(), route).toBe(404);
      continue;
    }
    // The owner sees it, which proves the address is right. Someone else is told it doesn't exist.
    await page.goto(address);
    await expect(page.getByRole("heading", { level: 1 }), route).not.toHaveText("Page not found");
    await other.goto(address);
    await expect(other.getByRole("heading", { level: 1 }), route).toHaveText("Page not found");
  }

});

test("no overview or prefilled form mentions another user's records", async ({ page, browser }) => {
  const { other, api, weekly } = await twoUsers(page, browser);
  const [goal, income, borrower] = await Promise.all([api.first("savings_goals"), api.first("income_records"), api.first("borrowers")]);
  const names = /France trip|Emergency fund|Rahul|Meera|Imran|Index fund|Gold bonds|Company shares|insurance premium|Electricity|Music/;
  for (const address of [
    `/savings/add?goal=${goal}`, `/savings/withdraw?goal=${goal}`, `/savings/transfer?goal=${goal}`, `/savings/allocate?income=${income}`,
    `/lending/loans/new?borrower=${borrower}`, `/collections/new?loan=${weekly}`, `/reminders/new?loan=${weekly}`,
    "/dashboard", "/savings", "/goals", "/lending", "/lending/repay", "/collections?view=month", "/investments", "/income-expenses",
    "/reminders", "/notifications", "/analytics", "/analytics?view=lending", "/analytics?view=people", "/plan", "/money", "/activity", "/owing", "/owing/new", "/calendar", "/rewind", "/story", "/pocket", "/analytics?view=investments", "/analytics?view=expenses",
  ]) {
    await other.goto(address);
    await expect(other.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(other.getByRole("main"), address).not.toContainText(names);
  }
});

test("a form altered to point at someone else's record changes nothing", async ({ page, browser }) => {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  const api = await apiFor(email);
  const mine = { name: "Index fund", category: "stocks", invested_amount: "100", current_value: "100", purchased_on: day(-5) };
  const target = await api.insert("investments", mine);

  const other = await (await browser.newContext()).newPage();
  const otherApi = await apiFor(await login(other));
  await expect(other).toHaveURL("/dashboard");
  const own = await otherApi.insert("investments", { ...mine, name: "Mine" });
  await other.goto(`/investments/${own}/edit`);
  await other.getByLabel("Name").fill("Taken over");
  await other.locator('input[name="id"]').evaluate((input: HTMLInputElement, id) => { input.value = id; }, target);
  await other.getByRole("button", { name: "Save changes" }).click();
  await expect(other.getByText("This has been deleted, so it can't be changed.")).toBeVisible();
  await page.goto(`/investments/${target}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Index fund");
});

test("a request sent by another website is refused", async ({ page }) => {
  await login(page, { url: "/login?next=%2Fsavings%2Fadd" });
  await page.getByLabel("Amount").fill("500");
  const [request] = await Promise.all([
    page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/savings/add")),
    page.route("**/savings/add", (route) => (route.request().method() === "POST" ? route.abort() : route.continue())),
    page.getByRole("button", { name: "Add savings" }).click(),
  ]);
  const headers = await request.allHeaders();
  const names = Object.keys(headers).filter((h) => !h.startsWith(":") && !["cookie", "content-length", "origin", "referer"].includes(h));
  const send = (origin: string) => page.request.post(request.url(), {
    headers: { ...Object.fromEntries(names.map((h) => [h, headers[h]])), origin }, data: request.postDataBuffer()!, maxRedirects: 0,
  });
  // Leaving the page drops the held-back form, so only the requests below can save anything.
  await page.goto("/savings");
  await page.unrouteAll();
  expect((await send("https://evil.test")).headers()["x-action-redirect"]).toBeUndefined();
  await page.reload();
  await expect(page.getByRole("main").getByText("No savings yet")).toBeVisible();
  // The same request from our own site works, so it was refused for its origin alone.
  expect((await send(new URL(request.url()).origin)).headers()["x-action-redirect"]).toMatch(/^\/savings/);
});

test("nothing private is left in the browser after logging out", async ({ page }) => {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  const api = await apiFor(email);
  await api.loan(await api.insert("borrowers", { name: "Rahul Verma" }), "5000", day(-15), WEEKLY);
  const response = await page.goto("/lending");
  expect(response!.headers()["cache-control"]).toContain("no-store");
  await expect(page.getByRole("main").getByText("Rahul Verma").first()).toBeVisible();
  await page.getByRole("link", { name: "Goals" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Goals" })).toBeVisible();

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL("/login");
  for (let i = 0; i < 2; i++) {
    await page.goBack();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("main").getByText("Rahul Verma")).toHaveCount(0);
  }
});

test("names and notes are shown as text, never run as code", async ({ page }) => {
  let ran = false;
  page.on("dialog", (d) => { ran = true; void d.dismiss(); });
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  const api = await apiFor(email);
  const code = '<img src=x onerror=alert(1)><script>alert(2)</script>';
  const loan = await api.loan(await api.insert("borrowers", { name: code, notes: code }), "5000", day(-15), { ...WEEKLY, p_due: day(-1), p_notes: code });
  await api.insert("reminders", { title: code, description: code, due_on: day(0), loan_id: loan });
  for (const address of ["/dashboard", "/lending", `/lending/loans/${loan}`, "/reminders", "/notifications", "/collections"]) {
    await page.goto(address);
    await expect(page.getByRole("main").getByText(code).first(), address).toBeVisible();
  }
  expect(ran).toBe(false);
});

test("the session cookie alone decides who is asking", async ({ page }) => {
  // Without a valid session, no address or header gives access.
  await page.context().addCookies([{ name: "sb-127-auth-token", value: "base64-e30", url: test.info().project.use.baseURL! }]);
  const attempts: Record<string, string>[] = [
    {}, { "x-middleware-subrequest": "src/proxy:src/proxy:src/proxy" }, { "next-router-prefetch": "1", rsc: "1" },
  ];
  for (const headers of attempts) {
    const response = await page.request.get("/savings", { headers, maxRedirects: 0 });
    const body = await response.text();
    expect([303, 307, 200]).toContain(response.status());
    expect(body).not.toContain("Total contributions");
    expect(body).not.toContain("No savings yet");
  }
  await page.goto("/savings");
  await expect(page).toHaveURL(/\/login/);
});
