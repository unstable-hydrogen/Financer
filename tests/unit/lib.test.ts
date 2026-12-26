import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { moneyTicks, percentTicks, tickSizes } from "@/lib/chart";
import { addDays, formatDate, formatTime, monthName, periodRange, roughlyFromToday, timeIn, todayIn, weekday } from "@/lib/dates";
import { detectType } from "@/lib/documents";
import { date, formValues, money, moneyOrZero, optionalDate, optionalId, optionalMoney, optionalTime } from "@/lib/fields";
import { formatMoney, parseMoney, percentOf, subtractMoney } from "@/lib/money";
import { isPublicPath, safeNext } from "@/lib/routes";
import { removeFolder, type Bucket } from "@/lib/storage-cleanup";
import { preferencesSchema, signupSchema } from "@/lib/validation";

describe("money", () => {
  test.each([
    ["1000", "1000.00"], ["1,00,000.5", "100000.50"], ["₹ 5,000", "5000.00"], ["0.01", "0.01"],
    ["007", "7.00"], ["999999999999.99", "999999999999.99"],
  ])("parses %s", (input, expected) => expect(parseMoney(input)).toBe(expected));

  test.each(["", "-5", "1.234", "1e5", "abc", "1,2", ".5", "1000000000000", "NaN", "1 000"])(
    "rejects %j", (input) => expect(parseMoney(input)).toBeNull(),
  );

  test("uses Indian grouping without losing precision", () => {
    expect(formatMoney("100000.00")).toBe("₹1,00,000");
    expect(formatMoney("999999999999.99")).toBe("₹9,99,99,99,99,999.99");
    expect(formatMoney("-1500.50")).toBe("−₹1,500.50");
  });

  test("any amount survives formatting and parsing", () => {
    fc.assert(
      fc.property(fc.bigInt(0n, 99_999_999_999_999n), (paise) => {
        const digits = paise.toString().padStart(3, "0");
        const value = `${digits.slice(0, -2)}.${digits.slice(-2)}`;
        expect(parseMoney(formatMoney(value))).toBe(value);
      }),
      { numRuns: 5000 },
    );
  });
});

test("live allocation feedback is exact", () => {
  expect(subtractMoney("1000.00", "400.00")).toBe("600.00");
  expect(subtractMoney("0.30", "0.10")).toBe("0.20");
  expect(subtractMoney("1.00", "1.01")).toBeNull();
  expect(percentOf("400.00", "1000.00")).toBe("40.0");
  expect(percentOf("1.00", "3.00")).toBe("33.3");
  expect(percentOf("2.00", "3.00")).toBe("66.7");
});

describe("form fields", () => {
  const message = (field: { safeParse: (v: unknown) => { error?: { issues: { message: string }[] } } }, value: string) =>
    field.safeParse(value).error?.issues[0].message;

  test("optional fields may be empty, and otherwise say what is wrong", () => {
    for (const field of [optionalMoney, optionalDate, optionalTime, optionalId]) expect(field.parse("")).toBeNull();
    expect(optionalMoney.parse("1,000")).toBe("1000.00");
    expect(optionalTime.parse("18:30:00")).toBe("18:30");
    expect(message(optionalMoney, "abc")).toMatch(/^Enter an amount above zero/);
    expect(message(optionalDate, "31 Dec")).toBe("Enter a valid date");
    expect(message(optionalTime, "25:00")).toBe("Enter a valid time");
    expect(message(optionalId, "x")).toBe("Choose from the list");
  });
  test("zero is an amount only where it makes sense", () => {
    expect(message(money, "0")).toMatch(/above zero/);
    expect(moneyOrZero.parse("0")).toBe("0.00");
    expect(message(moneyOrZero, "-1")).toMatch(/^Enter an amount/);
  });
  test("mistyped years are caught", () => {
    expect(message(date, "0026-12-25")).toBe("Enter a date between 1950 and 2099");
    expect(message(date, "2026-02-30")).toBe("Enter a valid date");
    expect(date.parse("2026-12-25")).toBe("2026-12-25");
  });
  test("form values leave out files and React's own fields", () => {
    const form = new FormData();
    form.set("note", "hello");
    form.set("$ACTION_ID_1", "x");
    form.set("file", new Blob(["x"]));
    expect(formValues(form)).toEqual({ note: "hello" });
  });
});

describe("charts", () => {
  test("gridlines are round, start at zero and cover the highest value", () => {
    fc.assert(
      fc.property(fc.double({ min: 0.01, max: 1e12, noNaN: true }), (max) => {
        const sizes = tickSizes(max);
        expect(sizes[0]).toBe(0);
        expect(sizes[sizes.length - 1]).toBeGreaterThanOrEqual(max * (1 - 1e-9));
        expect(sizes.length).toBeGreaterThanOrEqual(3);
        expect(sizes.length).toBeLessThanOrEqual(6);
      }),
    );
    expect(tickSizes(0)).toEqual([0]);
    expect(tickSizes(16500)).toEqual([0, 5000, 10000, 15000, 20000]);
  });
  test("labels use Indian or western units", () => {
    const labels = (max: number, currency: string) => moneyTicks(max, currency).map((t) => t.label);
    expect(labels(150000, "INR")).toEqual(["₹0", "₹50K", "₹1L", "₹1.5L"]);
    expect(labels(4000, "INR")).toEqual(["₹0", "₹1,000", "₹2,000", "₹3,000", "₹4,000"]);
    expect(labels(4e7, "INR").at(-1)).toBe("₹4Cr");
    expect(labels(2e6, "USD").at(-1)).toBe("$2M");
    expect(percentTicks(100).at(-1)?.label).toBe("100%");
  });
});

test("documents are recognised by content", () => {
  const bytes = (s: string) => new TextEncoder().encode(s);
  expect(detectType(bytes("%PDF-1.7"))?.mime).toBe("application/pdf");
  expect(detectType(bytes("RIFF1234WEBPVP8 "))?.mime).toBe("image/webp");
  expect(detectType(bytes("<svg onload=alert(1)>"))).toBeNull();
  expect(detectType(new Uint8Array())).toBeNull();
});

describe("dates", () => {
  test("formats", () => {
    expect(formatDate("2026-01-31")).toBe("31 Jan 2026");
    expect(formatDate("2026-01-31", "DD/MM/YYYY")).toBe("31/01/2026");
  });
  test("periods: weeks start on Monday and months end on their last day", () => {
    expect(periodRange("day", "2026-12-25")).toEqual({ from: "2026-12-25", to: "2026-12-25" });
    expect(periodRange("week", "2026-12-27")).toEqual({ from: "2026-12-21", to: "2026-12-27" });
    expect(periodRange("week", "2027-01-01")).toEqual({ from: "2026-12-28", to: "2027-01-03" });
    expect(periodRange("month", "2028-02-10")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect([weekday("2026-12-25"), monthName("2026-12-25")]).toEqual(["Friday", "December 2026"]);
  });
  test("times", () => {
    expect(["00:05", "12:00", "23:59"].map(formatTime)).toEqual(["12:05 am", "12:00 pm", "11:59 pm"]);
    expect(timeIn("Asia/Kolkata", new Date("2026-12-25T18:35:00Z"))).toBe("00:05");
  });
  test("today follows the user's timezone, not the server's", () => {
    const now = new Date("2026-01-31T20:00:00Z");
    expect(todayIn("Asia/Kolkata", now)).toBe("2026-02-01");
    expect(todayIn("America/New_York", now)).toBe("2026-01-31");
  });
});

describe("routes", () => {
  test.each([
    "https://evil.test", "//evil.test", "/\\evil.test", "/\t/evil.test", "javascript:alert(1)", "/.//evil.test", null,
  ])("refuses to redirect to %j", (value) => expect(safeNext(value)).toBe("/dashboard"));
  test("keeps local paths", () => expect(safeNext("/lending/1?tab=a")).toBe("/lending/1?tab=a"));
  test("pages are private unless listed", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/login/x")).toBe(false);
    expect(isPublicPath("/anything-new")).toBe(false);
  });
});

describe("validation", () => {
  const signup = { displayName: "A", email: " A@B.Test ", password: "long enough 1", confirm: "long enough 1" };
  test("normalises email and requires matching passwords", () => {
    expect(signupSchema.parse(signup).email).toBe("a@b.test");
    expect(signupSchema.safeParse({ ...signup, confirm: "x" }).success).toBe(false);
    expect(signupSchema.safeParse({ ...signup, password: "short", confirm: "short" }).success).toBe(false);
  });
  test("preferences drop unknown fields and reject bad timezones", () => {
    const prefs = { display_name: "A", currency: "INR", date_format: "DD/MM/YYYY", timezone: "Asia/Kolkata", theme: "dark" };
    expect(preferencesSchema.parse({ ...prefs, id: "x" })).toEqual({ ...prefs, expenses_enabled: false });
    expect(preferencesSchema.safeParse({ ...prefs, timezone: "Mars/Base" }).success).toBe(false);
  });
});

describe("document cleanup", () => {
  function fakeBucket(paths: string[], failRemove = false) {
    const files = new Set(paths);
    const bucket: Bucket = {
      async list(path, { limit }) {
        const names = new Map<string, string | null>();
        for (const f of files) {
          if (!f.startsWith(`${path}/`)) continue;
          const [head, ...rest] = f.slice(path.length + 1).split("/");
          names.set(head, rest.length ? null : "id");
        }
        return { data: [...names].slice(0, limit).map(([name, id]) => ({ name, id })), error: null };
      },
      async remove(list) {
        if (failRemove) return { error: new Error("no") };
        list.forEach((p) => files.delete(p));
        return { error: null };
      },
    };
    return { files, bucket };
  }

  test("removes every page of the user's files and nobody else's", async () => {
    const mine = Array.from({ length: 250 }, (_, i) => `u1/loan${i % 3}/${i}.pdf`);
    const { files, bucket } = fakeBucket([...mine, "u2/loan/keep.pdf"]);
    await removeFolder(bucket, "u1");
    expect([...files]).toEqual(["u2/loan/keep.pdf"]);
  });
  test("reports failure instead of continuing", async () => {
    await expect(removeFolder(fakeBucket(["u1/l/a.pdf"], true).bucket, "u1")).rejects.toThrow("Could not remove");
    await expect(removeFolder(fakeBucket([]).bucket, "")).rejects.toThrow("Refusing");
  });
});

test("dates far away are given roughly", () => {
  const from = (iso: string) => roughlyFromToday(iso, "2026-12-26");
  expect([from("2027-01-02"), from("2027-04-26"), from("2035-06-24")]).toEqual(["in 7 days", "in about 4 months", "in about 8 years"]);
});
