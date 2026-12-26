import { expect, test } from "@playwright/test";
import { checkPages, login, seedMoney, seedYear } from "./helpers";

/** Every kind of page on a small phone, in one theme or the other. Values name a screenshot. */
type Ids = { loan: string; goal: string; borrower: string; entry: string; investment: string; expense: string; rule: string };
const GROUPS: Record<string, { theme: "light" | "dark"; pages: (ids: Ids) => Record<string, string> }> = {
  "everyday pages": {
    theme: "dark",
    pages: () => ({
      "/dashboard": "dashboard-mobile", "/collections?view=month": "collections-mobile", "/collections/new": "",
      "/reminders": "reminders-mobile", "/reminders/new": "", "/notifications": "notifications-mobile", "/settings": "settings-mobile",
    }),
  },
  "planning and owing": {
    theme: "dark",
    pages: () => ({
      "/plan": "plan-mobile", "/pocket": "pocket-mobile", "/owing": "owing-mobile", "/owing/new": "", "/money": "money-map-mobile", "/activity": "activity-mobile",
    }),
  },
  "savings and goals": {
    theme: "light",
    pages: ({ goal, entry }) => ({
      "/savings": "", "/savings/allocate": "", "/savings/transfer": "", [`/savings/entries/${entry}`]: "",
      "/goals": "goals-mobile", [`/goals/${goal}`]: "goal-mobile", "/goals/new": "", "/analytics?view=savings&months=24": "analytics-mobile",
    }),
  },
  "lending": {
    theme: "light",
    pages: ({ loan, borrower }) => ({
      "/lending": "", [`/lending/loans/${loan}`]: "loan-mobile", [`/lending/loans/${loan}/repay`]: "", "/lending/repay": "",
      "/lending/loans/new": "", [`/lending/borrowers/${borrower}`]: "borrower-mobile", "/analytics?view=lending&months=12": "",
      "/analytics?view=people": "people-mobile", "/calendar": "calendar-mobile", "/rewind": "", "/story": "",
    }),
  },
  "investments": {
    theme: "dark",
    pages: ({ investment, loan }) => ({
      "/investments": "investments-mobile", [`/investments/${investment}`]: "investment-mobile", "/investments/new": "",
      "/analytics?view=investments": "", [`/lending/loans/${loan}`]: "loan-mobile-dark",
    }),
  },
  "income and expenses": {
    theme: "dark",
    pages: ({ expense, rule }) => ({
      "/income-expenses": "money-mobile", "/income-expenses/expenses/new": "", [`/income-expenses/expenses/${expense}`]: "",
      "/income-expenses/income/new": "", "/income-expenses/recurring": "recurring-mobile", [`/income-expenses/recurring/${rule}`]: "",
      "/income-expenses/budgets": "budgets-mobile", "/income-expenses/categories": "categories-mobile", "/analytics?view=expenses&months=24": "analytics-money-mobile",
    }),
  },
};

for (const [name, { theme, pages }] of Object.entries(GROUPS)) {
  test.describe(`on a phone, in the ${theme} theme`, () => {
    test.use({ viewport: { width: 360, height: 740 }, colorScheme: theme });
    test(`${name} fit the screen and are accessible`, async ({ page }) => {
      const email = await login(page);
      await expect(page).toHaveURL("/dashboard");
      const { api, weekly } = await seedYear(email);
      const money = await seedMoney(email);
      const [goal, borrower, entry] = await Promise.all([api.first("savings_goals"), api.first("borrowers"), api.first("savings_contributions")]);
      await checkPages(page, pages({ loan: weekly, goal, borrower, entry, ...money }));
    });
  });
}
