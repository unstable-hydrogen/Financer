"use client";

import { RadioGroup } from "radix-ui";
import { cn } from "@/lib/utils";

/** A choice between a few options that are all visible. The line below slides to the chosen one. */
export function Segments<T extends string>({ label, hideLabel, value, options, onChange, className }: {
  label: string; hideLabel?: boolean; value: T; options: readonly (readonly [value: T, label: string])[]; onChange: (value: T) => void; className?: string;
}) {
  const at = options.findIndex(([v]) => v === value);
  return (
    <div className={cn("space-y-1", className)}>
      {!hideLabel && <p className="text-sm font-medium" aria-hidden>{label}</p>}
      <RadioGroup.Root
        aria-label={label} value={value} orientation="horizontal"
        className="relative grid" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      >
        {options.map(([v, text]) => (
          <RadioGroup.Item
            key={v} value={v}
            // Arrow keys arrive as clicks too. onValueChange would also fire when React resets the form.
            onClick={() => onChange(v)}
            className="h-10 truncate rounded-sm px-2 text-sm text-muted transition-colors hover:text-foreground data-[state=checked]:text-foreground"
          >
            {text}
          </RadioGroup.Item>
        ))}
        <span
          className="pointer-events-none absolute bottom-0 left-0 flex justify-center transition-transform duration-300 ease-glide forced-color-adjust-none" aria-hidden
          style={{ width: `${100 / options.length}%`, transform: `translateX(${at * 100}%)` }}
        >
          <span className="h-0.5 w-8 bg-primary" />
        </span>
      </RadioGroup.Root>
    </div>
  );
}
