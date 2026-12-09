"use client";

import * as React from "react";
import {
  AlertTriangle,
  ChevronDown,
  Languages,
  Pause,
  Play,
  Search,
  SkipBack,
  SkipForward,
  Volume2,
} from "lucide-react";

import type { Call, CallTurn } from "@/lib/types";
import { cn } from "@/lib/utils";
import { formatClock } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/app/empty-state";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type LanguageMode = "te" | "en" | "both";

function barHeights(seed: string, count = 96) {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) % 100000;
  }
  return Array.from({ length: count }).map((_, index) => {
    hash = (hash * 1103515245 + 12345) % 2147483648;
    const value = (hash / 2147483648) * 0.7 + 0.3;
    const envelope = Math.sin((index / count) * Math.PI) * 0.4 + 0.6;
    return Math.max(0.12, value * envelope);
  });
}

function highlight(text: string, query: string) {
  if (!query.trim()) return text;
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "gi"));
  return parts.map((part, index) =>
    part.toLowerCase() === query.toLowerCase() ? (
      <mark key={index} className="rounded bg-warning/30 px-0.5 text-foreground">
        {part}
      </mark>
    ) : (
      <React.Fragment key={index}>{part}</React.Fragment>
    ),
  );
}

const ROLE_META = {
  agent: { label: "Agent", className: "bg-primary-soft text-primary-soft-foreground" },
  user: { label: "Customer", className: "bg-success-soft text-success-foreground" },
  system: { label: "System", className: "bg-surface-muted text-muted-foreground" },
  tool: { label: "Tool", className: "bg-warning-soft text-warning-foreground" },
};

export function CallTranscript({ call, turns }: { call: Call; turns: CallTurn[] }) {
  const duration = Math.max(call.duration_seconds ?? 0, 1);
  const [position, setPosition] = React.useState(0);
  const [playing, setPlaying] = React.useState(false);
  const [speed, setSpeed] = React.useState("1");
  const [lang, setLang] = React.useState<LanguageMode>("te");
  const [query, setQuery] = React.useState("");
  const bars = React.useMemo(() => barHeights(call.id), [call.id]);

  React.useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setPosition((value) => {
        const next = value + 0.1 * Number(speed);
        if (next >= duration) {
          setPlaying(false);
          return duration;
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(timer);
  }, [playing, speed, duration]);

  const spokenTurns = turns.filter((turn) => turn.role !== "tool");
  const activeTurn = [...spokenTurns]
    .reverse()
    .find((turn) => (turn.start_ms ?? 0) / 1000 <= position);

  const seek = (seconds: number) => {
    setPosition(Math.min(duration, Math.max(0, seconds)));
  };

  const toolMarkers = turns
    .filter((turn) => turn.role === "tool" && turn.start_ms != null)
    .map((turn) => ({ name: turn.tool_name, at: (turn.start_ms ?? 0) / 1000 }));

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      {/* Player — only when an audio recording exists. The transcript below is
          always shown; it used to be hidden behind the recording check, so
          every call without egress looked like it had no transcript. */}
      {call.recording_path ? (
        <div className="border-b border-border bg-surface-muted/30 px-4 pt-3 pb-2">
        <div className="flex items-center gap-3">
          <Button
            size="icon"
            className="size-9 rounded-full"
            onClick={() => setPlaying((value) => !value)}
            aria-label={playing ? "Pause" : "Play"}
          >
            {playing ? <Pause className="size-4" /> : <Play className="ml-0.5 size-4" />}
          </Button>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon-sm" onClick={() => seek(position - 5)} aria-label="Back 5 seconds">
              <SkipBack className="size-3.5" />
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={() => seek(position + 5)} aria-label="Forward 5 seconds">
              <SkipForward className="size-3.5" />
            </Button>
          </div>

          <span className="tabular text-[11.5px] text-muted-foreground">
            {formatClock(position)} / {formatClock(duration)}
          </span>

          <div className="ml-auto flex items-center gap-2">
            <Select value={speed} onValueChange={setSpeed}>
              <SelectTrigger className="h-7 w-[68px] text-[11.5px]" aria-label="Playback speed">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {["0.75", "1", "1.25", "1.5", "2"].map((value) => (
                  <SelectItem key={value} value={value}>
                    {value}×
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Waveform */}
        <div className="relative mt-3 h-12 w-full">
          <div className="flex h-full items-center gap-[2px]">
            {bars.map((height, index) => {
              const barSecond = (index / bars.length) * duration;
              const played = barSecond <= position;
              return (
                <button
                  key={index}
                  onClick={(event) => {
                    const rect = event.currentTarget.parentElement!.getBoundingClientRect();
                    const ratio = (event.clientX - rect.left) / rect.width;
                    seek(ratio * duration);
                  }}
                  className="group relative h-full flex-1"
                  aria-label={`Seek to ${formatClock(barSecond)}`}
                >
                  <span
                    className={cn(
                      "absolute bottom-1/2 w-full -translate-y-1/2 rounded-full transition-colors",
                      played ? "bg-primary" : "bg-border group-hover:bg-primary/40",
                    )}
                    style={{ height: `${height * 100}%` }}
                  />
                </button>
              );
            })}
          </div>
          {toolMarkers.map((marker, index) => (
            <span
              key={`${marker.name}-${index}`}
              className="absolute top-0 -ml-px h-full w-px bg-warning/70"
              style={{ left: `${(marker.at / duration) * 100}%` }}
              title={`${marker.name} at ${formatClock(marker.at)}`}
            />
          ))}
          <span
            className="pointer-events-none absolute top-0 h-full w-[2px] bg-foreground"
            style={{ left: `${(position / duration) * 100}%` }}
          />
        </div>
      </div>
      ) : (
        <div className="flex items-center gap-2 border-b border-border bg-surface-muted/30 px-4 py-2.5 text-[11.5px] text-muted-foreground">
          <Volume2 className="size-3.5 shrink-0" />
          No audio recording for this call — the transcript is below.
        </div>
      )}

      {/* Transcript toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
        <p className="text-[12px] font-medium">Transcript</p>
        <Badge tone="muted" size="sm">
          {spokenTurns.length} turns
        </Badge>
        <div className="relative ml-auto">
          <Search className="pointer-events-none absolute top-1/2 left-2 size-3 -translate-y-1/2 text-subtle-foreground" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search transcript"
            className="h-7 w-[150px] rounded-md border border-border bg-card pr-2 pl-7 text-[11.5px] outline-none focus:border-ring"
          />
        </div>
        <div className="inline-flex h-7 items-center rounded-md border border-border bg-card p-0.5">
          {[
            { value: "te", label: "తెలుగు" },
            { value: "en", label: "English" },
            { value: "both", label: "Both" },
          ].map((option) => (
            <button
              key={option.value}
              onClick={() => setLang(option.value as LanguageMode)}
              className={cn(
                "h-6 rounded-[4px] px-2 text-[11px] font-medium transition-colors",
                lang === option.value ? "bg-surface-muted text-foreground" : "text-muted-foreground",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {/* Turns */}
      <div className="scrollbar-thin max-h-[560px] space-y-0.5 overflow-y-auto p-3">
        {turns.length === 0 ? (
          <EmptyState
            icon={Languages}
            title="Transcript is still processing"
            description="Telugu and English transcripts appear here once the worker has finished."
          />
        ) : (
          turns.map((turn) => {
            const active = activeTurn?.id === turn.id;
            if (turn.role === "tool") {
              return <ToolCard key={turn.id} turn={turn} query={query} />;
            }
            const baseMeta = ROLE_META[turn.role] ?? ROLE_META.system;
            const meta =
              turn.role === "agent"
                ? { ...baseMeta, label: call.agent?.name ?? "Agent" }
                : baseMeta;
            const showTe = lang === "te" || lang === "both";
            const showEn = (lang === "en" || lang === "both") && turn.text_en;
            return (
              <button
                key={turn.id}
                onClick={() => seek((turn.start_ms ?? 0) / 1000)}
                className={cn(
                  "flex w-full gap-2.5 rounded-md px-2 py-2 text-left transition-colors hover:bg-surface-muted/70",
                  active && "bg-primary-soft/40",
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 h-fit shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-semibold tracking-wide uppercase",
                    meta.className,
                  )}
                >
                  {meta.label}
                </span>
                <span className="min-w-0 flex-1">
                  {turn.interrupted ? (
                    <Badge tone="warning" size="sm" className="mb-1">
                      interrupted
                    </Badge>
                  ) : null}
                  {showTe && turn.text ? (
                    <span lang="te" className="font-telugu block text-[13.5px] leading-[1.75]">
                      {highlight(turn.text, query)}
                    </span>
                  ) : null}
                  {showEn ? (
                    <span
                      className={cn(
                        "block text-[12px] leading-relaxed text-muted-foreground",
                        showTe && "mt-1 border-l border-border pl-2 italic",
                      )}
                    >
                      {highlight(turn.text_en!, query)}
                    </span>
                  ) : null}
                  {lang === "en" && !turn.text_en ? (
                    <span className="block text-[12px] text-muted-foreground italic">
                      Translation pending.
                    </span>
                  ) : null}
                </span>
                <span className="tabular mt-0.5 shrink-0 text-[10px] text-subtle-foreground">
                  {formatClock((turn.start_ms ?? 0) / 1000)}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

function ToolCard({ turn, query }: { turn: CallTurn; query: string }) {
  return (
    <details className="group mx-2 my-1.5 rounded-md border border-warning/25 bg-warning-soft/40">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-2.5 py-1.5">
        <AlertTriangle className={cn("size-3", turn.tool_error ? "text-danger" : "text-warning")} />
        <span className="font-mono text-[11.5px] font-medium">{turn.tool_name}</span>
        {turn.tool_latency_ms ? (
          <span className="tabular text-[10.5px] text-muted-foreground">{turn.tool_latency_ms} ms</span>
        ) : null}
        {turn.tool_error ? (
          <Badge tone="danger" size="sm">
            failed
          </Badge>
        ) : (
          <Badge tone="success" size="sm">
            ok
          </Badge>
        )}
        <ChevronDown className="ml-auto size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="grid gap-2 border-t border-warning/20 px-2.5 py-2 sm:grid-cols-2">
        <div>
          <p className="mb-1 text-[9.5px] font-semibold tracking-wide text-muted-foreground uppercase">Input</p>
          <pre className="scrollbar-thin max-h-40 overflow-auto rounded bg-card/70 p-2 font-mono text-[10.5px] leading-relaxed">
            {JSON.stringify(turn.tool_input ?? {}, null, 2)}
          </pre>
        </div>
        <div>
          <p className="mb-1 text-[9.5px] font-semibold tracking-wide text-muted-foreground uppercase">Result</p>
          <pre className="scrollbar-thin max-h-40 overflow-auto rounded bg-card/70 p-2 font-mono text-[10.5px] leading-relaxed">
            {turn.tool_error ? turn.tool_error : JSON.stringify(turn.tool_output ?? {}, null, 2)}
          </pre>
        </div>
      </div>
    </details>
  );
}
