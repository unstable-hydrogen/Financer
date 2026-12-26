import { HandCoins, Plane, Shield } from "lucide-react";
import { Ring, Rings } from "@/components/ring";
import { smoothPath } from "@/lib/chart";

const BALANCES = [18, 24, 22, 34, 41, 39, 52, 58, 66, 72, 88, 100];
const LINE = smoothPath(BALANCES.map((v, i) => [(i / (BALANCES.length - 1)) * 100, 96 - v * 0.86]));

function Goal({ name, percent, icon: Icon, note }: { name: string; percent: string; icon: typeof Plane; note: string }) {
  return (
    <div className="flex items-center gap-4">
      <Ring label={`Example goal: ${name}`} percent={percent} className="size-14"><Icon className="size-5 text-primary" /></Ring>
      <div className="min-w-0 text-sm"><p className="truncate font-medium">{name}</p><p className="truncate text-muted">{note}</p></div>
    </div>
  );
}

/** What the app looks like, for people who haven't logged in. The figures are made up, and it says so. */
export function LandingPreview() {
  return (
    <figure>
      <div className="grid gap-x-10 gap-y-10 rounded-lg bg-card p-7 sm:grid-cols-5 sm:p-9">
        <div className="sm:col-span-5">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="text-sm text-muted">Net savings</p>
              <p className="mt-1 text-4xl font-medium tracking-tight">₹2,48,000</p>
            </div>
            <span className="text-sm text-muted">+₹12,000 this month</span>
          </div>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="mt-4 h-36 w-full animate-reveal overflow-visible text-chart-a" aria-hidden>
            <defs>
              <linearGradient id="landing-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="currentColor" stopOpacity="0.2" />
                <stop offset="1" stopColor="currentColor" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={`${LINE} L100,100 L0,100 Z`} fill="url(#landing-fill)" />
            <path d={LINE} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
        </div>
        <div className="space-y-4 sm:col-span-3">
          <p className="text-sm font-medium">Goals</p>
          <Goal name="France trip" percent="62" icon={Plane} note="62% saved, on track" />
          <Goal name="Emergency fund" percent="85" icon={Shield} note="85% saved, on track" />
        </div>
        <div className="flex flex-col items-center justify-center gap-3 sm:col-span-2">
          <Rings rings={[{ percent: "68", tone: "a" }, { percent: "80", tone: "b" }]} className="size-32"><HandCoins className="size-6 text-muted" aria-hidden /></Rings>
          <p className="text-center text-sm text-muted">₹15,000 owed to you</p>
        </div>
      </div>
      <figcaption className="mt-3 text-center text-xs text-muted">An example with made-up figures.</figcaption>
    </figure>
  );
}
