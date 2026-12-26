import type { ChargeModel, Loan } from "@/lib/types";

/** The two questions on the loan form, and the model in the database that each answer stands for. */
export const FREQUENCIES = [["daily", "Daily"], ["weekly", "Weekly"], ["monthly", "Monthly"], ["none", "None"]] as const;
export type Frequency = (typeof FREQUENCIES)[number][0];
export type ChargeType = "fixed" | "percent";

export const PERIOD = { daily: "day", weekly: "week", monthly: "month" } as const;

export function toModel(frequency: Frequency, type: ChargeType): ChargeModel {
  if (frequency === "none") return "none";
  return `${frequency}_${type}`;
}
export function fromModel(model: ChargeModel): { frequency: Frequency; type: ChargeType } {
  const [frequency, type] = model.split("_") as [Frequency, ChargeType | undefined];
  return { frequency, type: type ?? "fixed" };
}

/** "₹1,000 every completed week", for showing with a loan. */
export function describeTerms(loan: Pick<Loan, "charge_model" | "rate_percent" | "per_period">, money: (value: string) => string) {
  const { frequency, type } = fromModel(loan.charge_model);
  if (frequency === "none") return "No charges";
  const every = `every completed ${PERIOD[frequency]}`;
  return type === "percent" ? `${loan.rate_percent}% of the original amount (${money(loan.per_period)}) ${every}` : `${money(loan.per_period)} ${every}`;
}
