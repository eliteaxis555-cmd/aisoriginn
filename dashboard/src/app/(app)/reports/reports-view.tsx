"use client";

import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { format, parseISO } from "date-fns";
import { Download, TrendingDown, TrendingUp } from "lucide-react";

import type { Appointment, Call, Campaign, UsageDay } from "@/lib/types";
import { CALL_OUTCOME } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { formatCurrency, formatPercent, formatNumber, pct } from "@/lib/format";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toast } from "sonner";

const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

export function ReportsView({
  usage,
  calls,
  campaigns,
  appointments,
}: {
  usage: UsageDay[];
  calls: Call[];
  campaigns: Campaign[];
  appointments: Appointment[];
}) {
  const [range, setRange] = React.useState("30");
  const [campaign, setCampaign] = React.useState("all");

  const days = Number(range);
  const sliced = usage.slice(-days);
  const filteredCalls = campaign === "all" ? calls : calls.filter((call) => call.campaign_id === campaign);

  const totals = sliced.reduce(
    (acc, day) => ({
      calls: acc.calls + day.calls,
      answered: acc.answered + day.answered,
      minutes: acc.minutes + day.minutes,
      qualified: acc.qualified + day.qualified,
      booked: acc.booked + day.appointments_booked,
      cost: acc.cost + day.cost_total,
      telephony: acc.telephony + day.cost_telephony,
      stt: acc.stt + day.cost_stt,
      llm: acc.llm + day.cost_llm,
      tts: acc.tts + day.cost_tts,
    }),
    { calls: 0, answered: 0, minutes: 0, qualified: 0, booked: 0, cost: 0, telephony: 0, stt: 0, llm: 0, tts: 0 },
  );

  const series = sliced.map((day) => ({
    date: day.date,
    calls: day.calls,
    answered: day.answered,
    answer_rate: day.calls ? (day.answered / day.calls) * 100 : 0,
    cost: day.cost_total,
    booked: day.appointments_booked,
  }));

  const funnel = [
    { label: "Dialed", value: totals.calls },
    { label: "Answered", value: totals.answered },
    { label: "Qualified", value: totals.qualified },
    { label: "Booked", value: totals.booked },
    { label: "Visited", value: appointments.filter((item) => item.status === "completed").length },
  ];

  const outcomes = Object.keys(CALL_OUTCOME)
    .map((key) => ({
      key,
      label: CALL_OUTCOME[key as keyof typeof CALL_OUTCOME].label,
      value: filteredCalls.filter((call) => call.outcome === key).length,
    }))
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value);

  const costByProvider = [
    { name: "Telephony", value: Number(totals.telephony.toFixed(2)) },
    { name: "Speech to text", value: Number(totals.stt.toFixed(2)) },
    { name: "Language model", value: Number(totals.llm.toFixed(2)) },
    { name: "Text to speech", value: Number(totals.tts.toFixed(2)) },
  ];

  const costPerBooking = totals.booked ? totals.cost / totals.booked : 0;
  const costPerQualified = totals.qualified ? totals.cost / totals.qualified : 0;

  const reviewScores = [1, 2, 3, 4, 5].map((score) => ({
    score: `${score}★`,
    value: filteredCalls.filter((call) => call.review_score === score).length,
  }));

  const noShowRate = appointments.length
    ? pct(appointments.filter((item) => item.status === "no_show").length, appointments.length)
    : 0;
  const completionRate = appointments.length
    ? pct(appointments.filter((item) => item.status === "completed").length, appointments.length)
    : 0;

  const exportCsv = () => {
    const header = "date,calls,answered,qualified,booked,cost\n";
    const rows = sliced.map((day) => [day.date, day.calls, day.answered, day.qualified, day.appointments_booked, day.cost_total].join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([header + rows], { type: "text/csv" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "report.csv";
    anchor.click();
    URL.revokeObjectURL(url);
    toast.success("Report exported");
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="inline-flex h-8 items-center rounded-md border border-border bg-card p-0.5">
          {[
            { value: "7", label: "7 days" },
            { value: "30", label: "30 days" },
            { value: "90", label: "90 days" },
          ].map((option) => (
            <button
              key={option.value}
              onClick={() => setRange(option.value)}
              className={cn(
                "h-7 rounded-[5px] px-2.5 text-[12px] font-medium transition-colors",
                range === option.value ? "bg-surface-muted text-foreground shadow-xs" : "text-muted-foreground",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        <select
          value={campaign}
          onChange={(event) => setCampaign(event.target.value)}
          className="h-8 max-w-[220px] rounded-md border border-border bg-card px-2 text-[12px] outline-none"
          aria-label="Filter by campaign"
        >
          <option value="all">All campaigns</option>
          {campaigns.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
        <Button variant="outline" size="sm" className="ml-auto" onClick={exportCsv}>
          <Download /> Export CSV
        </Button>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { label: "Calls", value: formatNumber(totals.calls) },
          { label: "Answer rate", value: formatPercent(totals.calls ? (totals.answered / totals.calls) * 100 : 0, 1) },
          { label: "Qualified", value: formatNumber(totals.qualified) },
          { label: "Cost per booking", value: formatCurrency(costPerBooking) },
        ].map((tile) => (
          <div key={tile.label} className="rounded-lg border border-border bg-card px-3 py-2.5">
            <p className="text-[10.5px] text-muted-foreground">{tile.label}</p>
            <p className="tabular text-[18px] font-semibold">{tile.value}</p>
          </div>
        ))}
      </div>

      <Tabs defaultValue="performance">
        <TabsList className="flex-wrap">
          <TabsTrigger value="performance">Performance</TabsTrigger>
          <TabsTrigger value="funnel">Funnel</TabsTrigger>
          <TabsTrigger value="cost">Cost</TabsTrigger>
          <TabsTrigger value="quality">Agent quality</TabsTrigger>
          <TabsTrigger value="appointments">Appointments</TabsTrigger>
        </TabsList>

        <TabsContent value="performance" className="space-y-4">
          <Card>
            <CardHeader>
              <p className="text-[13.5px] font-semibold">Calls and answer rate</p>
              <p className="text-[11.5px] text-muted-foreground">Daily volume with the answered share.</p>
            </CardHeader>
            <CardContent>
              <div style={{ height: 260 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={series} margin={{ top: 6, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tickLine={false}
                      axisLine={false}
                      tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                      tickFormatter={(value: string) => format(parseISO(value), "d MMM")}
                      minTickGap={26}
                    />
                    <YAxis yAxisId="left" tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} width={44} />
                    <YAxis yAxisId="right" orientation="right" tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} width={38} unit="%" />
                    <Tooltip
                      contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
                      labelFormatter={(value) => format(parseISO(String(value)), "EEE d MMM")}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line isAnimationActive={false} yAxisId="left" type="monotone" dataKey="calls" name="Calls" stroke="var(--chart-1)" strokeWidth={2} dot={false} />
                    <Line isAnimationActive={false} yAxisId="left" type="monotone" dataKey="answered" name="Answered" stroke="var(--chart-2)" strokeWidth={2} dot={false} />
                    <Line isAnimationActive={false} yAxisId="right" type="monotone" dataKey="answer_rate" name="Answer rate" stroke="var(--chart-3)" strokeWidth={1.5} strokeDasharray="4 3" dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <p className="text-[13.5px] font-semibold">Outcomes</p>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {outcomes.map((row) => (
                    <div key={row.key}>
                      <div className="flex items-center justify-between text-[11.5px]">
                        <span className="text-muted-foreground">{row.label}</span>
                        <span className="tabular font-medium">
                          {row.value} · {formatPercent(pct(row.value, filteredCalls.length), 0)}
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-muted">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${pct(row.value, filteredCalls.length)}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <p className="text-[13.5px] font-semibold">Outcome mix</p>
              </CardHeader>
              <CardContent>
                <div style={{ height: 220 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie isAnimationActive={false} data={outcomes} dataKey="value" nameKey="label" innerRadius={46} outerRadius={82} paddingAngle={2} strokeWidth={0}>
                        {outcomes.map((entry, index) => (
                          <Cell key={entry.key} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="funnel">
          <Card>
            <CardHeader>
              <p className="text-[13.5px] font-semibold">Dialed → visited</p>
              <p className="text-[11.5px] text-muted-foreground">
                Each step shows the conversion from the previous one.
              </p>
            </CardHeader>
            <CardContent className="space-y-3">
              {funnel.map((step, index) => {
                const previous = index === 0 ? step.value : funnel[index - 1].value;
                const conversion = previous ? (step.value / previous) * 100 : 0;
                return (
                  <div key={step.label} className="flex items-center gap-3">
                    <span className="w-20 shrink-0 text-[11.5px] text-muted-foreground">{step.label}</span>
                    <div className="h-6 flex-1 overflow-hidden rounded-md bg-surface-muted">
                      <div
                        className="flex h-full items-center justify-end rounded-md bg-primary/80 pr-2"
                        style={{ width: `${Math.max(4, pct(step.value, funnel[0].value))}%` }}
                      >
                        <span className="tabular text-[10px] font-medium text-white">{formatNumber(step.value)}</span>
                      </div>
                    </div>
                    <span className="tabular w-12 shrink-0 text-right text-[11px] text-muted-foreground">
                      {index === 0 ? "—" : formatPercent(conversion, 0)}
                    </span>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="cost" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <p className="text-[13.5px] font-semibold">Cost by provider</p>
              </CardHeader>
              <CardContent>
                <div style={{ height: 230 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie isAnimationActive={false} data={costByProvider} dataKey="value" nameKey="name" innerRadius={48} outerRadius={84} paddingAngle={2} strokeWidth={0}>
                        {costByProvider.map((entry, index) => (
                          <Cell key={entry.name} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(value) => formatCurrency(Number(value))} contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <p className="text-[13.5px] font-semibold">Unit economics</p>
              </CardHeader>
              <CardContent className="space-y-2">
                {[
                  ["Total cost", formatCurrency(totals.cost)],
                  ["Cost per call", formatCurrency(totals.calls ? totals.cost / totals.calls : 0)],
                  ["Cost per qualified lead", formatCurrency(costPerQualified)],
                  ["Cost per booking", formatCurrency(costPerBooking)],
                  ["Minutes billed", formatNumber(totals.minutes)],
                  ["Average cost per minute", formatCurrency(totals.minutes ? totals.cost / totals.minutes : 0, "INR", 2)],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between rounded-md border border-border px-2.5 py-1.5">
                    <span className="text-[11.5px] text-muted-foreground">{label}</span>
                    <span className="tabular text-[12px] font-semibold">{value}</span>
                  </div>
                ))}
                <div
                  className={cn(
                    "flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px]",
                    costPerBooking < 400 ? "bg-success-soft text-success-foreground" : "bg-warning-soft text-warning-foreground",
                  )}
                >
                  {costPerBooking < 400 ? <TrendingDown className="size-3" /> : <TrendingUp className="size-3" />}
                  {costPerBooking < 400 ? "Healthy cost per booking" : "Watch cost per booking"}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <p className="text-[13.5px] font-semibold">Cost by campaign</p>
            </CardHeader>
            <CardContent className="px-0 pb-1">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="pl-5">Campaign</TableHead>
                    <TableHead className="text-right">Calls</TableHead>
                    <TableHead className="text-right">Booked</TableHead>
                    <TableHead className="text-right">Cost</TableHead>
                    <TableHead className="pr-5 text-right">Cost / booking</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {campaigns.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="pl-5 text-[12.5px] font-medium">{item.name}</TableCell>
                      <TableCell className="tabular text-right text-[12px]">{formatNumber(item.dialed || item.answered)}</TableCell>
                      <TableCell className="tabular text-right text-[12px]">{item.booked}</TableCell>
                      <TableCell className="tabular text-right text-[12px]">{formatCurrency(item.cost_total)}</TableCell>
                      <TableCell className="tabular pr-5 text-right text-[12px]">
                        {formatCurrency(item.booked ? item.cost_total / item.booked : 0)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="quality" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <p className="text-[13.5px] font-semibold">Human review scores</p>
              </CardHeader>
              <CardContent>
                <div style={{ height: 210 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={reviewScores} margin={{ top: 4, right: 4, left: -26, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                      <XAxis dataKey="score" tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} />
                      <YAxis tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} width={44} />
                      <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
                      <Bar isAnimationActive={false} dataKey="value" name="Calls" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={54} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <p className="text-[13.5px] font-semibold">Conversation health</p>
              </CardHeader>
              <CardContent className="space-y-2">
                {[
                  ["Failed tool calls", `${filteredCalls.reduce((sum, call) => sum + call.tool_error_count, 0)}`],
                  ["Calls with an interruption", `${filteredCalls.filter((call) => (call.interruption_count ?? 0) > 0).length}`],
                  ["Average response delay", `${Math.round(filteredCalls.reduce((sum, call) => sum + (call.avg_response_ms ?? 0), 0) / Math.max(1, filteredCalls.length))} ms`],
                  ["Flagged calls", `${filteredCalls.filter((call) => call.flagged).length}`],
                  ["Reviewed calls", `${filteredCalls.filter((call) => call.review_score != null).length}`],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between rounded-md border border-border px-2.5 py-2">
                    <span className="text-[11.5px] text-muted-foreground">{label}</span>
                    <span className="tabular text-[12px] font-semibold">{value}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="appointments" className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { label: "Booked", value: appointments.length, tone: "text-foreground" },
              { label: "Completed", value: `${completionRate.toFixed(0)}%`, tone: "text-success-foreground" },
              { label: "No-show rate", value: `${noShowRate.toFixed(0)}%`, tone: "text-warning-foreground" },
            ].map((tile) => (
              <div key={tile.label} className="rounded-lg border border-border bg-card px-3 py-2.5">
                <p className="text-[10.5px] text-muted-foreground">{tile.label}</p>
                <p className={cn("tabular text-[18px] font-semibold", tile.tone)}>{tile.value}</p>
              </div>
            ))}
          </div>

          <Card>
            <CardHeader>
              <p className="text-[13.5px] font-semibold">Bookings per day</p>
            </CardHeader>
            <CardContent>
              <div style={{ height: 230 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={series} margin={{ top: 4, right: 4, left: -26, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(value: string) => format(parseISO(value), "d MMM")}
                      minTickGap={24}
                    />
                    <YAxis tick={{ fontSize: 10, fill: "var(--muted-foreground)" }} tickLine={false} axisLine={false} width={44} />
                    <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
                    <Bar isAnimationActive={false} dataKey="booked" name="Booked" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <p className="text-[13.5px] font-semibold">By status</p>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {["booked", "rescheduled", "completed", "cancelled", "no_show"].map((status) => (
                <div key={status} className="flex items-center gap-2 rounded-md border border-border px-2.5 py-1.5">
                  <span className="text-[11.5px] text-muted-foreground capitalize">{status.replace("_", " ")}</span>
                  <Badge tone="neutral" size="sm">
                    {appointments.filter((item) => item.status === status).length}
                  </Badge>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </>
  );
}
