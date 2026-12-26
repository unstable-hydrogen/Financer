"use client";

import { Plus } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** One figure in a list of them. Pressing it opens what the figure is made of, in place. */
export function ExpandRow({ title, value, hint, children }: { title: string; value: ReactNode; hint?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <section aria-label={title}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="row group flex w-full items-center gap-4 py-4 text-left">
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-muted">{title}</span>
          <span className="mt-1 block text-2xl font-medium tracking-tight break-words tabular-nums sm:text-3xl">{value}</span>
          {hint && <span className="mt-1 block text-sm text-muted">{hint}</span>}
        </span>
        <Plus className={cn("size-4 shrink-0 text-muted transition-[transform,color] duration-300 ease-glide group-hover:text-foreground", open && "rotate-45")} aria-hidden />
      </button>
      <div id={id} inert={!open} className={cn("grid transition-[grid-template-rows] duration-300 ease-glide", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        <div className="overflow-hidden">
          <div className={cn("pb-6 pt-1 text-sm transition-opacity duration-300", !open && "opacity-0")}>{children}</div>
        </div>
      </div>
    </section>
  );
}

/** Lines of an amount and what it is made of. */
export function Breakdown({ items }: { items: [label: string, value: ReactNode, strong?: boolean][] }) {
  return (
    <dl className="space-y-2">
      {items.map(([label, value, strong]) => (
        <div key={label} className={cn("flex justify-between gap-4", strong && "pt-2 font-medium")}>
          <dt className={strong ? undefined : "text-muted"}>{label}</dt><dd className="text-right tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
