"use client";

import * as React from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { format, parseISO } from "date-fns";
import { AlertTriangle, IndianRupee, Save } from "lucide-react";
import { toast } from "sonner";

import type { Organization, UsageDay } from "@/lib/types";
import { formatCurrency, formatNumber, formatPercent } from "@/lib/format";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label, FieldHint } from "@/components/ui/label";
import { Progress } from "@/components/ui/primitives";
import { Alert } from "@/components/ui/alert";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export function BillingView({ usage, org }: { usage: UsageDay[]; org: Organization }) {
  const [cap, setCap] = React.useState(String(org.daily_cost_cap ?? ""));
  const today = usage[usage.length - 1];
  const spendToday = today?.cost_total ?? 0;
  const capValue = Number(cap) || 0;
  const capUsed = capValue ? (spendToday / capValue) * 100 : 0;

  const totals = usage.reduce(
    (acc, day) => ({
      calls: acc.calls + day.calls,
      minutes: acc.minutes + day.minutes,
      cost: acc.cost + day.cost_total,
      telephony: acc.telephony + day.cost_telephony,
      stt: acc.stt + day.cost_stt,
      llm: acc.llm + day.cost_llm,
      tts: acc.tts + day.cost_tts,
    }),
    { calls: 0, minutes: 0, cost: 0, telephony: 0, stt: 0, llm: 0, tts: 0 },
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { label: "Spend (30 days)", value: formatCurrency(totals.cost) },
          { label: "Calls", value: formatNumber(totals.calls) },
          { label: "Minutes", value: formatNumber(totals.minutes) },
          { label: "Cost / call", value: formatCurrency(totals.calls ? totals.cost / totals.calls : 0) },
        ].map((tile) => (
          <div key={tile.label} className="rounded-lg border border-border bg-card px-3 py-2.5">
            <p className="text-[10.5px] text-muted-foreground">{tile.label}</p>
            <p className="tabular text-[18px] font-semibold">{tile.value}</p>
          </div>
        ))}
      </div>

      {capUsed > 85 ? (
        <Alert tone="warning" title="Close to your daily cap" icon={AlertTriangle}>
          You have used {formatPercent(capUsed, 0)} of today&apos;s {formatCurrency(capValue)} cap. Campaigns pause
          automatically when the cap is reached.
        </Alert>
      ) : null}

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <p className="text-[13.5px] font-semibold">Daily spend</p>
            <p className="text-[11.5px] text-muted-foreground">All providers combined, from call usage.</p>
          </div>
          <div className="flex items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="cap" className="text-[10.5px]">
                Daily cap (₹)
              </Label>
              <Input
                id="cap"
                value={cap}
                onChange={(event) => setCap(event.target.value)}
                className="h-8 w-[130px] tabular"
                inputMode="numeric"
              />
            </div>
            <Button size="sm" onClick={() => toast.success("Daily cap updated.")}>
              <Save /> Save
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="mb-3">
            <div className="flex items-center justify-between text-[11px]">
              <span className="flex items-center gap-1 text-muted-foreground">
                <IndianRupee className="size-3" /> Today
              </span>
              <span className="tabular font-medium">
                {formatCurrency(spendToday)} / {capValue ? formatCurrency(capValue) : "no cap"}
              </span>
            </div>
            <Progress value={Math.min(100, capUsed)} className="mt-1.5" />
            <FieldHint>Campaigns pause automatically at 100% of the cap.</FieldHint>
          </div>

          <div style={{ height: 220 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={usage} margin={{ top: 4, right: 4, left: -22, bottom: 0 }}>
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
                <Tooltip
                  formatter={(value) => formatCurrency(Number(value))}
                  labelFormatter={(value) => format(parseISO(String(value)), "EEE d MMM")}
                  contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
                />
                <Bar isAnimationActive={false} dataKey="cost_total" name="Spend" fill="var(--chart-1)" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <p className="text-[13.5px] font-semibold">Cost by provider (30 days)</p>
          </CardHeader>
          <CardContent className="space-y-2">
            {[
              ["Telephony", totals.telephony],
              ["Speech to text", totals.stt],
              ["Language model", totals.llm],
              ["Text to speech", totals.tts],
            ].map(([label, value]) => (
              <div key={String(label)}>
                <div className="flex justify-between text-[11.5px]">
                  <span className="text-muted-foreground">{label}</span>
                  <span className="tabular font-medium">{formatCurrency(Number(value))}</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-muted">
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${(Number(value) / Math.max(1, totals.cost)) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <p className="text-[13.5px] font-semibold">Retention settings</p>
          </CardHeader>
          <CardContent className="space-y-2">
            {[
              ["Recordings", `${org.retention_recordings_days} days`],
              ["Transcripts", `${org.retention_transcripts_days} days`],
              ["Raw webhooks", "30 days"],
              ["Backups", "Daily, point-in-time recovery"],
            ].map(([label, value]) => (
              <div key={label} className="flex items-center justify-between rounded-md border border-border px-2.5 py-1.5">
                <span className="text-[11.5px] text-muted-foreground">{label}</span>
                <span className="text-[11.5px] font-medium">{value}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <p className="text-[13.5px] font-semibold">Daily usage</p>
        </CardHeader>
        <CardContent className="px-0 pb-1">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-5">Date</TableHead>
                <TableHead className="text-right">Calls</TableHead>
                <TableHead className="text-right">Answered</TableHead>
                <TableHead className="text-right">Minutes</TableHead>
                <TableHead className="text-right">Booked</TableHead>
                <TableHead className="pr-5 text-right">Cost</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...usage].reverse().slice(0, 14).map((day) => (
                <TableRow key={day.date}>
                  <TableCell className="pl-5 tabular text-[11.5px]">{format(parseISO(day.date), "d MMM yyyy")}</TableCell>
                  <TableCell className="tabular text-right text-[11.5px]">{day.calls}</TableCell>
                  <TableCell className="tabular text-right text-[11.5px]">{day.answered}</TableCell>
                  <TableCell className="tabular text-right text-[11.5px]">{day.minutes}</TableCell>
                  <TableCell className="tabular text-right text-[11.5px]">{day.appointments_booked}</TableCell>
                  <TableCell className="tabular pr-5 text-right text-[11.5px]">{formatCurrency(day.cost_total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
