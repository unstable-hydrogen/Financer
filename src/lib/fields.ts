import { z } from "zod";
import { parseMoney } from "@/lib/money";

// Reusable form fields. Forms send strings; "" means the field was left empty.

/** Lets a field be left empty, which becomes null. A zod union would replace the field's own message with "Invalid input". */
const optional = <T>(field: z.ZodType<T, string>) => z.string().transform((value, ctx): T | null => {
  if (value.trim() === "") return null;
  const result = field.safeParse(value);
  if (result.success) return result.data;
  ctx.addIssue({ code: "custom", message: result.error.issues[0].message });
  return z.NEVER;
});

const amount = (zeroAllowed: boolean, message: string) => z.string().transform((value, ctx) => {
  const parsed = parseMoney(value);
  if (!parsed || (parsed === "0.00" && !zeroAllowed)) {
    ctx.addIssue({ code: "custom", message });
    return z.NEVER;
  }
  return parsed;
});
export const money = amount(false, "Enter an amount above zero, such as 1,000 or 250.50");
export const moneyOrZero = amount(true, "Enter an amount, such as 1,000 or 250.50");
export const optionalMoney = optional(money);
export const optionalMoneyOrZero = optional(moneyOrZero);

/** Catches slips such as the year 0026, which would hide a record from every page. */
export const date = z.iso.date("Enter a valid date")
  .refine((d) => d >= "1950-01-01" && d < "2100-01-01", "Enter a date between 1950 and 2099");
export const optionalDate = optional(date);

export const optionalTime = optional(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d/, "Enter a valid time").transform((v) => v.slice(0, 5)));

export const id = z.uuid("Choose from the list");
export const optionalId = optional(id);

export const text = (max: number) => z.string().trim().max(max, `Use ${max} characters or fewer`);
export const requiredText = (max: number, message: string) => text(max).min(1, message);

/** Text values of a form, for showing it again after an error. */
export function formValues(form: FormData): Record<string, string> {
  return Object.fromEntries([...form].filter((e): e is [string, string] => typeof e[1] === "string" && !e[0].startsWith("$")));
}
