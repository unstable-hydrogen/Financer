/** Dates are plain "YYYY-MM-DD" strings, so timezones can never shift them. */

export const DATE_FORMATS = ["DD MMM YYYY", "DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatDate(iso: string, format: DateFormat = "DD MMM YYYY"): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) throw new Error("Invalid date");
  const [, y, m, d] = match;
  switch (format) {
    case "DD/MM/YYYY":
      return `${d}/${m}/${y}`;
    case "MM/DD/YYYY":
      return `${m}/${d}/${y}`;
    case "YYYY-MM-DD":
      return iso;
    default:
      return `${d} ${MONTHS[Number(m) - 1]} ${y}`;
  }
}

const toUtc = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const fromUtc = (date: Date) => date.toISOString().slice(0, 10);

export function addDays(iso: string, days: number): string {
  const date = toUtc(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return fromUtc(date);
}

/** How far a date is from today: "Today", "In 3 days", "2 days ago". */
export function fromToday(iso: string, today: string): string {
  const days = Math.round((toUtc(iso).getTime() - toUtc(today).getTime()) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  return days > 0 ? `In ${days} days` : `${-days} days ago`;
}

/** The same for dates further away, where the exact number of days says little: "in about 8 months". */
export function roughlyFromToday(iso: string, today: string): string {
  const days = Math.round((toUtc(iso).getTime() - toUtc(today).getTime()) / 86_400_000);
  if (days < 60) return fromToday(iso, today).toLowerCase();
  const months = Math.round(days / 30.44);
  return months < 24 ? `in about ${months} months` : `in about ${Math.round(days / 365.25)} years`;
}

export const PERIODS = ["day", "week", "month"] as const;
export type Period = (typeof PERIODS)[number];

/** First and last day of the period containing a date. Weeks start on Monday. */
export function periodRange(period: Period, iso: string): { from: string; to: string } {
  if (period === "day") return { from: iso, to: iso };
  if (period === "week") {
    const from = addDays(iso, -((toUtc(iso).getUTCDay() + 6) % 7));
    return { from, to: addDays(from, 6) };
  }
  const [y, m] = iso.split("-").map(Number);
  return { from: `${iso.slice(0, 7)}-01`, to: fromUtc(new Date(Date.UTC(y, m, 0))) };
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const LONG_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
export const weekday = (iso: string) => WEEKDAYS[toUtc(iso).getUTCDay()];
export const shortMonth = (iso: string) => MONTHS[Number(iso.slice(5, 7)) - 1];
export const monthName = (iso: string) => `${LONG_MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

/** "14:30" -> "2:30 pm" */
export function formatTime(time: string): string {
  const [h, m] = time.split(":");
  const hour = Number(h);
  return `${hour % 12 || 12}:${m} ${hour < 12 ? "am" : "pm"}`;
}

/** Time of day of a timestamp where the user is, as "HH:MM". */
export function timeIn(timezone: string, at: Date): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
}

/** Today's date where the user is, not where the server is. */
export function todayIn(timezone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function timezones(current: string): string[] {
  const names = new Set(Intl.supportedValuesOf("timeZone"));
  names.delete("Asia/Calcutta"); // older alias of Asia/Kolkata
  return [...names, "Asia/Kolkata", "UTC", current].filter((v, i, all) => all.indexOf(v) === i).sort();
}
