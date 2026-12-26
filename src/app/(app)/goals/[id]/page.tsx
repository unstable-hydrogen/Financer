import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { setGoalStatus } from "@/app/actions/savings";
import { GoalBadge, GoalRing } from "@/components/goal-progress";
import { SavingsHistory } from "@/components/savings-history";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/confirm";
import { Empty, FigureGrid, PageHeader, Panel } from "@/components/ui/page";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import type { Goal, SavingsEntry } from "@/lib/types";

export const metadata: Metadata = { title: "Goal" };

export default async function GoalPage({ params }: PageProps<"/goals/[id]">) {
  const { id } = await params;
  const goal = (await read<Goal>("goals_overview")).find((g) => g.id === id);
  if (!goal) notFound();
  const [{ money, date }, entries] = await Promise.all([
    getFormat(),
    read<SavingsEntry>("savings_history", { p_goal_id: goal.id, p_limit: 200 }),
  ]);
  const active = goal.status === "active";
  const open = active || goal.status === "paused";
  const hasMoney = goal.saved !== "0.00";
  const days = goal.days_left;
  const plan: [string, string][] = [
    ["Every day", goal.required_daily ? money(goal.required_daily) : "—"],
    ["Every week", goal.required_weekly ? money(goal.required_weekly) : "—"],
    ["Every month", goal.required_monthly ? money(goal.required_monthly) : "—"],
  ];
  return (
    <>
      <PageHeader
        title={goal.name}
        description={goal.description || undefined}
        back={{ href: "/goals", label: "Goals" }}
      >
        {active && <Button asChild><Link href={`/savings/add?goal=${goal.id}`}>Add savings</Link></Button>}
        {hasMoney && <Button asChild variant="outline"><Link href={`/savings/withdraw?goal=${goal.id}`}>Withdraw</Link></Button>}
        {hasMoney && <Button asChild variant="outline"><Link href={`/savings/transfer?goal=${goal.id}`}>Transfer</Link></Button>}
        <Button asChild variant="outline"><Link href={`/goals/${goal.id}/edit`}>Edit</Link></Button>
      </PageHeader>

      {goal.progress === "reached" && goal.status !== "cancelled" && (
        <p className="figure mb-12 text-4xl font-medium tracking-tight text-balance sm:text-6xl">You did it. {goal.name} is fully saved.</p>
      )}
      <Panel>
        <div className="flex flex-col items-center gap-6 sm:flex-row sm:gap-10">
          <div className="relative">
            {goal.progress === "reached" && goal.status !== "cancelled" && [0, 1, 2].map((i) => <span key={i} className="ripple" style={{ animationDelay: `${0.7 + i * 0.35}s` }} aria-hidden />)}
            <GoalRing goal={goal} size="large" />
          </div>
          <div className="w-full min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p>
                <span className="text-4xl font-medium tracking-[-0.015em]">{money(goal.saved)}</span>
                <span className="text-muted tabular-nums"> of {money(goal.target)}</span>
              </p>
              <GoalBadge goal={goal} />
            </div>
            <FigureGrid
              className="mt-8 sm:grid-cols-3"
              items={[
                ["Remaining", money(goal.remaining)],
                ["Target date", date(goal.target_date)],
                ["Time left", days > 0 ? `${days} ${days === 1 ? "day" : "days"}` : days === 0 ? "Due today" : `${-days} ${days === -1 ? "day" : "days"} past`],
              ]}
            />
          </div>
        </div>
      </Panel>

      {open && goal.progress !== "reached" && (
        <Panel title="To finish on time, save">
          <FigureGrid items={plan} className="grid-cols-3 gap-x-4" />
          <p className="mt-6 text-sm text-muted">
            {goal.pace_monthly
              ? <>Your average so far is {money(goal.pace_monthly)} a month{goal.projected_on && <>, which would finish on {date(goal.projected_on)}</>}.</>
              : "Your average pace appears after the first week."}
          </p>
        </Panel>
      )}

      {entries.length > 0 ? <Panel title="History"><SavingsHistory entries={entries} /></Panel> : <div className="mb-6"><Empty title="Nothing saved yet" /></div>}

      <div className="flex flex-wrap gap-2">
        {active && (
          <Confirm action={setGoalStatus} fields={{ id: goal.id, status: "paused" }} trigger="Pause" title="Pause this goal?" confirm="Pause goal">
            You can&apos;t add money to it until you resume it. The target date stays the same.
          </Confirm>
        )}
        {open && (
          <Confirm action={setGoalStatus} fields={{ id: goal.id, status: "completed" }} trigger="Mark as completed" title="Mark this goal as completed?" confirm="Complete goal">
            The money stays in the goal until you withdraw or transfer it.
          </Confirm>
        )}
        {!active && (
          <Confirm action={setGoalStatus} fields={{ id: goal.id, status: "active" }} trigger={goal.status === "paused" ? "Resume" : "Reopen"} title="Make this goal active again?" confirm="Continue saving">
            You&apos;ll be able to add money to it.
          </Confirm>
        )}
        {open && (
          <Confirm action={setGoalStatus} fields={{ id: goal.id, status: "cancelled" }} trigger="Cancel goal" title="Cancel this goal?" confirm="Cancel goal" danger>
            {hasMoney ? `${money(goal.saved)} will move to unallocated savings. It won't count as a withdrawal.` : "Its history will be kept."}
          </Confirm>
        )}
      </div>
    </>
  );
}
