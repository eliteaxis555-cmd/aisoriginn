"use client";

import * as React from "react";
import Link from "next/link";
import { Headphones, PhoneCall, Radio } from "lucide-react";

import type { Call } from "@/lib/types";
import { CALL_OUTCOME, SENTIMENT } from "@/lib/constants";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { formatClock } from "@/lib/format";

export function LiveCalls({ calls, compact = false }: { calls: Call[]; compact?: boolean }) {
  const [tick, setTick] = React.useState(0);

  React.useEffect(() => {
    if (calls.length === 0) return;
    const timer = window.setInterval(() => setTick((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [calls.length]);

  if (calls.length === 0) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-dashed border-border bg-card px-4 py-5">
        <div className="grid size-9 place-items-center rounded-full bg-surface-muted text-muted-foreground">
          <PhoneCall className="size-4" />
        </div>
        <div>
          <p className="text-[13px] font-medium">No calls in progress</p>
          <p className="text-[12px] text-muted-foreground">
            Live calls appear here as soon as the agent connects.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={compact ? "space-y-2" : "grid gap-2 sm:grid-cols-2"}>
      {calls.map((call) => {
        const elapsed = (call.duration_seconds ?? 0) + tick;
        return (
          <div
            key={call.id}
            className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5"
          >
            <div className="relative grid size-9 shrink-0 place-items-center rounded-full bg-success-soft text-success-foreground">
              <Radio className="size-4" />
              <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-success ring-2 ring-card" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <Link
                  href={`/calls/${call.id}`}
                  className="truncate text-[13px] font-medium hover:underline"
                >
                  {call.lead?.name ?? call.to_number}
                </Link>
                <span className="tabular shrink-0 text-[11px] text-muted-foreground">{formatClock(elapsed)}</span>
              </div>
              <p className="truncate text-[11.5px] text-muted-foreground">
                {call.campaign?.name ?? "Inbound"}
              </p>
            </div>
            <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
              {call.sentiment ? (
                <StatusBadge meta={SENTIMENT[call.sentiment]} showDot={false} size="sm" />
              ) : (
                <StatusBadge meta={CALL_OUTCOME[call.outcome]} showDot={false} size="sm" />
              )}
              <Button variant="ghost" size="icon-sm" aria-label="Listen live" title="Listen live">
                <Headphones className="size-3.5" />
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
