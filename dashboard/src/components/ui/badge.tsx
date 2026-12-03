import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";
import type { Tone } from "@/lib/constants";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-2xs font-medium whitespace-nowrap transition-colors [&_svg]:size-3",
  {
    variants: {
      tone: {
        neutral: "border-border bg-surface-muted text-foreground",
        primary: "border-primary/20 bg-primary-soft text-primary-soft-foreground",
        success: "border-success/25 bg-success-soft text-success-foreground",
        warning: "border-warning/30 bg-warning-soft text-warning-foreground",
        danger: "border-danger/25 bg-danger-soft text-danger-foreground",
        info: "border-info/25 bg-info-soft text-info-foreground",
        muted: "border-border/70 bg-transparent text-muted-foreground",
        outline: "border-border bg-transparent text-foreground",
      },
      size: {
        sm: "px-1.5 py-0 text-[10px]",
        default: "px-2 py-0.5",
        lg: "px-2.5 py-1 text-xs",
      },
    },
    defaultVariants: { tone: "neutral", size: "default" },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {
  tone?: Tone | "outline";
}

function Badge({ className, tone, size, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone, size }), className)} {...props} />;
}

export { Badge, badgeVariants };
