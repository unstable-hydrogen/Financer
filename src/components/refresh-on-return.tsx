"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const STALE_AFTER = 5 * 60_000;

/** Reloads the page's data when someone comes back to a tab or installed app left open. */
export function RefreshOnReturn() {
  const router = useRouter();
  useEffect(() => {
    let loaded = Date.now();
    const check = () => {
      if (document.visibilityState !== "visible" || Date.now() - loaded < STALE_AFTER) return;
      loaded = Date.now();
      router.refresh();
    };
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [router]);
  return null;
}
