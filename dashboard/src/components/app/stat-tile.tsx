import * as React from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";

import { cn } from "@/lib/utils";

export function StatTile({
  label,
  value,
  delta,
  deltaLabel = "vs prev.",
  icon: Icon,
  suffix,
  hint,
  className,
  invertDelta = false,
}: {
  label: string;
  value: React.ReactNode;
  delta?: number | null;
  deltaLabel?: string;
  icon?: React.ElementType;
  suffix?: React.ReactNode;
  hint?: React.ReactNode;
  className?: string;
  /** For metrics where up is bad (e.g. cost). */
  invertDelta?: boolean;
}) {
  const hasDelta = delta != null && Number.isFinite(delta);
  const positive = hasDelta && (invertDelta ? delta! < 0 : delta! > 0);
  const negative = hasDelta && (invertDelta ? delta! > 0 : delta! < 0);

  return (
    <div
      className={cn(
        "group relative flex flex-col justify-between gap-2.5 rounded-lg border border-border bg-card p-4 shadow-[0_1px_2px_0_rgb(0_0_0/0.03)] transition-colors hover:border-input",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11.5px] font-medium tracking-wide text-muted-foreground">{label}</p>
        {Icon ? <Icon className="size-3.5 shrink-0 text-subtle-foreground" /> : null}
      </div>
      <div className="flex items-baseline gap-1.5">
        <span className="tabular text-[26px] leading-none font-semibold tracking-[-0.02em]">{value}</span>
        {suffix ? <span className="text-[12px] text-muted-foreground">{suffix}</span> : null}
      </div>
      <div className="flex items-center gap-1.5 text-[11px]">
        {hasDelta ? (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-medium tabular",
              positive && "bg-success-soft text-success-foreground",
              negative && "bg-danger-soft text-danger-foreground",
              !positive && !negative && "bg-surface-muted text-muted-foreground",
            )}
          >
            {positive ? (
              <ArrowUpRight className="size-3" />
            ) : negative ? (
              <ArrowDownRight className="size-3" />
            ) : (
              <Minus className="size-3" />
            )}
            {Math.abs(delta!).toFixed(1)}%
          </span>
        ) : null}
        <span className="truncate text-subtle-foreground">{hint ?? deltaLabel}</span>
      </div>
    </div>
  );
}
