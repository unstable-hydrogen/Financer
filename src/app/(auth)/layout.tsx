import Link from "@/components/ui/link";
import { PageMotion } from "@/components/motion";
import { Logo } from "@/components/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main>
      <PageMotion className="mx-auto flex w-full max-w-sm flex-col justify-center px-page py-12">
        <Link href="/" className="mb-12 self-start"><Logo /></Link>
        {children}
      </PageMotion>
    </main>
  );
}
