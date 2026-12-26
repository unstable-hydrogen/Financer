import { MonthChart, type ChartKind } from "@/components/month-chart";
import { Panel } from "@/components/ui/page";
import { moneyTicks, percentTicks, shortMoney, toSize, type Tone } from "@/lib/chart";
import { monthName, shortMonth } from "@/lib/dates";
import { getFormat } from "@/lib/format";
import { cn } from "@/lib/utils";

type Props<T> = {
  /** Names the chart for screen readers. */
  name: string; kind: ChartKind; unit?: "money" | "percent"; rows: T[]; fill?: boolean; idle?: string;
  series: { name: string; tone: Tone; value: (row: T) => string | null }[];
};

/** A monthly chart, built from the database's exact figures. */
export async function MonthlyChart<T extends { month: string }>({ name, kind, unit = "money", rows, series, fill, idle }: Props<T>) {
  const { money, currency } = await getFormat();
  const months = rows.map(({ month }) => ({
    key: month, short: shortMonth(month), long: monthName(month), year: month.slice(0, 4),
  }));
  const data = series.map(({ name: label, tone, value }) => {
    const values = rows.map(value);
    return {
      name: label, tone,
      sizes: values.map((v) => (v === null ? null : toSize(v))),
      tags: values.map((v) => (v === null ? "" : unit === "money" ? shortMoney(toSize(v), currency) : `${v}%`)),
      texts: values.map((v) => (v === null ? "—" : unit === "money" ? money(v) : `${v}%`)),
    };
  });
  const highest = Math.max(0, ...rows.map((_, i) => {
    const sizes = data.map((s) => s.sizes[i] ?? 0);
    return kind === "stacked" ? sizes.reduce((a, b) => a + b, 0) : Math.max(...sizes);
  }));
  if (highest === 0) return <p className="text-sm text-muted">Nothing recorded in these months.</p>;
  return <MonthChart name={name} kind={kind} months={months} series={data} ticks={unit === "money" ? moneyTicks(highest, currency) : percentTicks(highest)} fill={fill} idle={idle} />;
}

/** The same chart in a titled panel. */
export function MonthlyPanel<T extends { month: string }>({ title, className, ...chart }: { title: string; className?: string } & Omit<Props<T>, "name">) {
  return <Panel title={title} className={cn("mb-0 flex flex-col", className)}><MonthlyChart name={title} fill {...chart} /></Panel>;
}
