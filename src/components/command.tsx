"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { Dialog } from "radix-ui";
import { useEffect, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import { searchIndex, togglePrivacy, type Found } from "@/app/actions/planning";
import { cn } from "@/lib/utils";

const PAGES: Found[] = [
  ["Dashboard", "/dashboard"], ["Money map", "/money"], ["Plan: when can I lend?", "/plan"], ["Activity", "/activity"], ["Savings", "/savings"], ["Goals", "/goals"], ["Lending", "/lending"], ["Owing", "/owing"], ["Collections", "/collections"],
  ["Calendar", "/calendar"], ["Investments", "/investments"], ["Reminders", "/reminders"], ["Analytics", "/analytics"], ["People and returns", "/analytics?view=people"],
  ["Time machine", "/rewind"], ["Monthly story", "/story"], ["Pocket view", "/pocket"], ["Notifications", "/notifications"], ["Profile & Settings", "/settings"],
].map(([label, href]) => ({ key: href, label, href, detail: "Page" }));
const TASKS: Found[] = [
  ["Create loan", "/lending/loans/new", "N"], ["Record repayment", "/lending/repay", "R"], ["Add someone who owes me", "/owing/new", ""], ["Add savings", "/savings/add", ""], ["Allocate income", "/savings/allocate", ""],
  ["Add borrower", "/lending/borrowers/new", ""], ["Create savings goal", "/goals/new", ""], ["Create reminder", "/reminders/new", ""], ["Schedule collection", "/collections/new", ""], ["Add investment", "/investments/new", ""],
].map(([label, href, key]) => ({ key: href, label, href, detail: key ? `Action, or press ${key}` : "Action" }));

const OPEN = "financer:search";
export const openSearch = () => window.dispatchEvent(new Event(OPEN));

/** Single keys can get in the way of speech input and slips, so they can be turned off on this device. */
const OFF = "financer-keys-off";
const keyWatchers = new Set<() => void>();
const keysOn = () => { try { return localStorage.getItem(OFF) === null; } catch { return true; } };
const watchKeys = (f: () => void) => { keyWatchers.add(f); return () => void keyWatchers.delete(f); };
function setKeys(on: boolean) {
  try { if (on) localStorage.removeItem(OFF); else localStorage.setItem(OFF, "1"); } catch {}
  keyWatchers.forEach((f) => f());
}

/** Keys that work on every page, and the box that finds anything by name. */
export function Command() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const [records, setRecords] = useState<Found[]>([]);
  const [, start] = useTransition();
  const single = useSyncExternalStore(watchKeys, keysOn, () => true);

  useEffect(() => {
    const show = () => {
      setText("");
      setAt(0);
      setOpen(true);
      searchIndex().then(setRecords, () => {});
    };
    const press = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); show(); return; }
      // Only when no field, graph or dialog is using the keyboard.
      const from = e.target as HTMLElement;
      if (!single || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      if (from.closest('input, textarea, select, [contenteditable], [role="slider"], [role="radiogroup"]')) return;
      const key = e.key.toLowerCase();
      if (key === "n") router.push("/lending/loans/new");
      else if (key === "r") router.push("/lending/repay");
      else if (key === "/") show();
      else if (key === "p") start(() => togglePrivacy());
      else if (key === "f") document.querySelector<HTMLElement>("[data-present]")?.click();
      // Wide tables use the arrows to scroll once they are focused.
      else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !from.closest('[role="region"][tabindex]')) {
        // To the page before or after this one in the menu, which turns the cube that way.
        const links = [...document.querySelectorAll<HTMLAnchorElement>('aside nav[aria-label="Main"] a')];
        const now = links.findIndex((a) => a.getAttribute("aria-current") === "page");
        const next = links[now + (e.key === "ArrowRight" ? 1 : -1)];
        if (now < 0 || !next) return;
        router.push(next.getAttribute("href")!);
      } else return;
      e.preventDefault();
    };
    window.addEventListener(OPEN, show);
    window.addEventListener("keydown", press);
    return () => { window.removeEventListener(OPEN, show); window.removeEventListener("keydown", press); };
  }, [router, single]);

  const found = useMemo(() => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    const all = words.length ? [...records, ...TASKS, ...PAGES] : [...TASKS.slice(0, 4), ...PAGES.slice(0, 6)];
    return all.filter((f) => words.every((w) => `${f.label} ${f.detail}`.toLowerCase().includes(w))).slice(0, 9);
  }, [text, records]);
  const chosen = Math.min(at, found.length - 1);
  const go = (f?: Found) => { if (f) { setOpen(false); router.push(f.href); } };

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-20 bg-black/60 backdrop-blur-sm data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
        <Dialog.Content aria-describedby={undefined} className="fixed left-1/2 top-[14vh] z-30 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 rounded-lg bg-card p-2 shadow-float data-[state=closed]:animate-dialog-out data-[state=open]:animate-dialog-in">
          <Dialog.Title className="sr-only">Search</Dialog.Title>
          <div className="flex items-center gap-3 px-3">
            <Search className="size-4 text-muted" aria-hidden />
            <input
              role="combobox" aria-expanded aria-controls="found" aria-activedescendant={found.length ? `found-${chosen}` : undefined} aria-label="Search people, loans, goals, pages and actions"
              value={text} placeholder="A name, a page or something to do" autoComplete="off" className="h-12 flex-1 bg-transparent text-base outline-none"
              onChange={(e) => { setText(e.target.value); setAt(0); }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setAt((chosen + (e.key === "ArrowDown" ? 1 : found.length - 1)) % Math.max(found.length, 1)); }
                if (e.key === "Enter") go(found[chosen]);
              }}
            />
          </div>
          <ul id="found" role="listbox" aria-label="Results" className="mt-1">
            {found.map((f, i) => (
              <li
                key={f.key} id={`found-${i}`} role="option" aria-selected={i === chosen} onPointerMove={() => setAt(i)} onClick={() => go(f)}
                className={cn("flex min-h-11 cursor-pointer items-center justify-between gap-4 rounded-md px-3 text-sm", i === chosen && "bg-accent")}
              >
                <span className="min-w-0 truncate">{f.label}</span><span className="shrink-0 text-xs text-muted">{f.detail}</span>
              </li>
            ))}
          </ul>
          {found.length === 0 && <p className="px-3 py-4 text-sm text-muted">Nothing by that name.</p>}
          <label className="mt-1 flex min-h-10 items-center gap-2.5 px-3 text-xs text-muted">
            <input type="checkbox" checked={single} onChange={(e) => setKeys(e.target.checked)} className="size-4 accent-primary" />
            Single keys: N new loan, R repayment, P hide amounts, F full screen, ← → turn pages
          </label>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
