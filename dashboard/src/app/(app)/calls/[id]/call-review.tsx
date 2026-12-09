"use client";

import * as React from "react";
import Link from "next/link";
import {
  CalendarCheck,
  CircleDollarSign,
  ClipboardCheck,
  Cpu,
  MessageSquarePlus,
  RefreshCw,
  Sparkles,
  Star,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";

import type { Appointment, Call } from "@/lib/types";
import { APPOINTMENT_STATUS, SENTIMENT } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { formatCurrency, formatDateTime, formatTime } from "@/lib/format";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/app/status-badge";
import { Separator } from "@/components/ui/primitives";

const ISSUE_TAGS = ["wrong answer", "did not understand", "too slow", "interrupted", "pricing error", "compliance"];

const EXTRACTED_LABELS: Record<string, string> = {
  budget: "Budget",
  location: "Location",
  property_type: "Property type",
  timeline: "Timeline",
  intent_score: "Intent score",
  financing: "Financing",
  bhk: "Bedrooms",
};

function labelFor(key: string) {
  return EXTRACTED_LABELS[key] ?? key.replace(/_/g, " ").replace(/\b\w/g, (char) => char.toUpperCase());
}

export function CallReview({
  call,
  appointment,
  canSeeTechnical,
  canWrite,
}: {
  call: Call;
  appointment: Appointment | null;
  canSeeTechnical: boolean;
  canWrite: boolean;
}) {
  const [score, setScore] = React.useState<number | null>(call.review_score);
  const [tags, setTags] = React.useState<string[]>(call.review_tags);
  const [note, setNote] = React.useState("");

  const costRows = [
    { key: "telephony", label: "Telephony", value: call.cost_breakdown.telephony ?? 0 },
    { key: "stt", label: "Speech to text", value: call.cost_breakdown.stt ?? 0 },
    { key: "llm", label: "Language model", value: call.cost_breakdown.llm ?? 0 },
    { key: "tts", label: "Text to speech", value: call.cost_breakdown.tts ?? 0 },
  ] as const;
  const maxCost = Math.max(...costRows.map((row) => row.value), 0.01);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <p className="flex items-center gap-1.5 text-[13.5px] font-semibold">
            <Sparkles className="size-3.5 text-primary" /> AI summary
          </p>
          {call.sentiment ? <StatusBadge meta={SENTIMENT[call.sentiment]} showDot={false} size="sm" /> : null}
        </CardHeader>
        <CardContent>
          <p className="text-[12.5px] leading-relaxed text-muted-foreground">
            {call.summary ?? "The summary is not ready yet. It is generated after the transcript is available."}
          </p>
          {call.summary_en ? (
            <p className="mt-2 border-t border-border pt-2 text-[12px] leading-relaxed text-muted-foreground italic">
              {call.summary_en}
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-1.5">
            <Button
              variant="ghost"
              size="xs"
              onClick={() => toast.success("Summary regeneration queued")}
            >
              <RefreshCw /> Re-run
            </Button>
            <Button variant="ghost" size="xs" asChild>
              <Link href="/knowledge">
                <MessageSquarePlus /> Knowledge fix
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <p className="text-[13.5px] font-semibold">Extracted fields</p>
        </CardHeader>
        <CardContent>
          {Object.keys(call.extracted ?? {}).length === 0 ? (
            <p className="text-[12px] text-muted-foreground">No fields were extracted from this call.</p>
          ) : (
            <div className="divide-y divide-border">
              {Object.entries(call.extracted).map(([key, value]) => (
                <div key={key} className="flex items-center justify-between gap-3 py-1.5 first:pt-0 last:pb-0">
                  <span className="text-[11.5px] text-muted-foreground">{labelFor(key)}</span>
                  <span className="text-right text-[12px] font-medium capitalize">
                    {typeof value === "object" ? JSON.stringify(value) : String(value)}
                  </span>
                </div>
              ))}
            </div>
          )}
          <Link href={`/leads/${call.lead_id}`} className="mt-2 inline-flex text-[11.5px] font-medium text-primary hover:underline">
            Open lead record
          </Link>
        </CardContent>
      </Card>

      {appointment ? (
        <Card>
          <CardHeader>
            <p className="flex items-center gap-1.5 text-[13.5px] font-semibold">
              <CalendarCheck className="size-3.5 text-success" /> Appointment created
            </p>
          </CardHeader>
          <CardContent className="space-y-1.5">
            <p className="text-[12.5px] font-medium">{appointment.title}</p>
            <p className="tabular text-[12px] text-muted-foreground">
              {formatDateTime(appointment.starts_at)} – {formatTime(appointment.ends_at)}
            </p>
            <div className="flex items-center justify-between pt-1">
              <StatusBadge meta={APPOINTMENT_STATUS[appointment.status]} size="sm" showDot={false} />
              <Link href="/appointments" className="text-[11.5px] font-medium text-primary hover:underline">
                View
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <p className="flex items-center gap-1.5 text-[13.5px] font-semibold">
            <ClipboardCheck className="size-3.5" /> Human review
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div>
            <p className="mb-1 text-[11px] text-muted-foreground">Score</p>
            <div className="flex items-center gap-0.5">
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  key={value}
                  disabled={!canWrite}
                  onClick={() => setScore(value === score ? null : value)}
                  aria-label={`${value} star${value > 1 ? "s" : ""}`}
                  className="rounded p-0.5 transition-transform hover:scale-110 disabled:opacity-60"
                >
                  <Star
                    className={cn(
                      "size-4",
                      score != null && value <= score ? "fill-warning text-warning" : "text-border",
                    )}
                  />
                </button>
              ))}
              {score ? <span className="tabular ml-1 text-[11.5px] text-muted-foreground">{score}/5</span> : null}
            </div>
          </div>

          <div>
            <p className="mb-1 text-[11px] text-muted-foreground">Issues</p>
            <div className="flex flex-wrap gap-1.5">
              {ISSUE_TAGS.map((tag) => {
                const active = tags.includes(tag);
                return (
                  <button
                    key={tag}
                    disabled={!canWrite}
                    onClick={() => setTags((prev) => (active ? prev.filter((item) => item !== tag) : [...prev, tag]))}
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-colors disabled:opacity-60",
                      active
                        ? "border-danger/30 bg-danger-soft text-danger-foreground"
                        : "border-border bg-card text-muted-foreground hover:bg-surface-muted",
                    )}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>

          {canWrite ? (
            <>
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="What went wrong or right?"
                className="min-h-[60px] w-full rounded-md border border-input bg-card px-2.5 py-2 text-[12px] outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
              />
              <Button
                size="sm"
                variant="outline"
                className="w-full"
                onClick={() => {
                  toast.success("Review saved.");
                  setNote("");
                }}
              >
                Save review
              </Button>
            </>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <p className="flex items-center gap-1.5 text-[13.5px] font-semibold">
            <CircleDollarSign className="size-3.5" /> Cost
          </p>
        </CardHeader>
        <CardContent className="space-y-2">
          {costRows.map((row) => (
            <div key={row.key}>
              <div className="flex items-center justify-between text-[11.5px]">
                <span className="text-muted-foreground">{row.label}</span>
                <span className="tabular font-medium">{formatCurrency(row.value, "INR", 2)}</span>
              </div>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-surface-muted">
                <div className="h-full rounded-full bg-primary/60" style={{ width: `${(row.value / maxCost) * 100}%` }} />
              </div>
            </div>
          ))}
          <Separator className="my-1" />
          <div className="flex items-center justify-between text-[12px]">
            <span className="font-medium">Total</span>
            <span className="tabular font-semibold">{formatCurrency(call.cost_total, "INR", 2)}</span>
          </div>
          {call.usage.tokens ? (
            <div className="space-y-0.5 text-[10.5px] text-muted-foreground">
              <p>
                {call.usage.tokens.toLocaleString("en-IN")} tokens (prompt{" "}
                {(call.usage.prompt_tokens ?? 0).toLocaleString("en-IN")} · completion{" "}
                {(call.usage.completion_tokens ?? 0).toLocaleString("en-IN")} · cached{" "}
                {(call.usage.cached_tokens ?? 0).toLocaleString("en-IN")})
              </p>
              <p>
                {call.usage.seconds ?? 0}s audio · {(call.usage.characters ?? 0).toLocaleString("en-IN")} TTS
                characters · {call.usage.turns ?? 0} turns
              </p>
            </div>
          ) : (
            <p className="text-[10.5px] text-muted-foreground">
              {call.usage.seconds ?? 0}s audio · usage details are not available for this call
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <p className="flex items-center gap-1.5 text-[13.5px] font-semibold">
            <Cpu className="size-3.5" /> Call quality
          </p>
        </CardHeader>
        <CardContent className="divide-y divide-border">
          {[
            ["Avg response", call.avg_response_ms ? `${call.avg_response_ms} ms` : "—"],
            [
              "Latency p50 / p95",
              call.usage.latency?.p50_ms
                ? `${call.usage.latency.p50_ms} / ${call.usage.latency.p95_ms ?? "—"} ms`
                : "—",
            ],
            [
              "EOU / LLM / TTS",
              call.usage.latency
                ? `${call.usage.latency.avg_eou_ms ?? "—"} / ${call.usage.latency.avg_llm_ttft_ms ?? "—"} / ${
                    call.usage.latency.avg_tts_ttfb_ms ?? "—"
                  } ms`
                : "—",
            ],
            ["LLM tokens", (call.usage.tokens ?? 0).toLocaleString("en-IN")],
            ["TTS characters", (call.usage.characters ?? 0).toLocaleString("en-IN")],
            ["Turns", call.usage.turns ?? "—"],
            ["Interruptions", call.interruption_count ?? "—"],
            ["Tool errors", call.tool_error_count],
            ["Disclosure played", call.disclosure_played ? "Yes" : "No"],
            ["End reason", call.end_reason ?? "—"],
          ].map(([label, value]) => (
            <div key={String(label)} className="flex items-center justify-between gap-3 py-1.5 first:pt-0 last:pb-0">
              <span className="text-[11px] text-muted-foreground">{label}</span>
              <span className="text-[11.5px] font-medium">{value}</span>
            </div>
          ))}
          {call.usage.issues?.length ? (
            <div className="space-y-1 pt-2">
              <p className="text-[10.5px] font-medium text-warning-foreground">Issues on this call</p>
              <ul className="list-disc space-y-0.5 pl-4 text-[10.5px] text-muted-foreground">
                {call.usage.issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {call.tool_error_count > 0 ? (
            <div className="flex items-start gap-1.5 pt-2 text-[10.5px] text-warning-foreground">
              <Wrench className="mt-0.5 size-3 shrink-0" />
              A tool failed during this call. Open the transcript tool card for the error.
            </div>
          ) : null}
        </CardContent>
      </Card>

      {canSeeTechnical ? (
        <Card>
          <CardHeader>
            <p className="text-[13.5px] font-semibold">Technical details</p>
            <p className="text-[11px] text-muted-foreground">Visible to admins and owners only.</p>
          </CardHeader>
          <CardContent className="space-y-1.5 font-mono text-[10.5px] text-muted-foreground">
            <p className="flex justify-between gap-2">
              <span>room</span>
              <span className="truncate text-foreground">{call.livekit_room ?? "—"}</span>
            </p>
            <p className="flex justify-between gap-2">
              <span>dograh_run</span>
              <span className="truncate text-foreground">{call.dograh_run_id ?? "—"}</span>
            </p>
            <p className="flex justify-between gap-2">
              <span>provider_call</span>
              <span className="truncate text-foreground">{call.provider_call_id ?? "—"}</span>
            </p>
            <p className="flex justify-between gap-2">
              <span>agent_version</span>
              <span className="truncate text-foreground">{call.agent_version_id ?? "latest"}</span>
            </p>
            <Badge tone="muted" size="sm" className="mt-1">
              identifiers only, no secrets
            </Badge>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
