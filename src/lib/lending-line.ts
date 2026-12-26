import "server-only";
import { read } from "@/lib/db";
import { weekday } from "@/lib/dates";
import { getFormat } from "@/lib/format";
import type { ExpectedMoney, LendingRoom } from "@/lib/types";

/** What is free to lend, and the next money to come in, in words. */
export async function lendingLine() {
  const [{ money, date, today }, [room], expected] = await Promise.all([
    getFormat(), read<LendingRoom>("lending_room"), read<ExpectedMoney>("expected_money"),
  ]);
  const [next] = expected;
  return {
    room, expected, free: money(room.can_lend),
    next: next && {
      amount: money(Number(next.amount).toFixed(2)), name: next.borrower_name,
      on: next.expected_on === today ? "today" : `${weekday(next.expected_on).slice(0, 3)}, ${date(next.expected_on)}`,
    },
  };
}
