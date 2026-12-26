"use client";

import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, ViewTransition, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/* ---------------------------------------------------------------------------
   Between pages. Every page is a face of one cube. The sections go round it in the order of the
   menu, and a record is reached by tipping the cube forward. The drawing is in globals.css.
   --------------------------------------------------------------------------- */

const ORDER = [
  "dashboard", "money", "plan", "savings", "goals", "lending", "owing", "collections", "calendar", "investments", "income-expenses", "reminders", "analytics", "activity", "rewind", "story", "settings", "notifications", "pocket",
];
type Turn = "next" | "previous" | "in" | "out";

export function turnBetween(from: string, to: string): Turn {
  const [a, b] = [from, to].map((path) => path.split("/").filter(Boolean));
  if (a[0] === b[0]) return b.length >= a.length ? "in" : "out";
  return ORDER.indexOf(b[0]) >= ORDER.indexOf(a[0]) ? "next" : "previous";
}

let previous: string | null = null;
/** Where the page being left was scrolled to. By the time it turns away, the new one is at its top. */
let scrolled = 0;
/** React leaves out view transitions for the browser's back and forward buttons. */
let byBrowser = false;
if (typeof window !== "undefined") {
  window.addEventListener("scroll", () => { scrolled = window.scrollY; }, { passive: true });
  window.addEventListener("popstate", () => { byBrowser = true; });
  window.addEventListener("click", () => { byBrowser = false; }, { capture: true });
}

function prepareTurn(face: HTMLElement, turn: Turn) {
  const root = document.documentElement;
  const [view, top] = [window.innerHeight, face.getBoundingClientRect().top + window.scrollY];
  const set = (name: string, size: number) => root.style.setProperty(name, `${size}px`);
  // The cube turns around its middle, so half a face is how far the middle is behind it.
  set("--half", (turn === "in" || turn === "out" ? view : face.offsetWidth) / 2);
  set("--view", view);
  // The middle of what is on screen, measured on each page.
  set("--old-y", scrolled + view / 2 - top);
  set("--new-y", view / 2 - top);
  root.dataset.turn = turn;
  if (!byBrowser) return;
  byBrowser = false;
  // The browser puts the page back where it was first. Then the page itself turns in.
  requestAnimationFrame(() => {
    set("--new-y", window.scrollY + view / 2 - top);
    face.dataset.turning = "";
    setTimeout(() => { delete face.dataset.turning; }, 1050);
  });
}

export function PageMotion({ children, className }: { children: ReactNode; className?: string }) {
  const pathname = usePathname();
  const face = useRef<HTMLDivElement>(null);
  // Runs while the browser holds the picture of the old page, before it starts to move.
  useLayoutEffect(() => {
    const from = previous;
    previous = pathname;
    if (from !== null && from !== pathname) prepareTurn(face.current!, turnBetween(from, pathname));
  }, [pathname]);
  return (
    <ViewTransition key={pathname} exit="page-out" enter="page-in" default="none">
      <div ref={face} data-face className={cn("face", className)}>{children}</div>
    </ViewTransition>
  );
}

/* ---------------------------------------------------------------------------
   Within a page
   --------------------------------------------------------------------------- */

/** A section whose graphs wait to be drawn until someone can see them. */
export function Seen({ className, ...props }: ComponentProps<"section">) {
  const [seen, setSeen] = useState(false);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const watch = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setSeen(true);
      watch.disconnect();
    }, { rootMargin: "0px 0px -8% 0px" });
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);
  return <section ref={box} data-seen={seen ? "yes" : "no"} className={cn("part", className)} {...props} />;
}

/** One screen of a page that is told in several. */
export function Scene({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  return <div id={id} data-scene className={cn("flex min-h-svh flex-col justify-center py-16 lg:py-20", className)}>{children}</div>;
}

/** Marks beside a page of scenes: where you are, and a way to jump. */
export function SceneRail({ scenes }: { scenes: { id: string; name: string }[] }) {
  const [active, setActive] = useState(scenes[0]?.id);
  useEffect(() => {
    const watch = new IntersectionObserver(
      (entries) => { for (const e of entries) if (e.isIntersecting) setActive(e.target.id); },
      { rootMargin: "-50% 0px -50% 0px" }, // whatever crosses the middle of the screen
    );
    for (const { id } of scenes) {
      const scene = document.getElementById(id);
      if (scene) watch.observe(scene);
    }
    return () => watch.disconnect();
  }, [scenes]);
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
  });
  return (
    <nav aria-label="Parts of this page" className="fixed right-3 top-1/2 z-10 hidden -translate-y-1/2 xl:block">
      <ul>
        {scenes.map(({ id, name }) => (
          <li key={id}>
            <button type="button" onClick={() => go(id)} aria-label={`Go to ${name}`} aria-current={active === id ? "true" : undefined} title={name} className="group flex h-7 w-8 items-center justify-end">
              <span className={cn("h-0.5 bg-foreground transition-[width,opacity] duration-400 ease-glide", active === id ? "w-6" : "w-3 opacity-30 group-hover:w-5 group-hover:opacity-70")} />
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
