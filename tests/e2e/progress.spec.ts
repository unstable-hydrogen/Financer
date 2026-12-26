import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { apiFor, checkPages, day, figure, freshEmail, login, seedMoney, seedYear, shot, WEEKLY } from "./helpers";

const main = (page: Page) => page.getByRole("main");
/** One of the figures that open, not the bar of the same name beside them. */
const row = (page: Page, name: RegExp) => main(page).locator("button[aria-expanded]").filter({ hasText: name });
const chart = (page: Page) => main(page).getByRole("slider", { name: "Actual and projected amounts" });
/** The graph is drawn on a canvas, once its library has loaded. */
const drawn = (page: Page, unit: string) => expect(chart(page).locator(`[data-ready="${unit}"] canvas`).first()).toBeVisible();
const shown = (iso: string) => `${iso.slice(8)} ${new Date(iso).toLocaleString("en-US", { month: "short", timeZone: "UTC" })} ${iso.slice(0, 4)}`;

/** Someone with a goal and one weekly loan, as in the brief. */
async function example(page: Page, { goal = "4000", since = -14 } = {}) {
  const email = await login(page, { email: freshEmail() });
  await expect(page).toHaveURL("/dashboard");
  const api = await apiFor(email);
  const addGoal = (name: string, target: string) => api.rpc("create_goal", {
    p_id: randomUUID(), p_name: name, p_description: "", p_target: target, p_starts_on: day(-20), p_target_date: day(300),
    p_priority: "medium", p_icon: "target", p_starting: null,
  });
  await addGoal("Phone", goal);
  const loan = await api.loan(await api.insert("borrowers", { name: "Rahul" }), "1000", day(since), WEEKLY);
  return { api, loan, addGoal };
}

test("projection: 1,000 lent at 1,000 a week meets a goal of 4,000 in week 3", async ({ page }) => {
  const { api, loan, addGoal } = await example(page);
  await page.goto("/dashboard");
  await expect(row(page, /^Projected goal date/)).toContainText(shown(day(7)));
  await expect(row(page, /^Total assets/)).toContainText("₹3,000");
  await expect(row(page, /^Goal progress/)).toContainText("25.0%");

  // The weekly view, by keyboard: the start, one and two weeks, then the week of the goal.
  await main(page).getByRole("radio", { name: "Weekly" }).click();
  await drawn(page, "week");
  await chart(page).focus();
  const tip = main(page).getByTestId("projection-tip");
  await page.keyboard.press("Home");
  await expect(tip).toContainText(`${shown(day(-14))}Actual₹1,000Projected₹1,000Goal₹4,000`);
  await page.keyboard.press("ArrowRight");
  await expect(tip).toContainText(`${shown(day(-7))}Actual₹1,000Projected₹2,000Goal₹4,000Interest still to come in₹1,000`);
  await page.keyboard.press("ArrowRight");
  await expect(tip).toContainText("Actual₹1,000Projected₹3,000");
  await page.keyboard.press("ArrowRight");
  await expect(tip).toContainText(`${shown(day(7))}Projected₹4,000Goal₹4,000More than you have today₹3,000`);
  await expect(tip).not.toContainText("Actual");
  await page.screenshot(shot("projection"));

  // The mouse finds points too, and leaving puts the details away.
  const box = (await chart(page).boundingBox())!;
  await page.mouse.move(box.x + 2, box.y + 100);
  await expect(tip).toContainText(shown(day(-14)));
  await page.mouse.move(0, 0);
  await expect(tip).toHaveCount(0);
  for (const [view, unit] of [["Daily", "day"], ["Monthly", "month"], ["Yearly", "year"]]) {
    await main(page).getByRole("radio", { name: view }).click();
    await drawn(page, unit);
  }

  // Paid interest becomes actual money. The projection stays the same, so nothing is counted twice.
  await api.repay(loan, "1500", day(0));
  await page.reload();
  await expect(row(page, /^Total balance/)).toContainText("₹1,500");
  await expect(row(page, /^Total assets/)).toContainText("₹1,500");
  await expect(row(page, /^Projected goal date/)).toContainText(shown(day(7)));

  // A second goal can be looked at by itself.
  await addGoal("Laptop", "9000");
  await page.goto("/dashboard");
  await expect(row(page, /^Goal progress/)).toContainText("All goals together: ₹13,000");
  await main(page).getByRole("link", { name: "Laptop", exact: true }).first().click();
  await expect(row(page, /^Goal progress/)).toContainText("Laptop: ₹9,000");
});

test("from its due date, a loan counts with its interest in assets, goals and the graph", async ({ page }) => {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  const api = await apiFor(email);
  await api.rpc("create_goal", {
    p_id: randomUUID(), p_name: "Phone", p_description: "", p_target: "4000", p_starts_on: day(-20), p_target_date: day(300),
    p_priority: "medium", p_icon: "target", p_starting: null,
  });
  const loan = await api.loan(await api.insert("borrowers", { name: "Rahul" }), "2000", day(-14), { p_model: "weekly_percent", p_rate: "25", p_due: day(1) });
  const assets = row(page, /^Total assets/);
  const progress = row(page, /^Goal progress/);
  await page.goto("/dashboard");
  // Assets have the interest until today. Goals count it from the due date.
  await expect(assets).toContainText("₹3,000");
  await expect(progress).toContainText("50.0%");
  await page.goto(`/lending/loans/${loan}/edit`);
  await page.getByLabel("Repayment due date").fill(day(0));
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(`/lending/loans/${loan}`);
  await page.goto("/dashboard");
  await expect(assets).toContainText("₹3,000");
  await expect(progress).toContainText("75.0%");
  await expect(row(page, /^Total balance/)).toContainText("₹0");
  await expect(chart(page)).toHaveAttribute("aria-valuetext", /actual ₹3,000/);
  await page.goto("/goals");
  await expect(main(page).getByText("₹3,000 of ₹4,000")).toBeVisible();
  await expect(main(page).getByText("Your money: ₹3,000 (75.0%)")).toBeVisible();
  // The graph comes first on the dashboard.
  await page.goto("/dashboard");
  await expect(main(page).getByRole("heading", { level: 2 }).first()).toHaveText("Your path to the goal");
});

test("balance, collections and assets are solid bars to one scale, with interest on top of principal", async ({ page }) => {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  await expect(main(page).getByText("your balance, collections and assets are compared here")).toBeVisible();
  const api = await apiFor(email);
  await api.rpc("record_income", { p_request_id: randomUUID(), p_amount: "4000", p_source: "salary", p_on: day(-22), p_note: "" });
  const loan = await api.loan(await api.insert("borrowers", { name: "Rahul" }), "3000", day(-21), { p_model: "weekly_fixed", p_charge: "500" });
  await api.repay(loan, "1000", day(-3)); // two weeks of interest
  await page.goto("/dashboard");
  // 4,000 - 3,000 + 1,000 is left. 3,000 and a third week of interest are still out.
  const bars = main(page).getByRole("figure", { name: "Total balance, total collected and total assets" }).getByRole("button");
  await expect(bars).toHaveCount(3);
  for (const [i, name] of ["Total balance: ₹2,000", "Total collected: ₹1,000", "Total assets: ₹3,500"].entries()) await expect(bars.nth(i)).toHaveAccessibleName(name);
  const tip = page.getByTestId("bar-details");
  await bars.nth(2).hover();
  await expect(tip).toHaveText("Total assetsInterest until today₹500Principal₹3,000");
  await bars.nth(1).focus();
  await expect(tip).toHaveText("Total collectedPrincipal₹0Interest₹1,000");
  const height = (key: string) => main(page).locator(`[data-bar="${key}"]`).evaluate((e) => (e as HTMLElement).offsetHeight);
  await expect.poll(async () => (await height("balance")) / (await height("collected"))).toBeCloseTo(2, 0);
  await expect.poll(async () => (await height("assets")) / (await height("collected"))).toBeCloseTo(3.5, 0);
  // Interest is the top seventh of the tower.
  const split = await main(page).locator('[data-bar="assets"]').evaluate((e) => getComputedStyle(e).getPropertyValue("--split"));
  expect(parseFloat(split)).toBeCloseTo(100 / 7, 1);
});

test("dashboard cards open to show what a figure is made of", async ({ page }) => {
  await example(page);
  await page.goto("/dashboard");
  const card = row(page, /^Total balance/);
  await expect(card).toHaveAttribute("aria-expanded", "false");
  await card.click();
  await expect(card).toHaveAttribute("aria-expanded", "true");
  await expect(figure(page, "Money you had before")).toHaveText("+₹1,000");
  await expect(figure(page, "Lent out")).toHaveText("−₹1,000");
  await expect(main(page).getByText("not from a bank")).toBeVisible();
});

test("the projection says so when a goal is out of reach, or there is nothing to project", async ({ page }) => {
  const email = await login(page);
  await expect(main(page).getByText("Your graph starts with your first record")).toBeVisible();
  const api = await apiFor(email);
  await api.rpc("create_goal", {
    p_id: randomUUID(), p_name: "House", p_description: "", p_target: "900000", p_starts_on: day(-20), p_target_date: day(300),
    p_priority: "medium", p_icon: "house", p_starting: "500",
  });
  await page.goto("/dashboard");
  await expect(main(page).getByText("There is nothing to project without an active loan.").first()).toBeVisible();
  // 500 of what was lent is the money that had been saved.
  await api.loan(await api.insert("borrowers", { name: "Rahul" }), "1000", day(-3), { p_model: "none" });
  await page.goto("/dashboard");
  await expect(main(page).getByText(/won't reach ₹9,00,000\. They take you to ₹1,000 at most/).first()).toBeVisible();
});

test("loans can be charged daily or monthly, as an amount or a percentage", async ({ page }) => {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  const api = await apiFor(email);
  await api.insert("borrowers", { name: "Rahul" });
  const create = async (principal: string, on: string, choose: () => Promise<void>, perPeriod: string) => {
    await page.goto("/lending/loans/new");
    await page.getByLabel("Borrower").selectOption("Rahul");
    await page.getByLabel("Amount lent").fill(principal);
    await page.getByLabel("Date given").fill(on);
    await choose();
    await expect(page.getByText(`${perPeriod} is added every`)).toBeVisible();
  };
  const owed = main(page).getByText("Owed today", { exact: true }).locator("+ p");
  const pick = (name: string) => page.getByRole("radio", { name }).click();

  await create("1000", day(-5), async () => { await pick("Daily"); await page.getByLabel("Interest per day").fill("100"); }, "₹100");
  await page.screenshot(shot("loan-daily"));
  await page.getByRole("button", { name: "Create loan" }).click();
  await expect(owed).toHaveText("₹1,500");
  await expect(main(page).getByText("₹100 every completed day").first()).toBeVisible();

  await create("1000", day(-5), async () => { await pick("Daily"); await pick("% of principal"); await page.getByLabel("Percentage per day").fill("10"); }, "₹100");
  await page.getByRole("button", { name: "Create loan" }).click();
  await expect(owed).toHaveText("₹1,500");

  await create("1000", day(-15), async () => { await pick("Weekly"); await pick("% of principal"); await page.getByLabel("Percentage per week").fill("10"); }, "₹100");
  await page.getByRole("button", { name: "Create loan" }).click();
  await expect(owed).toHaveText("₹1,200");

  // A mistake keeps the choices that were made.
  await create("10000", day(-70), async () => { await pick("Monthly"); await pick("% of principal"); await page.getByLabel("Percentage per month").fill("10"); }, "₹1,000");
  await page.getByLabel("Percentage per month").fill("ten");
  await page.getByRole("button", { name: "Create loan" }).click();
  await expect(page.getByText("Enter a percentage, such as 40")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Monthly" })).toBeChecked();
  await pick("Fixed amount");
  await page.getByLabel("Interest per month").fill("1000");
  await page.getByRole("button", { name: "Create loan" }).click();
  await expect(owed).toHaveText("₹12,000");
  await page.getByRole("link", { name: "Edit" }).click();
  await expect(page.getByLabel("Interest per month")).toHaveValue("1000.00");
});

for (const [name, width] of [["tablet", 820], ["desktop", 1440]] as const) {
  test(`the dashboard and loan form fit a ${name} and are accessible`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    const email = await login(page);
    await expect(page).toHaveURL("/dashboard");
    await seedYear(email);
    await seedMoney(email);
    await checkPages(page, { "/dashboard": `dashboard-${name}`, "/lending/loans/new": `loan-form-${name}`, "/lending": `lending-${name}`, "/goals": `goals-${name}`, "/savings": `savings-${name}`, "/analytics?view=lending&months=12": "" });
  });

  test(`the planning pages fit a ${name} and are accessible`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    const email = await login(page);
    await expect(page).toHaveURL("/dashboard");
    await seedYear(email);
    await checkPages(page, { "/plan": `plan-${name}`, "/calendar": `calendar-${name}`, "/analytics?view=people": `people-${name}`, "/rewind": `rewind-${name}`, "/story": `story-${name}` });
  });
}
