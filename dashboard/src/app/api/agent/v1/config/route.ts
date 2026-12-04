import { authenticateAgent, agentJson, unauthorized } from "@/lib/agent-auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { openSecret } from "@/lib/secrets";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const identity = await authenticateAgent(request);
  if (!identity) return unauthorized();

  const admin = createSupabaseAdminClient();
  const url = new URL(request.url);

  // The worker authenticates with one credential but may load any agent in the
  // same organisation. Room metadata carries the agent id for test calls and
  // campaign calls, so a single deployment can serve every agent.
  let agentId = identity.agentId;
  const requestedAgentId = url.searchParams.get("agent_id");
  if (requestedAgentId && requestedAgentId !== identity.agentId) {
    const { data: candidate } = await admin
      .from("agents")
      .select("id")
      .eq("id", requestedAgentId)
      .eq("org_id", identity.orgId)
      .is("deleted_at", null)
      .maybeSingle();
    if (candidate) agentId = candidate.id as string;
  }

  const { data: agent, error } = await admin
    .from("agents")
    .select("*")
    .eq("id", agentId)
    .eq("org_id", identity.orgId)
    .maybeSingle();

  if (error || !agent) return agentJson({ error: "agent_not_found" }, 404);

  // A successful config load means the worker is alive. The connection tab
  // uses this instead of faking a health check.
  await admin
    .from("agents")
    .update({ last_heartbeat_at: new Date().toISOString() })
    .eq("id", agentId);

  const [{ data: tools }, { data: knowledge }, { data: org }] = await Promise.all([
    admin
      .from("agent_tools")
      .select("tool_key, kind, enabled, display_name, description, input_schema, config")
      .eq("agent_id", agentId),
    admin.from("agent_knowledge").select("document_id").eq("agent_id", agentId),
    admin.from("organizations").select("settings").eq("id", identity.orgId).maybeSingle(),
  ]);

  const settings = ((org?.settings as Record<string, unknown>) ?? {}) as Record<string, unknown>;
  const keys = (settings.provider_keys as Record<string, unknown> | undefined) ?? {};

  return agentJson({
    agent: {
      id: agent.id,
      name: agent.name,
      language: agent.language,
      status: agent.status,
      first_message: agent.first_message,
      disclosure_text: agent.disclosure_text,
      system_prompt: agent.system_prompt,
      variables: agent.variables,
      stt: agent.stt,
      llm: agent.llm,
      tts: agent.tts,
      behavior: agent.behavior,
      max_call_seconds: agent.max_call_seconds,
      recording_enabled: agent.recording_enabled,
      livekit_agent_name: agent.livekit_agent_name,
      version: agent.active_version_id,
    },
    tools: (tools ?? []).filter((tool) => tool.enabled),
    knowledge_document_ids: (knowledge ?? []).map((row) => row.document_id),
    providers: {
      groq: openSecret(keys.groq),
      soniox: openSecret(keys.soniox),
      cartesia: openSecret(keys.cartesia),
      livekit_url: (settings.livekit_url as string | undefined) ?? null,
    },
  });
}
