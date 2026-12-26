import { cookies } from "next/headers";
import { AppNav } from "@/components/app-nav";
import { Command } from "@/components/command";
import { PageMotion } from "@/components/motion";
import { RefreshOnReturn } from "@/components/refresh-on-return";
import { requireProfile } from "@/lib/auth";
import { catchUp } from "@/lib/catch-up";
import { isHidden } from "@/lib/privacy";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [profile, unread, jar] = await Promise.all([requireProfile(), catchUp(), cookies()]);
  return (
    <>
      <RefreshOnReturn />
      <AppNav name={profile.display_name} showOptional={profile.expenses_enabled} theme={profile.theme} unread={unread} hidden={isHidden(jar)} />
      <Command />
      <div className="lg:pl-60">
        {/* Pages full of charts mark themselves with data-wide to use more of a large screen. */}
        <main>
          <PageMotion className="px-page pb-[calc(7rem+env(safe-area-inset-bottom))] pt-6 lg:px-12 lg:pb-20 lg:pt-10">
            <div className="mx-auto max-w-[58rem] has-[[data-wide]]:max-w-[86rem]">{children}</div>
          </PageMotion>
        </main>
      </div>
    </>
  );
}
