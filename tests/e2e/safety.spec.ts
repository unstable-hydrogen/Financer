import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { apiFor, checkPages, day, figure, login, seedMoney, seedYear, shot } from "./helpers";

const main = (page: Page) => page.getByRole("main");
async function start(page: Page) {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  const api = await apiFor(email);
  await api.rpc("record_income", { p_request_id: randomUUID(), p_amount: "20000", p_source: "salary", p_on: day(-40), p_note: "" });
  return api;
}

test("a reserve and promises come off what can be lent, everywhere", async ({ page }) => {
  const api = await start(page);
  await page.goto("/money");
  const lend = main(page).getByText("You can safely lend").locator("+ p");
  await expect(lend).toHaveText("₹20,000");
  await page.getByLabel("Emergency reserve").fill("5,000");
  await page.getByLabel("Most to have out with one person").fill("8000");
  await page.getByRole("button", { name: "Save limits" }).click();
  await expect(lend).toHaveText("₹15,000");
  await api.insert("lend_requests", { person: "Kiran", amount: "4000" });
  await page.reload();
  await expect(lend).toHaveText("₹11,000");
  await expect(figure(page, "Promised to people")).toHaveText("−₹4,000");
  await page.screenshot(shot("money-map"));
  await page.goto("/plan");
  await expect(main(page).getByText("Free to lend today").locator("+ p")).toHaveText("₹11,000");
  await page.goto("/dashboard");
  await expect(main(page).locator("button[aria-expanded]").filter({ hasText: /^Can lend now/ })).toContainText("₹11,000");

  // The new loan form knows all of it, and still lets the user decide.
  const rahul = await api.insert("borrowers", { name: "Rahul" });
  await api.loan(rahul, "2000", day(-3), { p_model: "none" });
  await page.goto("/lending/loans/new");
  await page.getByLabel("Borrower").selectOption("Rahul");
  await page.getByLabel("Amount lent").fill("16000");
  await page.getByLabel("Date given").fill(day(0));
  await page.getByLabel("Interest per week").fill("100");
  await page.getByLabel("Repayment due date (optional)").fill(day(15));
  const check = main(page).getByRole("region", { name: "Before you lend" });
  await expect(check).toContainText("You can only lend ₹9,000 now.");
  await expect(check).toContainText("Your emergency reserve would drop to ₹2,000, instead of ₹5,000.");
  await expect(check).toContainText("Rahul already owes you ₹2,000. It would be ₹18,000.");
  await expect(check).toContainText("above your limit of ₹8,000");
  await expect(check).toContainText("they would owe ₹16,200, with ₹200 of interest.");
  await page.getByRole("button", { name: "Create loan" }).click();
  await expect(main(page).getByText("Owed today", { exact: true }).locator("+ p")).toHaveText("₹16,000");
});

test("a repayment entered twice is noticed before and after", async ({ page }) => {
  const api = await start(page);
  const loan = await api.loan(await api.insert("borrowers", { name: "Rahul" }), "3000", day(-10), { p_model: "none" });
  await api.repay(loan, "500", day(0));
  await page.goto(`/lending/loans/${loan}/repay`);
  await page.getByLabel("Amount").fill("500");
  await page.getByRole("button", { name: "Review" }).click();
  await expect(main(page).getByText(/is already recorded\. Save this only if they paid it twice\./)).toBeVisible();
  await page.getByRole("button", { name: "Record repayment" }).click();
  await expect(page).toHaveURL(`/lending/loans/${loan}`);
  await page.goto("/money");
  await expect(main(page).getByRole("heading", { name: "Worth a look (1)" })).toBeVisible();
  await expect(main(page).getByRole("link", { name: "Rahul paid the same amount 2 times on one day" })).toHaveAttribute("href", `/lending/loans/${loan}`);
  await page.getByRole("button", { name: /^It's fine/ }).click();
  await expect(main(page).getByText("Nothing looks wrong.")).toBeVisible();
});

test("activity: everything in one list, filtered, leading to each record", async ({ page }) => {
  const api = await start(page);
  const loan = await api.loan(await api.insert("borrowers", { name: "Rahul" }), "3000", day(-14), { p_model: "weekly_fixed", p_charge: "100" });
  await api.repay(loan, "700", day(-1));
  await page.goto("/activity");
  await expect(main(page).getByRole("link", { name: /Income: Salary.*\+₹20,000/ })).toBeAttached();
  await expect(main(page).getByRole("link", { name: /Lent: Rahul.*−₹3,000/ })).toBeAttached();
  await page.getByLabel("What").selectOption("Repayment");
  await page.getByRole("button", { name: "Show" }).click();
  await expect(main(page).getByRole("listitem")).toHaveCount(1);
  await main(page).getByRole("link", { name: /Repayment: Rahul.*\+₹700/ }).click();
  await expect(page).toHaveURL(`/lending/loans/${loan}`);
  await page.goto("/activity?min=5000");
  await expect(main(page).getByRole("listitem")).toHaveCount(1);
  await page.goto("/activity?from=2020-01-01&to=2020-01-02");
  await expect(main(page).getByText("Nothing matches")).toBeVisible();
});

test("a borrower isn't judged before there is enough to go by", async ({ page }) => {
  const api = await start(page);
  const rahul = await api.insert("borrowers", { name: "Rahul" });
  for (const [n, paid] of [-20, -20, -10].entries()) {
    const loan = await api.loan(rahul, String(100 + n), day(-30), { p_model: "none", p_due: day(-20) });
    await api.repay(loan, String(100 + n), day(paid));
    await page.goto(`/lending/borrowers/${rahul}`);
    await expect(main(page).getByText(["Too early to say: 1 of 1 loan paid by the due date.", "Too early to say: 2 of 2 loans paid by the due date.", "Sometimes pays late: 2 of 3 loans paid by the due date."][n])).toBeVisible();
  }
  await expect(figure(page, "Late on average")).toHaveText("10 days");
});

test("the money pages are accessible on a desktop", async ({ page }) => {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  await seedYear(email);
  await seedMoney(email);
  await checkPages(page, { "/money": "money-map-desktop", "/activity": "activity-desktop" });
});
