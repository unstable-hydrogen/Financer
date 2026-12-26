"use server";

import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { mutate } from "@/lib/db";
import { sendPush } from "@/lib/push";
import { createClient } from "@/lib/supabase/server";

const address = z.url().max(1000);
const subscription = z.object({ endpoint: address, keys: z.object({ p256dh: z.string().max(100), auth: z.string().max(50) }) });

/** Whether push is on for this user in the browser that has this address. */
export async function pushIsOn(endpoint: string): Promise<boolean> {
  await requireUser();
  const input = address.safeParse(endpoint);
  if (!input.success) return false;
  const supabase = await createClient();
  const { data } = await supabase.from("push_devices").select("id").eq("endpoint", input.data).maybeSingle();
  return Boolean(data);
}

/** Turns push on for one browser, but only if a first message can really be sent to it. */
export async function turnPushOn(value: unknown): Promise<boolean> {
  await requireUser();
  const input = subscription.safeParse(value);
  if (!input.success) return false;
  const { endpoint, keys } = input.data;
  // Saving first also checks that the address belongs to a real push service.
  if (await mutate("save_push_device", { p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth })) return false;
  const result = await sendPush({ endpoint, ...keys }, {
    title: "Notifications are on", body: "This device will get your reminders, even when Financer is closed.", link: "/reminders", tag: "on",
  });
  if (result === "sent") return true;
  await mutate("remove_push_devices", { p_endpoint: endpoint });
  return false;
}

export async function turnPushOff(endpoint: string): Promise<void> {
  await requireUser();
  const input = address.safeParse(endpoint);
  if (input.success) await mutate("remove_push_devices", { p_endpoint: input.data });
}
