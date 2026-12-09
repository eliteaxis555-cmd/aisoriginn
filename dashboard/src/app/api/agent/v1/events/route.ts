import { authenticateAgent, agentJson, unauthorized } from "@/lib/agent-auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Turn = {
  role?: string;
  text?: string | null;
  text_en?: string | null;
  start_ms?: number | null;
  end_ms?: number | null;
  interrupted?: boolean;
  tool_name?: string | null;
  tool_input?: Record<string, unknown> | null;
  tool_output?: Record<string, unknown> | null;
  tool_latency_ms?: number | null;
  tool_error?: string | null;
};

const ROLE_MAP: Record<string, "agent" | "user" | "tool" | "system"> = {
  agent: "agent",
  assistant: "agent",
  user: "user",
  caller: "user",
  tool: "tool",
  system: "system",
};

// PostgREST rejects a non-UUID value on a uuid column with a 400, which would
// lose the event. Only use ids that can actually be a row id.
function asUuid(value: unknown): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(text)
    ? text
    : null;
}

function qualificationPatch(extracted: Record<string, unknown> | undefined) {
  if (!extracted) return {};
  const patch: Record<string, unknown> = {};
  const map: Record<string, string> = {
    location: "location",
    property_type: "property_type",
    property: "property_type",
    timeline: "timeline",
    bhk: "bhk",
    bedrooms: "bhk",
    financing: "financing",
  };
  for (const [source, target] of Object.entries(map)) {
    const value = extracted[source];
    if (typeof value === "string" && value.trim()) patch[target] = value.trim();
  }
  const budget = extracted.budget_max ?? extracted.budget ?? extracted.budget_rupees;
  if (budget != null) {
    const numeric = Number(String(budget).replace(/[^\d.]/g, ""));
    if (Number.isFinite(numeric) && numeric > 0) patch.budget_max = numeric;
  }
  return patch;
}

export async function POST(request: Request) {
  const identity = await authenticateAgent(request);
  if (!identity) return unauthorized();

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return agentJson({ error: "invalid_json" }, 400);
  }

  const event = String(body.event ?? "");
  if (!["call.started", "call.ended", "turn"].includes(event)) {
    return agentJson({ error: "unsupported_event" }, 400);
  }

  const admin = createSupabaseAdminClient();
  const idempotencyKey = String(
    body.idempotency_key ??
      `${String(body.call_id ?? body.room ?? "unknown")}:${event}:${String(body.seq ?? "")}`,
  );
  const { data: existing } = await admin
    .from("webhook_events")
    .select("id, processed_at")
    .eq("source", "agent")
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();

  if (existing?.processed_at) {
    return agentJson({ ok: true, duplicate: true });
  }

  let webhookId = existing?.id as string | undefined;
  if (!webhookId) {
    const { data: inserted, error } = await admin
      .from("webhook_events")
      .insert({
        org_id: identity.orgId,
        source: "agent",
        idempotency_key: idempotencyKey,
        event_type: event,
        payload: body,
        signature_valid: true,
      })
      .select("id")
      .single();
    if (error) return agentJson({ error: error.message }, 500);
    webhookId = inserted.id as string;
  }

  const eventAgentId = await resolveEventAgentId(identity.orgId, identity.agentId, body.agent_id);

  try {
    let result: Record<string, unknown> = { ok: true };

    if (event === "call.started") {
      const callId = await startCall(identity.orgId, eventAgentId, body);
      result = { ok: true, call_id: callId };
    } else if (event === "call.ended") {
      const callId = await endCall(identity.orgId, eventAgentId, body);
      result = { ok: true, call_id: callId };
    } else {
      await appendTurn(identity.orgId, body);
    }

    await admin
      .from("webhook_events")
      .update({ processed_at: new Date().toISOString(), error: null })
      .eq("id", webhookId);

    return agentJson(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "event_failed";
    await admin.from("webhook_events").update({ error: message }).eq("id", webhookId);
    return agentJson({ error: message }, 500);
  }
}

async function resolveEventAgentId(
  orgId: string,
  fallback: string,
  requested: unknown,
): Promise<string> {
  if (!requested) return fallback;
  const agentId = String(requested);
  if (agentId === fallback) return fallback;

  const admin = createSupabaseAdminClient();
  const { data } = await admin
    .from("agents")
    .select("id")
    .eq("id", agentId)
    .eq("org_id", orgId)
    .maybeSingle();
  return (data?.id as string | undefined) ?? fallback;
}

async function startCall(orgId: string, agentId: string, body: Record<string, unknown>) {
  const admin = createSupabaseAdminClient();
  const room = body.room ? String(body.room) : null;
  const callId = asUuid(body.call_id);
  const leadId = asUuid(body.lead_id);

  let query = admin.from("calls").select("id").eq("org_id", orgId);
  query = callId ? query.eq("id", callId) : query.eq("livekit_room", room ?? "");
  const { data: existing } = await query.limit(1).maybeSingle();

  const now = new Date().toISOString();
  const patch = {
    org_id: orgId,
    agent_id: agentId,
    campaign_id: body.campaign_id ? String(body.campaign_id) : null,
    lead_id: leadId,
    direction: (body.direction === "inbound" ? "inbound" : "outbound") as "inbound" | "outbound",
    from_number: String(body.from_number ?? "+910000000000"),
    to_number: String(body.to_number ?? "+910000000001"),
    status: "in_progress" as const,
    livekit_room: room,
    is_test: Boolean(body.is_test),
    queued_at: body.started_at ? String(body.started_at) : now,
    ringing_at: body.started_at ? String(body.started_at) : now,
    answered_at: body.started_at ? String(body.started_at) : now,
    recording_status: body.recording_enabled === false ? ("none" as const) : ("processing" as const),
    transcript_status: "processing" as const,
  };

  if (existing) {
    await admin.from("calls").update(patch).eq("id", existing.id);
    return existing.id as string;
  }

  // Honour the agent's call_id as the row id. Without this the dashboard
  // invented a different id, so the matching call.ended could not find the row
  // and tried to insert a second one with the same room (unique violation).
  const insertRow = callId ? { ...patch, id: callId } : patch;
  const { data, error } = await admin.from("calls").insert(insertRow).select("id").single();
  if (error) {
    // A concurrent event may have created the row first. Reuse it instead of
    // failing the whole event.
    let retry = admin.from("calls").select("id").eq("org_id", orgId);
    retry = callId ? retry.eq("id", callId) : retry.eq("livekit_room", room ?? "");
    const { data: concurrent } = await retry.limit(1).maybeSingle();
    if (concurrent) {
      await admin.from("calls").update(patch).eq("id", concurrent.id);
      return concurrent.id as string;
    }
    throw new Error(error.message);
  }
  return data.id as string;
}

async function endCall(orgId: string, agentId: string, body: Record<string, unknown>) {
  const admin = createSupabaseAdminClient();
  const room = body.room ? String(body.room) : null;
  const callId = asUuid(body.call_id);

  let query = admin.from("calls").select("*").eq("org_id", orgId);
  query = callId ? query.eq("id", callId) : query.eq("livekit_room", room ?? "");
  const { data: call } = await query.limit(1).maybeSingle();

  const resolvedId = (call?.id as string | undefined) ?? (await startCall(orgId, agentId, body));

  const endedAt = body.ended_at ? String(body.ended_at) : new Date().toISOString();
  const duration = Number(body.duration_seconds ?? 0);
  const outcome = String(body.outcome ?? "unknown");
  const status = String(body.status ?? (duration > 0 ? "completed" : "no_answer"));

  const { error: updateError } = await admin
    .from("calls")
    .update({
      status,
      outcome,
      ended_at: endedAt,
      duration_seconds: Number.isFinite(duration) ? Math.max(0, Math.round(duration)) : 0,
      summary: body.summary ? String(body.summary) : null,
      summary_en: body.summary_en ? String(body.summary_en) : null,
      sentiment: ["positive", "neutral", "negative"].includes(String(body.sentiment))
        ? String(body.sentiment)
        : null,
      extracted: (body.extracted as Record<string, unknown>) ?? {},
      transcript_status: "ready",
      recording_status: body.recording_path ? "ready" : "none",
      recording_path: body.recording_path ? String(body.recording_path) : null,
      cost_total: Number(body.cost_total ?? 0) || 0,
      cost_breakdown: (body.cost_breakdown as Record<string, unknown>) ?? {},
      usage: {
        ...((body.usage as Record<string, unknown> | undefined) ?? {}),
        latency: (body.latency as Record<string, unknown> | undefined) ?? {},
        issues: Array.isArray(body.issues) ? (body.issues as string[]) : [],
      },
      tool_error_count: Number(body.tool_error_count ?? 0) || 0,
      interruption_count: Number(body.interruption_count ?? 0) || 0,
      avg_response_ms: Math.round(Number(body.avg_response_ms ?? 0)) || null,
      end_reason: body.end_reason ? String(body.end_reason) : null,
      disclosure_played: body.disclosure_played === true,
    })
    .eq("id", resolvedId);

  if (updateError) throw new Error(updateError.message);

  const turns = Array.isArray(body.turns) ? (body.turns as Turn[]) : [];
  if (turns.length > 0) {
    await admin.from("call_turns").delete().eq("call_id", resolvedId);
    const rows = turns.map((turn, index) => ({
      org_id: orgId,
      call_id: resolvedId,
      seq: index + 1,
      role: ROLE_MAP[String(turn.role ?? "user").toLowerCase()] ?? "user",
      text: turn.text ?? null,
      text_en: turn.text_en ?? null,
      start_ms: turn.start_ms != null ? Math.max(0, Math.round(Number(turn.start_ms))) : null,
      end_ms: turn.end_ms != null ? Math.max(0, Math.round(Number(turn.end_ms))) : null,
      interrupted: Boolean(turn.interrupted),
      tool_name: turn.tool_name ?? null,
      tool_input: turn.tool_input ?? null,
      tool_output: turn.tool_output ?? null,
      tool_latency_ms: turn.tool_latency_ms ?? null,
      tool_error: turn.tool_error ?? null,
    }));
    const { error: turnError } = await admin.from("call_turns").insert(rows);
    if (turnError) throw new Error(turnError.message);
  }

  const leadId = (call?.lead_id as string | undefined) ?? (body.lead_id ? String(body.lead_id) : null);
  if (leadId) {
    const { data: lead } = await admin
      .from("leads")
      .select("id, qualification, status")
      .eq("id", leadId)
      .maybeSingle();

    if (lead) {
      const patch: Record<string, unknown> = {
        qualification: {
          ...((lead.qualification as Record<string, unknown>) ?? {}),
          ...qualificationPatch(body.extracted as Record<string, unknown> | undefined),
        },
      };
      const extracted = (body.extracted ?? {}) as Record<string, unknown>;
      if (extracted.intent_score != null) {
        const score = Number(extracted.intent_score);
        if (Number.isFinite(score)) patch.intent_score = Math.max(0, Math.min(100, Math.round(score)));
      }
      if (outcome === "appointment_booked" || outcome === "interested") patch.status = "qualified";
      else if (outcome === "callback_requested") patch.status = "contacted";
      else if (outcome === "not_interested" || outcome === "wrong_number") patch.status = "lost";
      if (body.consent === true) patch.consent_status = "granted";
      if (body.do_not_call === true) {
        patch.do_not_call = true;
        patch.dnc_reason = "Requested during call";
        patch.dnc_at = new Date().toISOString();
        patch.status = "do_not_call";
      }
      await admin.from("leads").update(patch).eq("id", leadId);
    }
  }

  return resolvedId;
}

async function appendTurn(orgId: string, body: Record<string, unknown>) {
  const admin = createSupabaseAdminClient();
  const callId = body.call_id ? String(body.call_id) : null;
  if (!callId) throw new Error("call_id_required");

  const { data: last } = await admin
    .from("call_turns")
    .select("seq")
    .eq("call_id", callId)
    .order("seq", { ascending: false })
    .limit(1)
    .maybeSingle();

  const turn = body.turn as Turn | undefined;
  if (!turn) throw new Error("turn_required");

  await admin.from("call_turns").insert({
    org_id: orgId,
    call_id: callId,
    seq: Number(last?.seq ?? 0) + 1,
    role: ROLE_MAP[String(turn.role ?? "user").toLowerCase()] ?? "user",
    text: turn.text ?? null,
    text_en: turn.text_en ?? null,
    start_ms: turn.start_ms ?? null,
    end_ms: turn.end_ms ?? null,
    interrupted: Boolean(turn.interrupted),
    tool_name: turn.tool_name ?? null,
    tool_input: turn.tool_input ?? null,
    tool_output: turn.tool_output ?? null,
    tool_latency_ms: turn.tool_latency_ms ?? null,
    tool_error: turn.tool_error ?? null,
  });
}
