import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const styles = cva(
  "inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium transition-[color,background-color,opacity,transform,filter] duration-150 active:scale-[0.98] disabled:opacity-60 disabled:active:scale-100",
  {
    variants: {
      variant: {
        primary: "bg-foreground text-background hover:opacity-88",
        outline: "bg-subtle hover:bg-accent",
        ghost: "hover:bg-subtle",
        danger: "bg-danger-soft text-danger hover:brightness-110",
      },
      size: { default: "h-11 px-4", icon: "size-11" },
    },
    defaultVariants: { variant: "primary", size: "default" },
  },
);

type Props = ComponentProps<"button"> & VariantProps<typeof styles> & { asChild?: boolean };

export function Button({ className, variant, size, asChild, ...props }: Props) {
  const Tag = asChild ? Slot.Root : "button";
  return <Tag className={cn(styles({ variant, size }), className)} {...props} />;
}
