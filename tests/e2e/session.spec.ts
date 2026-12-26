import { expect, test, type Page } from "@playwright/test";
import { figure, freshEmail, login, PASSWORD, renewals } from "./helpers";

/** What the stand-in accepts as the secret part of an emailed link. Each works once. */
const secret = (email: string) => Buffer.from(email).toString("base64url");
const emailLink = (email: string, type: string) => `/auth/confirm?token_hash=link-${secret(email)}&type=${type}`;

async function signUp(page: Page) {
  const email = freshEmail();
  await page.goto("/signup");
  await page.getByLabel("Name").fill("Asha");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirm password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Check your email for a confirmation link.")).toBeVisible();
  return email;
}
const logOut = async (page: Page) => {
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL("/login");
};

test("the confirmation link signs the user in, on any device, and works once", async ({ page, browser }) => {
  const email = await signUp(page);
  const phone = await (await browser.newContext()).newPage();
  await phone.goto(emailLink(email, "email"));
  await expect(phone).toHaveURL("/dashboard");
  await page.goto(emailLink(email, "email"));
  await expect(page).toHaveURL("/login?notice=link");
  await expect(page.getByText("already used")).toBeVisible();
});

test("the standard Supabase confirmation link works in the browser used to sign up", async ({ page }) => {
  const email = await signUp(page);
  await page.goto(`/auth/confirm?code=code-${secret(email)}`);
  await expect(page).toHaveURL("/dashboard");
});

test("a reset link leads to a new password, which replaces the old one", async ({ page }) => {
  const email = freshEmail();
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText("If that address has an account, a reset link is on its way.")).toBeVisible();
  await page.goto(emailLink(email, "recovery"));
  await expect(page).toHaveURL("/reset-password");
  await page.getByLabel("New password", { exact: true }).fill("a brand new one");
  await page.getByLabel("Confirm new password").fill("a brand new one");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page).toHaveURL("/dashboard");
  await logOut(page);
  await login(page, { email });
  await expect(page.getByText("Incorrect email or password.")).toBeVisible();
  await login(page, { email, password: "a brand new one" });
  await expect(page).toHaveURL("/dashboard");
});

test("a session that is running out is renewed without the user noticing", async ({ page }) => {
  // The stand-in gives these users sessions that are always about to end.
  const email = await login(page, { email: `short-${freshEmail()}`, url: "/login?next=%2Fsavings%2Fadd" });
  await expect(page).toHaveURL("/savings/add");
  await page.getByLabel("Amount").fill("500");
  await page.getByRole("button", { name: "Add savings" }).click();
  await expect(page).toHaveURL("/savings");
  await expect(figure(page, "Total contributions")).toHaveText("₹500");
  await page.getByRole("link", { name: "Goals" }).first().click();
  await expect(page.getByText("No goals yet")).toBeVisible();
  expect(await renewals(email)).toBeGreaterThan(2);
});

test("changing the password signs out other devices", async ({ page, browser }) => {
  const email = await login(page, { url: "/login?next=%2Fsettings" });
  await expect(page).toHaveURL("/settings");
  const other = await (await browser.newContext()).newPage();
  await login(other, { email });
  await expect(other).toHaveURL("/dashboard");
  await page.getByLabel("Current password").fill(PASSWORD);
  await page.getByLabel("New password", { exact: true }).fill("a brand new one");
  await page.getByLabel("Confirm new password").fill("a brand new one");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Password changed.")).toBeVisible();
  await other.goto("/savings");
  await expect(other).toHaveURL(/\/login/);
  await page.goto("/savings");
  await expect(page.getByText("No savings yet")).toBeVisible();
});
