"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArrowRight,
  Copy,
  Megaphone,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Upload,
} from "lucide-react";
import { toast } from "sonner";

import type { Agent, Campaign } from "@/lib/types";
import { CAMPAIGN_STATUS } from "@/lib/constants";
import { formatDate, formatNumber, pct, relativeTime } from "@/lib/format";
import { DataTable, FilterChip, TableSearch, Toolbar, type Column } from "@/components/app/data-table";
import { StatusBadge } from "@/components/app/status-badge";
import { EmptyState } from "@/components/app/empty-state";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/primitives";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const STATUS_FILTERS = [
  { value: "all", label: "All" },
  { value: "running", label: "Running" },
  { value: "paused", label: "Paused" },
  { value: "scheduled", label: "Scheduled" },
  { value: "draft", label: "Draft" },
  { value: "completed", label: "Completed" },
] as const;

export function CampaignsView({
  campaigns,
  agents,
  canManage,
}: {
  campaigns: Campaign[];
  agents: Agent[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = React.useState("");
  const [status, setStatus] = React.useState("all");
  const [direction, setDirection] = React.useState("all");
  const [agent, setAgent] = React.useState("all");

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return campaigns.filter((campaign) => {
      if (q && !campaign.name.toLowerCase().includes(q)) return false;
      if (status !== "all" && campaign.status !== status) return false;
      if (direction !== "all" && campaign.direction !== direction) return false;
      if (agent !== "all" && campaign.agent_id !== agent) return false;
      return true;
    });
  }, [campaigns, query, status, direction, agent]);

  const activeFilters = [
    status !== "all" ? { key: "status", label: STATUS_FILTERS.find((item) => item.value === status)?.label, clear: () => setStatus("all") } : null,
    direction !== "all" ? { key: "direction", label: direction === "inbound" ? "Inbound" : "Outbound", clear: () => setDirection("all") } : null,
    agent !== "all" ? { key: "agent", label: agents.find((item) => item.id === agent)?.name ?? "Agent", clear: () => setAgent("all") } : null,
  ].filter(Boolean) as Array<{ key: string; label?: string; clear: () => void }>;

  const columns: Column<Campaign>[] = [
    {
      key: "name",
      header: "Campaign",
      sortValue: (row) => row.name,
      cell: (row) => (
        <div className="min-w-[230px] max-w-[320px]">
          <div className="flex items-center gap-1.5">
            <Link
              href={`/campaigns/${row.id}`}
              className="truncate text-[13px] font-medium transition-colors hover:text-primary"
              onClick={(event) => event.stopPropagation()}
            >
              {row.name}
            </Link>
            <Badge tone={row.direction === "inbound" ? "info" : "neutral"} size="sm" className="shrink-0">
              {row.direction === "inbound" ? "Inbound" : "Outbound"}
            </Badge>
            {row.dograh_sync_status === "error" ? (
              <span title={row.dograh_sync_error ?? "Sync error"} className="text-warning">
                ⚠
              </span>
            ) : null}
          </div>
          <p className="truncate text-[11px] text-muted-foreground">{row.description ?? "No description"}</p>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      sortValue: (row) => row.status,
      cell: (row) => <StatusBadge meta={CAMPAIGN_STATUS[row.status]} />,
    },
    {
      key: "agent",
      header: "Agent",
      sortValue: (row) => row.agent?.name ?? "",
      cell: (row) => (
        <span className="block max-w-[150px] truncate text-[12px] text-muted-foreground">
          {row.agent?.name ?? "—"}
        </span>
      ),
    },
    {
      key: "leads",
      header: "Leads",
      align: "right",
      sortValue: (row) => row.total_leads,
      cell: (row) => <span className="tabular text-[12.5px]">{formatNumber(row.total_leads)}</span>,
    },
    {
      key: "dialed",
      header: "Dialed",
      sortValue: (row) => pct(row.dialed, row.total_leads),
      cell: (row) => {
        const progress = row.direction === "inbound" ? 100 : pct(row.dialed, row.total_leads);
        return (
          <div className="w-[92px]">
            <Progress value={progress} />
            <span className="tabular mt-1 block text-[10.5px] text-muted-foreground">
              {row.direction === "inbound" ? `${formatNumber(row.answered)} ans` : `${formatNumber(row.dialed)}/${formatNumber(row.total_leads)}`}
            </span>
          </div>
        );
      },
    },
    {
      key: "answered",
      header: "Answer %",
      align: "right",
      sortValue: (row) => pct(row.answered, row.dialed || row.answered),
      cell: (row) => (
        <span className="tabular text-[12px]">
          {row.dialed ? `${pct(row.answered, row.dialed).toFixed(0)}%` : "—"}
        </span>
      ),
    },
    {
      key: "booked",
      header: "Booked",
      align: "right",
      sortValue: (row) => row.booked,
      cell: (row) => (
        <span className="tabular text-[12.5px] font-semibold">{formatNumber(row.booked)}</span>
      ),
    },
    {
      key: "activity",
      header: "Last activity",
      sortValue: (row) => row.last_activity_at ?? row.updated_at,
      cell: (row) => (
        <span className="text-[11.5px] text-muted-foreground">
          {relativeTime(row.last_activity_at ?? row.updated_at)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      cell: (row) => (
        <div onClick={(event) => event.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${row.name}`}>
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <Link href={`/campaigns/${row.id}`}>
                  <ArrowRight /> Open
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => toast.info("Clone coming with the Dograh adapter")}>
                <Copy /> Clone
              </DropdownMenuItem>
              {row.status === "running" ? (
                <DropdownMenuItem onSelect={() => toast.success(`Pause queued for ${row.name}`)}>
                  <Pause /> Pause
                </DropdownMenuItem>
              ) : row.status === "paused" ? (
                <DropdownMenuItem onSelect={() => toast.success(`Resume queued for ${row.name}`)}>
                  <Play /> Resume
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => toast.success(`Archive queued for ${row.name}`)}>
                <Archive /> Archive
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ),
    },
  ];

  return (
    <>
      <Toolbar>
        <TableSearch
          value={query}
          onChange={setQuery}
          placeholder="Search campaigns by name…"
          className="w-full sm:w-[260px]"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {STATUS_FILTERS.map((item) => (
            <FilterChip key={item.value} active={status === item.value} onClick={() => setStatus(item.value)}>
              {item.label}
            </FilterChip>
          ))}
        </div>
        <div className="sm:ml-auto flex items-center gap-2">
          <select
            value={direction}
            onChange={(event) => setDirection(event.target.value)}
            className="h-8 rounded-md border border-border bg-card px-2 text-[12px] text-foreground outline-none"
            aria-label="Filter by direction"
          >
            <option value="all">All directions</option>
            <option value="outbound">Outbound</option>
            <option value="inbound">Inbound</option>
          </select>
          <select
            value={agent}
            onChange={(event) => setAgent(event.target.value)}
            className="h-8 max-w-[170px] rounded-md border border-border bg-card px-2 text-[12px] text-foreground outline-none"
            aria-label="Filter by agent"
          >
            <option value="all">All agents</option>
            {agents.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </div>
      </Toolbar>

      {activeFilters.length ? (
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          {activeFilters.map((filter) => (
            <FilterChip key={filter.key} active onRemove={filter.clear}>
              {filter.label}
            </FilterChip>
          ))}
          <button
            onClick={() => {
              setStatus("all");
              setDirection("all");
              setAgent("all");
            }}
            className="text-[11px] text-muted-foreground underline-offset-2 hover:underline"
          >
            Clear all
          </button>
        </div>
      ) : null}

      <DataTable
        columns={columns}
        rows={filtered}
        getRowId={(row) => row.id}
        selectable={canManage}
        onRowClick={(row) => router.push(`/campaigns/${row.id}`)}
        initialSort={{ key: "activity", direction: "desc" }}
        emptyState={
          <EmptyState
            icon={Megaphone}
            title={campaigns.length === 0 ? "No campaigns yet" : "No campaigns match these filters"}
            description={
              campaigns.length === 0
                ? "A campaign picks an agent, a lead list and a calling window, then the engine dials each lead."
                : "Try a different status, direction or search term."
            }
            action={
              campaigns.length === 0 && canManage ? (
                <Button asChild>
                  <Link href="/campaigns/new">
                    <Plus /> New campaign
                  </Link>
                </Button>
              ) : (
                <Button variant="outline" onClick={() => { setQuery(""); setStatus("all"); setDirection("all"); setAgent("all"); }}>
                  Clear filters
                </Button>
              )
            }
          />
        }
        bulkActions={(selected, clear) => (
          <>
            <Button size="sm" variant="outline" onClick={() => toast.success(`Pausing ${selected.length} campaigns`)}>
              <Pause /> Pause
            </Button>
            <Button size="sm" variant="outline" onClick={() => toast.success(`Archiving ${selected.length} campaigns`)}>
              <Archive /> Archive
            </Button>
            <Button size="sm" variant="ghost" onClick={clear}>
              Clear
            </Button>
          </>
        )}
        footerNote={
          campaigns.length > 0 ? (
            <span className="hidden items-center gap-1 sm:flex">
              <Upload className="size-3" /> Import history is on the Leads page
            </span>
          ) : null
        }
      />
    </>
  );
}
