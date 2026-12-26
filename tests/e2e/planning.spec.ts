import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { apiFor, day, figure, login, monthName, seedYear, shot } from "./helpers";

const main = (page: Page) => page.getByRole("main");
const shown = (iso: string) => `${iso.slice(8)} ${new Date(iso).toLocaleString("en-US", { month: "short", timeZone: "UTC" })} ${iso.slice(0, 4)}`;

/** 2,000 free now, 6,500 from Rahul in 4 days and 5,000 from Imran in 7. */
async function start(page: Page) {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  const api = await apiFor(email);
  await api.rpc("record_income", { p_request_id: randomUUID(), p_amount: "13500", p_source: "salary", p_on: day(-30), p_note: "" });
  const [rahul, imran] = await Promise.all(["Rahul", "Imran"].map((name) => api.insert("borrowers", { name })));
  const loan = await api.loan(rahul, "6500", day(-10), { p_model: "none", p_due: day(4) });
  await api.loan(imran, "5000", day(-10), { p_model: "none", p_due: day(7) });
  return { api, loan };
}

test("when can I lend: an answer for any amount, a reply to copy, and a fair waiting list", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await start(page);
  await page.goto("/plan");
  await expect(main(page).getByText("Free to lend today").locator("+ p")).toHaveText("₹2,000");
  await expect(main(page).getByText(/^Next: ₹6,500 on .*, from Rahul\.$/)).toBeVisible();

  const ask = main(page).getByLabel("Someone needs");
  await ask.fill("2,000");
  await expect(main(page).getByText("Yes, you can lend ₹2,000 today")).toBeVisible();
  await ask.fill("10000");
  await expect(main(page).getByText(new RegExp(`^From \\w{3}, ${shown(day(7))}$`)).first()).toBeVisible();
  await expect(main(page).getByRole("listitem").filter({ hasText: "Rahul" }).first()).toContainText("₹6,500");
  await page.screenshot(shot("plan"));
  await page.getByRole("button", { name: "Copy a reply" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  const reply = await page.evaluate(() => navigator.clipboard.readText());
  expect(reply).toMatch(new RegExp(`^I can give you ₹10,000 on \\w{3}, ${shown(day(7))}\\.$`));
  expect(reply).not.toMatch(/Rahul|Imran|2,000/);
  await ask.fill("50000");
  await expect(main(page).getByText("You'd be ₹36,500 short.")).toBeVisible();
  await ask.fill("abc");
  await expect(main(page).getByText("Enter an amount above zero")).toBeVisible();

  // Whoever asks first is served first, and later answers allow for them.
  await ask.fill("7000");
  await page.getByText("Put them on the waiting list").click();
  await page.getByLabel("Who").fill("Kiran");
  await page.getByRole("button", { name: "Add to the list" }).click();
  await expect(main(page).getByRole("heading", { name: "Waiting (1)" })).toBeVisible();
  await expect(main(page).getByRole("listitem").filter({ hasText: "Kiran" })).toContainText(`From ${new Date(day(4)).toLocaleString("en-US", { weekday: "short", timeZone: "UTC" })}, ${shown(day(4))}`);
  await ask.fill("2000");
  await expect(main(page).getByText("₹7,000 is kept for the people already waiting.")).toBeVisible();
  await page.getByRole("button", { name: "Given to Kiran" }).click();
  await expect(main(page).getByRole("heading", { name: /Waiting/ })).toHaveCount(0);
});

test("before lending, the form says what it would mean", async ({ page }) => {
  await start(page);
  await page.goto("/lending/loans/new");
  await page.getByLabel("Borrower").selectOption("Rahul");
  await page.getByLabel("Amount lent").fill("3000");
  const check = main(page).getByRole("region", { name: "Before you lend" });
  await expect(check).toContainText(`You can only lend ₹2,000 now. There should be enough on`);
  await expect(check).toContainText("65.5% of what you're owed would be with Rahul."); // 9,500 of 14,500
  await page.getByLabel("Amount lent").fill("500");
  await expect(check).toContainText("You can lend ₹2,000, and would keep ₹1,500 of it.");
});

test("what if, the next days and the calendar follow the loans", async ({ page }) => {
  const { api } = await start(page);
  await api.rpc("create_goal", {
    p_id: randomUUID(), p_name: "Phone", p_description: "", p_target: "16000", p_starts_on: day(-20), p_target_date: day(300), p_priority: "medium", p_icon: "target", p_starting: null,
  });
  await page.goto("/plan");
  const days = main(page).getByRole("slider", { name: "Total balance over the next days" });
  await expect(days).toHaveAttribute("aria-valuetext", /₹13,500\. Imran: \+₹5,000/);
  await days.focus();
  await page.keyboard.press("Home");
  await expect(days).toHaveAttribute("aria-valuetext", "Today: ₹2,000. Your total balance now");

  // 5,000 at 10% a month adds 500, so the missing 2,500 takes five months.
  const slider = main(page).getByLabel(/^If I lend this much more/);
  await slider.fill("5000");
  const five = new Date(`${day(0)}T00:00:00Z`);
  const last = new Date(Date.UTC(five.getUTCFullYear(), five.getUTCMonth() + 6, 0)).getUTCDate();
  const target = new Date(Date.UTC(five.getUTCFullYear(), five.getUTCMonth() + 5, Math.min(five.getUTCDate(), last))).toISOString().slice(0, 10);
  await expect(main(page).getByText(shown(target))).toBeVisible();
  await expect(main(page).getByText(/It would add ₹500 every month\. Without it, your loans don't get there\./)).toBeVisible();

  await page.goto(`/calendar?date=${day(4)}`);
  await expect(main(page).getByRole("heading", { level: 2, name: new RegExp(shown(day(4))) })).toBeVisible();
  await expect(main(page).getByRole("link", { name: new RegExp(`^${Number(day(4).slice(8))} ${monthName(day(4))}, \\w+: ₹6,500 expected`) })).toHaveAttribute("aria-current", "date");
  await expect(main(page).getByRole("listitem").filter({ hasText: "Rahul" })).toContainText("₹6,500");
});

test("a loan has a timeline and says what settles it on any day", async ({ page }) => {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  const api = await apiFor(email);
  const loan = await api.loan(await api.insert("borrowers", { name: "Rahul" }), "5000", day(-14), { p_model: "weekly_fixed", p_charge: "1000" });
  await api.repay(loan, "2500", day(0));
  await page.goto(`/lending/loans/${loan}`);
  const line = main(page).getByRole("slider", { name: "Debt over the life of the loan" });
  await expect(line).toHaveAttribute("aria-valuetext", /₹4,500\. Charge \+₹1,000, repayment −₹2,500/);
  await line.focus();
  await page.keyboard.press("Home");
  await expect(line).toHaveAttribute("aria-valuetext", /₹5,000\. Loan given \+₹5,000/);
  await page.getByLabel("If they pay it all on").fill(day(21));
  await expect(main(page).getByText("₹4,500 of principal and ₹3,000 of interest")).toBeVisible();
  await expect(main(page).getByText("₹7,500", { exact: true })).toBeVisible();
  await page.getByLabel("If they pay it all on").fill(day(-1));
  await expect(main(page).getByText("Choose today or a later date")).toBeVisible();
});

test("the time machine shows any day as it was", async ({ page }) => {
  const { api, loan } = await start(page);
  await api.repay(loan, "6500", day(0));
  await page.goto("/rewind");
  await expect(figure(page, "Total balance")).toHaveText("₹8,500");
  await expect(figure(page, "Owed to you")).toHaveText("₹5,000");
  const slider = main(page).getByLabel("Day", { exact: true });
  await slider.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(figure(page, "Total balance")).toHaveText("₹2,000");
  await expect(figure(page, "Owed to you")).toHaveText("₹11,500");
  await page.keyboard.press("Home");
  await expect(figure(page, "Total balance")).toHaveText("₹13,500");
  await expect(figure(page, "Open loans")).toHaveText("0");
  await page.getByRole("button", { name: "Today" }).click();
  await expect(figure(page, "Total balance")).toHaveText("₹8,500");
});

test("people: habits, risk and returns", async ({ page }) => {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  await seedYear(email);
  await page.goto("/analytics?view=people");
  await expect(main(page).getByText("43.8% of what you're owed is with Meera Nair.")).toBeVisible();
  await expect(main(page).getByText("Kept 0 of 1 due date, 3 days late on average")).toBeVisible();
  const row = main(page).getByRole("row", { name: /Rahul Verma/ });
  await expect(row).toContainText("₹7,000");
  await row.getByRole("link").click();
  await expect(main(page).getByRole("heading", { level: 1 })).toContainText("Rahul Verma");
  await page.goto("/story");
  await expect(main(page).getByText("People paid you back")).toBeVisible();
});

test("search opens anything by name, and keys work everywhere but in fields", async ({ page }) => {
  await start(page);
  await page.goto("/dashboard");
  await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
  await page.keyboard.press("Control+k");
  const box = page.getByRole("combobox", { name: /^Search people/ });
  await box.fill("rah");
  await expect(page.getByRole("option", { name: /Rahul/ }).first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(main(page).getByRole("heading", { level: 1, name: "Rahul" })).toBeVisible();

  // Letters typed into a field stay there. On the page, they are shortcuts.
  await page.locator("body").press("n");
  await expect(main(page).getByRole("heading", { level: 1, name: "Create loan" })).toBeVisible();
  await page.getByLabel("Notes (optional)").fill("");
  await page.getByLabel("Notes (optional)").pressSequentially("rnp");
  await expect(page.getByLabel("Notes (optional)")).toHaveValue("rnp");
  await expect(page).toHaveURL("/lending/loans/new");

  await page.goto("/savings");
  await expect(main(page).getByRole("heading", { level: 1, name: "Savings" })).toBeVisible();
  await page.locator("body").press("ArrowRight");
  await expect(main(page).getByRole("heading", { level: 1, name: "Goals" })).toBeVisible();
  await page.locator("body").press("ArrowLeft");
  await expect(main(page).getByRole("heading", { level: 1, name: "Savings" })).toBeVisible();
});

test("hiding amounts hides every one of them, on every page, until they are shown again", async ({ page }) => {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  const { weekly } = await seedYear(email);
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Privacy", pressed: false }).first().click();
  await expect(page.getByRole("button", { name: "Privacy", pressed: true }).first()).toBeVisible();
  for (const address of [
    "/dashboard", "/plan", "/savings", "/goals", "/lending", `/lending/loans/${weekly}`, "/collections?view=month", "/calendar", "/analytics?view=lending", "/analytics?view=people",
    "/rewind", "/story", "/pocket", "/money", "/activity",
  ]) {
    await page.goto(address);
    await expect(main(page).getByRole("heading", { level: 1 }), address).toBeAttached();
    await page.waitForLoadState("networkidle");
    // Reminders are the user's own words, so an amount typed into one stays.
    const text = (await page.locator("main").evaluate((m) => [m.textContent, ...[...m.querySelectorAll("[aria-valuetext], [aria-label]")].map((e) => `${e.getAttribute("aria-valuetext")} ${e.getAttribute("aria-label")}`)].join(" "))).replaceAll("Move ₹10,000 to savings", "");
    expect(text, address).not.toMatch(/₹\s?\d/);
  }
  await page.goto("/dashboard");
  await expect(page.locator("[data-ready] canvas").first()).toBeVisible(); // the page is listening
  await page.locator("body").press("p");
  await expect(page.getByRole("button", { name: "Privacy", pressed: false }).first()).toBeVisible();
  await expect(main(page).getByText("₹", { exact: false }).first()).toBeAttached();
});

test("a goal that is reached is celebrated", async ({ page }) => {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  const api = await apiFor(email);
  const id = randomUUID();
  await api.rpc("create_goal", { p_id: id, p_name: "Laptop", p_description: "", p_target: "5000", p_starts_on: day(-20), p_target_date: day(30), p_priority: "medium", p_icon: "laptop", p_starting: "5000" });
  await page.goto(`/goals/${id}`);
  await expect(main(page).getByText("You did it. Laptop is fully saved.")).toBeVisible();
});
