import type { Metadata } from "next";
import Link from "next/link";
import { Activity, AlertTriangle, CheckCircle2, Database, KeyRound, PhoneCall, Radio, Server } from "lucide-react";

import { getSessionContext } from "@/lib/data";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { secretLast4 } from "@/lib/secrets";
import { livekitConfigured } from "@/lib/livekit";
import { livekitSipConfigured, livekitSipEndpoint } from "@/lib/livekit-sip";
import { PageHeader } from "@/components/app/page-header";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/format";
import { FinalizeStaleCalls } from "./finalize-stale-calls";

export const metadata: Metadata = { title: "System health" };
export const dynamic = "force-dynamic";

type Check = {
  name: string;
  ok: boolean;
  detail: string;
  hint?: string;
};

function minutesSince(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return null;
  return Math.round((Date.now() - ts) / 60000);
}

function relative(minutes: number | null) {
  if (minutes == null) return "never";
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

export default async function HealthPage() {
  const session = await getSessionContext();
  const admin = createSupabaseAdminClient();
  const orgId = session.org.id;

  const checks: Check[] = [];
  const started = Date.now();
  const { error: dbError } = await admin
    .from("organizations")
    .select("id")
    .eq("id", orgId)
    .maybeSingle();
  const dbMs = Date.now() - started;
  checks.push({
    name: "Database",
    ok: !dbError,
    detail: dbError ? dbError.message : `Supabase responded in ${dbMs} ms`,
    hint: dbError ? "Check NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY." : undefined,
  });

  const [{ data: agents }, { data: recentCalls }, { data: events }, { data: staleCalls }] =
    await Promise.all([
      admin
        .from("agents")
        .select("id, name, status, first_message, tts, llm, stt, active_version_id, last_heartbeat_at, updated_at")
        .eq("org_id", orgId)
        .is("deleted_at", null)
        .order("name"),
      admin
        .from("calls")
        .select("id, status, outcome, duration_seconds, avg_response_ms, usage, created_at, agent:agents(name)")
        .eq("org_id", orgId)
        .order("created_at", { ascending: false })
        .limit(6),
      admin
        .from("webhook_events")
        .select("id, event_type, error, received_at")
        .eq("org_id", orgId)
        .order("received_at", { ascending: false })
        .limit(8),
      admin
        .from("calls")
        .select("id")
        .eq("org_id", orgId)
        .eq("status", "in_progress")
        .lt("created_at", new Date(Date.now() - 15 * 60_000).toISOString()),
    ]);

  const agentRows = agents ?? [];
  const newestHeartbeat = agentRows
    .map((agent) => agent.last_heartbeat_at as string | null)
    .filter(Boolean)
    .sort()
    .at(-1);
  const heartbeatMinutes = minutesSince(newestHeartbeat);
  checks.push({
    name: "Agent worker",
    ok: heartbeatMinutes != null && heartbeatMinutes < 10,
    detail:
      heartbeatMinutes == null
        ? "No agent has loaded its config yet."
        : `Last config load ${relative(heartbeatMinutes)}`,
    hint:
      heartbeatMinutes != null && heartbeatMinutes >= 10
        ? "Start the agent: .venv\\Scripts\\python.exe agent.py dev"
        : undefined,
  });

  const settings = (session.org.settings as Record<string, unknown> | undefined) ?? {};
  const keys = (settings.provider_keys as Record<string, unknown> | undefined) ?? {};
  const providerStatus = {
    groq: secretLast4(keys.groq),
    soniox: secretLast4(keys.soniox),
    cartesia: secretLast4(keys.cartesia),
  };
  checks.push({
    name: "Provider keys",
    ok: Boolean(providerStatus.groq && providerStatus.soniox && providerStatus.cartesia),
    detail: `Groq ${providerStatus.groq ? `…${providerStatus.groq}` : "missing"} · Soniox ${
      providerStatus.soniox ? `…${providerStatus.soniox}` : "missing"
    } · Cartesia ${providerStatus.cartesia ? `…${providerStatus.cartesia}` : "missing"}`,
    hint: "Add missing keys in Settings → Provider keys.",
  });

  checks.push({
    name: "LiveKit",
    ok: livekitConfigured(),
    detail: livekitConfigured()
      ? livekitSipConfigured()
        ? `Connected · SIP ${livekitSipEndpoint() ?? "unknown"}`
        : "Room API configured · SIP not configured"
      : "LIVEKIT_URL / API key / secret missing",
  });

  const errorEvents = (events ?? []).filter((event) => event.error);
  checks.push({
    name: "Event delivery",
    ok: errorEvents.length === 0,
    detail:
      errorEvents.length === 0
        ? `Last ${events?.length ?? 0} agent events stored without errors`
        : `${errorEvents.length} of the last ${events?.length ?? 0} events failed`,
    hint: errorEvents.length ? "Open a failed call; the transcript is still in call_logs/." : undefined,
  });

  const allOk = checks.every((check) => check.ok);

  return (
    <div className="space-y-4">
      <PageHeader
        title="System health"
        description="Live checks for the database, the agent worker, provider keys and the event pipeline. This page reads the same data the agent uses, so it shows what a call will actually get."
        actions={
          <Badge tone={allOk ? "success" : "warning"} size="lg">
            {allOk ? "All systems operational" : "Attention needed"}
          </Badge>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2">
        {checks.map((check) => (
          <Card key={check.name}>
            <CardContent className="flex items-start gap-3 pt-4">
              <div
                className={
                  check.ok
                    ? "mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-success-soft text-success"
                    : "mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-warning-soft text-warning"
                }
              >
                {check.ok ? <CheckCircle2 className="size-4" /> : <AlertTriangle className="size-4" />}
              </div>
              <div className="min-w-0">
                <p className="text-[13px] font-semibold">{check.name}</p>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">{check.detail}</p>
                {check.hint ? (
                  <p className="mt-1 text-[11px] text-warning-foreground">{check.hint}</p>
                ) : null}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <p className="flex items-center gap-1.5 text-[13.5px] font-semibold">
            <Server className="size-3.5" /> Agent configuration in use
          </p>
          <span className="text-[11px] text-muted-foreground">
            config cache TTL {process.env.AGENT_CONFIG_CACHE_TTL_S ?? "3"}s
          </span>
        </CardHeader>
        <CardContent className="space-y-3">
          {agentRows.length === 0 ? (
            <p className="text-[12px] text-muted-foreground">No agents yet.</p>
          ) : (
            agentRows.map((agent) => {
              const tts = (agent.tts as Record<string, unknown> | null) ?? {};
              const llm = (agent.llm as Record<string, unknown> | null) ?? {};
              const stt = (agent.stt as Record<string, unknown> | null) ?? {};
              const heartbeat = minutesSince(agent.last_heartbeat_at as string | null);
              return (
                <div key={agent.id} className="rounded-lg border border-border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/agents/${agent.id}`} className="text-[12.5px] font-semibold hover:text-primary">
                      {agent.name}
                    </Link>
                    <Badge tone="muted" size="sm">
                      {agent.status}
                    </Badge>
                    <Badge tone={heartbeat != null && heartbeat < 10 ? "success" : "muted"} size="sm">
                      heartbeat {relative(heartbeat)}
                    </Badge>
                    <span className="ml-auto text-[10.5px] text-muted-foreground">
                      version {String(agent.active_version_id ?? "latest").slice(0, 8)}
                    </span>
                  </div>
                  <div className="mt-2 grid gap-1 text-[11px] text-muted-foreground sm:grid-cols-2">
                    <p>
                      <span className="text-foreground">First message:</span>{" "}
                      {agent.first_message
                        ? `${String(agent.first_message).slice(0, 70)}${String(agent.first_message).length > 70 ? "…" : ""}`
                        : "not set (uses default greeting)"}
                    </p>
                    <p>
                      <span className="text-foreground">Voice:</span> {String(tts.voice ?? "—")}
                    </p>
                    <p>
                      <span className="text-foreground">LLM:</span> {String(llm.model ?? "—")} · temp{" "}
                      {String(llm.temperature ?? "—")}
                    </p>
                    <p>
                      <span className="text-foreground">STT:</span> {String(stt.provider ?? "—")} ·{" "}
                      {String(stt.model ?? "—")}
                    </p>
                  </div>
                </div>
              );
            })
          )}
          <p className="text-[11px] text-muted-foreground">
            A call loads this exact row at start and logs <code>platform.config_loaded</code> with the voice,
            model and first-message length. If a test call uses something else, that log line shows it.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <p className="flex items-center gap-1.5 text-[13.5px] font-semibold">
            <PhoneCall className="size-3.5" /> Latest calls
          </p>
          <Link href="/calls" className="text-[11.5px] font-medium text-primary hover:underline">
            Open calls
          </Link>
        </CardHeader>
        <CardContent className="space-y-2">
          {(recentCalls ?? []).length === 0 ? (
            <p className="text-[12px] text-muted-foreground">No calls recorded yet.</p>
          ) : (
            (recentCalls ?? []).map((call) => {
              const usage = (call.usage as Record<string, unknown> | null) ?? {};
              const agent = (call.agent as { name?: string } | null) ?? null;
              return (
                <div key={call.id} className="flex flex-wrap items-center gap-2 border-b border-border pb-2 last:border-0 last:pb-0">
                  <Link href={`/calls/${call.id}`} className="text-[12px] font-medium hover:text-primary">
                    {agent?.name ?? "Call"} · {call.id.slice(0, 8)}
                  </Link>
                  <Badge tone={call.status === "completed" ? "success" : call.status === "in_progress" ? "warning" : "muted"} size="sm">
                    {call.status}
                  </Badge>
                  <span className="text-[11px] text-muted-foreground">
                    {call.duration_seconds ?? 0}s · {call.avg_response_ms ? `${call.avg_response_ms} ms avg` : "no latency"} ·{" "}
                    {Number(usage.tokens ?? 0).toLocaleString("en-IN")} tokens ·{" "}
                    {Number(usage.characters ?? 0).toLocaleString("en-IN")} chars
                  </span>
                  <span className="ml-auto text-[10.5px] text-muted-foreground">{formatDateTime(call.created_at)}</span>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <p className="flex items-center gap-1.5 text-[13.5px] font-semibold">
            <Radio className="size-3.5" /> Event pipeline
          </p>
          <Badge tone={errorEvents.length ? "warning" : "success"} size="sm">
            {errorEvents.length ? `${errorEvents.length} errors` : "healthy"}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-1.5">
          {(events ?? []).length === 0 ? (
            <p className="text-[12px] text-muted-foreground">No agent events yet.</p>
          ) : (
            (events ?? []).map((event) => (
              <div key={event.id} className="flex flex-wrap items-center gap-2 text-[11px]">
                <Badge tone={event.error ? "danger" : "muted"} size="sm">
                  {event.event_type}
                </Badge>
                <span className="text-muted-foreground">{formatDateTime(event.received_at)}</span>
                {event.error ? <span className="text-danger">{event.error}</span> : null}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <p className="flex items-center gap-1.5 text-[13.5px] font-semibold">
            <Activity className="size-3.5" /> Stuck calls
          </p>
        </CardHeader>
        <CardContent className="space-y-2">
          <p className="text-[12px] text-muted-foreground">
            {(staleCalls ?? []).length === 0
              ? "No calls have been stuck in progress for more than 15 minutes."
              : `${staleCalls?.length} call(s) are still "in_progress" from more than 15 minutes ago. This happens when the agent is stopped before it can send call.ended.`}
          </p>
          {(staleCalls ?? []).length > 0 ? <FinalizeStaleCalls count={staleCalls?.length ?? 0} /> : null}
        </CardContent>
      </Card>

      <div className="flex items-start gap-2 rounded-lg border border-border bg-surface-muted p-3 text-[11.5px] text-muted-foreground">
        <Database className="mt-0.5 size-3.5 shrink-0" />
        <p>
          Calls are written by the agent as <code>call.started</code> and <code>call.ended</code> events. The agent retries
          each event three times, and a test call creates its row before the room opens, so a call appears on the Calls
          page even if the greeting never plays.
        </p>
      </div>
      <div className="flex items-start gap-2 rounded-lg border border-border bg-surface-muted p-3 text-[11.5px] text-muted-foreground">
        <KeyRound className="mt-0.5 size-3.5 shrink-0" />
        <p>
          Provider keys are encrypted in the organization settings. This page only shows the last four characters; the
          agent receives the decrypted key through <code>/api/agent/v1/config</code>.
        </p>
      </div>
    </div>
  );
}
