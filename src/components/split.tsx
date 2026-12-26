import { Donut } from "@/components/donut";
import { toSlices, type Part } from "@/lib/chart";
import { getFormat } from "@/lib/format";
import { percentOf, sumMoney } from "@/lib/money";

/** How an amount is divided, as a circle with a list. Shares are worked out from the exact amounts. */
export async function Split({ parts, other, caption, total, beside }: {
  parts: Part[]; other?: string; caption: string;
  /** The amount in the middle. Everything together, unless something else says more. */
  total?: string; beside?: boolean;
}) {
  const { money } = await getFormat();
  const slices = toSlices(parts, other);
  const whole = sumMoney(slices.map((s) => s.amount));
  return (
    <Donut
      caption={caption} total={money(total ?? whole)} beside={beside}
      slices={slices.map(({ key, name, tone, size, amount, href }) => ({
        key, name, tone, size, href, text: money(amount), share: percentOf(amount, whole),
      }))}
    />
  );
}
