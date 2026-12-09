import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createBrowserTestRoom, livekitConfigured } from "@/lib/livekit";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!livekitConfigured()) {
    return Response.json({ error: "LiveKit is not configured on the server." }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });

  const { data: membership } = await supabase
    .from("members")
    .select("org_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  if (!membership) return Response.json({ error: "no_organization" }, { status: 403 });

  let body: { agentId?: string; leadId?: string } = {};
  try {
    body = (await request.json()) as { agentId?: string; leadId?: string };
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  if (!body.agentId) return Response.json({ error: "agent_id_required" }, { status: 400 });

  const { data: agent } = await supabase
    .from("agents")
    .select("id, name")
    .eq("id", body.agentId)
    .eq("org_id", membership.org_id)
    .maybeSingle();
  if (!agent) return Response.json({ error: "agent_not_found" }, { status: 404 });

  try {
    const roomName = `vaani-test-${Date.now().toString(36)}`;

    // Create the call row BEFORE the room. The agent then receives `call_id`
    // in the room metadata, so call.started/call.ended always update this exact
    // row. Without it the dashboard only saw calls when both events happened to
    // arrive, and interrupted calls stayed "in_progress" forever.
    let callId: string | null = null;
    try {
      const admin = createSupabaseAdminClient();
      const { data: call } = await admin
        .from("calls")
        .insert({
          org_id: membership.org_id,
          agent_id: agent.id,
          lead_id: body.leadId ?? null,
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
      // A dashboard hiccup must never block the test call itself.
    }

    const room = await createBrowserTestRoom({
      identity: `dashboard-${user.id.slice(0, 8)}`,
      displayName: user.email?.split("@")[0] ?? "Dashboard",
      roomName,
      metadata: {
        agent_id: agent.id,
        call_id: callId,
        lead_id: body.leadId ?? null,
        is_test: true,
        source: "dashboard_test_call",
      },
    });
    return Response.json({
      ...room,
      callId,
      agent: agent.name,
      meetUrl: `https://meet.livekit.io/custom?liveKitUrl=${encodeURIComponent(room.url)}&token=${encodeURIComponent(room.token)}`,
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "room_create_failed" },
      { status: 500 },
    );
  }
}
