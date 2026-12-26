import { createHash, timingSafeEqual } from "node:crypto";
import { pushEnv } from "@/lib/env";
import { sendPush, type PushDevice, type PushMessage } from "@/lib/push";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

const AT_ONCE = 50;
type Batch = { messages: (PushDevice & PushMessage & { device_id: string })[]; next: string | null };

/** Compares two secrets without revealing, through timing, how much of a guess was right. */
function matches(a: string, b: string) {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}

/**
 * Sends the notifications that are due to the devices where users turned them on. A scheduler
 * calls this every few minutes; see "Push notifications" in the README.
 */
export async function POST(request: Request) {
  const env = pushEnv();
  const admin = createAdminClient();
  if (!env || !admin || !matches(request.headers.get("authorization") ?? "", `Bearer ${env.cronSecret}`)) {
    return Response.json({ error: "Not allowed" }, { status: 401 });
  }

  const count = { sent: 0, gone: 0, failed: 0 };
  let after: string | null = null;
  do {
    const { data, error }: { data: Batch | null; error: { code: string; message: string } | null } =
      await admin.rpc("take_push_messages", { p_after: after });
    if (!data) {
      console.error("Could not collect push messages", error?.code || error?.message);
      return Response.json({ error: "Could not collect the messages", ...count }, { status: 500 });
    }
    const gone = new Set<string>();
    for (let i = 0; i < data.messages.length; i += AT_ONCE) {
      await Promise.all(data.messages.slice(i, i + AT_ONCE).map(async ({ device_id, title, body, link, tag, ...device }) => {
        const result = await sendPush(device, { title, body, link, tag });
        count[result]++;
        if (result === "gone") gone.add(device_id);
      }));
    }
    if (gone.size > 0) await admin.from("push_devices").delete().in("id", [...gone]);
    after = data.next;
  } while (after);
  return Response.json(count);
}

/** Vercel's own scheduler sends GET requests, with CRON_SECRET in the same header. */
export const GET = POST;
