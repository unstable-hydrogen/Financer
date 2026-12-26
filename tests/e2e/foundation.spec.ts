import { expect, test } from "@playwright/test";
import { login, PASSWORD } from "./helpers";

test("private pages send signed-out visitors to log in", async ({ page }) => {
  for (const path of ["/dashboard", "/lending/loans/x", "/settings", "/reset-password", "/not-a-page"]) {
    await page.goto(path);
    await expect(page).toHaveURL(`/login?next=${encodeURIComponent(path)}`);
  }
});

test("security headers are sent and the page runs under them", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  page.on("pageerror", (e) => problems.push(e.message));
  const first = await page.goto("/");
  const second = await page.request.get("/");
  const csp = first!.headers()["content-security-policy"];
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).not.toContain("unsafe-eval");
  expect(csp).not.toBe(second.headers()["content-security-policy"]); // new nonce every time
  expect(first!.headers()["x-content-type-options"]).toBe("nosniff");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.screenshot({ path: "playwright-report/shots/landing.png" });
  await page.waitForLoadState("networkidle");
  expect(problems).toEqual([]);
});

test("log in, reach the requested page, log out", async ({ page, context }) => {
  await login(page, { password: "wrong password" });
  await expect(page.getByText("Incorrect email or password.")).toBeVisible();
  await page.screenshot({ path: "playwright-report/shots/login.png" });

  await login(page, { url: "/login?next=%2Flending" });
  await expect(page).toHaveURL("/lending");
  const auth = (await context.cookies()).filter((c) => c.name.includes("auth-token"));
  expect(auth.length).toBeGreaterThan(0);
  expect(auth.every((c) => c.httpOnly && c.sameSite === "Lax")).toBe(true);

  await page.goto("/login");
  await expect(page).toHaveURL("/dashboard");
  await page.screenshot({ path: "playwright-report/shots/dashboard.png" });
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL("/login");
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
});

test("the next parameter cannot send users to another site", async ({ page }) => {
  await login(page, { url: "/login?next=%2F%2Fevil.test" });
  await expect(page).toHaveURL("/dashboard");
});

test("an invalid email link explains itself", async ({ page }) => {
  await page.goto("/auth/confirm?code=bad&next=//evil.test");
  await expect(page).toHaveURL("/login?notice=link");
  await expect(page.getByText("That link has expired")).toBeVisible();
});

test("sign-up validates input and never reveals whether an account exists", async ({ page }) => {
  await page.goto("/signup");
  await page.getByLabel("Name").fill("Asha");
  await page.getByLabel("Email").fill("asha@example.test");
  await page.getByLabel("Password", { exact: true }).fill("short");
  await page.getByLabel("Confirm password").fill("other");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator("#password-note")).toHaveText("Use at least 10 characters");
  await expect(page.getByLabel("Email")).toHaveValue("asha@example.test");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirm password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Check your email for a confirmation link.")).toBeVisible();
});

test("settings are saved and applied", async ({ page }) => {
  await login(page, { url: "/login?next=%2Fsettings" });
  const nav = page.getByRole("navigation", { name: "Main" }).first();
  await expect(nav.getByRole("link", { name: "Income & Expenses" })).toHaveCount(0);
  await page.getByLabel("Theme").selectOption("dark");
  await page.getByLabel("Date format").selectOption("DD/MM/YYYY");
  await page.getByLabel("Show Income & Expenses").check();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
  await expect(nav.getByRole("link", { name: "Income & Expenses" })).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(page.getByLabel("Date format")).toHaveValue("DD/MM/YYYY");
  await page.screenshot({ path: "playwright-report/shots/settings-dark.png", fullPage: true });
  await page.goto("/dashboard");
  await expect(page.getByRole("main").getByText(/^\d{2}\/\d{2}\/\d{4}$/)).toBeVisible();
});

test("changing the password requires the current one", async ({ page }) => {
  const email = await login(page, { url: "/login?next=%2Fsettings" });
  const change = async (current: string) => {
    await page.getByLabel("Current password").fill(current);
    await page.getByLabel("New password", { exact: true }).fill("a brand new one");
    await page.getByLabel("Confirm new password").fill("a brand new one");
    await page.getByRole("button", { name: "Change password" }).click();
  };
  await change("not the password");
  await expect(page.getByText("That password isn't correct")).toBeVisible();
  await change(PASSWORD);
  await expect(page.getByText("Password changed.")).toBeVisible();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL("/login");
  await login(page, { email, password: "a brand new one" });
  await expect(page).toHaveURL("/dashboard");
});

test("deleting an account requires the password and confirmation", async ({ page }) => {
  await login(page, { url: "/login?next=%2Fsettings" });
  const remove = async (password: string, confirm: string) => {
    await page.locator("#delete-password").fill(password);
    await page.locator("#delete-confirm").fill(confirm);
    await page.getByRole("button", { name: "Delete my account" }).click();
  };
  await remove(PASSWORD, "delete");
  await expect(page.locator("#delete-confirm-note")).toHaveText("Type DELETE to confirm");
  await remove("wrong", "DELETE");
  await expect(page.getByText("That password isn't correct")).toBeVisible();
  await remove(PASSWORD, "DELETE");
  await expect(page).toHaveURL("/login?notice=deleted");
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?next/);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 360, height: 740 } });
  test("everything is reachable and nothing overflows sideways", async ({ page }) => {
    await login(page);
    await expect(page).toHaveURL("/dashboard");
    await page.screenshot({ path: "playwright-report/shots/mobile.png" });
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("dialog").getByRole("link", { name: "Profile & Settings" }).click();
    await expect(page).toHaveURL("/settings");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    for (const path of ["/settings", "/dashboard"]) {
      await page.goto(path);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    }
  });
});
