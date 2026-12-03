import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";

import { cn } from "@/lib/utils";

const alertVariants = cva("flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-sm", {
  variants: {
    tone: {
      info: "border-info/25 bg-info-soft text-info-foreground",
      success: "border-success/25 bg-success-soft text-success-foreground",
      warning: "border-warning/30 bg-warning-soft text-warning-foreground",
      danger: "border-danger/25 bg-danger-soft text-danger-foreground",
      neutral: "border-border bg-surface-muted text-foreground",
    },
  },
  defaultVariants: { tone: "info" },
});

const ICONS = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: XCircle,
  neutral: Info,
};

export interface AlertProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof alertVariants> {
  title?: string;
  icon?: React.ElementType | null;
}

export function Alert({ className, tone = "info", title, icon, children, ...props }: AlertProps) {
  const Icon = icon === null ? null : (icon ?? ICONS[tone ?? "info"]);
  return (
    <div role="alert" className={cn(alertVariants({ tone }), className)} {...props}>
      {Icon ? <Icon className="mt-0.5 size-4 shrink-0" /> : null}
      <div className="min-w-0 flex-1">
        {title ? <p className="font-medium">{title}</p> : null}
        {children ? <div className={cn("text-[13px] leading-relaxed", title && "mt-0.5 opacity-90")}>{children}</div> : null}
      </div>
    </div>
  );
}
