import { DOTS, HIDDEN } from "@/lib/privacy";

/**
 * Money travels as decimal strings ("1234.50") and is never converted to a JS number.
 * Balances are calculated by the database; this module only parses input and formats output.
 */

const MAX_PAISE = 99_999_999_999_999n; // numeric(14,2)

/** Turns user input such as "1,00,000.5" into "100000.50", or null if it isn't a valid amount. */
export function parseMoney(input: string): string | null {
  const text = input.trim().replace(/^₹\s*/, "");
  if (!/^(\d+|\d{1,3}(,\d{2,3})+)(\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.replaceAll(",", "").split(".");
  const paise = BigInt(whole + fraction.padEnd(2, "0"));
  if (paise > MAX_PAISE) return null;
  const digits = paise.toString().padStart(3, "0");
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

const toPaise = (value: string) => BigInt(value.replace(".", ""));

/** a - b for parsed amounts, or null if b is larger. For live form feedback only. */
export function subtractMoney(a: string, b: string): string | null {
  const paise = toPaise(a) - toPaise(b);
  if (paise < 0n) return null;
  const digits = paise.toString().padStart(3, "0");
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/** The total of amounts from the database, for grouping small parts of a chart together. */
export function sumMoney(values: string[]): string {
  const paise = values.reduce((sum, v) => sum + toPaise(v), 0n);
  const digits = paise.toString().replace("-", "").padStart(3, "0");
  return `${paise < 0n ? "-" : ""}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/** part / whole as a percentage with one decimal, rounded half up like the database. */
export function percentOf(part: string, whole: string): string {
  const tenths = (toPaise(part) * 2000n + toPaise(whole)) / (toPaise(whole) * 2n);
  return `${tenths / 10n}.${tenths % 10n}`;
}

const formatters = new Map<string, Intl.NumberFormat>();

/** "100000.00" -> "₹1,00,000"; paise are shown only when present. */
export function formatMoney(value: string, currency = "INR"): string {
  if (!/^-?\d+(\.\d+)?$/.test(value)) throw new Error("Invalid money value");
  if (currency === HIDDEN) return DOTS;
  let formatter = formatters.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
      style: "currency",
      currency,
      trailingZeroDisplay: "stripIfInteger",
    });
    formatters.set(currency, formatter);
  }
  // Passing the string keeps full precision; Intl formats it as an exact decimal.
  return formatter.format(value as Intl.StringNumericLiteral).replace("-", "−");
}
