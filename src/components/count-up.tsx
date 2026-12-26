"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { formatMoney } from "@/lib/money";

const LENGTH = 1100;
/** The last amount shown under each name, so that a figure counts on from there after a change. */
const last = new Map<string, string>();
const never = () => () => {};

/**
 * An amount that counts to its value when it comes into view, or from the old value when it
 * changes. The page always contains the exact amount: only the drawing in between is approximate.
 * It stays still if it was on screen as the page first loaded, and for people who prefer less motion.
 */
export function CountUp({ id, value, currency }: { id: string; value: string; currency: string }) {
  const text = formatMoney(value, currency);
  const box = useRef<HTMLSpanElement>(null);
  const loading = useSyncExternalStore(never, () => false, () => true);
  const [first] = useState(loading);

  useEffect(() => {
    const node = box.current!;
    let frame = 0;
    let waited = false;
    const count = (from: string) => {
      last.set(id, value);
      if (from === value || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const [a, b] = [Number(from), Number(value)]; // for the drawing, not the amount
      const begun = performance.now();
      const draw = (now: number) => {
        const t = Math.min(Math.max((now - begun) / LENGTH, 0), 1);
        node.textContent = t === 1 ? text : formatMoney(String(Math.round(a + (b - a) * (1 - (1 - t) ** 4))), currency);
        if (t < 1) frame = requestAnimationFrame(draw);
      };
      draw(begun);
    };
    const watch = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) { waited = true; return; }
      watch.disconnect();
      count(waited ? "0" : last.get(id) ?? (first ? value : "0"));
    });
    watch.observe(node);
    return () => { watch.disconnect(); cancelAnimationFrame(frame); node.textContent = text; };
  }, [id, value, text, currency, first]);

  // Keyed, because the text inside is also written above.
  return <span ref={box} key={text}>{text}</span>;
}
