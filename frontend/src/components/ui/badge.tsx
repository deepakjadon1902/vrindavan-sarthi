import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex min-h-7 items-center gap-1.5 rounded-[var(--radius-small)] border px-2.5 py-1 font-body text-xs font-semibold leading-tight transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground hover:bg-primary/85",
        secondary: "border-border bg-secondary text-secondary-foreground hover:bg-secondary/80",
        destructive: "border-transparent bg-destructive text-destructive-foreground hover:bg-destructive/80",
        outline: "border-border bg-white text-foreground",
        success: "border-transparent bg-[var(--color-success-bg)] text-[var(--color-success)]",
        warning: "border-transparent bg-[var(--color-warning-bg)] text-[var(--color-warning)]",
        error: "border-transparent bg-[var(--color-error-bg)] text-[var(--color-error)]",
        info: "border-transparent bg-[var(--color-info-bg)] text-[var(--color-info)]",
        inactive: "border-border bg-[var(--color-disabled-bg)] text-[var(--color-text-secondary)]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
