import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-start justify-center gap-4 px-4">
      <h1 className="text-2xl font-medium tracking-tight">Page not found</h1>
      <Button asChild><Link href="/dashboard">Go to your dashboard</Link></Button>
    </main>
  );
}
