import { expect, test, type Page } from "@playwright/test";
import { apiFor, checkPages, day, login, shot } from "./helpers";

const main = (page: Page) => page.getByRole("main");

test("owing: added by name, paid back in parts, and never part of lending", async ({ page }) => {
  await login(page, { url: "/login?next=%2Fowing" });
  await expect(main(page).getByText("Nobody owes you anything")).toBeVisible();
  await page.getByRole("link", { name: "Add someone" }).click();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("Enter a name")).toBeVisible();
  await page.getByLabel("Who owes you?").fill("Kiran");
  await page.getByLabel("How much?").fill("40,000");
  await page.getByLabel("Since").fill(day(-90));
  await page.getByLabel("They'll pay by (optional)").fill(day(5));
  await page.getByLabel("What was it for? (optional)").fill("Bike repair");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(main(page).getByRole("heading", { level: 1, name: "Kiran" })).toBeVisible();
  const left = main(page).getByText("Still owes you", { exact: true }).locator("+ p");
  await expect(left).toHaveText("₹40,000"); // after 90 days

  await page.getByLabel("They paid me").fill("50000");
  await page.getByRole("button", { name: "Save payment" }).click();
  await expect(main(page).getByText(/is more than the 40000\.00 owed/)).toBeVisible();
  await page.getByLabel("They paid me").fill("15000");
  await page.getByRole("button", { name: "Save payment" }).click();
  await expect(main(page).getByText("Saved. ₹25,000 is left.")).toBeVisible();
  await expect(left).toHaveText("₹25,000");
  await page.screenshot(shot("owing"));

  // Lending knows nothing of it. The calendar and the plan do, because the money is expected.
  await page.goto("/lending");
  await expect(main(page).getByText("No loans yet")).toBeVisible();
  await expect(main(page).getByText("Kiran")).toHaveCount(0);
  await page.goto("/plan");
  await expect(main(page).getByText(/^Next: ₹25,000 on .*, from Kiran\.$/)).toBeVisible();
  await page.goto("/dashboard");
  await expect(main(page).getByRole("link", { name: /Kiran.*Bike repair.*₹25,000/ })).toBeAttached();

  await page.goto("/owing");
  await main(page).getByRole("link", { name: /Kiran/ }).click();
  await page.getByRole("button", { name: "Paid me everything" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Yes, I got ₹25,000" }).click();
  await expect(main(page).getByText("All settled", { exact: true })).toBeVisible();
  await page.goto("/owing");
  await expect(main(page).getByText("Everyone has paid you back.")).toBeVisible();
  await expect(main(page).getByRole("heading", { name: "Settled (1)" })).toBeVisible();
});

test("owing: corrected, let go of and deleted, always back on its own page", async ({ page }) => {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  const api = await apiFor(email);
  const owe = (person: string, amount: string) => api.rpc("create_owing", { p_request_id: crypto.randomUUID(), p_person: person, p_amount: amount, p_on: day(-20) });
  const id = await owe("Kiran", "500");
  await api.repay(id, "100", day(-1));
  await page.goto(`/lending/loans/${id}`);
  await expect(page).toHaveURL(`/owing/${id}`);
  await page.getByRole("link", { name: /^Correct ₹100/ }).click();
  await page.getByLabel("Amount").fill("200");
  await page.getByLabel("Reason for this change").first().fill("Typo");
  await page.getByRole("button", { name: "Review" }).first().click();
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(page).toHaveURL(`/owing/${id}`);
  await expect(main(page).getByText("Still owes you", { exact: true }).locator("+ p")).toHaveText("₹300");
  await page.getByRole("button", { name: "Let it go" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Yes, let it go" }).click();
  await expect(main(page).getByText("All settled", { exact: true })).toBeVisible();

  const wrong = await owe("Mistake", "10");
  await page.goto(`/owing/${wrong}`);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL("/owing");
});

test("a loan can have 0 as its interest", async ({ page }) => {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  await (await apiFor(email)).insert("borrowers", { name: "Rahul" });
  for (const percent of [false, true]) {
    await page.goto("/lending/loans/new");
    await page.getByLabel("Borrower").selectOption("Rahul");
    await page.getByLabel("Amount lent").fill("900");
    await page.getByLabel("Date given").fill(day(-30));
    if (percent) await page.getByRole("radio", { name: "% of principal" }).click();
    await page.getByLabel(percent ? "Percentage per week" : "Interest per week").fill("0");
    await page.getByRole("button", { name: "Create loan" }).click();
    await expect(main(page).getByText("No charges")).toBeVisible();
    await expect(main(page).getByText("Owed today", { exact: true }).locator("+ p")).toHaveText("₹900");
  }
});

test("the owing pages are accessible on a desktop", async ({ page }) => {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  const id = await (await apiFor(email)).rpc("create_owing", { p_request_id: crypto.randomUUID(), p_person: "Kiran", p_amount: "500", p_on: day(-20), p_due: day(-1), p_notes: "Lunch" });
  await checkPages(page, { "/owing": "owing-list", [`/owing/${id}`]: "", [`/owing/${id}/edit`]: "", "/owing/new": "owing-new", "/pocket": "" });
});
