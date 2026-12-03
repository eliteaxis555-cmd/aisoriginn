"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";

const RANGES = [
  { value: "today", label: "Today" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
] as const;

export function RangeSelector({ value }: { value: string }) {
  const router = useRouter();

  return (
    <div className="inline-flex h-8 items-center rounded-md border border-border bg-card p-0.5">
      {RANGES.map((range) => {
        const active = value === range.value;
        return (
          <button
            key={range.value}
            onClick={() => router.push(`?range=${range.value}`)}
            className={cn(
              "h-7 rounded-[5px] px-2.5 text-[12px] font-medium transition-colors",
              active
                ? "bg-surface-muted text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {range.label}
          </button>
        );
      })}
    </div>
  );
}
