import { Ring } from "@/components/ring";
import { Badge } from "@/components/ui/page";
import type { Goal } from "@/lib/types";

const PROGRESS = {
  reached: ["Target reached", "good"],
  ahead: ["Ahead of schedule", "good"],
  on_track: ["On track", "good"],
  behind: ["Behind schedule", "warn"],
  overdue: ["Past its target date", "bad"],
  not_started: ["Just starting", "neutral"],
} as const;
const STATUS = { paused: "Paused", completed: "Completed", cancelled: "Cancelled" };

export function GoalBadge({ goal }: { goal: Goal }) {
  if (goal.status !== "active") return <Badge>{STATUS[goal.status]}</Badge>;
  const [label, tone] = PROGRESS[goal.progress];
  return <Badge tone={tone}>{label}</Badge>;
}

const SIZES = {
  small: ["size-14", "text-[0.6875rem]"],
  medium: ["size-[4.5rem]", "text-sm"],
  big: ["size-24", "text-base"],
  large: ["size-36", "text-2xl"],
};

/** How much of a goal is saved, as a circle with the percentage inside. */
export function GoalRing({ goal, size = "medium" }: { goal: Goal; size?: keyof typeof SIZES }) {
  const quiet = goal.status === "cancelled" || goal.status === "paused";
  const [circle, text] = SIZES[size];
  return (
    <Ring label={`${goal.name}: saved so far`} percent={goal.percent} tone={quiet ? "context" : "a"} className={circle}>
      <span className={`${text} font-medium`}>{goal.percent}%</span>
    </Ring>
  );
}
