import { expect, test, type Page } from "@playwright/test";
import { apiFor, day, figure, login, monthName, seedMoney, shot } from "./helpers";

/** A signed-in user with Income & Expenses turned on. */
async function start(page: Page) {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  const api = await apiFor(email);
  await api.update("profiles", api.userId, { expenses_enabled: true });
  return { api, email };
}
const confirm = async (page: Page, trigger: string) => {
  await page.getByRole("button", { name: trigger, exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: trigger, exact: true }).click();
};

test("investments: add, update the value, edit and delete", async ({ page, browser }) => {
  await login(page, { url: "/login?next=%2Finvestments" });
  await expect(page.getByRole("main").getByText("No investments yet")).toBeVisible();
  await page.getByRole("link", { name: "Add investment" }).click();
  await page.getByLabel("Name").fill("Index fund");
  await page.getByLabel("Category").selectOption("Mutual Funds");
  await page.getByLabel("Amount invested").fill("50,000");
  await page.getByLabel("Purchase date").fill(day(1));
  await page.getByRole("button", { name: "Add investment" }).click();
  await expect(page.getByRole("main").getByText("The date can't be in the future")).toBeVisible();
  await expect(page.getByLabel("Category")).toHaveValue("mutual_funds");
  await page.getByLabel("Purchase date").fill(day(-400));
  await page.getByRole("button", { name: "Add investment" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Index fund" })).toBeVisible();
  await expect(figure(page, "Profit or loss")).toHaveText("₹0 (0.0%)"); // no value entered

  await page.getByLabel("Current value").fill("61,250.50");
  await page.getByRole("button", { name: "Update value" }).click();
  await expect(page.getByRole("main").getByText("Value updated.")).toBeVisible();
  await expect(figure(page, "Profit or loss")).toHaveText("+₹11,250.50 (+22.5%)");
  await expect(page.getByRole("heading", { name: "Earlier values" })).toBeVisible();

  const address = page.url();
  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Amount invested").fill("70000");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(figure(page, "Profit or loss")).toHaveText("−₹8,749.50 (−12.5%)");

  const other = await (await browser.newContext()).newPage();
  await login(other);
  await expect(other).toHaveURL("/dashboard");
  for (const suffix of ["", "/edit"]) {
    await other.goto(address + suffix);
    await expect(other.getByRole("heading", { name: "Page not found" })).toBeVisible();
  }

  // A form left open in another tab can't pretend to change something that is gone.
  const tab = await page.context().newPage();
  await tab.goto(`${address}/edit`);
  await confirm(page, "Delete investment");
  await expect(page.getByRole("main").getByText("No investments yet")).toBeVisible();
  await tab.getByRole("button", { name: "Save changes" }).click();
  await expect(tab.getByText("This has been deleted, so it can't be changed.")).toBeVisible();
});

test("income and expenses stay out of the way until they are turned on", async ({ page }) => {
  await login(page, { url: "/login?next=%2Fincome-expenses%2Fexpenses%2Fnew" });
  await expect(page.getByRole("main").getByText("This section is off")).toBeVisible();
  await expect(page.getByLabel("Amount")).toHaveCount(0);
  await page.goto("/analytics?view=expenses");
  const sections = page.getByRole("navigation", { name: "Section" });
  await expect(sections.getByRole("link", { name: "Savings" })).toHaveAttribute("aria-current", "page");
  await expect(sections.getByRole("link", { name: "Income & Expenses" })).toHaveCount(0);

  await page.goto("/settings");
  await page.getByLabel("Show Income & Expenses").check();
  await page.getByRole("button", { name: "Save settings" }).click();
  await page.getByRole("navigation", { name: "Main" }).first().getByRole("link", { name: "Income & Expenses" }).click();
  await expect(page.getByRole("main").getByText(`Nothing recorded in ${monthName(day(0))}`)).toBeVisible();
});

test("expenses: record, budget, edit and look back", async ({ page, browser }) => {
  await start(page);
  await page.goto("/income-expenses");
  await page.getByRole("link", { name: "Add expense" }).click();
  await page.getByLabel("Amount").fill("350.50");
  await page.getByRole("button", { name: "Add expense" }).click();
  await expect(page.getByRole("main").getByText("Choose from the list")).toBeVisible();
  await page.getByLabel("Category").selectOption("Food");
  await page.getByLabel("Note").fill("Groceries");
  await page.getByRole("button", { name: "Add expense" }).click();
  const entry = page.getByRole("link", { name: /Food.*Groceries/ });
  await expect(entry).toContainText("−₹350.50");

  await page.getByRole("link", { name: "Budgets" }).click();
  await page.getByLabel("All spending").fill("1,000");
  await page.getByLabel("Food").fill("abc");
  await page.getByRole("button", { name: "Save budgets" }).click();
  await expect(page.getByRole("main").getByText("Enter an amount above zero")).toBeVisible();
  await expect(page.getByLabel("All spending")).toHaveValue("1,000");
  await page.getByLabel("Food").fill("300");
  await page.getByRole("button", { name: "Save budgets" }).click();
  await expect(page.getByRole("main").getByText("₹350.50 of ₹1,000 spent")).toBeVisible();
  await expect(page.getByRole("main").getByText("₹50.50 over the ₹300 budget")).toBeVisible();

  // Moved to last month, it leaves this month's totals. The budget didn't exist back then.
  await entry.click();
  await expect(page).toHaveURL(/\/expenses\/[\w-]{36}$/);
  const address = page.url();
  await page.getByLabel("Date").fill(day(-31));
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(entry).toBeVisible();
  await expect(page.getByRole("heading", { name: "Budget" })).toHaveCount(0);
  await page.getByRole("link", { name: "This month" }).click();
  await expect(page.getByRole("main").getByText("₹300 left of ₹300")).toBeVisible();
  await expect(page.getByRole("button", { name: "Next month" })).toBeDisabled();

  const other = await (await browser.newContext()).newPage();
  await start(other);
  await other.goto(address);
  await expect(other.getByRole("heading", { name: "Page not found" })).toBeVisible();

  await page.goto(address);
  await confirm(page, "Delete expense");
  await expect(page.getByRole("main").getByText("Nothing recorded in")).toBeVisible();
});

test("categories: add, rename, archive and delete", async ({ page }) => {
  const { api } = await start(page);
  const food = (await api.rpc("categories_overview", {})).find((c: { name: string }) => c.name === "Food").id;
  await api.insert("expenses", { category_id: food, amount: "10", spent_on: day(0) });
  await page.goto("/income-expenses/categories");
  const add = async (name: string) => {
    await page.getByLabel("New category").fill(name);
    await page.getByRole("button", { name: "Add", exact: true }).click();
  };
  await add(" food ");
  await expect(page.getByRole("main").getByText("You already have a category with that name")).toBeVisible();
  await add("Pets");
  await expect(page.getByRole("main").getByText("Category added.")).toBeVisible();
  await expect(page.getByLabel("New category")).toHaveValue("");
  await page.getByLabel("Name of Pets").fill("Pet care");
  await page.getByRole("button", { name: "Rename Pets" }).click();
  await page.getByRole("button", { name: "Delete Pet care" }).click();
  await expect(page.getByLabel("Name of Pet care")).toHaveCount(0);

  // One that has been used can only be archived, and then isn't offered any more.
  await expect(page.getByRole("button", { name: "Delete Food" })).toHaveCount(0);
  await page.getByRole("button", { name: "Archive Food" }).click();
  await expect(page.getByRole("button", { name: "Restore Food" })).toBeVisible();
  await page.goto("/income-expenses/expenses/new");
  await expect(page.getByLabel("Category").getByRole("option", { name: "Travel" })).toHaveCount(1);
  await expect(page.getByLabel("Category").getByRole("option", { name: "Food" })).toHaveCount(0);
});

test("income recorded on its own is saved from without being counted twice", async ({ page }) => {
  await start(page);
  await page.goto("/income-expenses/income/new");
  await page.getByLabel("Amount").fill("45,000");
  await page.getByLabel("Date received").fill(day(-1));
  await page.getByRole("button", { name: "Add income" }).click();
  await expect(page.getByRole("link", { name: /Salary/ })).toContainText("+₹45,000");
  await page.goto("/savings");
  await expect(page.getByRole("main").getByText("You save 0.0% of the income")).toBeVisible();

  await page.getByRole("link", { name: "Allocate income" }).click();
  await page.getByRole("link", { name: /Salary/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Save from income" })).toBeVisible();
  await expect(page.getByLabel("Income received")).toHaveCount(0);
  await page.getByLabel("Amount to save").fill("9,000");
  await expect(figure(page, "Available to spend")).toHaveText("₹36,000");
  await expect(figure(page, "Savings rate")).toHaveText("20.0%");
  await page.getByRole("button", { name: "Save allocation" }).click();
  await expect(page).toHaveURL("/savings");
  await expect(figure(page, "Recorded income")).toHaveText("₹45,000");
  await expect(page.getByRole("main").getByText("You save 20.0% of the income")).toBeVisible();

  // The savings entry leaves the income alone, and the income can't go while part of it is saved.
  await page.getByRole("link", { name: /Saved from ₹45,000 income/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Edit savings entry" })).toBeVisible();
  await expect(page.getByLabel("Income received")).toHaveCount(0);
  await page.getByRole("link", { name: "₹45,000 income" }).click();
  await expect(page.getByRole("main").getByText("₹9,000 of this income is in your savings.")).toBeVisible();
  await confirm(page, "Delete income");
  await expect(page.getByRole("alertdialog").getByText("Part of this income is in your savings.")).toBeVisible();
});

test("recurring entries: added when due, paused, resumed and deleted", async ({ page }) => {
  await start(page);
  await page.goto("/income-expenses/recurring");
  await page.getByRole("link", { name: "Add recurring entry" }).click();
  await page.getByLabel("Amount").fill("799");
  await page.getByLabel("Category").selectOption("Subscriptions");
  await page.getByLabel("Description").fill("Music");
  await page.getByLabel("Repeats").selectOption("Every week");
  await page.getByLabel("First date").fill(day(-3));
  await page.getByRole("button", { name: "Add recurring entry" }).click();
  await expect(page.getByRole("main").getByText("Choose today or a later date")).toBeVisible();
  await page.getByLabel("First date").fill(day(0));
  await page.getByRole("button", { name: "Add recurring entry" }).click();
  const rule = page.getByRole("link", { name: /Music/ });
  await expect(rule).toContainText(/Subscriptions · Next on/);

  // Today's entry is there already, once, however many pages are opened.
  await page.goto("/income-expenses");
  await expect(page.getByRole("link", { name: /Subscriptions.*Recurring · Music/ })).toHaveCount(1);

  await page.goto("/income-expenses/recurring");
  await rule.click();
  await confirm(page, "Pause");
  await expect(rule).toContainText("Paused");
  await rule.click();
  await confirm(page, "Resume");
  await expect(rule).toContainText("Next on");
  await rule.click();
  await confirm(page, "Delete");
  await expect(page.getByRole("main").getByText("No recurring entries")).toBeVisible();
  await page.goto("/income-expenses");
  await expect(page.getByRole("link", { name: /Subscriptions.*Music/ })).toHaveCount(1);
});

test("investments and spending appear on the dashboard and in analytics", async ({ page }) => {
  const { email } = await start(page);
  await seedMoney(email);
  await page.goto("/dashboard");
  await expect(figure(page, "Invested")).toHaveText("₹1,75,000");
  await expect(figure(page, "Profit or loss")).toHaveText("+₹17,100.75 (+9.8%)");
  await page.goto("/investments");
  await expect(page.getByRole("link", { name: /Company shares/ })).toContainText("−₹3,750 (−9.4%)");
  await page.screenshot(shot("investments"));
  await page.goto("/income-expenses");
  await page.screenshot(shot("money"));
  await page.goto("/analytics?view=investments");
  await expect(page.getByRole("main").getByText("₹25,000 invested · +₹6,800 (+27.2%)")).toBeVisible();
  await page.goto("/analytics?view=expenses&months=12");
  await expect(page.getByRole("slider", { name: "Income and expenses, by month" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Spending by category" })).toBeVisible();
  await page.screenshot(shot("analytics-money"));
});

