"use client";

import { LoaderCircle } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { pushIsOn, turnPushOff, turnPushOn } from "@/app/actions/push";
import { isApple } from "@/components/app-setup";
import { Button } from "@/components/ui/button";

type Status = "checking" | "on" | "off" | "failed" | "blocked" | "install" | "unsupported";

const EXPLANATION: Partial<Record<Status, string>> = {
  on: "On for this device.",
  failed: "Notifications couldn't be turned on for this device. Please try again.",
  blocked: "Your browser is blocking notifications from this site. Allow them in its settings, then come back here.",
  install: "On an iPhone or iPad, install Financer first, then turn this on inside the installed app.",
  unsupported: "This browser can't receive notifications while Financer is closed.",
};

const pushManager = async () => (await navigator.serviceWorker.ready).pushManager;

/** After the site's keys change, a device set up with the old ones gets nothing until it is turned on again. */
function usesKey(subscription: PushSubscription, publicKey: string) {
  const key = subscription.options?.applicationServerKey;
  if (!key) return true;
  const text = btoa(String.fromCharCode(...new Uint8Array(key)));
  return text.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "") === publicKey;
}

async function check(publicKey: string): Promise<Status> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return isApple() ? "install" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const current = await (await pushManager()).getSubscription();
  return current && usesKey(current, publicKey) && (await pushIsOn(current.endpoint)) ? "on" : "off";
}

async function turnOn(publicKey: string): Promise<Status> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "blocked" : "off";
  const manager = await pushManager();
  // One left from another account or from older keys can't be reused.
  await (await manager.getSubscription())?.unsubscribe();
  const current = await manager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
  if (await turnPushOn(JSON.parse(JSON.stringify(current)))) return "on";
  await current.unsubscribe();
  return "failed";
}

async function turnOff(): Promise<Status> {
  const current = await (await pushManager()).getSubscription();
  if (current) {
    await turnPushOff(current.endpoint);
    await current.unsubscribe();
  }
  return "off";
}

/** Turns on notifications that arrive while Financer is closed, for this device only. */
export function PushToggle({ publicKey }: { publicKey: string }) {
  const [status, setStatus] = useState<Status>("checking");
  const [busy, start] = useTransition();
  const run = (work: () => Promise<Status>) => start(async () => {
    const next = await work().catch((): Status => "failed");
    setStatus(next);
  });
  useEffect(() => {
    let current = true;
    check(publicKey).catch((): Status => "off").then((next) => { if (current) setStatus(next); });
    return () => { current = false; };
  }, [publicKey]);

  const canChange = status === "on" || status === "off" || status === "failed";
  return (
    <div className="mt-8">
      <h3 className="text-sm font-medium">When Financer is closed</h3>
      <p className="mb-3 mt-1 text-sm text-muted">
        Sends the notifications you chose above to this device. Reminders without a time arrive at 9 am.
      </p>
      <p aria-live="polite" className="mb-3 text-sm empty:hidden">{EXPLANATION[status]}</p>
      {canChange && (
        <Button variant="outline" disabled={busy} aria-busy={busy} onClick={() => run(status === "on" ? turnOff : () => turnOn(publicKey))}>
          {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
          {status === "on" ? "Turn off on this device" : "Turn on for this device"}
        </Button>
      )}
    </div>
  );
}
