import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { openSecret } from "@/lib/secrets";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const SAMPLE = "నమస్కారం, నేను ప్రియా మాట్లాడుతున్నాను. మీకు ఎలాంటి ప్రాపర్టీ కావాలి?";

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });

  const { data: membership } = await supabase
    .from("members")
    .select("org_id")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  if (!membership) return Response.json({ error: "no_organization" }, { status: 403 });

  let body: { voice?: string; text?: string; speed?: number; emotion?: string } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  const voice = String(body.voice ?? "").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(voice)) {
    return Response.json(
      { error: "Paste a valid Cartesia voice ID (UUID) before previewing." },
      { status: 400 },
    );
  }

  const admin = createSupabaseAdminClient();
  const { data: org } = await admin
    .from("organizations")
    .select("settings")
    .eq("id", membership.org_id)
    .maybeSingle();
  const settings = (org?.settings as Record<string, unknown> | undefined) ?? {};
  const keys = (settings.provider_keys as Record<string, unknown> | undefined) ?? {};
  const apiKey = openSecret(keys.cartesia) ?? process.env.CARTESIA_API_KEY ?? "";
  if (!apiKey) {
    return Response.json(
      { error: "Save a Cartesia API key under Settings → Provider keys first." },
      { status: 400 },
    );
  }

  const response = await fetch("https://api.cartesia.ai/tts/bytes", {
    method: "POST",
    headers: {
      "X-API-Key": apiKey,
      "Cartesia-Version": "2024-06-10",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model_id: process.env.CARTESIA_MODEL || "sonic-3.5",
      transcript: String(body.text ?? SAMPLE).slice(0, 300),
      voice: { mode: "id", id: voice },
      language: "te",
      output_format: { container: "mp3", sample_rate: 44100, bit_rate: 128000 },
      ...(body.speed ? { speed: Number(body.speed) } : {}),
      ...(body.emotion ? { emotion: body.emotion } : {}),
    }),
  });

  if (!response.ok) {
    const detail = await response.text();
    return Response.json(
      { error: `Cartesia rejected the preview (${response.status}): ${detail.slice(0, 300)}` },
      { status: 502 },
    );
  }

  return new Response(await response.arrayBuffer(), {
    headers: {
      "content-type": response.headers.get("content-type") ?? "audio/mpeg",
      "cache-control": "no-store",
    },
  });
}
