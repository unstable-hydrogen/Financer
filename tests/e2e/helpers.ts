import { randomUUID } from "node:crypto";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

export const PASSWORD = process.env.FAKE_SUPABASE_PASSWORD ?? "correct horse 1";
const API = `http://127.0.0.1:${process.env.FAKE_SUPABASE_PORT ?? 3199}`;
let n = 0;
export const freshEmail = () => `user${process.pid}-${Date.now()}-${n++}@example.test`;

export async function login(page: Page, { email = freshEmail(), password = PASSWORD, url = "/login" } = {}) {
  await page.goto(url);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  return email;
}

/** A date relative to today in India, the default timezone. */
export function day(offset: number) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const [y, m, d] = today.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + offset)).toISOString().slice(0, 10);
}

/** "December 2026", as the app writes it. */
export const monthName = (iso: string) =>
  new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

/** The value shown beside a label in a list of figures. */
export const figure = (page: Page, label: string) =>
  page.locator("dl > div").filter({ has: page.getByText(label, { exact: true }) }).locator("dd").first();

export const shot = (name: string) => ({ path: `playwright-report/shots/${name}.png`, fullPage: true });

/**
 * Opens each page and checks that nothing sticks out past the page margins and that axe finds no
 * accessibility problems. Takes the named screenshots.
 */
export async function checkPages(page: Page, pages: Record<string, string>) {
  // Things that are still fading in would be measured halfway.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const problems: string[] = [];
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  page.on("pageerror", (e) => problems.push(e.message));
  for (const [path, name] of Object.entries(pages)) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(page.viewportSize()!.width);
    const outside = await page.getByRole("main").evaluate((main) => {
      const face = main.querySelector("[data-face]")!;
      const edge = face.getBoundingClientRect().right - parseFloat(getComputedStyle(face).paddingRight);
      // Wide tables scroll and long names are cut off inside their own box, so only the box counts.
      const isCut = (e: Element | null): boolean => !!e && e !== face && (getComputedStyle(e).overflowX !== "visible" || isCut(e.parentElement));
      return [...face.querySelectorAll("*")]
        // The marks beside the dashboard are in the margin on purpose.
        .filter((e) => !e.closest('nav[aria-label="Parts of this page"]') && e.getBoundingClientRect().right > edge + 0.5 && !isCut(e.parentElement))
        .map((e) => `${e.tagName} "${e.textContent?.slice(0, 40)}"`);
    });
    expect.soft(outside, path).toEqual([]);
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
    expect.soft(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), path).toEqual([]);
    if (name) await page.screenshot(shot(name));
  }
  expect(problems).toEqual([]);
}

/** How often the stand-in has renewed this user's sessions. */
export const renewals = async (email: string): Promise<number> =>
  (await fetch(`${API}/test/renewals?email=${encodeURIComponent(email)}`)).json();

/** Makes every request to the stand-in fail for one user, as if the database were down. */
export const outage = (email: string, on: boolean) =>
  fetch(`${API}/test/outage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, on }) });

/** The push messages sent to one device's address so far, still encrypted. */
export async function pushedTo(endpoint: string) {
  const response = await fetch(`${API}/test/push?to=${encodeURIComponent(endpoint)}`);
  const messages: { headers: Record<string, string>; body: string }[] = await response.json();
  return messages.map((m) => ({ headers: m.headers, body: Buffer.from(m.body, "base64") }));
}

type Json = Record<string, unknown>;

/** Adds a user's records through the API, so a test can start from existing data. */
export async function apiFor(email: string) {
  const post = async (path: string, body: Json, token?: string, method = "POST") => {
    const response = await fetch(`${API}${path}`, {
      method,
      headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${path}: ${text}`);
    return text ? JSON.parse(text) : null;
  };
  const { access_token: token, user } = await post("/auth/v1/token?grant_type=password", { email, password: PASSWORD });
  const rpc = (fn: string, args: Json) => post(`/rest/v1/rpc/${fn}`, args, token);
  const insert = async (table: string, row: Json) => {
    const id = randomUUID();
    await post(`/rest/v1/${table}`, { id, user_id: user.id, ...row }, token);
    return id;
  };
  return {
    rpc, insert, userId: user.id as string,
    update: (table: string, id: string, row: Json) => post(`/rest/v1/${table}?id=eq.${id}`, row, token, "PATCH"),
    /** The id of one of the user's rows. */
    first: async (table: string, filter = ""): Promise<string> => {
      const response = await fetch(`${API}/rest/v1/${table}?select=id&${filter}`, { headers: { authorization: `Bearer ${token}` } });
      const [row] = await response.json();
      if (!row) throw new Error(`No ${table}`);
      return row.id;
    },
    loan: (borrower: string, principal: string, on: string, terms: Json): Promise<string> =>
      rpc("create_loan", { p_request_id: randomUUID(), p_borrower_id: borrower, p_principal: principal, p_on: on, ...terms }),
    repay: (loan: string, amount: string, on: string): Promise<string> =>
      rpc("record_repayment", { p_request_id: randomUUID(), p_loan_id: loan, p_amount: amount, p_on: on }),
  };
}

export const WEEKLY = { p_model: "weekly_fixed", p_charge: "1000" };
export const MONTHLY = { p_model: "monthly_percent", p_rate: "40" };

/** About a year of ordinary use, for checking summaries and charts. */
export async function seedYear(email: string) {
  const api = await apiFor(email);
  const goal = randomUUID();
  await api.rpc("create_goal", {
    p_id: goal, p_name: "France trip", p_description: "", p_target: "150000", p_starts_on: day(-330), p_target_date: day(120),
    p_priority: "high", p_icon: "plane", p_starting: "5000",
  });
  await api.rpc("create_goal", {
    p_id: randomUUID(), p_name: "Emergency fund", p_description: "", p_target: "100000", p_starts_on: day(-10), p_target_date: day(400),
    p_priority: "medium", p_icon: "shield", p_starting: "60000",
  });
  const saved = ["8000", "12000", "9000", "15000", "7500", "11000", "14000", "6000", "13000", "10000", "16500"];
  for (const [i, amount] of saved.entries()) {
    const on = day(-330 + i * 30);
    await api.rpc("allocate_income", {
      p_request_id: randomUUID(), p_income: "45000", p_source: "salary", p_savings: amount, p_on: on, p_goal_id: i % 2 ? goal : null,
    });
    if (i % 3 === 2) await api.rpc("withdraw_savings", { p_request_id: randomUUID(), p_amount: "4500", p_on: on });
  }
  const [rahul, meera, imran] = await Promise.all(
    ["Rahul Verma", "Meera Nair", "Imran Khan"].map((name) => api.insert("borrowers", { name })),
  );
  const weekly = await api.loan(rahul, "5000", day(-60), { ...WEEKLY, p_due: day(4) });
  await api.repay(weekly, "4000", day(-32));
  await api.repay(weekly, "3500", day(-11));
  const monthly = await api.loan(meera, "10000", day(-155), { ...MONTHLY, p_due: day(-3) });
  await api.repay(monthly, "8000", day(-90));
  await api.repay(monthly, "6000", day(-30));
  const friendly = await api.loan(imran, "25000", day(-200), { p_model: "none" });
  await api.repay(friendly, "10000", day(-120));
  await api.insert("collections", { loan_id: friendly, expected_on: day(2), expected_amount: "5000", counts_from: day(0) });
  await api.insert("reminders", { title: "Call Meera about the overdue loan", due_on: day(-1), priority: "high", category: "loan", loan_id: monthly, borrower_id: meera });
  await api.insert("reminders", { title: "Pay insurance premium", due_on: day(0), category: "commitment" });
  await api.insert("reminders", { title: "Move ₹10,000 to savings", due_on: day(6), due_time: "18:30", repeat: "monthly", category: "savings" });
  return { api, weekly, monthly, friendly };
}

/** Investments and a year of spending, with budgets and a recurring entry. Turns the optional section on. */
export async function seedMoney(email: string) {
  const api = await apiFor(email);
  await api.update("profiles", api.userId, { expenses_enabled: true });
  await api.rpc("record_income", { p_request_id: randomUUID(), p_amount: "45000", p_source: "salary", p_on: day(0), p_note: "" });
  let investment = "";
  for (const [name, category, invested_amount, current_value, on] of [
    ["Index fund", "mutual_funds", "60000", "71450.75", -400], ["Bank deposit", "fixed_deposits", "50000", "52600", -300],
    ["Company shares", "stocks", "40000", "36250", -250], ["Gold bonds", "gold", "25000", "31800", -700],
  ]) investment = await api.insert("investments", { name, category, invested_amount, current_value, purchased_on: day(on as number) });
  await api.update("investments", investment, { current_value: "31800.00", notes: "Kept in the bank locker." });

  const rows: { id: string; name: string }[] = await api.rpc("categories_overview", {});
  const category = Object.fromEntries(rows.map((c) => [c.name, c.id]));
  const monthly = { Bills: 2450, Food: 6800, Travel: 1900, Shopping: 2600, Entertainment: 950 };
  let expense = "";
  for (let back = 11; back >= 0; back--) {
    for (const [i, [name, usual]] of Object.entries(monthly).entries()) {
      // Varies from month to month, but is the same every time.
      const amount = usual + ((back * 37 + i * 53) % 11) * 85;
      expense = await api.insert("expenses", { category_id: category[name], amount: String(amount), spent_on: day(-30 * back), note: name === "Bills" ? "Electricity" : "" });
    }
  }
  await api.rpc("save_budgets", { p_items: [{ category_id: null, amount: "20000" }, { category_id: category.Food, amount: "6500" }, { category_id: category.Travel, amount: "3000" }] });
  const rule = await api.insert("recurring_rules", { kind: "expense", category_id: category.Subscriptions, amount: "799", description: "Music", frequency: "monthly", starts_on: day(5) });
  return { investment, expense, rule };
}
