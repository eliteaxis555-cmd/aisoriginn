import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createBrowserTestRoom, livekitConfigured } from "@/lib/livekit";

export const dynamic = "force-dynamic";

/**
 * Public token endpoint for the client demo page.
 *
 * It can only ever start a call with ONE agent (DEMO_AGENT_ID, Priya by
 * default), so a shared link cannot be used to burn credits on every agent in
 * the org. Calls are created as tests, rate-limited per IP and capped per day.
 */

// Priya — Site Visit Qualifier. Override with DEMO_AGENT_ID.
const DEFAULT_AGENT_ID = "da39a0c2-1ad3-469a-915c-74d4c026ef01";

const WINDOW_MS = 60 * 60 * 1000;
const attempts = new Map<string, number[]>();
let dailyCount = 0;
let dailyKey = "";

function envInt(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim();
  return request.headers.get("x-real-ip") ?? "unknown";
}

function rateLimit(ip: string) {
  const now = Date.now();
  const perHour = envInt("DEMO_CALLS_PER_HOUR", 6);
  const cooldownMs = envInt("DEMO_COOLDOWN_SECONDS", 60) * 1000;

  const recent = (attempts.get(ip) ?? []).filter((at) => now - at < WINDOW_MS);
  const last = recent[recent.length - 1] ?? 0;
  if (now - last < cooldownMs) {
    return { ok: false as const, retryAfter: Math.ceil((cooldownMs - (now - last)) / 1000) };
  }
  if (recent.length >= perHour) {
    return { ok: false as const, retryAfter: Math.ceil((WINDOW_MS - (now - recent[0]!)) / 1000) };
  }
  recent.push(now);
  attempts.set(ip, recent);

  const today = new Date().toISOString().slice(0, 10);
  if (dailyKey !== today) {
    dailyKey = today;
    dailyCount = 0;
  }
  const dailyLimit = envInt("DEMO_DAILY_CALL_LIMIT", 200);
  if (dailyCount >= dailyLimit) {
    return { ok: false as const, retryAfter: 3600 };
  }
  dailyCount += 1;
  return { ok: true as const, retryAfter: 0 };
}

export async function POST(request: Request) {
  if (!livekitConfigured()) {
    return Response.json({ error: "LiveKit is not configured." }, { status: 503 });
  }

  let body: { code?: string } = {};
  try {
    body = (await request.json()) as { code?: string };
  } catch {
    // An empty body is fine when no access code is configured.
  }

  const accessCode = (process.env.DEMO_ACCESS_CODE ?? "").trim();
  if (accessCode && (body.code ?? "").trim() !== accessCode) {
    return Response.json({ error: "access_code" }, { status: 401 });
  }

  const ip = clientIp(request);
  const limit = rateLimit(ip);
  if (!limit.ok) {
    return Response.json(
      {
        error: "rate_limited",
        message: `Please wait ${Math.ceil(limit.retryAfter / 60)} minute(s) before another demo call.`,
      },
      { status: 429, headers: { "retry-after": String(limit.retryAfter) } },
    );
  }

  const agentId = (process.env.DEMO_AGENT_ID ?? DEFAULT_AGENT_ID).trim();
  const admin = createSupabaseAdminClient();

  const { data: agent } = await admin
    .from("agents")
    .select("id, name, org_id")
    .eq("id", agentId)
    .maybeSingle();

  if (!agent) {
    return Response.json({ error: "demo_agent_not_found" }, { status: 503 });
  }

  const roomName = `vaani-demo-${Date.now().toString(36)}`;

  // Create the call row first so call.started/call.ended always update it.
  let callId: string | null = null;
  try {
    const { data: call } = await admin
      .from("calls")
      .insert({
        org_id: agent.org_id,
        agent_id: agent.id,
        direction: "outbound",
        from_number: "+910000000000",
        to_number: "+910000000001",
        is_test: true,
        status: "in_progress",
        livekit_room: roomName,
        queued_at: new Date().toISOString(),
        ringing_at: new Date().toISOString(),
        answered_at: new Date().toISOString(),
        transcript_status: "processing",
        recording_status: "none",
      })
      .select("id")
      .single();
    callId = (call?.id as string | undefined) ?? null;
  } catch {
    // A dashboard hiccup must never block the demo call.
  }

  try {
    const room = await createBrowserTestRoom({
      identity: `demo-${ip.replace(/\W/g, "").slice(-6)}-${Date.now().toString(36).slice(-4)}`,
      displayName: "Demo caller",
      roomName,
      metadata: {
        agent_id: agent.id,
        call_id: callId,
        is_test: true,
        source: "public_demo",
      },
    });

    return Response.json(
      {
        url: room.url,
        token: room.token,
        room: room.room,
        callId,
        agent: agent.name,
        maxSeconds: envInt("DEMO_MAX_CALL_SECONDS", 240),
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "room_create_failed" },
      { status: 500 },
    );
  }
}
