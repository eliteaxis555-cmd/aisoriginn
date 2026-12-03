"use client";

import * as React from "react";
import Link from "next/link";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { format, parseISO } from "date-fns";
import { ArrowRight, Ban, RotateCcw, SkipForward, Users } from "lucide-react";
import { toast } from "sonner";

import type { Call, Campaign, CampaignEvent, CampaignLead } from "@/lib/types";
import { CALL_OUTCOME, CAMPAIGN_LEAD_STATUS, OUTCOME_ORDER } from "@/lib/constants";
import { formatDateTime, formatDuration, formatNumber, pct, relativeTime } from "@/lib/format";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { DataTable, type Column } from "@/components/app/data-table";
import { StatusBadge } from "@/components/app/status-badge";
import { EmptyState } from "@/components/app/empty-state";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/primitives";
import { LiveCalls } from "@/components/app/live-calls";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const PIE_COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "var(--chart-1)", "var(--chart-2)", "var(--chart-3)"];

export function CampaignTabs({
  campaign,
  leads,
  calls,
  events,
  liveCalls,
}: {
  campaign: Campaign;
  leads: CampaignLead[];
  calls: Call[];
  events: CampaignEvent[];
  liveCalls: Call[];
}) {
  const attempts = [1, 2, 3].map((attempt) => ({
    attempt: `${attempt}${attempt === 1 ? "st" : attempt === 2 ? "nd" : "rd"} attempt`,
    leads: leads.filter((lead) => lead.attempts === attempt).length,
  }));

  const outcomeCounts = OUTCOME_ORDER.map((outcome) => ({
    outcome,
    label: CALL_OUTCOME[outcome].label,
    value: calls.filter((call) => call.outcome === outcome).length,
  })).filter((row) => row.value > 0);

  const hourly = Array.from({ length: 11 }).map((_, index) => {
    const hour = 9 + index;
    return {
      hour: `${hour}:00`,
      calls: calls.filter((call) => new Date(call.created_at).getHours() === hour).length,
    };
  });

  const leadColumns: Column<CampaignLead>[] = [
    {
      key: "lead",
      header: "Lead",
      sortValue: (row) => row.lead?.name ?? "",
      cell: (row) => (
        <Link
          href={`/leads/${row.lead_id}`}
          className="block max-w-[200px]"
          onClick={(event) => event.stopPropagation()}
        >
          <span className="block truncate text-[13px] font-medium hover:text-primary">
            {row.lead?.name ?? "Lead"}
          </span>
          <span className="tabular block text-[11px] text-muted-foreground">{row.lead?.phone}</span>
        </Link>
      ),
    },
    {
      key: "status",
      header: "Status",
      sortValue: (row) => row.status,
      cell: (row) => <StatusBadge meta={CAMPAIGN_LEAD_STATUS[row.status]} size="sm" />,
    },
    {
      key: "attempts",
      header: "Attempts",
      align: "right",
      sortValue: (row) => row.attempts,
      cell: (row) => <span className="tabular text-[12px]">{row.attempts}/{campaign.max_attempts}</span>,
    },
    {
      key: "outcome",
      header: "Last outcome",
      sortValue: (row) => row.last_outcome ?? "",
      cell: (row) =>
        row.last_outcome ? (
          <StatusBadge meta={CALL_OUTCOME[row.last_outcome]} showDot={false} size="sm" />
        ) : (
          <span className="text-[11.5px] text-muted-foreground">Not called</span>
        ),
    },
    {
      key: "next",
      header: "Next attempt",
      sortValue: (row) => row.next_attempt_at ?? "",
      cell: (row) => (
        <span className="text-[11.5px] text-muted-foreground">
          {row.next_attempt_at ? formatDateTime(row.next_attempt_at) : "—"}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      cell: (row) => (
        <div className="flex items-center justify-end gap-1" onClick={(event) => event.stopPropagation()}>
          <Button
            variant="ghost"
            size="icon-sm"
            title="Retry now"
            aria-label="Retry now"
            onClick={() => toast.success(`Retry queued for ${row.lead?.name ?? "lead"}`)}
          >
            <RotateCcw className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            title="Skip"
            aria-label="Skip lead"
            onClick={() => toast.success("Lead skipped for this campaign")}
          >
            <SkipForward className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            title="Mark do not call"
            aria-label="Mark do not call"
            onClick={() => toast.success("Lead marked do not call")}
          >
            <Ban className="size-3.5" />
          </Button>
        </div>
      ),
    },
  ];

  const callColumns: Column<Call>[] = [
    {
      key: "lead",
      header: "Lead",
      sortValue: (row) => row.lead?.name ?? "",
      cell: (row) => (
        <Link href={`/calls/${row.id}`} className="block" onClick={(event) => event.stopPropagation()}>
          <span className="block text-[13px] font-medium hover:text-primary">{row.lead?.name ?? row.to_number}</span>
          <span className="tabular block text-[11px] text-muted-foreground">{row.to_number}</span>
        </Link>
      ),
    },
    {
      key: "time",
      header: "Time",
      sortValue: (row) => row.created_at,
      cell: (row) => <span className="tabular text-[11.5px] text-muted-foreground">{formatDateTime(row.created_at)}</span>,
    },
    {
      key: "outcome",
      header: "Outcome",
      sortValue: (row) => row.outcome,
      cell: (row) => <StatusBadge meta={CALL_OUTCOME[row.outcome]} showDot={false} size="sm" />,
    },
    {
      key: "duration",
      header: "Duration",
      align: "right",
      sortValue: (row) => row.duration_seconds ?? 0,
      cell: (row) => <span className="tabular text-[12px]">{formatDuration(row.duration_seconds)}</span>,
    },
    {
      key: "attempt",
      header: "Attempt",
      align: "right",
      sortValue: (row) => row.attempt_number ?? 0,
      cell: (row) => <span className="tabular text-[12px]">{row.attempt_number ?? "—"}</span>,
    },
  ];

  return (
    <Tabs defaultValue="overview">
      <TabsList>
        <TabsTrigger value="overview">Overview</TabsTrigger>
        <TabsTrigger value="leads">Leads <span className="text-[10.5px] text-muted-foreground">{leads.length}/{campaign.total_leads}</span></TabsTrigger>
        <TabsTrigger value="calls">Calls</TabsTrigger>
        <TabsTrigger value="settings">Settings</TabsTrigger>
        <TabsTrigger value="activity">Activity</TabsTrigger>
      </TabsList>

      <TabsContent value="overview" className="space-y-4">
        {liveCalls.length > 0 ? (
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <p className="flex items-center gap-2 text-[13.5px] font-semibold">
                Live calls
                <span className="rounded-full bg-success-soft px-1.5 py-0.5 text-[10px] font-semibold text-success-foreground">
                  {liveCalls.length}
                </span>
              </p>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/calls?status=in_progress">
                  Open <ArrowRight className="size-3.5" />
                </Link>
              </Button>
            </CardHeader>
            <CardContent>
              <LiveCalls calls={liveCalls} compact />
            </CardContent>
          </Card>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <p className="text-[13.5px] font-semibold">Progress by attempt</p>
              <p className="text-[12px] text-muted-foreground">How many leads sit at each attempt level.</p>
            </CardHeader>
            <CardContent>
              <div style={{ height: 180 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={attempts} margin={{ top: 4, right: 4, left: -26, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="attempt" tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} width={44} />
                    <Tooltip
                      contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
                    />
                    <Bar dataKey="leads" name="Leads" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={64} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <p className="text-[13.5px] font-semibold">Outcome breakdown</p>
              <p className="text-[12px] text-muted-foreground">Call results for this campaign.</p>
            </CardHeader>
            <CardContent>
              {outcomeCounts.length === 0 ? (
                <EmptyState title="No completed calls yet" description="Outcomes appear here once the first calls finish." />
              ) : (
                <div className="flex items-center gap-4">
                  <div className="h-[150px] w-[150px] shrink-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={outcomeCounts} dataKey="value" nameKey="label" innerRadius={38} outerRadius={62} paddingAngle={2} strokeWidth={0} isAnimationActive={false}>
                          {outcomeCounts.map((entry, index) => (
                            <Cell key={entry.outcome} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <ul className="min-w-0 flex-1 space-y-1.5">
                    {outcomeCounts.slice(0, 6).map((row, index) => (
                      <li key={row.outcome} className="flex items-center gap-2 text-[12px]">
                        <span className="size-2 shrink-0 rounded-full" style={{ background: PIE_COLORS[index % PIE_COLORS.length] }} />
                        <span className="truncate text-muted-foreground">{row.label}</span>
                        <span className="tabular ml-auto font-medium">{row.value}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <p className="text-[13.5px] font-semibold">Hourly activity</p>
            <p className="text-[12px] text-muted-foreground">Calls placed by hour of day, inside the calling window.</p>
          </CardHeader>
          <CardContent>
            <div style={{ height: 170 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={hourly} margin={{ top: 4, right: 4, left: -26, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="hour" tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} width={44} />
                  <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
                  <Bar dataKey="calls" name="Calls" fill="var(--chart-2)" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="leads">
        <DataTable
          columns={leadColumns}
          rows={leads}
          getRowId={(row) => `${row.campaign_id}:${row.lead_id}`}
          initialSort={{ key: "status", direction: "asc" }}
          emptyState={<EmptyState icon={Users} title="No leads in this campaign" description="Add leads from a segment or import a CSV." />}
          footerNote={<span>Showing {leads.length} of {campaign.total_leads.toLocaleString("en-IN")} leads · {leads.filter((lead) => lead.status === "pending").length} pending · {leads.filter((lead) => lead.status === "do_not_call").length} do not call</span>}
        />
      </TabsContent>

      <TabsContent value="calls">
        <DataTable
          columns={callColumns}
          rows={calls}
          getRowId={(row) => row.id}
          initialSort={{ key: "time", direction: "desc" }}
          emptyState={<EmptyState title="No calls yet" description="Calls will appear here as the campaign dials." />}
        />
      </TabsContent>

      <TabsContent value="settings">
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <p className="text-[13.5px] font-semibold">Schedule</p>
              <p className="text-[12px] text-muted-foreground">Read-only while the campaign is {campaign.status}.</p>
            </CardHeader>
            <CardContent className="divide-y divide-border">
              {[
                ["Time zone", campaign.timezone],
                ["Calling window", `${campaign.window_start.slice(0, 5)}–${campaign.window_end.slice(0, 5)}`],
                ["Days", ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].filter((_, index) => campaign.days_of_week.includes(index + 1)).join(", ")],
                ["Starts", campaign.start_at ? formatDateTime(campaign.start_at) : "On start"],
                ["Ends", campaign.end_at ? formatDateTime(campaign.end_at) : "No end date"],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                  <span className="text-[12px] text-muted-foreground">{label}</span>
                  <span className="text-right text-[12.5px] font-medium">{value}</span>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <p className="text-[13.5px] font-semibold">Limits and retries</p>
              <p className="text-[12px] text-muted-foreground">Concurrency and attempt policy.</p>
            </CardHeader>
            <CardContent className="divide-y divide-border">
              {[
                ["Concurrency", `${campaign.concurrency} calls at once`],
                ["Max attempts", `${campaign.max_attempts}`],
                ["Retry gap", `${campaign.retry_gap_minutes} minutes`],
                ["Daily cap", campaign.daily_cap ? `${formatNumber(campaign.daily_cap)} calls` : "No cap"],
                ["Exclude recently called", campaign.exclude_called_within_days ? `${campaign.exclude_called_within_days} days` : "Off"],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                  <span className="text-[12px] text-muted-foreground">{label}</span>
                  <span className="text-right text-[12.5px] font-medium">{value}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </TabsContent>

      <TabsContent value="activity">
        <Card>
          <CardContent className="pt-4">
            <ol className="relative ml-1.5 border-l border-border">
              {events.length === 0 ? (
                <p className="pl-4 text-[12.5px] text-muted-foreground">No activity recorded yet.</p>
              ) : (
                events.map((event) => (
                  <li key={event.id} className="mb-4 pl-4 last:mb-0">
                    <span className="absolute -left-[4.5px] mt-1 size-2 rounded-full border border-card bg-primary" />
                    <p className="text-[12.5px] font-medium capitalize">{event.type.replace(/_/g, " ")}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {relativeTime(event.created_at)} · {event.actor_id ? "by a teammate" : "system"}
                    </p>
                  </li>
                ))
              )}
            </ol>
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  );
}

export function ProgressByAttemptLegend({ leads, total }: { leads: CampaignLead[]; total: number }) {
  return (
    <div className="space-y-2">
      {[1, 2, 3].map((attempt) => {
        const count = leads.filter((lead) => lead.attempts === attempt).length;
        return (
          <div key={attempt}>
            <div className="flex justify-between text-[11.5px]">
              <span className="text-muted-foreground">Attempt {attempt}</span>
              <span className="tabular">{count}</span>
            </div>
            <Progress value={pct(count, total)} className="mt-1" />
          </div>
        );
      })}
    </div>
  );
}
