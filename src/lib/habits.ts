import type { Habit } from "@/lib/types";

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** How someone has kept to their due dates, as a sentence. Facts only: it doesn't rate anyone. */
export function habitText(h: Habit): string {
  if (h.judged === 0) return "No due date has passed yet";
  const kept = `Kept ${h.on_time} of ${h.judged} due ${h.judged === 1 ? "date" : "dates"}`;
  return h.on_time === h.judged ? kept : `${kept}, ${days(h.average_late)} late on average`;
}
