import type { IncomeSource, InvestmentCategory, Repeat } from "@/lib/types";

export const INCOME_SOURCES: Record<IncomeSource, string> = {
  salary: "Salary", stipend: "Stipend", business: "Business", other: "Other",
};
export const INVESTMENT_CATEGORIES: Record<InvestmentCategory, string> = {
  stocks: "Stocks", mutual_funds: "Mutual Funds", gold: "Gold", fixed_deposits: "Fixed Deposits", other: "Other",
};
export const REPEATS: Record<Exclude<Repeat, "none">, string> = {
  daily: "Every day", weekly: "Every week", monthly: "Every month", yearly: "Every year",
};

/** The values of a list above, for checking what a form sent. */
export const keysOf = <K extends string>(labels: Record<K, string>) => Object.keys(labels) as [K, ...K[]];

/** Currencies with two decimal places, which is what the database stores. */
export const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD", "AUD", "CAD"] as const;
