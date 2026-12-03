import { authenticateAgent, agentJson, unauthorized } from "@/lib/agent-auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { openSecret } from "@/lib/secrets";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const identity = await authenticateAgent(request);
  if (!identity) return unauthorized();

  const admin = createSupabaseAdminClient();
  const { data: agent, error } = await admin
    .from("agents")
    .select("*")
    .eq("id", identity.agentId)
    .eq("org_id", identity.orgId)
    .maybeSingle();

  if (error || !agent) return agentJson({ error: "agent_not_found" }, 404);

  const [{ data: tools }, { data: knowledge }, { data: org }] = await Promise.all([
    admin
      .from("agent_tools")
      .select("tool_key, kind, enabled, display_name, description, input_schema, config")
      .eq("agent_id", identity.agentId),
    admin.from("agent_knowledge").select("document_id").eq("agent_id", identity.agentId),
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
