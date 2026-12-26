import "server-only";
import { sendNotification, WebPushError } from "web-push";
import { pushEnv } from "@/lib/env";

export type PushDevice = { endpoint: string; p256dh: string; auth: string };
export type PushMessage = { title: string; body: string; link: string; tag: string };

/**
 * Sends one message to one device. The text is encrypted for that device, so the browser maker's
 * service that delivers it can't read it. "gone" means the browser no longer wants messages.
 */
export async function sendPush(device: PushDevice, message: PushMessage): Promise<"sent" | "gone" | "failed"> {
  const env = pushEnv();
  if (!env) return "failed";
  try {
    await sendNotification(
      { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
      JSON.stringify(message),
      {
        vapidDetails: { subject: env.subject, publicKey: env.publicKey, privateKey: env.privateKey },
        TTL: 12 * 60 * 60, // seconds: a reminder that is later than this is no use
        urgency: "high",
        timeout: 10_000,
      },
    );
    return "sent";
  } catch (error) {
    const status = error instanceof WebPushError ? error.statusCode : 0;
    if (status === 404 || status === 410) return "gone";
    console.error("Push message failed", status || (error instanceof Error ? error.message : "unknown error"));
    return "failed";
  }
}
