import "server-only";

import { createHash } from "node:crypto";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export interface AgentIdentity {
  credentialId: string;
  orgId: string;
  agentId: string;
}

/**
 * Every agent request carries `Authorization: Bearer <agent secret>`.
 * Only the SHA-256 hash is stored in agent_credentials.
 */
export async function authenticateAgent(request: Request): Promise<AgentIdentity | null> {
  const header = request.headers.get("authorization") ?? "";
  const secret = header.replace(/^Bearer\s+/i, "").trim();
  if (!secret || secret.length < 16) return null;

  const hash = createHash("sha256").update(secret).digest("hex");
  const admin = createSupabaseAdminClient();

  const { data, error } = await admin
    .from("agent_credentials")
    .select("id, org_id, agent_id")
    .eq("secret_hash", hash)
    .is("revoked_at", null)
    .limit(1)
    .maybeSingle();

  if (error || !data) return null;

  return {
    credentialId: data.id as string,
    orgId: data.org_id as string,
    agentId: data.agent_id as string,
  };
}

export function agentJson(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

export function unauthorized() {
  return agentJson({ error: "unauthorized" }, 401);
}
