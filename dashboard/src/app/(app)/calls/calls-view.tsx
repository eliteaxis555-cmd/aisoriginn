"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, Flag, PhoneCall, PhoneIncoming, PhoneOutgoing, Tag } from "lucide-react";
import { toast } from "sonner";

import type { Agent, Call, Campaign } from "@/lib/types";
import { CALL_OUTCOME, CALL_STATUS, SENTIMENT } from "@/lib/constants";
import { formatCurrency, formatDateTime, formatDuration, formatPercent, pct } from "@/lib/format";
import { DataTable, FilterChip, TableSearch, Toolbar, type Column } from "@/components/app/data-table";
import { StatusBadge } from "@/components/app/status-badge";
import { EmptyState } from "@/components/app/empty-state";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

const STATUS_FILTERS = [
  { value: "all", label: "All" },
  { value: "in_progress", label: "Live" },
  { value: "completed", label: "Completed" },
  { value: "no_answer", label: "No answer" },
  { value: "failed", label: "Failed" },
] as const;

export function CallsView({
  calls,
  campaigns,
  agents,
}: {
  calls: Call[];
  campaigns: Campaign[];
  agents: Agent[];
}) {
  const router = useRouter();
  const hasLiveCall = calls.some((call) => call.status === "in_progress");
  // Calls are written by the agent's events. Refresh automatically so the list
  // stays current without a manual reload; poll faster while a call is live.
  React.useEffect(() => {
    const timer = setInterval(() => router.refresh(), hasLiveCall ? 8000 : 30000);
    return () => clearInterval(timer);
  }, [hasLiveCall, router]);
  const [query, setQuery] = React.useState("");
  const [status, setStatus] = React.useState("all");
  const [outcome, setOutcome] = React.useState("all");
  const [campaign, setCampaign] = React.useState("all");
  const [agent, setAgent] = React.useState("all");
  const [direction, setDirection] = React.useState("all");
  const [duration, setDuration] = React.useState("all");
  const [flagged, setFlagged] = React.useState(false);
  const [recording, setRecording] = React.useState(false);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return calls.filter((call) => {
      if (q) {
        const haystack = [call.lead?.name, call.lead?.phone, call.campaign?.name, call.summary]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      if (status !== "all" && call.status !== status) return false;
      if (outcome !== "all" && call.outcome !== outcome) return false;
      if (campaign !== "all" && call.campaign_id !== campaign) return false;
      if (agent !== "all" && call.agent_id !== agent) return false;
      if (direction !== "all" && call.direction !== direction) return false;
      if (flagged && !call.flagged) return false;
      if (recording && !call.recording_path) return false;
      const seconds = call.duration_seconds ?? 0;
      if (duration === "short" && seconds >= 60) return false;
      if (duration === "medium" && (seconds < 60 || seconds > 180)) return false;
      if (duration === "long" && seconds <= 180) return false;
      return true;
    });
  }, [calls, query, status, outcome, campaign, agent, direction, flagged, recording, duration]);

  const columns: Column<Call>[] = [
    {
      key: "time",
      header: "Time",
      sortValue: (row) => row.created_at,
      cell: (row) => (
        <div className="whitespace-nowrap">
          <p className="tabular text-[12px] font-medium">{formatDateTime(row.created_at)}</p>
          <p className="text-[10.5px] text-muted-foreground">{row.direction === "inbound" ? "Inbound" : "Outbound"} · attempt {row.attempt_number ?? 1}</p>
        </div>
      ),
    },
    {
      key: "lead",
      header: "Lead",
      sortValue: (row) => row.lead?.name ?? "",
      cell: (row) => (
        <Link
          href={`/calls/${row.id}`}
          className="block min-w-[140px] max-w-[200px]"
          onClick={(event) => event.stopPropagation()}
        >
          <span className="flex items-center gap-1.5">
            <span className="truncate text-[13px] font-medium hover:text-primary">
              {row.lead?.name ?? row.to_number}
            </span>
            {row.flagged ? <Flag className="size-3 shrink-0 text-warning" /> : null}
          </span>
          <span className="tabular block truncate text-[11px] text-muted-foreground">{row.lead?.phone ?? row.to_number}</span>
        </Link>
      ),
    },
    {
      key: "campaign",
      header: "Campaign",
      sortValue: (row) => row.campaign?.name ?? "",
      cell: (row) => (
        <Link
          href={row.campaign_id ? `/campaigns/${row.campaign_id}` : "/campaigns"}
          className="block max-w-[160px] truncate text-[12px] text-muted-foreground hover:text-foreground"
          onClick={(event) => event.stopPropagation()}
        >
          {row.campaign?.name ?? "Inbound"}
        </Link>
      ),
    },
    {
      key: "status",
      header: "Status",
      sortValue: (row) => row.status,
      cell: (row) => <StatusBadge meta={CALL_STATUS[row.status]} size="sm" />,
    },
    {
      key: "duration",
      header: "Duration",
      align: "right",
      sortValue: (row) => row.duration_seconds ?? 0,
      cell: (row) => <span className="tabular text-[12px]">{formatDuration(row.duration_seconds)}</span>,
    },
    {
      key: "outcome",
      header: "Outcome",
      sortValue: (row) => row.outcome,
      cell: (row) => <StatusBadge meta={CALL_OUTCOME[row.outcome]} showDot={false} size="sm" />,
    },
    {
      key: "sentiment",
      header: "Sentiment",
      sortValue: (row) => row.sentiment ?? "",
      cell: (row) =>
        row.sentiment ? (
          <StatusBadge meta={SENTIMENT[row.sentiment]} showDot={false} size="sm" />
        ) : (
          <span className="text-[11px] text-muted-foreground">—</span>
        ),
    },
    {
      key: "cost",
      header: "Cost",
      align: "right",
      sortValue: (row) => row.cost_total,
      cell: (row) => <span className="tabular text-[11.5px]">{formatCurrency(row.cost_total, "INR", 2)}</span>,
    },
    {
      key: "flag",
      header: "",
      cell: (row) => (
        <button
          onClick={(event) => {
            event.stopPropagation();
            toast.success(row.flagged ? "Flag removed" : "Call flagged for review");
          }}
          className={`grid size-7 place-items-center rounded-md transition-colors hover:bg-surface-muted ${row.flagged ? "text-warning" : "text-subtle-foreground"}`}
          aria-label={row.flagged ? "Remove flag" : "Flag for review"}
        >
          <Flag className={`size-3.5 ${row.flagged ? "fill-warning/30" : ""}`} />
        </button>
      ),
    },
  ];

  const completed = calls.filter((call) => call.status === "completed");
  const answerRate = calls.length ? pct(completed.length, calls.length) : 0;

  return (
    <>
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { label: "Calls", value: calls.length.toLocaleString("en-IN") },
          { label: "Answered", value: formatPercent(answerRate, 0) },
          { label: "Booked", value: calls.filter((call) => call.outcome === "appointment_booked").length.toString() },
          { label: "Flagged", value: calls.filter((call) => call.flagged).length.toString() },
        ].map((item) => (
          <div key={item.label} className="rounded-lg border border-border bg-card px-3 py-2">
            <p className="text-[10.5px] text-muted-foreground">{item.label}</p>
            <p className="tabular text-[16px] font-semibold">{item.value}</p>
          </div>
        ))}
      </div>

      <Toolbar>
        <TableSearch
          value={query}
          onChange={setQuery}
          placeholder="Search lead, phone or transcript…"
          className="w-full sm:w-[280px]"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {STATUS_FILTERS.map((item) => (
            <FilterChip key={item.value} active={status === item.value} onClick={() => setStatus(item.value)}>
              {item.label}
            </FilterChip>
          ))}
          <FilterChip active={flagged} onClick={() => setFlagged((value) => !value)}>
            <Flag className="size-3" /> Flagged
          </FilterChip>
          <FilterChip active={recording} onClick={() => setRecording((value) => !value)}>
            Has recording
          </FilterChip>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          <select
            value={campaign}
            onChange={(event) => setCampaign(event.target.value)}
            className="h-8 max-w-[170px] rounded-md border border-border bg-card px-2 text-[12px] outline-none"
            aria-label="Filter by campaign"
          >
            <option value="all">All campaigns</option>
            {campaigns.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <select
            value={outcome}
            onChange={(event) => setOutcome(event.target.value)}
            className="h-8 rounded-md border border-border bg-card px-2 text-[12px] outline-none"
            aria-label="Filter by outcome"
          >
            <option value="all">All outcomes</option>
            {(Object.keys(CALL_OUTCOME) as Array<keyof typeof CALL_OUTCOME>).map((key) => (
              <option key={key} value={key}>
                {CALL_OUTCOME[key].label}
              </option>
            ))}
          </select>
          <select
            value={duration}
            onChange={(event) => setDuration(event.target.value)}
            className="h-8 rounded-md border border-border bg-card px-2 text-[12px] outline-none"
            aria-label="Filter by duration"
          >
            <option value="all">Any duration</option>
            <option value="short">Under 1m</option>
            <option value="medium">1–3m</option>
            <option value="long">Over 3m</option>
          </select>
          <select
            value={direction}
            onChange={(event) => setDirection(event.target.value)}
            className="h-8 rounded-md border border-border bg-card px-2 text-[12px] outline-none"
            aria-label="Filter by direction"
          >
            <option value="all">Both</option>
            <option value="outbound">Outbound</option>
            <option value="inbound">Inbound</option>
          </select>
        </div>
      </Toolbar>

      <DataTable
        columns={columns}
        rows={filtered}
        getRowId={(row) => row.id}
        selectable
        onRowClick={(row) => router.push(`/calls/${row.id}`)}
        initialSort={{ key: "time", direction: "desc" }}
        emptyState={
          <EmptyState
            icon={PhoneCall}
            title="No calls match these filters"
            description="Try widening the date range, outcome or campaign filter."
            action={
              <Button
                variant="outline"
                onClick={() => {
                  setQuery("");
                  setStatus("all");
                  setOutcome("all");
                  setCampaign("all");
                  setDuration("all");
                  setDirection("all");
                  setFlagged(false);
                  setRecording(false);
                }}
              >
                Clear filters
              </Button>
            }
          />
        }
        bulkActions={(selected, clear) => (
          <>
            <Button size="sm" variant="outline" onClick={() => toast.success(`Tagged ${selected.length} calls`)}>
              <Tag /> Add tag
            </Button>
            <Button size="sm" variant="outline" onClick={() => toast.success(`Flagged ${selected.length} calls`)}>
              <Flag /> Flag
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                const header = "time,lead,phone,campaign,direction,duration,outcome,cost\n";
                const body = selected
                  .map((call) =>
                    [
                      call.created_at,
                      `"${call.lead?.name ?? ""}"`,
                      call.lead?.phone ?? "",
                      `"${call.campaign?.name ?? "Inbound"}"`,
                      call.direction,
                      call.duration_seconds ?? 0,
                      call.outcome,
                      call.cost_total,
                    ].join(","),
                  )
                  .join("\n");
                const url = URL.createObjectURL(new Blob([header + body], { type: "text/csv" }));
                const anchor = document.createElement("a");
                anchor.href = url;
                anchor.download = "calls-export.csv";
                anchor.click();
                URL.revokeObjectURL(url);
                toast.success("Export downloaded");
              }}
            >
              <Download /> Export
            </Button>
            <Button size="sm" variant="ghost" onClick={clear}>
              Clear
            </Button>
          </>
        )}
        footerNote={
          <span className="hidden sm:inline">
            <PhoneIncoming className="mr-1 inline size-3" />
            {calls.filter((call) => call.direction === "inbound").length} inbound ·{" "}
            <PhoneOutgoing className="mr-1 inline size-3" />
            {calls.filter((call) => call.direction === "outbound").length} outbound
          </span>
        }
      />
    </>
  );
}
