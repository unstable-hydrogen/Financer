import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight } from "lucide-react";
import { RowIcon, RowLink } from "@/components/ui/page";
import { getFormat } from "@/lib/format";
import type { SavingsEntry } from "@/lib/types";

const pot = (name: string | null) => name ?? "Unallocated savings";
const ICONS = { contribution: ArrowDownLeft, withdrawal: ArrowUpRight, transfer: ArrowLeftRight };

function describe(e: SavingsEntry, money: (v: string) => string) {
  if (e.kind === "transfer") return { title: `${pot(e.goal_name)} → ${pot(e.to_goal_name)}`, detail: "Transfer" };
  if (e.kind === "withdrawal") return { title: pot(e.goal_name), detail: "Withdrawal" };
  if (e.source === "opening") return { title: pot(e.goal_name), detail: "Starting amount" };
  return {
    title: pot(e.goal_name),
    detail: e.source === "income" && e.income_amount ? `Saved from ${money(e.income_amount)} income` : "Savings added",
  };
}

export async function SavingsHistory({ entries }: { entries: SavingsEntry[] }) {
  const { money, date } = await getFormat();
  return (
    <ul className="-my-2 ">
      {entries.map((e) => {
        const { title, detail } = describe(e, money);
        const sign = e.kind === "withdrawal" ? "−" : e.kind === "contribution" ? "+" : "";
        return (
          <RowLink
            key={e.id} href={`/savings/entries/${e.id}`} title={title} lead={<RowIcon icon={ICONS[e.kind]} good={e.kind === "contribution"} />}
            detail={[date(e.entry_date), detail, e.note].filter(Boolean).join(" · ")} value={`${sign}${money(e.amount)}`}
          />
        );
      })}
    </ul>
  );
}
