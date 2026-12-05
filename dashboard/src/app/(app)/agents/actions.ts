"use server";

import { revalidatePath } from "next/cache";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { TOOL_CATALOG } from "@/lib/constants";
import type { AgentBehavior, AgentVariable, QualificationField } from "@/lib/types";

export interface AgentSaveInput {
  name: string;
  description: string;
  language: string;
  firstMessage: string;
  disclosure: string;
  prompt: string;
  variables: AgentVariable[];
  stt: { provider: string; model: string; language: string };
  llm: { provider: string; model: string; temperature: number; max_tokens: number };
  tts: { provider: string; voice: string; speed: number; emotion?: string };
  behavior: AgentBehavior;
  qualificationFields: QualificationField[];
  maxCallSeconds: number;
  recordingEnabled: boolean;
}

export interface AgentToolInput {
  tool_key: string;
  enabled: boolean;
}

type Manager = {
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  orgId: string;
  userId: string;
};

async function requireManager(): Promise<{ ok: true; manager: Manager } | { ok: false; message: string }> {
  if (!isSupabaseConfigured()) return { ok: false, message: "Supabase is not configured." };

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: "Your session expired. Sign in again." };

  const { data: membership } = await supabase
    .from("members")
    .select("org_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  if (!membership) return { ok: false, message: "No organization found." };
  if (!["owner", "admin"].includes(membership.role)) {
    return { ok: false, message: "Only owners and admins can change agents." };
  }

  return {
    ok: true,
    manager: { supabase, orgId: membership.org_id as string, userId: user.id },
  };
}

function numberOr(value: unknown, fallback: number, min: number, max: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function cleanVariables(variables: AgentVariable[] | undefined): AgentVariable[] {
  const seen = new Set<string>();
  const rows: AgentVariable[] = [];
  for (const variable of variables ?? []) {
    const name = String(variable.name ?? "")
      .trim()
      .replace(/[^\w.]/g, "_");
    if (!name || seen.has(name)) continue;
    seen.add(name);
    rows.push({
      name,
      label: String(variable.label ?? name).trim(),
      sample: String(variable.sample ?? "").trim(),
      source: String(variable.source ?? "lead").trim() || "lead",
    });
  }
  return rows;
}

function cleanQualificationFields(fields: QualificationField[] | undefined): QualificationField[] {
  const seen = new Set<string>();
  const rows: QualificationField[] = [];
  for (const field of fields ?? []) {
    const key = String(field.key ?? "")
      .trim()
      .replace(/[^\w]/g, "_")
      .toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const type = ["text", "number", "boolean"].includes(field.type) ? field.type : "text";
    rows.push({
      key,
      label: String(field.label ?? key).trim() || key,
      question: String(field.question ?? "").trim(),
      type,
      required: Boolean(field.required),
    });
  }
  return rows;
}

function toRow(input: AgentSaveInput) {
  return {
    name: input.name.trim(),
    description: input.description.trim() || null,
    language: input.language || "te-IN",
    first_message: input.firstMessage.trim() || null,
    disclosure_text: input.disclosure.trim(),
    system_prompt: input.prompt,
    variables: cleanVariables(input.variables),
    stt: {
      provider: input.stt?.provider || "soniox",
      model: input.stt?.model || "stt-rt-v5",
      language: input.stt?.language || "te",
    },
    llm: {
      provider: input.llm?.provider || "groq",
      model: input.llm?.model || "openai/gpt-oss-20b",
      temperature: numberOr(input.llm?.temperature, 0.6, 0, 2),
      max_tokens: Math.round(numberOr(input.llm?.max_tokens, 512, 32, 4096)),
    },
    tts: {
      provider: input.tts?.provider || "cartesia",
      voice: input.tts?.voice?.trim() || "",
      speed: numberOr(input.tts?.speed, 1, 0.5, 2),
      emotion: input.tts?.emotion?.trim() || "",
    },
    behavior: {
      turn_sensitivity: ["low", "medium", "high"].includes(input.behavior?.turn_sensitivity)
        ? input.behavior.turn_sensitivity
        : "medium",
      interruption_allowed: input.behavior?.interruption_allowed !== false,
      silence_timeout_seconds: Math.round(
        numberOr(input.behavior?.silence_timeout_seconds, 6, 1, 120),
      ),
      silence_message: input.behavior?.silence_message?.trim() || "",
      voicemail_detection: Boolean(input.behavior?.voicemail_detection),
      end_call_phrases: (input.behavior?.end_call_phrases ?? [])
        .map((phrase) => phrase.trim())
        .filter(Boolean),
      transfer_enabled: Boolean(input.behavior?.transfer_enabled),
      qualification_fields: cleanQualificationFields(input.qualificationFields),
    },
    max_call_seconds: Math.round(numberOr(input.maxCallSeconds, 600, 30, 3600)),
    recording_enabled: Boolean(input.recordingEnabled),
  };
}

async function saveSetup(
  manager: Manager,
  agentId: string,
  tools: AgentToolInput[] | undefined,
  knowledgeDocumentIds: string[] | undefined,
) {
  const { supabase, orgId } = manager;

  if (tools?.length) {
    const rows = tools
      .filter((tool) => TOOL_CATALOG.some((entry) => entry.key === tool.tool_key))
      .map((tool) => {
        const catalog = TOOL_CATALOG.find((entry) => entry.key === tool.tool_key);
        return {
          org_id: orgId,
          agent_id: agentId,
          tool_key: tool.tool_key,
          kind: "builtin" as const,
          enabled: Boolean(tool.enabled),
          display_name: catalog?.name ?? tool.tool_key,
          description: catalog?.description ?? null,
        };
      });
    if (rows.length) {
      const { error } = await supabase
        .from("agent_tools")
        .upsert(rows, { onConflict: "agent_id,tool_key" });
      if (error) throw new Error(error.message);
    }
  }

  if (knowledgeDocumentIds) {
    const { error: deleteError } = await supabase
      .from("agent_knowledge")
      .delete()
      .eq("agent_id", agentId);
    if (deleteError) throw new Error(deleteError.message);

    if (knowledgeDocumentIds.length) {
      const { error } = await supabase.from("agent_knowledge").insert(
        knowledgeDocumentIds.map((documentId) => ({
          org_id: orgId,
          agent_id: agentId,
          document_id: documentId,
        })),
      );
      if (error) throw new Error(error.message);
    }
  }
}

export async function createAgentAction(input: {
  name: string;
  description: string;
  language: string;
  firstMessage: string;
  disclosure: string;
  prompt: string;
}) {
  const auth = await requireManager();
  if (!auth.ok) return { ok: false as const, message: auth.message };
  const { manager } = auth;

  const name = input.name.trim();
  if (name.length < 3) return { ok: false as const, message: "Give the agent a name of at least 3 characters." };
  if (input.prompt.trim().length < 20) {
    return { ok: false as const, message: "Write a system prompt of at least 20 characters." };
  }

  const { supabase, orgId, userId } = manager;
  const baseLanguage = (input.language || "te-IN").split("-")[0];
  const { data, error } = await supabase
    .from("agents")
    .insert({
      org_id: orgId,
      name,
      description: input.description.trim() || null,
      language: input.language || "te-IN",
      status: "draft",
      first_message: input.firstMessage.trim() || null,
      disclosure_text: input.disclosure.trim(),
      system_prompt: input.prompt,
      variables: [],
      stt: { provider: "soniox", model: "stt-rt-v5", language: baseLanguage },
      llm: { provider: "groq", model: "openai/gpt-oss-20b", temperature: 0.6, max_tokens: 512 },
      tts: {
        provider: "cartesia",
        voice: "902c6d4a-08ed-42c5-b01a-7bf8f8ce4ed3",
        speed: 1,
        emotion: "",
      },
      behavior: {
        turn_sensitivity: "medium",
        interruption_allowed: true,
        silence_timeout_seconds: 6,
        silence_message: "హలో, మీరు వినిపిస్తున్నారా?",
        voicemail_detection: false,
        end_call_phrases: ["ధన్యవాదాలు"],
        transfer_enabled: false,
      },
      max_call_seconds: 600,
      recording_enabled: true,
      created_by: userId,
    })
    .select("id")
    .single();

  if (error) {
    if (error.code === "23505") {
      return { ok: false as const, message: "An agent with that name already exists." };
    }
    return { ok: false as const, message: error.message };
  }

  const agentId = data.id as string;
  const defaultTools = TOOL_CATALOG.map((tool, index) => ({
    org_id: orgId,
    agent_id: agentId,
    tool_key: tool.key,
    kind: "builtin" as const,
    enabled: index < 3,
    display_name: tool.name,
    description: tool.description,
  }));
  await supabase.from("agent_tools").insert(defaultTools);

  revalidatePath("/agents");
  return { ok: true as const, agentId };
}

export async function saveAgentDraftAction(
  agentId: string,
  input: AgentSaveInput,
  tools?: AgentToolInput[],
  knowledgeDocumentIds?: string[],
) {
  const auth = await requireManager();
  if (!auth.ok) return { ok: false as const, message: auth.message };
  const { manager } = auth;

  if (input.name.trim().length < 3) {
    return { ok: false as const, message: "The agent name needs at least 3 characters." };
  }

  const { supabase, orgId } = manager;
  const row = toRow(input);
  const { data, error } = await supabase
    .from("agents")
    .update(row)
    .eq("id", agentId)
    .eq("org_id", orgId)
    .select("id")
    .maybeSingle();

  if (error) return { ok: false as const, message: error.message };
  if (!data) return { ok: false as const, message: "Agent not found." };

  try {
    await saveSetup(manager, agentId, tools, knowledgeDocumentIds);
  } catch (setupError) {
    return {
      ok: false as const,
      message: setupError instanceof Error ? setupError.message : "Agent saved, but tools failed.",
    };
  }

  revalidatePath("/agents");
  revalidatePath(`/agents/${agentId}`);
  return { ok: true as const, message: "Draft saved. The next test call uses it." };
}

export async function publishAgentAction(
  agentId: string,
  input: AgentSaveInput,
  note: string,
  tools?: AgentToolInput[],
  knowledgeDocumentIds?: string[],
) {
  const auth = await requireManager();
  if (!auth.ok) return { ok: false as const, message: auth.message };
  const { manager } = auth;

  if (input.prompt.trim().length < 20) {
    return { ok: false as const, message: "The system prompt is too short to publish." };
  }

  const { supabase, orgId, userId } = manager;
  const row = toRow(input);

  const { error: updateError } = await supabase
    .from("agents")
    .update({ ...row, status: "published" })
    .eq("id", agentId)
    .eq("org_id", orgId);
  if (updateError) return { ok: false as const, message: updateError.message };

  try {
    await saveSetup(manager, agentId, tools, knowledgeDocumentIds);
  } catch (setupError) {
    return {
      ok: false as const,
      message: setupError instanceof Error ? setupError.message : "Could not save tools.",
    };
  }

  const { data: latest } = await supabase
    .from("agent_versions")
    .select("version")
    .eq("agent_id", agentId)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  const nextVersion = Number(latest?.version ?? 0) + 1;

  const { data: version, error: versionError } = await supabase
    .from("agent_versions")
    .insert({
      org_id: orgId,
      agent_id: agentId,
      version: nextVersion,
      note: note.trim() || null,
      published_by: userId,
      snapshot: row,
    })
    .select("id, version")
    .single();
  if (versionError) return { ok: false as const, message: versionError.message };

  const { error: activeError } = await supabase
    .from("agents")
    .update({ active_version_id: version.id })
    .eq("id", agentId)
    .eq("org_id", orgId);
  if (activeError) return { ok: false as const, message: activeError.message };

  revalidatePath("/agents");
  revalidatePath(`/agents/${agentId}`);
  return {
    ok: true as const,
    message: `Published v${version.version}. New calls use it immediately.`,
    version: version.version as number,
    versionId: version.id as string,
  };
}

export async function rollbackAgentAction(agentId: string, versionId: string) {
  const auth = await requireManager();
  if (!auth.ok) return { ok: false as const, message: auth.message };
  const { manager } = auth;
  const { supabase, orgId } = manager;

  const { data: version } = await supabase
    .from("agent_versions")
    .select("*")
    .eq("id", versionId)
    .eq("agent_id", agentId)
    .eq("org_id", orgId)
    .maybeSingle();
  if (!version) return { ok: false as const, message: "Version not found." };

  const snapshot = (version.snapshot as Record<string, unknown>) ?? {};
  const { error } = await supabase
    .from("agents")
    .update({
      name: (snapshot.name as string) ?? undefined,
      description: (snapshot.description as string | null) ?? null,
      language: (snapshot.language as string) ?? undefined,
      first_message: (snapshot.first_message as string | null) ?? null,
      disclosure_text: (snapshot.disclosure_text as string) ?? undefined,
      system_prompt: (snapshot.system_prompt as string) ?? undefined,
      variables: (snapshot.variables as AgentVariable[]) ?? [],
      stt: snapshot.stt ?? undefined,
      llm: snapshot.llm ?? undefined,
      tts: snapshot.tts ?? undefined,
      behavior: snapshot.behavior ?? undefined,
      max_call_seconds: (snapshot.max_call_seconds as number) ?? undefined,
      recording_enabled: (snapshot.recording_enabled as boolean) ?? undefined,
      status: "published",
      active_version_id: versionId,
    })
    .eq("id", agentId)
    .eq("org_id", orgId);
  if (error) return { ok: false as const, message: error.message };

  revalidatePath("/agents");
  revalidatePath(`/agents/${agentId}`);
  return { ok: true as const, message: `Rolled back to v${version.version}.` };
}
