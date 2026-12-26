import { expect, test } from "@playwright/test";
import { apiFor, day, figure, login, seedYear, shot, WEEKLY } from "./helpers";

const start = async (page: Parameters<typeof login>[0], url: string) => {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  return { email, open: () => page.goto(url) };
};

test("collections: scheduled, received, edited and removed without touching the loan", async ({ page, browser }) => {
  const { email, open } = await start(page, "/collections?view=month");
  await open();
  await expect(page.getByRole("main").getByText("Nothing to collect yet")).toBeVisible();
  const api = await apiFor(email);
  const borrower = await api.insert("borrowers", { name: "Rahul" });
  const loan = await api.loan(borrower, "5000", day(-15), WEEKLY);
  await open();
  await expect(page.getByRole("heading", { name: "No date set" })).toBeVisible();

  // Schedule part of it for today.
  await page.goto(`/lending/loans/${loan}`);
  await page.getByRole("link", { name: "Schedule collection" }).click();
  await expect(page.getByLabel("Loan", { exact: true })).toHaveValue(loan);
  await page.getByLabel("Amount expected").fill("2,500");
  await page.getByLabel("Note").fill("Promised on the phone");
  await page.getByRole("button", { name: "Schedule collection" }).click();
  await expect(page).toHaveURL(`/lending/loans/${loan}`);
  await expect(page.getByRole("main").getByText("Promised on the phone")).toBeVisible();

  await page.goto("/collections?view=day");
  await expect(figure(page, "Expected")).toHaveText("₹2,500");
  await expect(page.getByRole("heading", { name: "No date set" })).toHaveCount(0);
  await page.getByRole("link", { name: "Record repayment" }).click();
  await page.getByLabel("Amount").fill("1000");
  await page.getByRole("button", { name: "Review" }).click();
  await page.getByRole("button", { name: "Record repayment" }).click();
  await expect(page).toHaveURL(`/lending/loans/${loan}`);
  await page.goto("/collections?view=day");
  await expect(figure(page, "Already received")).toHaveText("₹1,000");
  await expect(page.getByRole("main").getByText("₹1,000 of ₹2,500 received")).toBeVisible();
  await expect(page.getByRole("main").getByText("₹1,000 charges, ₹0 principal")).toBeVisible();

  // Another day shows nothing, and "Today" comes back.
  await page.getByRole("link", { name: "Next day" }).click();
  await expect(page.getByRole("main").getByText("No payments are expected in this period.")).toBeVisible();
  await page.getByRole("link", { name: "Today" }).click();

  // The due date is a limit for scheduled amounts.
  await page.getByRole("link", { name: "Edit" }).click();
  await expect(page).toHaveURL(/\/collections\/[\w-]{36}/);
  const address = page.url();
  await page.goto(`/lending/loans/${loan}/edit`);
  await page.getByLabel("Repayment due date").fill(day(5));
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(`/lending/loans/${loan}`);
  await page.goto(address);
  await page.getByLabel("Expected on").fill(day(9));
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("main").getByText("Everything on this loan is due by")).toBeVisible();

  const other = await (await browser.newContext()).newPage();
  await login(other);
  await expect(other).toHaveURL("/dashboard");
  await other.goto(address);
  await expect(other.getByRole("heading", { name: "Page not found" })).toBeVisible();

  await page.getByRole("button", { name: "Delete collection" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete collection" }).click();
  await expect(page).toHaveURL("/collections");
  await page.goto(`/lending/loans/${loan}`);
  await expect(figure(page, "Charges collected")).toHaveText("₹1,000");
});

test("reminders: create, notify, snooze, complete, reopen and delete", async ({ page }) => {
  const { email } = await start(page, "/reminders");
  const api = await apiFor(email);
  const borrower = await api.insert("borrowers", { name: "Rahul" });
  const loan = await api.loan(borrower, "5000", day(-15), WEEKLY);

  await page.goto(`/reminders/new?loan=${loan}`);
  await expect(page.getByLabel("Title")).toHaveValue("Collect from Rahul");
  await page.getByLabel("Title").fill("");
  await page.getByLabel("Priority").selectOption("high");
  await page.getByRole("button", { name: "Create reminder" }).click();
  await expect(page.getByRole("main").getByText("Enter a title")).toBeVisible();
  await expect(page.getByLabel("Priority")).toHaveValue("high");
  await expect(page.getByLabel("Notify me")).toBeChecked();
  await page.getByLabel("Title").fill("Collect from Rahul");
  await page.getByRole("button", { name: "Create reminder" }).click();
  await expect(page).toHaveURL(`/lending/loans/${loan}`);
  await expect(page.getByRole("link", { name: "Collect from Rahul" })).toBeVisible();

  // It is due today, so it is announced once.
  const bell = page.getByRole("link", { name: /^Notifications/ }).first();
  await expect(bell).toHaveAccessibleName("Notifications, 1 unread");
  await bell.click();
  await page.getByRole("button", { name: /Collect from Rahul/ }).click();
  await expect(page).toHaveURL("/reminders");
  await expect(bell).toHaveAccessibleName("Notifications");

  // Snoozing hides it until tomorrow.
  await expect(page.getByRole("heading", { name: "Today (1)" })).toBeVisible();
  await page.getByRole("button", { name: "More for Collect from Rahul" }).click();
  await page.getByRole("menuitem", { name: "Snooze until tomorrow" }).click();
  await expect(page.getByRole("main").getByText(/^Snoozed until .* 9:00 am\.$/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Upcoming (1)" })).toBeVisible();

  // Completing it leaves the loan exactly as it was.
  await page.getByRole("button", { name: "Complete: Collect from Rahul" }).click();
  await expect(page.getByRole("main").getByText("Reminder completed.")).toBeVisible();
  await expect(page.getByRole("main").getByText("You're all caught up")).toBeVisible();
  await page.goto(`/lending/loans/${loan}`);
  await expect(page.getByRole("main").getByText("Owed today", { exact: true }).locator("+ p")).toHaveText("₹7,000");

  await page.goto("/reminders");
  await page.getByText("Done", { exact: true }).click();
  await page.getByRole("button", { name: "Reopen: Collect from Rahul" }).click();
  await expect(page.getByRole("heading", { name: "Today (1)" })).toBeVisible();

  // Make it repeat, then complete one occurrence.
  await page.getByRole("button", { name: "More for Collect from Rahul" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByLabel("Repeat").selectOption("weekly");
  await page.getByLabel("Time").fill("23:59");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("main").getByText(/11:59 pm · Repeats every week · Rahul/)).toBeVisible();
  await page.getByRole("button", { name: "Complete: Collect from Rahul" }).click();
  await expect(page.getByRole("main").getByText(/Reminder completed\. It's next due on/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Upcoming (1)" })).toBeVisible();

  await page.getByRole("button", { name: "More for Collect from Rahul" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Delete reminder" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete reminder" }).click();
  await expect(page).toHaveURL("/reminders");
  await expect(page.getByRole("main").getByText("You're all caught up")).toBeVisible();
});

test("notifications can be turned off", async ({ page }) => {
  const { email } = await start(page, "/settings");
  const api = await apiFor(email);
  await api.insert("reminders", { title: "One", due_on: day(-1) });
  await api.insert("reminders", { title: "Two", due_on: day(0) });
  await page.goto("/notifications");
  const bell = page.getByRole("link", { name: /^Notifications/ }).first();
  await expect(bell).toHaveAccessibleName("Notifications, 2 unread");
  await page.getByRole("button", { name: "Mark all as read" }).click();
  await expect(bell).toHaveAccessibleName("Notifications");
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByLabel("Reminders that are due").uncheck();
  await page.getByRole("button", { name: "Save notifications" }).click();
  await expect(page.getByRole("main").getByText("Notification settings saved.")).toBeVisible();
  await expect(page.getByLabel("Reminders that are due")).not.toBeChecked();
  await api.insert("reminders", { title: "Three", due_on: day(0) });
  await page.goto("/dashboard");
  await expect(bell).toHaveAccessibleName("Notifications");
});

test("dashboard: useful when empty, complete when not, and clear about where its balance comes from", async ({ page }) => {
  const email = await login(page);
  await expect(page.getByRole("main").getByText("Nothing saved yet.")).toBeVisible();
  await expect(page.getByRole("main").getByText("No loans yet.")).toBeVisible();
  await page.screenshot(shot("dashboard-empty"));

  await seedYear(email);
  await page.goto("/dashboard");
  await expect(figure(page, "Savings rate")).toHaveText("24.6%");
  await expect(figure(page, "Active goals")).toHaveText("2");
  await expect(figure(page, "Principal lent")).toHaveText("₹40,000");
  await expect(figure(page, "Overdue loans")).toHaveText("1");
  await expect(page.getByRole("link", { name: "Call Meera about the overdue loan" })).toBeVisible();
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/bank balance|recent transactions/i);
  await expect(page.getByRole("main").getByText("This is worked out from your records, not from a bank.")).toBeAttached();
  await page.screenshot(shot("dashboard-full"));

  for (const name of ["Add savings", "Allocate income", "Create savings goal", "Create loan", "Record repayment", "Add borrower", "Add investment", "Create reminder"]) {
    await page.goto("/dashboard");
    await page.getByRole("navigation", { name: "Quick actions" }).getByRole("link", { name }).click();
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(/Welcome|not found/);
  }
});

test("analytics: charts can be read by pointer, keyboard and table", async ({ page }) => {
  const { email } = await start(page, "/analytics");
  await page.goto("/analytics");
  await expect(page.getByRole("main").getByText("Nothing recorded in these months.").first()).toBeVisible();
  await seedYear(email);
  await page.goto("/analytics?view=savings&months=12");
  const chart = page.getByRole("slider", { name: "Contributions and withdrawals, by month" });
  const latest = await chart.getAttribute("aria-valuetext");
  await chart.focus();
  await page.keyboard.press("Home");
  await expect(chart).not.toHaveAttribute("aria-valuetext", latest!);
  await expect(chart).toHaveAttribute("aria-valuenow", "1");
  await page.keyboard.press("End");
  await expect(chart).toHaveAttribute("aria-valuetext", latest!);
  const box = (await chart.boundingBox())!;
  await page.mouse.move(box.x + 3, box.y + 20);
  await expect(chart).toHaveAttribute("aria-valuenow", "1");
  await page.mouse.move(0, 0);
  await expect(chart).toHaveAttribute("aria-valuenow", "12");
  await page.getByText("Show as table").first().click();
  await expect(page.getByRole("table").first().getByRole("row")).toHaveCount(13);
  await page.getByText("Show as table").first().click();
  await page.screenshot(shot("analytics-savings"));

  await page.getByRole("link", { name: "6 months" }).click();
  await expect(chart).toHaveAttribute("aria-valuemax", "6");
  await page.getByRole("navigation", { name: "Section" }).getByRole("link", { name: "Lending" }).click();
  await expect(page).toHaveURL("/analytics?view=lending&months=6");
  await expect(page.getByRole("row", { name: /Meera Nair/ })).toContainText("₹10,000");
  await page.goto("/analytics?view=lending&months=12");
  await page.screenshot(shot("analytics-lending"));
  await expect(page.getByRole("main").getByText(/export|download|csv|pdf/i)).toHaveCount(0);
});

