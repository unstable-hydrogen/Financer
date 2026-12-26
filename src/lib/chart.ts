import { sumMoney } from "@/lib/money";
import { DOTS, HIDDEN } from "@/lib/privacy";

/**
 * Chart geometry. Money becomes a JS number here, and only here, because the height of a bar
 * doesn't need exact paise. Every amount shown as text is formatted from its exact string.
 */
export const toSize = (value: string) => Number(value);

/** Colors belong to a meaning, not a position: "context" is for the series being compared against. */
export type Tone = "a" | "b" | "c" | "d" | "e" | "context";
export const FILL: Record<Tone, string> = {
  a: "bg-chart-a", b: "bg-chart-b", c: "bg-chart-c", d: "bg-chart-d", e: "bg-chart-e", context: "bg-chart-context",
};
/** The same colors for lines and circles, which are drawn in the current text color. */
export const INK: Record<Tone, string> = {
  a: "text-chart-a", b: "text-chart-b", c: "text-chart-c", d: "text-chart-d", e: "text-chart-e", context: "text-chart-context",
};

export type Tick = { size: number; label: string };

/** Round gridline values, from zero to at least max. */
export function tickSizes(max: number): number[] {
  if (!(max > 0)) return [0];
  const unit = 10 ** Math.floor(Math.log10(max / 4));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * unit).find((s) => s * 4 >= max) ?? 10 * unit;
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, i) => i * step);
}

const INDIAN: [number, string][] = [[1e7, "Cr"], [1e5, "L"], [1e3, "K"]];
const WESTERN: [number, string][] = [[1e9, "B"], [1e6, "M"], [1e3, "K"]];

/** Gridlines labeled in full up to ₹10,000 and shortened beyond that: ₹50K, ₹1.5L, ₹2Cr. */
export function moneyTicks(max: number, currency: string): Tick[] {
  if (currency === HIDDEN) return tickSizes(max).map((size) => ({ size, label: "" }));
  const indian = currency === "INR";
  const formatter = new Intl.NumberFormat(indian ? "en-IN" : "en-US", { style: "currency", currency, maximumFractionDigits: 2, minimumFractionDigits: 0 });
  const symbol = formatter.formatToParts(0).filter((p) => p.type !== "integer").map((p) => p.value).join("");
  const sizes = tickSizes(max);
  const short = sizes[sizes.length - 1] >= 10_000;
  return sizes.map((size) => {
    const [unit, suffix] = (short && (indian ? INDIAN : WESTERN).find(([u]) => size >= u)) || [1, ""];
    return { size, label: suffix ? `${symbol}${Number((size / unit).toFixed(2))}${suffix}` : formatter.format(size) };
  });
}

/** An amount for an axis: ₹500, ₹4,500, ₹1.25L. Never for a figure someone relies on. */
export function shortMoney(size: number, currency: string): string {
  if (currency === HIDDEN) return DOTS;
  const indian = currency === "INR";
  const formatter = new Intl.NumberFormat(indian ? "en-IN" : "en-US", { style: "currency", currency, maximumFractionDigits: 2, minimumFractionDigits: 0 });
  const [unit, suffix] = (size >= 100_000 && (indian ? INDIAN : WESTERN).find(([u]) => size >= u)) || [1, ""];
  return `${formatter.format(suffix ? Number((size / unit).toFixed(2)) : Math.round(size))}${suffix}`;
}

export const percentTicks = (max: number): Tick[] =>
  tickSizes(max).map((size) => ({ size, label: `${size}%` }));

/**
 * A curve through every point, left to right. Between two points it never goes above the higher
 * or below the lower one, so it can't suggest a value that wasn't there.
 */
export function smoothPath(points: [x: number, y: number][]): string {
  if (points.length === 0) return "";
  const slope = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]));
  const tangent = points.map((_, i) => {
    const [before, after] = [slope[i - 1] ?? slope[i], slope[i] ?? slope[i - 1]];
    return before === undefined || before * after <= 0 ? 0 : (before + after) / 2;
  });
  slope.forEach((s, i) => {
    if (s === 0) { tangent[i] = 0; tangent[i + 1] = 0; return; }
    const steepness = Math.hypot(tangent[i] / s, tangent[i + 1] / s);
    if (steepness > 3) { tangent[i] *= 3 / steepness; tangent[i + 1] *= 3 / steepness; }
  });
  const at = (x: number, y: number) => `${+x.toFixed(3)},${+y.toFixed(3)}`;
  return points.slice(1).reduce((path, [x, y], i) => {
    const [x0, y0] = points[i];
    const third = (x - x0) / 3;
    return `${path} C${at(x0 + third, y0 + tangent[i] * third)} ${at(x - third, y - tangent[i + 1] * third)} ${at(x, y)}`;
  }, `M${at(...points[0])}`);
}

/** One part of a whole. Set "rest" on a part that stands for everything else. */
export type Part = { key: string; name: string; amount: string; rest?: boolean; href?: string };
export type Slice = Part & { tone: Tone; size: number };

/**
 * Tones for one to five parts, in the order they go round a circle. Bright and dark ones alternate,
 * so that parts next to each other differ without relying on hue.
 */
const AROUND: Tone[][] = [[], ["a"], ["a", "b"], ["a", "b", "c"], ["a", "b", "c", "d"], ["a", "b", "c", "d", "e"]];
const MOST = AROUND.length - 1;
export const ROUND_ORDER: Tone[] = ["a", "b", "c", "d", "e", "context"];

/**
 * Prepares the parts of a circle, largest first. There are at most five, with any others added
 * together. A part keeps its color when the sizes change. A "rest" part is gray and comes last.
 */
export function toSlices(parts: Part[], other = "Other"): Slice[] {
  const filled = parts.filter((p) => toSize(p.amount) > 0).sort((x, y) => toSize(y.amount) - toSize(x.amount));
  let named = filled.filter((p) => !p.rest);
  if (named.length > MOST) {
    const small = named.slice(MOST - 1);
    named = [...named.slice(0, MOST - 1), { key: "~other", name: other, amount: sumMoney(small.map((p) => p.amount)) }];
  }
  const keys = named.map((p) => p.key).sort();
  return [...named, ...filled.filter((p) => p.rest)].map((p) => ({
    ...p, size: toSize(p.amount), tone: p.rest ? "context" : AROUND[named.length][keys.indexOf(p.key)],
  }));
}
