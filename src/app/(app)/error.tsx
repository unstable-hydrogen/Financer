"use client";

import { Button } from "@/components/ui/button";

export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div role="alert" className="py-10">
      <h1 className="text-lg font-medium">This page couldn&apos;t be loaded</h1>
      <p className="mb-4 mt-1 text-sm text-muted">This is usually temporary. Your records stay where they are.</p>
      <Button onClick={() => retry()}>Try again</Button>
    </div>
  );
}
