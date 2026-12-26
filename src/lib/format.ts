import "server-only";
import { cookies } from "next/headers";
import { requireProfile } from "@/lib/auth";
import { formatDate, formatTime, timeIn, todayIn } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { HIDDEN, isHidden } from "@/lib/privacy";

/** Formatters that follow the user's settings. */
export async function getFormat() {
  const [{ currency: chosen, date_format, timezone }, jar] = await Promise.all([requireProfile(), cookies()]);
  const currency = isHidden(jar) ? HIDDEN : chosen;
  return {
    currency,
    dateFormat: date_format,
    today: todayIn(timezone),
    money: (value: string) => formatMoney(value, currency),
    /** A profit or loss with its percentage, such as "+₹2,500 (+25.0%)". */
    gain: (profit: string, percent: string) => {
      const sign = profit.startsWith("-") || profit === "0.00" ? "" : "+";
      return `${sign}${formatMoney(profit, currency)} (${sign}${percent.replace("-", "−")}%)`;
    },
    date: (value: string) => formatDate(value, date_format),
    /** Date part of a timestamp, in the user's timezone. */
    day: (timestamp: string) => formatDate(todayIn(timezone, new Date(timestamp)), date_format),
    moment: (timestamp: string) => {
      const at = new Date(timestamp);
      return `${formatDate(todayIn(timezone, at), date_format)}, ${formatTime(timeIn(timezone, at))}`;
    },
  };
}
