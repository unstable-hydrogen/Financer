import { BellPlus, HandCoins, PiggyBank, Split, Target, TrendingUp, Undo2, UserPlus } from "lucide-react";
import Link from "@/components/ui/link";

const ACTIONS = [
  { href: "/savings/add", label: "Add savings", icon: PiggyBank },
  { href: "/savings/allocate", label: "Allocate income", icon: Split },
  { href: "/goals/new", label: "Create savings goal", icon: Target },
  { href: "/lending/loans/new", label: "Create loan", icon: HandCoins },
  { href: "/lending/repay", label: "Record repayment", icon: Undo2 },
  { href: "/lending/borrowers/new", label: "Add borrower", icon: UserPlus },
  { href: "/investments/new", label: "Add investment", icon: TrendingUp },
  { href: "/reminders/new", label: "Create reminder", icon: BellPlus },
];

export function QuickActions() {
  return (
    <nav aria-label="Quick actions">
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {ACTIONS.map(({ href, label, icon: Icon }) => (
          <li key={href}>
            <Link
              href={href}
              className="group inline-flex min-h-10 items-center gap-2 text-sm text-muted transition-colors hover:text-foreground"
            >
              <Icon className="size-4 transition-colors group-hover:text-primary" strokeWidth={1.6} aria-hidden />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
