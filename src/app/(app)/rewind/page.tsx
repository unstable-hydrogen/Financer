import type { Metadata } from "next";
import { positionOn } from "@/app/actions/planning";
import { Rewind } from "@/components/planner";
import { Empty, PageHeader } from "@/components/ui/page";
import { read } from "@/lib/db";
import { getFormat } from "@/lib/format";
import type { Brief } from "@/lib/types";

export const metadata: Metadata = { title: "Time machine" };

export default async function RewindPage() {
  const [{ today }, [brief]] = await Promise.all([getFormat(), read<Brief>("daily_brief")]);
  const start = brief.first_record && (await positionOn(today));
  return (
    <div data-wide className="@container">
      <PageHeader title="Time machine" description="Drag back to any day, and see where you stood." back={{ href: "/analytics", label: "Analytics" }} />
      {start ? <Rewind first={brief.first_record!} today={today} start={start} /> : <Empty title="No history yet">It starts with your first record.</Empty>}
      {start && <p className="mt-14 max-w-xl text-sm text-muted">Worked out from your records as they are now. If you corrected something later, the corrected version is shown.</p>}
    </div>
  );
}
