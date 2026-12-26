import { ArrowUpRight, ChevronLeft, type LucideIcon } from "lucide-react";
import { Seen } from "@/components/motion";
import Link from "@/components/ui/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

export function PageHeader({ title, description, back, children }: {
  title: ReactNode; description?: ReactNode; back?: { href: string; label: string }; children?: ReactNode;
}) {
  return (
    <header className="leaves mb-10 lg:mb-14">
      {back && (
        <Link href={back.href} className="-ml-1 mb-2 inline-flex min-h-8 items-center gap-1 text-sm text-muted transition-colors hover:text-foreground">
          <ChevronLeft className="size-4" aria-hidden /> {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-medium tracking-tight break-words sm:text-3xl">{title}</h1>
          {description && <p className="mt-1.5 text-sm text-muted">{description}</p>}
        </div>
        {children && <div className="flex flex-wrap gap-2">{children}</div>}
      </div>
    </header>
  );
}


export function Panel({ title, action, children, className, center }: {
  title?: string; action?: ReactNode; children: ReactNode; className?: string;
  /** Lays the panel out as a column. */
  center?: boolean;
}) {
  return (
    <Seen className={cn("mb-14", center && "flex flex-col", className)}>
      {(title || action) && (
        <div className="mb-5 flex items-center justify-between gap-4">
          <h2 className="text-base font-medium">{title}</h2>
          {action}
        </div>
      )}
      {center ? <div>{children}</div> : children}
    </Seen>
  );
}

/** The link in a panel's corner that opens the full page. */
export function OpenLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="group relative z-1 -my-1 inline-flex min-h-8 shrink-0 items-center gap-1 text-sm text-muted transition-colors hover:text-foreground">
      {children}
      <ArrowUpRight className="size-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden />
    </Link>
  );
}

/** Supporting figures, each with its name above it. */
export function FigureGrid({ items, className }: { items: [label: string, value: ReactNode][]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-2 gap-x-6 gap-y-5", className)}>
      {items.map(([name, figure]) => (
        <div key={name} className="min-w-0">
          <dt className="text-sm text-muted">{name}</dt>
          <dd className="mt-1 font-medium tabular-nums">{figure}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * One headline figure with its supporting figures. A small chart can go beside the headline, and
 * a larger one, as children, between the two.
 */
export function Figures({ title, action, label, value, hint, aside, items, narrow, className, children }: {
  title?: string; action?: ReactNode; label: string; value: string; hint?: ReactNode; aside?: ReactNode;
  items: [label: string, value: string][]; narrow?: boolean; className?: string; children?: ReactNode;
}) {
  return (
    <Panel title={title} action={action} className={cn("flex flex-col", className)}>
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-muted">{label}</p>
          <p className="mt-1.5 text-4xl font-medium tracking-tight break-words tabular-nums sm:text-6xl"><span className="figure inline-block">{value}</span></p>
          {hint && <p className="mt-2 text-sm text-muted">{hint}</p>}
        </div>
        {aside}
      </div>
      {children && <div className="mt-6 flex flex-1 flex-col">{children}</div>}
      <FigureGrid items={items} className={cn("mt-10", narrow ? "sm:grid-cols-3" : "sm:grid-cols-3 lg:grid-cols-4")} />
    </Panel>
  );
}

/** A wide panel with a narrower one, or a Stack, beside it on large screens. */
export function Beside({ children }: { children: ReactNode }) {
  return <div className="mb-14 grid grid-cols-1 gap-x-16 gap-y-14 *:mb-0 lg:grid-cols-5 lg:*:first:col-span-3 lg:*:last:col-span-2 lg:*:only:col-span-5">{children}</div>;
}

/** Panels on top of each other, the last of which takes up any height left over. */
export function Stack({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-14 *:mb-0 *:last:flex-1">{children}</div>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="py-16">
      <p className="font-medium">{title}</p>
      {children && <div className="mt-1.5 max-w-md text-sm text-muted">{children}</div>}
    </div>
  );
}

const TONES = { neutral: "bg-input", good: "bg-positive", warn: "bg-warning", bad: "bg-danger" };
export function Badge({ tone = "neutral", children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap", tone === "bad" ? "text-danger" : "text-muted")}>
      <span className={cn("size-1.5 rounded-full", TONES[tone])} aria-hidden />{children}
    </span>
  );
}

export function TextLink({ className, ...props }: ComponentProps<typeof Link>) {
  return <Link {...props} className={cn("font-medium text-foreground underline decoration-primary/60 underline-offset-4 transition-colors hover:decoration-primary", className)} />;
}

/** A link in the color of the text around it, for lists where every row has several. */
export function QuietLink({ className, ...props }: ComponentProps<typeof Link>) {
  return <Link {...props} className={cn("underline decoration-input/50 underline-offset-4 transition-colors hover:text-foreground hover:decoration-current", className)} />;
}

/** The first letters of a person's name. Decoration only, because the name is always beside it. */
export function Avatar({ name, className }: { name: string; className?: string }) {
  const letters = name.trim().split(/\s+/).map((w) => [...w][0]).filter(Boolean);
  const initials = (letters.length > 1 ? [letters[0], letters[letters.length - 1]] : letters).join("").toUpperCase();
  return (
    <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-full bg-subtle text-xs font-medium text-muted", className)} aria-hidden>
      {initials || "?"}
    </span>
  );
}

/** A round icon at the start of a list row. */
export function RowIcon({ icon: Icon, good }: { icon: LucideIcon; good?: boolean }) {
  return (
    <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-full", good ? "bg-subtle text-primary" : "bg-subtle text-muted")}>
      <Icon className="size-[1.125rem]" aria-hidden />
    </span>
  );
}

/** A list row that opens one record. Place it inside <ul>. */
export function RowLink({ href, lead, title, detail, value, note }: {
  href: string; lead?: ReactNode; title: ReactNode; detail?: ReactNode; value: ReactNode; note?: ReactNode;
}) {
  return (
    <li>
      <Link href={href} className="row flex items-center gap-3 py-3">
        {lead}
        <span className="min-w-0 flex-1 text-sm">
          <span className="block truncate font-medium">{title}</span>
          {detail && <span className="line-clamp-2 text-muted">{detail}</span>}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1 text-right tabular-nums">
          <span className="font-medium">{value}</span>
          {note && <span className="text-sm text-muted">{note}</span>}
        </span>
      </Link>
    </li>
  );
}

/** A bar showing part of a whole. The figure it stands for must also appear as text. */
export function Meter({ label, percent, over }: { label: string; percent: string; over?: boolean }) {
  const width = Math.min(Number(percent), 100); // a percentage for layout, not money
  return (
    <div
      role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={width}
      className="h-1 overflow-hidden bg-subtle forced-color-adjust-none"
    >
      <div className={cn("h-full transition-[width] duration-700 ease-glide", over ? "bg-danger" : "bg-primary")} style={{ width: `${width}%` }} />
    </div>
  );
}

/** Links that switch what the page below them shows. */
export function Tabs({ label, items }: { label: string; items: { href: string; label: string; active: boolean }[] }) {
  return (
    <nav aria-label={label} className="flex w-fit max-w-full flex-wrap gap-x-6">
      {items.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          aria-current={i.active ? "page" : undefined}
          className={cn("relative flex h-10 items-center text-sm transition-colors", i.active ? "after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-primary" : "text-muted hover:text-foreground")}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

/** A page with one form. */
export function FormPage({ children }: { children: ReactNode }) {
  return <div className="max-w-lg">{children}</div>;
}
