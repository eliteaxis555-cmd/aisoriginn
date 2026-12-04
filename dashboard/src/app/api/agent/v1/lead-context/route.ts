import { authenticateAgent, agentJson, unauthorized } from "@/lib/agent-auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const identity = await authenticateAgent(request);
  if (!identity) return unauthorized();

  const url = new URL(request.url);
  const leadId = url.searchParams.get("lead_id");
  const callId = url.searchParams.get("call_id");
  if (!leadId) return agentJson({ error: "lead_id_required" }, 400);

  const admin = createSupabaseAdminClient();

  const { data: lead, error } = await admin
    .from("leads")
    .select("*")
    .eq("id", leadId)
    .eq("org_id", identity.orgId)
    .maybeSingle();

  if (error || !lead) return agentJson({ error: "lead_not_found" }, 404);

  const [{ data: previousCalls }, { data: campaignLead }, { data: org }] = await Promise.all([
    admin
      .from("calls")
      .select("id, outcome, summary, duration_seconds, created_at")
      .eq("lead_id", leadId)
      .order("created_at", { ascending: false })
      .limit(3),
    callId
      ? admin
          .from("campaign_leads")
          .select("campaign_id, variables, attempts, status, campaign:campaigns(id,name)")
          .eq("lead_id", leadId)
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    admin.from("organizations").select("name, timezone").eq("id", identity.orgId).maybeSingle(),
  ]);

  return agentJson({
    lead: {
      id: lead.id,
      name: lead.name,
      phone: lead.phone,
      city: lead.city,
      status: lead.status,
      intent_score: lead.intent_score,
      qualification: lead.qualification,
      custom_fields: lead.custom_fields,
      tags: lead.tags,
      do_not_call: lead.do_not_call,
      consent_status: lead.consent_status,
      last_call_at: lead.last_call_at,
    },
    variables: {
      ...(lead.custom_fields as Record<string, unknown> | undefined),
      lead_name: lead.name,
      phone: lead.phone,
      email: lead.email,
      city: lead.city,
      project: (lead.custom_fields as Record<string, string>)?.project ?? null,
      budget: (lead.qualification as Record<string, unknown>)?.budget_max
        ? `₹${Math.round(Number((lead.qualification as Record<string, unknown>).budget_max) / 100000)} lakh`
        : null,
      ...(campaignLead?.variables as Record<string, unknown> | undefined),
    },
    campaign: campaignLead?.campaign ?? null,
    previous_calls: previousCalls ?? [],
    organization: org ?? null,
    call_id: callId,
  });
}
