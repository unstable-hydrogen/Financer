"use client";

import { Button } from "@/components/ui/button";

/** Shown when a signed-out page fails, or when the signed-in area can't load at all. */
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-start justify-center gap-4 px-4">
      <div role="alert">
        <h1 className="text-2xl font-medium tracking-tight">Financer can&apos;t be reached</h1>
        <p className="mt-2 text-muted">This is usually temporary. Your records stay where they are.</p>
      </div>
      <Button onClick={() => retry()}>Try again</Button>
    </main>
  );
}
