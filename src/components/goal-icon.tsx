import { Car, Gift, GraduationCap, HeartPulse, House, Laptop, Plane, Shield, Target } from "lucide-react";

export const GOAL_ICONS = {
  target: { label: "Target", icon: Target },
  plane: { label: "Travel", icon: Plane },
  shield: { label: "Emergency fund", icon: Shield },
  laptop: { label: "Laptop", icon: Laptop },
  car: { label: "Car", icon: Car },
  education: { label: "Education", icon: GraduationCap },
  house: { label: "Home", icon: House },
  health: { label: "Health", icon: HeartPulse },
  gift: { label: "Gift", icon: Gift },
};

export function GoalIcon({ name }: { name: string }) {
  const { icon: Icon } = Object.hasOwn(GOAL_ICONS, name) ? GOAL_ICONS[name as keyof typeof GOAL_ICONS] : GOAL_ICONS.target;
  return (
    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-subtle text-muted">
      <Icon className="size-5" aria-hidden />
    </span>
  );
}
