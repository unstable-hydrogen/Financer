import { expect, test, type Page } from "@playwright/test";
import { apiFor, day, figure, login, shot, WEEKLY } from "./helpers";

test("savings: allocate, add, withdraw, correct and delete", async ({ page }) => {
  await login(page, { url: "/login?next=%2Fsavings" });
  await expect(page.getByRole("main").getByText("No savings yet")).toBeVisible();

  await page.getByRole("link", { name: "Allocate income" }).click();
  await page.getByLabel("Income received").fill("1,000");
  await page.getByLabel("Amount to save").fill("400");
  await expect(figure(page, "Available to spend")).toHaveText("₹600");
  await expect(figure(page, "Savings rate")).toHaveText("40.0%");
  await page.getByRole("button", { name: "Save allocation" }).click();
  await expect(page).toHaveURL("/savings");
  await expect(page.getByRole("main").getByText("You save 40.0% of the income")).toBeVisible();

  await page.getByRole("link", { name: "Add savings" }).click();
  await page.getByLabel("Amount").fill("0");
  await page.getByRole("button", { name: "Add savings" }).click();
  await expect(page.getByRole("main").getByText("Enter an amount above zero")).toBeVisible();
  await page.getByLabel("Amount").fill("1,00,000.50");
  await page.getByRole("button", { name: "Add savings" }).click();
  await expect(page).toHaveURL("/savings");
  await expect(figure(page, "Total contributions")).toHaveText("₹1,00,400.50");
  await expect(page.getByRole("main").getByText("You save 40.0% of the income")).toBeVisible();

  await page.getByRole("link", { name: "Withdraw" }).click();
  await page.getByLabel("Amount").fill("200000");
  await page.getByRole("button", { name: "Record withdrawal" }).click();
  await expect(page.getByRole("main").getByText("There isn't enough in unallocated savings")).toBeVisible();
  await expect(page.getByLabel("Amount")).toHaveValue("200000");
  await page.getByLabel("Amount").fill("400.50");
  await page.getByRole("button", { name: "Record withdrawal" }).click();
  await expect(page).toHaveURL("/savings");
  await page.screenshot(shot("savings"));

  await page.getByRole("link", { name: /Withdrawal/ }).click();
  await page.getByLabel("Amount").fill("400");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(figure(page, "Withdrawals")).toHaveText("₹400");
  await page.getByRole("link", { name: /Withdrawal/ }).click();
  await expect(page.getByRole("main").getByText("₹400.50 on")).toBeVisible(); // previous version
  await page.getByRole("button", { name: "Delete entry" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete entry" }).click();
  await expect(page).toHaveURL("/savings");
  await expect(figure(page, "Withdrawals")).toHaveText("₹0");
});

test("goals: create, fund, transfer, pause and cancel", async ({ page }) => {
  await login(page, { url: "/login?next=%2Fgoals" });
  await expect(page.getByRole("main").getByText("No goals yet")).toBeVisible();
  const create = async (name: string, starting: string) => {
    await page.goto("/goals/new");
    await page.getByLabel("Goal name").fill(name);
    await page.getByLabel("Target amount").fill("10000");
    await page.getByLabel("Starting amount").fill(starting);
    await page.getByLabel("Target date").fill(day(100));
    await page.getByRole("button", { name: "Create goal" }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  };
  await create("Laptop", "");
  await create("France trip", "2000");
  await expect(figure(page, "Remaining")).toHaveText("₹8,000");
  await expect(figure(page, "Every day")).toHaveText("₹80");

  await page.getByRole("link", { name: "Add savings" }).click();
  await page.getByLabel("Amount").fill("3000");
  await page.getByRole("button", { name: "Add savings" }).click();
  await expect(page.getByRole("progressbar", { name: "France trip: saved so far" })).toHaveText("50.0%");
  await page.screenshot(shot("goal"));

  // The form never opens with the same place twice, whichever way it is reached.
  await page.goto("/savings/transfer");
  await expect(page.getByLabel("From", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("To", { exact: true })).not.toHaveValue("");
  await page.goBack();
  await page.getByRole("link", { name: "Transfer", exact: true }).click();
  await expect(page.getByLabel("From", { exact: true })).not.toHaveValue("");
  await expect(page.getByLabel("To", { exact: true })).toHaveValue("");
  await page.getByLabel("Amount").fill("1000");
  await page.getByLabel("To", { exact: true }).selectOption({ label: "Laptop (₹0 saved)" });
  await page.getByRole("button", { name: "Move money" }).click();
  await expect(page.getByRole("progressbar", { name: "France trip: saved so far" })).toHaveText("40.0%");

  await page.getByRole("button", { name: "Pause" }).click();
  await page.getByRole("button", { name: "Pause goal" }).click();
  await expect(page.getByRole("main").getByText("Paused", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Add savings" })).toHaveCount(0);

  await page.getByRole("button", { name: "Cancel goal" }).click();
  await expect(page.getByRole("alertdialog").getByText("₹4,000 will move to unallocated savings")).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel goal" }).click();
  await expect(page.getByRole("main").getByText("Cancelled", { exact: true })).toBeVisible();
  await page.goto("/savings");
  await expect(figure(page, "Not in a goal")).toHaveText("₹4,000");
  await expect(figure(page, "Withdrawals")).toHaveText("₹0");
  await expect(figure(page, "Total contributions")).toHaveText("₹5,000");
});

async function createLoan(page: Page) {
  await login(page, { url: "/login?next=%2Flending" });
  await expect(page.getByRole("main").getByText("No loans yet")).toBeVisible();
  await page.getByRole("link", { name: "Create loan" }).click();
  await page.getByLabel("Name").fill("Rahul");
  await expect(page.getByLabel(/Phone|Address/)).toHaveCount(0);
  await page.getByRole("button", { name: "Save and add loan" }).click();
  await expect(page.getByLabel("Borrower")).toHaveValue(/.+/);
  await page.getByLabel("Amount lent").fill("5000");
  await page.getByLabel("Date given").fill(day(-15));
  await expect(page.getByLabel("Interest per week")).toHaveValue("1000");
  await expect(page.getByRole("main").getByText("It doesn't check whether they're legal")).toBeVisible();
  await page.getByRole("button", { name: "Create loan" }).click();
  await expect(page.getByRole("main").getByText("Owed today")).toBeVisible();
}

/** The same loan, added through the API for tests about what happens afterwards. */
async function startWithLoan(page: Page) {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  const api = await apiFor(email);
  const loan = await api.loan(await api.insert("borrowers", { name: "Rahul" }), "5000", day(-15), WEEKLY);
  return { api, loan, url: `/lending/loans/${loan}` };
}
const owedOn = (page: Page) => page.getByRole("main").getByText("Owed today", { exact: true }).locator("+ p");

test("lending: the 5,000 loan from the brief, created and repaid", async ({ page }) => {
  await createLoan(page);
  const owed = owedOn(page);
  await expect(owed).toHaveText("₹7,000");

  await page.getByRole("link", { name: "Record repayment" }).click();
  await page.getByLabel("Amount").fill("7000.01");
  await page.getByRole("button", { name: "Review" }).click();
  await expect(page.getByRole("main").getByText("is more than the 7000.00 owed")).toBeVisible();
  await page.getByLabel("Amount").fill("3000");
  await page.getByRole("button", { name: "Review" }).click();
  const preview = page.getByRole("main").getByRole("status");
  await expect(preview).toContainText("Towards charges₹2,000");
  await expect(preview).toContainText("Towards principal₹1,000");
  await expect(preview).toContainText("Left after this₹4,000");
  await page.screenshot(shot("repayment"));
  // Changing a reviewed field requires another review.
  await page.getByLabel("Note").fill("Cash");
  await expect(page.getByRole("button", { name: "Record repayment" })).toHaveCount(0);
  await page.getByRole("button", { name: "Review" }).click();
  await page.getByRole("button", { name: "Record repayment" }).click();
  await expect(owed).toHaveText("₹4,000");
});

test("lending: a forgotten repayment re-splits the later one, and can be removed again", async ({ page }) => {
  const { api, loan, url } = await startWithLoan(page);
  await api.repay(loan, "3000", day(0));
  await page.goto(url);
  const owed = owedOn(page);
  const preview = page.getByRole("main").getByRole("status");
  await page.getByRole("link", { name: "Record repayment" }).click();
  await page.getByLabel("Amount").fill("1500");
  await page.getByLabel("Date").fill(day(-8));
  await page.getByLabel("Reason for this change").fill("Forgot this one");
  await page.getByRole("button", { name: "Review" }).click();
  await expect(preview.locator("dl")).toHaveCount(2);
  await page.getByRole("button", { name: "Record repayment" }).click();
  await expect(owed).toHaveText("₹2,500");
  await expect(page.getByRole("main").getByText("Forgot this one")).toBeVisible();
  await expect(page.getByRole("main").getByText(/Replaced: repayment of ₹3,000/)).toBeVisible();
  await page.screenshot(shot("loan"));

  await page.getByRole("link", { name: "Repayment", exact: true }).first().click();
  await page.locator("#remove-reason").fill("Not received");
  const removal = page.locator("form").filter({ has: page.locator("#remove-reason") });
  await removal.getByRole("button", { name: "Review" }).click();
  await removal.getByRole("button", { name: "Remove repayment" }).click();
  await expect(owed).toHaveText("₹4,000");
  await page.goto("/lending");
  await expect(figure(page, "Principal recovered")).toHaveText("₹1,000");
  await expect(figure(page, "Charges collected")).toHaveText("₹2,000");
  await page.screenshot(shot("lending"));
});

test("lending: more people can be added while creating a loan", async ({ page }) => {
  await startWithLoan(page);
  await page.goto("/lending/loans/new");
  for (const name of ["Priya", "Kiran"]) {
    await page.getByRole("link", { name: "Add a new person" }).click();
    await page.getByLabel("Name").fill(name);
    await page.getByRole("button", { name: "Save and add loan" }).click();
    await expect(page.getByLabel("Borrower").locator("option:checked")).toHaveText(name);
  }
  await expect(page.getByLabel("Borrower").getByRole("option")).toHaveText(["Choose a person", "Rahul", "Kiran", "Priya"]);
  await page.screenshot(shot("loan-new"));
});

test("lending: the circle shows principal and interest, with details of each charge", async ({ page }) => {
  const { api, loan, url } = await startWithLoan(page);
  await page.goto(url);
  const circle = page.getByRole("main").getByTestId("loan-circle");
  const details = page.getByRole("main").getByTestId("loan-circle-details");
  await expect(circle.locator("xpath=..")).toContainText("Total so far₹7,000");
  /** Points at the ring, a given part of the way round from the top. */
  const pointAt = async (part: number) => {
    await circle.scrollIntoViewIfNeeded();
    const box = (await circle.boundingBox())!;
    const [turn, radius] = [part * 2 * Math.PI, (box.width * 52) / 120];
    await page.mouse.move(box.x + box.width / 2 + radius * Math.sin(turn), box.y + box.height / 2 - radius * Math.cos(turn));
  };
  const shown = (iso: string) => `${iso.slice(8)} ${new Date(iso).toLocaleString("en-US", { month: "short", timeZone: "UTC" })} ${iso.slice(0, 4)}`;
  await pointAt(0.3);
  await expect(details).toContainText("Principal₹5,000");
  await expect(details).toContainText(`Given on${shown(day(-15))}`);
  await pointAt(0.78);
  await expect(details).toContainText(`Interest, charge 1₹1,000Added on${shown(day(-8))}`);
  await pointAt(0.93);
  await expect(details).toContainText(`Interest, charge 2₹1,000Added on${shown(day(-1))}`);
  await page.screenshot(shot("loan-circle"));
  await page.mouse.move(0, 0);
  await expect(details).toContainText("Point at or tap");
  // The keyboard reaches the same details, and a repayment changes what is left but not the total.
  await api.repay(loan, "3000", day(0));
  await page.reload();
  await expect(circle.locator("xpath=..")).toContainText("Total so far₹7,000₹4,000 left to pay");
  await page.getByRole("button", { name: /^Interest/ }).focus();
  await expect(details).toContainText("Paid₹2,000");
});

test("lending: a repayment locks the terms, but not the due date", async ({ page }) => {
  const { api, loan, url } = await startWithLoan(page);
  await api.repay(loan, "3000", day(0));
  await page.goto(url);
  await page.getByRole("link", { name: "Edit" }).click();
  await expect(page.getByRole("main").getByText("are locked because a repayment")).toBeVisible();
  await page.getByLabel("Repayment due date").fill(day(-1));
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("main").getByText("Overdue").first()).toBeVisible();
  await expect(owedOn(page)).toHaveText("₹4,000");
});

const upload = async (page: Page, name: string, content: Buffer) => {
  // Only in the page itself: while it loads, React keeps a second, hidden copy outside it.
  await page.getByRole("main").getByLabel("Add a document").setInputFiles({ name, mimeType: "application/pdf", buffer: content });
  await page.getByRole("button", { name: "Upload" }).click();
};

test("lending: paid in full closes a loan and moves it to the history", async ({ page }) => {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  const api = await apiFor(email);
  const [rahul, friend] = await Promise.all(["Rahul", "Kiran"].map((name) => api.insert("borrowers", { name })));
  const loan = await api.loan(rahul, "3000", day(-7), { p_model: "weekly_fixed", p_charge: "100" });
  const plain = await api.loan(friend, "40000", day(-90), { p_model: "none" });
  const main = page.getByRole("main");
  await page.goto("/lending");
  await expect(main.getByRole("heading", { name: /^History/ })).toHaveCount(0);

  await page.goto(`/lending/loans/${loan}`);
  await page.getByRole("button", { name: "Paid in full" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("₹3,000 of principal and ₹100 of interest");
  await dialog.getByRole("button", { name: "Yes, I got ₹3,100" }).click();
  await expect(owedOn(page)).toHaveText("₹0");
  await expect(main.getByText(/^Closed on /)).toBeVisible();
  await expect(page.getByRole("button", { name: "Paid in full" })).toHaveCount(0);
  await expect(main.getByRole("table")).toContainText("Repayment"); // nothing is erased

  // Something was paid after the page was opened, so the amount on it is out of date.
  await page.goto(`/lending/loans/${plain}`);
  await page.getByRole("button", { name: "Paid in full" }).click();
  await api.repay(plain, "10000", day(0));
  await dialog.getByRole("button", { name: "Yes, I got ₹40,000" }).click();
  await expect(dialog.getByText("The amount owed is now ₹30,000.")).toBeVisible();

  await page.goto("/lending");
  await expect(main.getByRole("heading", { name: "History (1)" })).toBeVisible();
  await expect(main.getByText("₹3,000 lent, and ₹100 of interest received.")).toBeVisible();
  await expect(main.locator(`a[href="/lending/loans/${loan}"]`)).toContainText("+₹100 interest");
  await expect(main.locator(`a[href="/lending/loans/${plain}"]`)).toContainText("₹30,000");
  await page.screenshot(shot("lending-history"));
});

test("loan documents are private", async ({ page, browser }) => {
  const { url } = await startWithLoan(page);
  await page.goto(url);
  await upload(page, "note.pdf", Buffer.from("%PDF-1.7 promissory note"));
  const document = (await page.getByRole("link", { name: "note.pdf" }).getAttribute("href"))!;
  expect((await page.request.get(document)).status()).toBe(200);

  // Someone else who knows the addresses gets nothing.
  const other = await (await browser.newContext()).newPage();
  await login(other);
  await expect(other).toHaveURL("/dashboard");
  for (const suffix of ["", "/edit", "/repay"]) {
    await other.goto(url + suffix);
    await expect(other.getByRole("heading", { name: "Page not found" })).toBeVisible();
  }
  expect((await other.request.get(document)).status()).toBe(404);
});

test("loan documents are checked, downloadable and removable", async ({ page }) => {
  await page.goto((await startWithLoan(page)).url);
  await upload(page, "fake.pdf", Buffer.from("<script>alert(1)</script>"));
  await expect(page.getByRole("main").getByText("Only PDF, JPEG, PNG and WebP files")).toBeVisible();
  await upload(page, "big.pdf", Buffer.concat([Buffer.from("%PDF-1.7"), Buffer.alloc(4 * 1024 * 1024)]));
  await expect(page.getByRole("main").getByText("smaller than 4 MB")).toBeVisible();
  await upload(page, "note.pdf", Buffer.from("%PDF-1.7 promissory note"));
  const link = page.getByRole("link", { name: "note.pdf" });
  await expect(link).toBeVisible();
  await expect(page.getByRole("main").getByText("Document added.")).toBeVisible();
  // The same file sent again, as after a lost connection, is not added twice.
  const again = page.waitForResponse((r) => r.request().method() === "POST" && r.ok());
  await upload(page, "note.pdf", Buffer.from("%PDF-1.7 promissory note"));
  await again;
  await page.reload();
  await expect(link).toHaveCount(1);
  const [download] = await Promise.all([page.waitForEvent("download"), link.click()]);
  expect(download.suggestedFilename()).toBe("note.pdf");

  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: "Delete document" }).click();
  await expect(link).toHaveCount(0);
  await page.getByRole("button", { name: "Delete loan" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete loan" }).click();
  await expect(page).toHaveURL("/lending");
});

test("a request that is sent twice is recorded once", async ({ page }) => {
  await login(page, { url: "/login?next=%2Fsavings%2Fadd" });
  await page.getByLabel("Amount").fill("500");
  const [request] = await Promise.all([
    page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/savings/add")),
    page.getByRole("button", { name: "Add savings" }).click(),
  ]);
  await expect(page).toHaveURL("/savings");
  // Send exactly the same request again, as a browser or network retry would.
  const headers = await request.allHeaders();
  const names = Object.keys(headers).filter((h) => !h.startsWith(":") && h !== "cookie" && h !== "content-length");
  const replay = await page.request.post(request.url(), {
    headers: Object.fromEntries(names.map((h) => [h, headers[h]])),
    data: request.postDataBuffer()!,
    maxRedirects: 0,
  });
  // This header is set only when the action ran and succeeded, so the retry really happened.
  const original = (await (await request.response())!.allHeaders())["x-action-redirect"];
  expect(original).toMatch(/^\/savings/);
  expect(replay.headers()["x-action-redirect"]).toBe(original);
  await page.reload();
  await expect(figure(page, "Total contributions")).toHaveText("₹500");
  await expect(page.getByRole("link", { name: /Savings added/ })).toHaveCount(1);
});

