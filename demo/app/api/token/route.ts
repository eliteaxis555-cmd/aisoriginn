import { createDemoRoom, DEFAULT_AGENT_ID, livekitConfigured } from "@/lib/server";

export const dynamic = "force-dynamic";

/**
 * Public token endpoint for the client demo.
 *
 * No database, no dashboard, no agent secret: it creates a LiveKit room and
 * returns a browser token. The agent joins the room, reads `agent_id` from the
 * metadata, and fetches its own config from the dashboard as usual.
 *
 * It can only ever start a call with ONE agent (DEMO_AGENT_ID, Priya by
 * default), so a shared link cannot reach other agents.
 */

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
  return request.headers.get("x-real-ip")?.trim() || "unknown";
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
  const roomName = `vaani-demo-${Date.now().toString(36)}`;

  try {
    const room = await createDemoRoom({
      identity: `demo-${ip.replace(/\W/g, "").slice(-6)}-${Date.now().toString(36).slice(-4)}`,
      displayName: "Demo caller",
      roomName,
      metadata: {
        agent_id: agentId,
        is_test: true,
        source: "public_demo",
      },
    });

    return Response.json(
      {
        url: room.url,
        token: room.token,
        room: room.room,
        agent: "Priya",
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
