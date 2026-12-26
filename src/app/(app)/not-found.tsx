import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";
import { PageHeader } from "@/components/ui/page";

/** For signed-in pages, where the menu stays on screen. */
export default function NotFound() {
  return (
    <>
      <PageHeader title="Page not found" description="It may have been deleted, or the address may be wrong." />
      <Button asChild><Link href="/dashboard">Go to your dashboard</Link></Button>
    </>
  );
}
