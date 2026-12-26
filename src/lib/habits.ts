import type { Habit } from "@/lib/types";

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** How someone has kept to their due dates, as a sentence. Facts only: it doesn't rate anyone. */
export function habitText(h: Habit): string {
  if (h.judged === 0) return "No due date has passed yet";
  const kept = `Kept ${h.on_time} of ${h.judged} due ${h.judged === 1 ? "date" : "dates"}`;
  return h.on_time === h.judged ? kept : `${kept}, ${days(h.average_late)} late on average`;
}

const ENOUGH = 3;

/** A verdict only once there is enough to go by, always with the numbers it comes from. */
export function reliability(h: Habit): string {
  if (h.judged === 0) return "No due date has passed yet, so there is nothing to go by.";
  const kept = `${h.on_time} of ${h.judged} ${h.judged === 1 ? "loan" : "loans"} paid by the due date`;
  if (h.judged < ENOUGH) return `Too early to say: ${kept}.`;
  const share = h.on_time / h.judged;
  return `${share >= 0.8 ? "Usually pays on time" : share >= 0.5 ? "Sometimes pays late" : "Often pays late"}: ${kept}.`;
}
