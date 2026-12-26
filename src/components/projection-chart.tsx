"use client";

import type { IChartApi, ISeriesApi, Time } from "lightweight-charts";
import { Minus, MoveHorizontal, Plus } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { PresentButton } from "@/components/planner";
import { Button } from "@/components/ui/button";
import { Segments } from "@/components/ui/segments";
import { shortMoney } from "@/lib/chart";
import { addDays, shortMonth } from "@/lib/dates";
import type { ProgressUnit } from "@/lib/types";
import { cn } from "@/lib/utils";

/** One date. The sizes are only for drawing. The texts come from exact amounts. */
export type ProjectionPoint = {
  on: string; label: string;
  actual: { size: number; text: string } | null; expected: { size: number; text: string };
  /** Interest that isn't the user's yet, or for a date to come, how much more than today is expected. */
  gap: string;
};
export type ProjectionView = { unit: ProgressUnit; points: ProjectionPoint[] };

const UNITS: Record<ProgressUnit, string> = { day: "Daily", week: "Weekly", month: "Monthly", year: "Yearly" };

type Line = "actual" | "expected" | "goal";
/** The same marks as in the graph, so that the lines can be told apart without their colors. */
function Key({ kind }: { kind: Line }) {
  return (
    <svg viewBox="0 0 24 8" className={cn("h-2 w-6 shrink-0 forced-color-adjust-none", { actual: "text-chart-a", expected: "text-chart-b", goal: "text-chart-c" }[kind])} aria-hidden>
      <line x1="2" x2="22" y1="4" y2="4" stroke="currentColor" strokeWidth={kind === "goal" ? 2 : 3} strokeLinecap="round" strokeDasharray={kind === "expected" ? "0.1 5" : undefined} />
    </svg>
  );
}

/** Drawn with TradingView's Lightweight Charts. Drag to move through time, or pinch and use the buttons to zoom. */
export function ProjectionChart({ views, start, goal, reach, today, currency }: {
  views: ProjectionView[]; start: ProgressUnit; goal: { size: number; text: string } | null;
  reach: { on: string; label: string } | null; today: string; currency: string;
}) {
  const [unit, setUnit] = useState(start);
  const [choice, setChoice] = useState<number | null>(null);
  const [tip, setTip] = useState({ x: 0, right: false });
  const { resolvedTheme } = useTheme();
  const box = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
  const made = useRef<{ chart: IChartApi; expected: ISeriesApi<"Line"> } | null>(null);
  /** The arrow keys move the crosshair too, which must not be taken for the mouse leaving. */
  const keys = useRef(false);

  const { points } = views.find((v) => v.unit === unit) ?? views[0];
  const last = points.length - 1;
  const now = points.findIndex((p) => p.on === today);
  const picked = choice === null ? null : Math.min(choice, last);
  const active = picked ?? now;
  const p = points[active];

  useEffect(() => {
    let gone = false;
    let remove = () => {};
    const draw = async () => {
      const { AreaSeries, ColorType, createChart, createSeriesMarkers, CrosshairMode, LineSeries, LineStyle, LineType, TickMarkType } = await import("lightweight-charts");
      if (gone || !box.current) return;
      const css = getComputedStyle(document.documentElement);
      const color = (name: string) => css.getPropertyValue(`--${name}`).trim();
      const [a, b, c, line, tag] = ["chart-a", "chart-b", "chart-c", "border", "tag"].map(color);
      const at = new Map(points.map((q, i) => [q.on, i]));
      const nearest = (time: Time) => {
        const t = Date.parse(String(time));
        const gap = (i: number) => Math.abs(Date.parse(points[i].on) - t);
        return points.reduce((best, _, i) => (gap(i) < gap(best) ? i : best), 0);
      };
      const tick = (time: Time, type: number) => {
        const on = String(time);
        return type === TickMarkType.Year ? on.slice(0, 4) : type === TickMarkType.Month ? shortMonth(on) : String(Number(on.slice(8)));
      };

      const chart = createChart(box.current, {
        autoSize: true,
        layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: color("muted"), fontFamily: getComputedStyle(document.body).fontFamily, fontSize: 12, attributionLogo: false },
        grid: { vertLines: { visible: false }, horzLines: { color: line } },
        rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.14, bottom: 0.02 } },
        timeScale: { borderVisible: false, fixLeftEdge: true, fixRightEdge: true, minBarSpacing: 0.01, tickMarkFormatter: tick },
        crosshair: {
          mode: CrosshairMode.Magnet,
          vertLine: { color: color("input"), labelBackgroundColor: tag }, horzLine: { color: color("input"), labelBackgroundColor: tag },
        },
        localization: { timeFormatter: (time: Time) => points[nearest(time)].label },
        // The wheel keeps scrolling the page.
        handleScroll: { mouseWheel: false, vertTouchDrag: false },
        handleScale: { mouseWheel: false },
      });
      const price = { type: "custom" as const, minMove: 0.01, formatter: (size: number) => shortMoney(size, currency) };
      // The library gives every date it knows the same width. Knowing every single day keeps the time
      // axis true, so a line only bends where the amounts do.
      const days: { time: Time }[] = [];
      for (let on = points[0].on; on <= points[last].on; on = addDays(on, 1)) days.push({ time: on as Time });
      chart.addSeries(LineSeries, { priceFormat: price, lastValueVisible: false, priceLineVisible: false }).setData(days);
      const expected = chart.addSeries(LineSeries, {
        color: b, lineWidth: 2, lineStyle: LineStyle.Dotted, lineType: LineType.Simple, priceFormat: price, title: "Projected", priceLineVisible: false,
        // Always starts at zero and reaches the goal, so distances can be compared.
        autoscaleInfoProvider: (original: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => {
          const range = original()?.priceRange;
          return { priceRange: { minValue: 0, maxValue: Math.max(range?.maxValue ?? 0, goal?.size ?? 0, 1) } };
        },
      });
      expected.setData(points.map((q) => ({ time: q.on as Time, value: q.expected.size })));
      const actual = chart.addSeries(AreaSeries, {
        lineColor: a, topColor: `${a}38`, bottomColor: `${a}00`, lineWidth: 2, priceFormat: price, title: "Actual", priceLineVisible: false,
      });
      actual.setData(points.filter((q) => q.actual).map((q) => ({ time: q.on as Time, value: q.actual!.size })));
      if (goal) expected.createPriceLine({ price: goal.size, color: c, lineWidth: 1, lineStyle: LineStyle.Solid, axisLabelVisible: true, title: "Goal" });
      if (goal && reach && at.has(reach.on)) {
        createSeriesMarkers(expected, [{ time: reach.on as Time, position: "aboveBar", shape: "arrowDown", color: a, text: reach.label, size: 1 }]);
      }
      const place = () => {
        const x = chart.timeScale().timeToCoordinate(today as Time);
        if (!marker.current) return;
        marker.current.hidden = x === null || x < 0 || x > chart.timeScale().width();
        marker.current.style.transform = `translateX(${x ?? 0}px)`;
      };
      chart.timeScale().subscribeVisibleTimeRangeChange(place);
      chart.timeScale().subscribeSizeChange(place);
      const show = (i: number) => {
        const x = chart.timeScale().timeToCoordinate(points[i].on as Time) ?? 0;
        setTip({ x, right: x > chart.timeScale().width() / 2 });
        setChoice(i);
      };
      chart.subscribeCrosshairMove((e) => {
        if (keys.current) return;
        if (!e.point || e.time === undefined) { setChoice(null); return; }
        const i = nearest(e.time);
        show(i);
        // Between two points there is no amount to show, so the crosshair goes to the closest one.
        if (points[i].on !== String(e.time)) chart.setCrosshairPosition(points[i].expected.size, points[i].on as Time, expected);
      });
      chart.subscribeClick((e) => { if (e.time !== undefined) show(nearest(e.time)); });
      chart.timeScale().fitContent();
      requestAnimationFrame(() => !gone && place());
      made.current = { chart, expected };
      remove = () => { made.current = null; chart.remove(); };
      box.current.dataset.ready = unit;
    };
    draw();
    return () => { gone = true; remove(); };
    // "points" follows from unit and views.
  }, [points, last, unit, goal, reach, today, currency, resolvedTheme]);

  const step = (e: KeyboardEvent) => {
    const next = { ArrowLeft: active - 1, ArrowDown: active - 1, ArrowRight: active + 1, ArrowUp: active + 1, Home: 0, End: last }[e.key];
    if (next === undefined || !made.current) return;
    e.preventDefault();
    const i = Math.min(Math.max(next, 0), last);
    const { chart, expected } = made.current;
    keys.current = true;
    chart.setCrosshairPosition(points[i].expected.size, points[i].on as Time, expected);
    const x = chart.timeScale().timeToCoordinate(points[i].on as Time) ?? 0;
    setTip({ x, right: x > chart.timeScale().width() / 2 });
    setChoice(i);
  };
  const zoom = (by: number) => {
    const scale = made.current?.chart.timeScale();
    const range = scale?.getVisibleLogicalRange();
    if (!scale || !range) return;
    const [middle, half] = [(range.from + range.to) / 2, Math.max(((range.to - range.from) / 2) * by, 3)];
    scale.setVisibleLogicalRange({ from: middle - half, to: middle + half });
  };

  return (
    <figure data-stage className="flex flex-1 flex-col">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
          <li className="flex items-center gap-2"><Key kind="actual" /> Actual</li>
          <li className="flex items-center gap-2"><Key kind="expected" /> Projected</li>
          {goal && <li className="flex items-center gap-2"><Key kind="goal" /> Goal {goal.text}</li>}
        </ul>
        <div className="flex w-full items-center gap-1 @xl:w-auto">
          <Segments
            label="Show by" hideLabel value={unit} className="min-w-0 flex-1 @xl:w-80"
            options={views.map((v) => [v.unit, UNITS[v.unit]] as const)} onChange={(u) => { setUnit(u); setChoice(null); }}
          />
          <span className="hidden @lg:flex">
            <Button variant="ghost" size="icon" aria-label="Zoom in" title="Zoom in" onClick={() => zoom(0.6)}><Plus className="size-4" aria-hidden /></Button>
            <Button variant="ghost" size="icon" aria-label="Zoom out" title="Zoom out" onClick={() => zoom(1.6)}><Minus className="size-4" aria-hidden /></Button>
            <Button variant="ghost" size="icon" aria-label="Show everything" title="Show everything" onClick={() => made.current?.chart.timeScale().fitContent()}><MoveHorizontal className="size-4" aria-hidden /></Button>
            <PresentButton />
          </span>
        </div>
      </div>

      <div
        role="slider" tabIndex={0} aria-label="Actual and projected amounts" aria-valuemin={1} aria-valuemax={points.length} aria-valuenow={active + 1}
        aria-valuetext={`${p.label}: ${p.actual ? `actual ${p.actual.text}, ` : ""}projected ${p.expected.text}`}
        onKeyDown={step} onPointerMove={() => { keys.current = false; }}
        onBlur={() => { keys.current = false; setChoice(null); made.current?.chart.clearCrosshairPosition(); }}
        className="relative stage-chart h-[max(20rem,calc(100svh-33rem))] rounded-lg"
      >
        <div key={unit} ref={box} className="absolute inset-0 animate-reveal forced-color-adjust-none" aria-hidden />
        <span ref={marker} hidden className="pointer-events-none absolute bottom-7 left-0 top-0 z-3 border-l border-dashed border-input" aria-hidden>
          <span className="absolute left-0 top-0 -translate-x-1/2 rounded-md bg-tag px-1.5 py-0.5 text-[0.6875rem] font-medium text-white">Today</span>
        </span>
        {picked !== null && (
          <div
            data-testid="projection-tip"
            className={cn("pointer-events-none absolute left-0 top-8 z-10 w-56 rounded-lg bg-card p-4 text-sm shadow-float", tip.right ? "-ml-3 -translate-x-full" : "ml-3")}
            style={{ left: tip.x }}
          >
            <p className="mb-1.5 font-medium">{p.label}</p>
            <dl className="space-y-1 tabular-nums">
              {p.actual && <Row kind="actual" name="Actual" text={p.actual.text} />}
              <Row kind="expected" name="Projected" text={p.expected.text} />
              {goal && <Row kind="goal" name="Goal" text={goal.text} />}
              <div className="flex justify-between gap-2 pt-1.5 text-xs text-muted"><dt>{p.actual ? "Interest still to come in" : "More than you have today"}</dt><dd>{p.gap}</dd></div>
            </dl>
          </div>
        )}
      </div>

      {/* Their license asks for this link where the charts are used. */}
      <p className="mt-2 text-right text-xs text-muted">
        Charts by <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer" className="inline-block py-1 underline underline-offset-2 hover:text-foreground">TradingView</a>
      </p>
      <details className="-mt-6 text-sm">
        <summary className="relative w-fit cursor-pointer py-1 text-muted hover:text-foreground">Show as table</summary>
        <div className="mt-2 max-h-80 overflow-auto" role="region" aria-label="Actual and projected amounts table" tabIndex={0}>
          <table className="w-full tabular-nums">
            <thead className="text-muted">
              <tr>
                <th scope="col" className="py-2 text-left font-normal">Date</th>
                <th scope="col" className="py-2 pl-4 text-right font-normal">Actual</th>
                <th scope="col" className="py-2 pl-4 text-right font-normal">Projected</th>
              </tr>
            </thead>
            <tbody>
              {points.map((q) => (
                <tr key={q.on} className="transition-colors hover:bg-subtle">
                  <th scope="row" className="py-2 text-left font-normal whitespace-nowrap">{q.label}</th>
                  <td className="py-2 pl-4 text-right whitespace-nowrap">{q.actual?.text ?? "—"}</td>
                  <td className="py-2 pl-4 text-right whitespace-nowrap">{q.expected.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

function Row({ kind, name, text }: { kind: Line; name: string; text: string }) {
  return <div className="flex items-center gap-2"><Key kind={kind} /><dt className="text-muted">{name}</dt><dd className="ml-auto font-medium">{text}</dd></div>;
}
