import { expect, test, type Page } from "@playwright/test";
import { login, seedYear } from "./helpers";

const turn = (page: Page) => page.locator("html").getAttribute("data-turn");
const go = (page: Page, name: string) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true }).click();
const heading = (page: Page, name: string | RegExp) => page.getByRole("main").getByRole("heading", { level: 1, name });

async function start(page: Page) {
  const email = await login(page);
  await expect(page).toHaveURL("/dashboard");
  const seeded = await seedYear(email);
  await page.goto("/dashboard");
  await expect(heading(page, /Welcome/)).toBeVisible();
  return seeded;
}
/** Records which animations the browser runs from now on, by name. */
const listen = (page: Page) => page.evaluate(() => {
  const seen = new Set<string>();
  (window as unknown as { seen: Set<string> }).seen = seen;
  const look = () => {
    for (const a of document.getAnimations()) if (a instanceof CSSAnimation) seen.add(a.animationName);
    requestAnimationFrame(look);
  };
  look();
});
const ran = (page: Page) => page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]);

test("pages turn like a cube, in the direction of the menu, also with back and forward", async ({ page }) => {
  const { weekly } = await start(page);
  await listen(page);
  await go(page, "Lending");
  await expect(heading(page, "Lending")).toBeVisible();
  expect(await turn(page)).toBe("next");
  expect(await ran(page)).toEqual(expect.arrayContaining(["turn-out", "turn-in"]));
  await go(page, "Savings");
  await expect(heading(page, "Savings")).toBeVisible();
  expect(await turn(page)).toBe("previous");

  // A record is one step deeper, and the browser's own buttons know the way back.
  await go(page, "Lending");
  await page.getByRole("main").locator(`a[href="/lending/loans/${weekly}"]`).click();
  await expect(heading(page, /Rahul/)).toBeVisible();
  expect(await turn(page)).toBe("in");
  await page.goBack();
  await expect(heading(page, "Lending")).toBeVisible();
  expect(await turn(page)).toBe("out");
  await page.goForward();
  await expect(heading(page, /Rahul/)).toBeVisible();
  expect(await turn(page)).toBe("in");

  // Only one page is ever there, it stops turning, and it can be used.
  await expect(page.locator("[data-face]")).toHaveCount(1);
  await expect(page.locator("[data-turning]")).toHaveCount(0);
  await page.getByRole("link", { name: "Record repayment" }).first().click();
  await expect(page.getByLabel("Amount")).toBeEditable();
});

test("scrolling fades one screen out and the next one in, and back again", async ({ page }) => {
  await start(page);
  const opacity = (title: string) => page.getByRole("main").getByRole("heading", { level: 2, name: title, exact: true })
    .evaluate((h) => Number(getComputedStyle(h.closest(".part")!).opacity));
  const to = (id: string) => page.evaluate((x) => document.getElementById(x)!.scrollIntoView(), id);
  await expect.poll(() => opacity("Your path to the goal")).toBe(1);
  await expect.poll(() => opacity("Lending")).toBe(0);
  await to("lending");
  await expect.poll(() => opacity("Lending")).toBe(1);
  await expect.poll(() => opacity("Your path to the goal")).toBe(0);
  await page.evaluate(() => scrollTo(0, 0));
  await expect.poll(() => opacity("Your path to the goal")).toBe(1);

  // Every screen fills the window, and the marks beside them lead to each.
  const sizes = await page.locator("[data-scene]").evaluateAll((all) => all.map((e) => e.getBoundingClientRect().height));
  for (const size of sizes) expect(size).toBeGreaterThan(page.viewportSize()!.height * 0.9);
  await page.getByRole("button", { name: "Go to savings" }).click();
  await expect(page.getByRole("button", { name: "Go to savings" })).toHaveAttribute("aria-current", "true");
});

test("nothing moves or hides for people who prefer less motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await start(page);
  await listen(page);
  const faded = await page.locator(".part").evaluateAll((all) => all.filter((e) => getComputedStyle(e).opacity !== "1").length);
  expect(faded).toBe(0);
  await go(page, "Lending");
  await expect(heading(page, "Lending")).toBeVisible();
  expect(await ran(page)).not.toContain("turn-in");
});
