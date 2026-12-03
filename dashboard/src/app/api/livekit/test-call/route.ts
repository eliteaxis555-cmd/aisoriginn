import { createSupabaseServerClient } from "@/lib/supabase/server";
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
    const room = await createBrowserTestRoom({
      identity: `dashboard-${user.id.slice(0, 8)}`,
      displayName: user.email?.split("@")[0] ?? "Dashboard",
      metadata: {
        agent_id: agent.id,
        lead_id: body.leadId ?? null,
        is_test: true,
        source: "dashboard_test_call",
      },
    });
    return Response.json({
      ...room,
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
