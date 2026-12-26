"use client";

import { useOffline } from "next/offline";
import { useEffect, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";

/** The browser's offer to install, which it makes once, soon after a page loads. */
type InstallOffer = Event & { prompt: () => Promise<unknown> };
let offer: InstallOffer | null = null;
const watchers = new Set<() => void>();
const setOffer = (next: InstallOffer | null) => {
  offer = next;
  watchers.forEach((notify) => notify());
};
const watchOffer = (notify: () => void) => {
  watchers.add(notify);
  return () => void watchers.delete(notify);
};

/** Runs on every page: turns on the offline page and remembers the offer to install. */
export function AppSetup() {
  useEffect(() => {
    // Failing is fine. Everything except the offline page works without it.
    navigator.serviceWorker?.register("/sw.js", { updateViaCache: "none" }).catch(() => {});
    const offered = (event: Event) => setOffer(event as InstallOffer);
    const installed = () => setOffer(null);
    window.addEventListener("beforeinstallprompt", offered);
    window.addEventListener("appinstalled", installed);
    return () => {
      window.removeEventListener("beforeinstallprompt", offered);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);
  return null;
}

/** Next.js holds back anything sent while offline and sends it once the connection returns. */
export function OfflineNotice() {
  const offline = useOffline();
  return (
    <div role="status" className="pointer-events-none fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 flex justify-center lg:bottom-6">
      {offline && (
        <p className="rounded-lg bg-foreground px-4 py-2 text-sm text-background shadow-lg">
          You&apos;re offline. Keep this page open, and it will carry on when you&apos;re back.
        </p>
      )}
    </div>
  );
}

/** Stops push in this browser, so whoever uses it next doesn't get the last person's reminders. */
export async function forgetPush() {
  const worker = await navigator.serviceWorker?.getRegistration();
  await (await worker?.pushManager?.getSubscription())?.unsubscribe();
}

const never = () => () => {};
const isInstalled = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
// iPads report themselves as Macs, but Macs have no touch screen.
export const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export function InstallApp() {
  const canInstall = useSyncExternalStore(watchOffer, () => offer, () => null);
  const installed = useSyncExternalStore(never, isInstalled, () => false);
  const apple = useSyncExternalStore(never, isApple, () => false);
  if (installed) return <p className="text-sm text-muted">You&apos;re using the installed app.</p>;
  return (
    <>
      <p className="mb-4 text-sm text-muted">
        Opens Financer in its own window, from your home screen or start menu. It still needs a connection.
      </p>
      {canInstall ? (
        <Button variant="outline" onClick={() => canInstall.prompt().catch(() => {}).finally(() => setOffer(null))}>Install Financer</Button>
      ) : (
        <p className="text-sm">
          {apple
            ? <>In Safari, tap <b>Share</b>, then <b>Add to Home Screen</b>.</>
            : <>Open your browser&apos;s menu and choose <b>Install app</b> or <b>Add to Home screen</b>.</>}
        </p>
      )}
    </>
  );
}
