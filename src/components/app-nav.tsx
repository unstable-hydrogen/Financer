"use client";

import {
  Bell, CalendarCheck, CalendarDays, ChartColumn, Compass, Eye, EyeOff, HandCoins, Inbox, LayoutDashboard, LogOut, Map, Menu,
  PiggyBank, Search, Settings, Smartphone, Target, TrendingUp, Users, Wallet, X,
} from "lucide-react";
import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { Dialog } from "radix-ui";
import { useEffect, useState } from "react";
import { logout } from "@/app/actions/auth";
import { togglePrivacy } from "@/app/actions/planning";
import { forgetPush } from "@/components/app-setup";
import { openSearch } from "@/components/command";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/page";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/money", label: "Money map", icon: Map },
  { href: "/plan", label: "Plan", icon: Compass },
  { href: "/savings", label: "Savings", icon: PiggyBank },
  { href: "/goals", label: "Goals", icon: Target },
  { href: "/lending", label: "Lending", icon: HandCoins },
  { href: "/owing", label: "Owing", icon: Users },
  { href: "/collections", label: "Collections", icon: CalendarCheck },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/investments", label: "Investments", icon: TrendingUp },
  { href: "/income-expenses", label: "Income & Expenses", icon: Wallet, optional: true },
  { href: "/reminders", label: "Reminders", icon: Bell },
  { href: "/analytics", label: "Analytics", icon: ChartColumn },
  { href: "/settings", label: "Profile & Settings", icon: Settings },
];
const MOBILE_TABS = ["/dashboard", "/plan", "/lending", "/calendar"];
/** The colour behind the header, --background in globals.css. */
const BAR = { light: "#f7f7f5", dark: "#0d0e0f" };

function NavLinks({ showOptional, onNavigate }: { showOptional: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const items = ITEMS.filter((i) => showOptional || !i.optional);
  const at = items.findIndex(({ href }) => pathname === href || pathname.startsWith(`${href}/`));
  return (
    <ul className="relative space-y-1">
      {/* One mark that slides to the current page. Each row is 2.75rem high with its gap. */}
      <li
        aria-hidden style={{ transform: `translateY(${Math.max(at, 0) * 2.75}rem)` }}
        className={cn("absolute -left-4 top-2.5 h-5 w-0.5 bg-primary transition-[transform,opacity] duration-400 ease-glide", at < 0 && "opacity-0")}
      />
      {items.map(({ href, label, icon: Icon }, i) => {
        const active = i === at;
        return (
          <li key={href}>
            <Link
              href={href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-10 items-center gap-3 rounded-sm text-sm transition-colors duration-200",
                active ? "font-medium" : "text-muted hover:text-foreground",
              )}
            >
              <Icon className="size-[1.125rem]" strokeWidth={1.6} aria-hidden />
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Who is logged in, and the way out. */
function Account({ name }: { name: string }) {
  return (
    <form action={logout} onSubmit={() => { forgetPush().catch(() => {}); }} className="mt-4 flex items-center gap-3">
      <Avatar name={name || "Financer"} className="size-9" />
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{name || "Your account"}</span>
      <Button variant="ghost" size="icon" aria-label="Log out" title="Log out" className="text-muted hover:text-foreground">
        <LogOut className="size-[1.125rem]" aria-hidden />
      </Button>
    </form>
  );
}

function PrivacyButton({ hidden }: { hidden: boolean }) {
  const Icon = hidden ? EyeOff : Eye;
  return (
    <form action={togglePrivacy}>
      <Button variant="ghost" size="icon" aria-label="Privacy" aria-pressed={hidden} title={hidden ? "Show amounts (P)" : "Hide amounts (P)"} className="text-muted hover:text-foreground"><Icon className="size-[1.125rem]" strokeWidth={1.6} aria-hidden /></Button>
    </form>
  );
}

function NotificationsLink({ unread }: { unread: number }) {
  return (
    <Button asChild variant="ghost" size="icon">
      <Link href="/notifications" aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"} className="relative text-muted hover:text-foreground">
        <Inbox className="size-5" aria-hidden />
        {unread > 0 && (
          <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[0.625rem] font-medium text-background" aria-hidden>
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </Link>
    </Button>
  );
}

export function AppNav({ name, showOptional, theme, unread, hidden }: { name: string; showOptional: boolean; theme: string; unread: number; hidden: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const tab = MOBILE_TABS.findIndex((href) => pathname === href || pathname.startsWith(`${href}/`));
  const { setTheme, resolvedTheme } = useTheme();

  // The saved preference follows the account to every device.
  useEffect(() => setTheme(theme), [theme, setTheme]);

  // The device's own bars match the header, even if the chosen theme isn't the device's.
  useEffect(() => {
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
      meta.content = resolvedTheme === "light" ? BAR.light : BAR.dark;
    }
  }, [resolvedTheme, pathname]);

  return (
    <>
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col bg-background p-6 lg:flex">
        <div className="mb-6 flex items-center justify-between">
          <Link href="/dashboard" className="py-1"><Logo /></Link>
          <span className="-mr-3 flex"><PrivacyButton hidden={hidden} /><NotificationsLink unread={unread} /></span>
        </div>
        <button type="button" onClick={openSearch} className="mb-6 flex h-10 items-center gap-2.5 rounded-lg bg-subtle px-3 text-sm text-muted transition-colors hover:text-foreground">
          <Search className="size-4" aria-hidden /> Search <kbd className="ml-auto font-sans text-xs">Ctrl K</kbd>
        </button>
        <nav aria-label="Main" className="-ml-4 flex-1 overflow-y-auto pl-4"><NavLinks showOptional={showOptional} /></nav>
        <Account name={name} />
      </aside>

      <header className="bar-top sticky top-0 z-10 flex items-center justify-between bg-background/90 pb-1.5 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pt-[calc(0.375rem+env(safe-area-inset-top))] backdrop-blur-xl lg:hidden">
        <Link href="/dashboard" aria-label="Financer, dashboard"><Logo /></Link>
        <span className="flex">
          <Button variant="ghost" size="icon" aria-label="Search" onClick={openSearch} className="text-muted"><Search className="size-[1.125rem]" strokeWidth={1.6} aria-hidden /></Button>
          <PrivacyButton hidden={hidden} />
          <Button asChild variant="ghost" size="icon" className="text-muted"><Link href="/pocket" aria-label="Pocket view"><Smartphone className="size-[1.125rem]" strokeWidth={1.6} aria-hidden /></Link></Button>
          <NotificationsLink unread={unread} />
        </span>
      </header>

      <nav aria-label="Main" className="bar-bottom fixed inset-x-0 bottom-0 z-10 grid grid-cols-5 bg-background/95 backdrop-blur-xl pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] lg:hidden">
        <span
          aria-hidden style={{ transform: `translateX(${Math.max(tab, 0) * 100}%)` }}
          className={cn("pointer-events-none absolute left-0 top-0 flex w-1/5 justify-center transition-[transform,opacity] duration-400 ease-glide", tab < 0 && "opacity-0")}
        >
          <span className="h-0.5 w-6 bg-primary" />
        </span>
        {ITEMS.filter((i) => MOBILE_TABS.includes(i.href)).map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn("relative flex h-16 flex-col items-center justify-center gap-1 text-xs", active ? "font-medium" : "text-muted")}
            >
              <Icon className="size-5" strokeWidth={1.6} aria-hidden />
              {label}
            </Link>
          );
        })}
        <Dialog.Root open={open} onOpenChange={setOpen}>
          <Dialog.Trigger className="flex h-16 flex-col items-center justify-center gap-1 text-xs text-muted">
            <Menu className="size-5" aria-hidden />
            More
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-20 bg-black/60 backdrop-blur-sm data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
            <Dialog.Content aria-describedby={undefined} className="fixed inset-y-0 right-0 z-30 flex w-72 max-w-[85vw] flex-col data-[state=closed]:animate-drawer-out data-[state=open]:animate-drawer-in overflow-y-auto bg-card pb-[max(1rem,env(safe-area-inset-bottom))] pl-6 pr-[max(1rem,env(safe-area-inset-right))] pt-[max(1rem,env(safe-area-inset-top))]">
              <div className="mb-4 flex items-center justify-between">
                <Dialog.Title className="font-medium">Menu</Dialog.Title>
                <Dialog.Close asChild>
                  <Button variant="ghost" size="icon" aria-label="Close menu"><X className="size-5" aria-hidden /></Button>
                </Dialog.Close>
              </div>
              <nav aria-label="All sections" className="flex-1">
                <NavLinks showOptional={showOptional} onNavigate={() => setOpen(false)} />
              </nav>
              <Account name={name} />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </nav>
    </>
  );
}
