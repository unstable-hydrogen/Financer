import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { GoalIcon } from "@/components/goal-icon";
import { GoalBadge, GoalRing } from "@/components/goal-progress";
import { Button } from "@/components/ui/button";
import { Empty, Meter, PageHeader, Panel, TextLink } from "@/components/ui/page";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import type { Goal, ProgressSummary } from "@/lib/types";

export const metadata: Metadata = { title: "Goals" };

export default async function GoalsPage() {
  const [{ money, date }, goals] = await Promise.all([getFormat(), read<Goal>("goals_overview")]);
  const active = goals.filter((g) => g.status === "active");
  const [[all], ...each] = await Promise.all([undefined, ...active].map((g) => read<ProgressSummary>("progress_summary", { p_goal_id: g?.id ?? null })));
  /** How far all money, had or owed, less what other goals have set aside, would go towards a goal. */
  const assets = new Map(active.map((g, i) => [g.id, each[i][0]]));
  return (
    <>
      <PageHeader title="Goals"><Button asChild><Link href="/goals/new">Create goal</Link></Button></PageHeader>
      {goals.length === 0 ? (
        <Empty title="No goals yet">Create one for a trip, an emergency fund or anything else you&apos;re saving for.</Empty>
      ) : (
        <>
        {all.target && all.percent && (
          <Panel title="Your money and your goals">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
              <p><span className="text-4xl font-medium tracking-tight sm:text-5xl">{money(all.actual)}</span> <span className="text-muted">of {money(all.target)}</span></p>
              <p className="text-lg font-medium">{all.percent}%</p>
            </div>
            <Meter label="Money compared with all active goals" percent={all.percent} />
            <p className="mt-3 text-sm text-muted">
              Available money and what you&apos;re owed. A loan counts with its interest from its due date. <TextLink href="/dashboard">See the graph</TextLink>
            </p>
          </Panel>
        )}
        <ul className="grid grid-cols-1 gap-x-16 gap-y-8 md:grid-cols-2">
          {goals.map((g) => (
            <li key={g.id}>
              <Link href={`/goals/${g.id}`} className="row flex h-full items-center justify-between gap-4 py-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-3">
                    <GoalIcon name={g.icon} />
                    <div className="min-w-0">
                      <h2 className="truncate font-medium">{g.name}</h2>
                      <p className="text-sm text-muted">By {date(g.target_date)}</p>
                    </div>
                  </div>
                  <p className="mt-4 text-2xl font-medium tracking-tight">{money(g.saved)}</p>
                  <p className="mb-3 text-sm text-muted tabular-nums">set aside of {money(g.target)}</p>
                  <GoalBadge goal={g} />
                  {assets.has(g.id) && <p className="mt-3 text-sm">Your money: <span className="font-medium tabular-nums">{money(assets.get(g.id)!.actual)}</span> ({assets.get(g.id)!.percent}%)</p>}
                </div>
                <GoalRing goal={g} size="big" />
              </Link>
            </li>
          ))}
        </ul>
        </>
      )}
    </>
  );
}
