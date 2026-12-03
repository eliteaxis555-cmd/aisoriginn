"use server";

import { revalidatePath } from "next/cache";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export interface CreateCampaignInput {
  name: string;
  description?: string;
  direction: "outbound" | "inbound";
  agentId: string;
  phoneNumberId?: string;
  timezone: string;
  windowStart: string;
  windowEnd: string;
  days: number[];
  startMode: "now" | "schedule";
  startAt?: string;
  endAt?: string;
  concurrency: number;
  maxAttempts: number;
  retryGap: number;
  dailyCap?: number | null;
  excludeCalledDays?: number | null;
  leadSource: "segment" | "all" | "import";
  segmentId?: string;
  saveAs: "draft" | "schedule" | "start";
}

export async function createCampaignAction(input: CreateCampaignInput) {
  if (!isSupabaseConfigured()) {
    return { ok: false, message: "Supabase is not configured." };
  }

  if (!input.name.trim() || input.name.trim().length < 3) {
    return { ok: false, message: "Give the campaign a name of at least 3 characters." };
  }
  if (!input.agentId) return { ok: false, message: "Choose an agent." };

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: "Your session expired." };

  const { data: membership } = await supabase
    .from("members")
    .select("org_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  if (!membership) return { ok: false, message: "No organization found." };
  if (!["owner", "admin"].includes(membership.role)) {
    return { ok: false, message: "Only owners and admins can create campaigns." };
  }

  const orgId = membership.org_id as string;

  const { data: agent } = await supabase
    .from("agents")
    .select("id, status")
    .eq("id", input.agentId)
    .eq("org_id", orgId)
    .maybeSingle();
  if (!agent) return { ok: false, message: "That agent does not belong to this organization." };

  // "Start now" creates the campaign already running; the campaign worker
  // picks it up on its next tick. Import campaigns must stay drafts until the
  // rows exist.
  const canStart = input.saveAs === "start" && input.leadSource !== "import";
  const canSchedule = input.saveAs === "schedule" && Boolean(input.startAt);
  const status = canStart ? "running" : canSchedule ? "scheduled" : "draft";

  const { data: campaign, error } = await supabase
    .from("campaigns")
    .insert({
      org_id: orgId,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      direction: input.direction,
      status,
      agent_id: input.agentId,
      phone_number_id: input.phoneNumberId || null,
      segment_id: input.segmentId || null,
      timezone: input.timezone,
      window_start: input.windowStart,
      window_end: input.windowEnd,
      days_of_week: input.days,
      start_at: input.startMode === "schedule" && input.startAt ? new Date(input.startAt).toISOString() : null,
      end_at: input.endAt ? new Date(input.endAt).toISOString() : null,
      concurrency: input.concurrency,
      max_attempts: input.maxAttempts,
      retry_gap_minutes: input.retryGap,
      daily_cap: input.dailyCap ?? null,
      exclude_called_within_days: input.excludeCalledDays ?? null,
      created_by: user.id,
      started_at: canStart ? new Date().toISOString() : null,
    })
    .select("id")
    .single();

  if (error || !campaign) {
    if (error?.code === "23505") return { ok: false, message: "A campaign with that name already exists." };
    return { ok: false, message: error?.message ?? "Could not create the campaign." };
  }

  const campaignId = campaign.id as string;

  // Attach leads. Segment filters are not evaluated server-side yet, so a
  // segment campaign starts from all eligible leads.
  let attached = 0;
  if (input.leadSource !== "import") {
    let query = supabase
      .from("leads")
      .select("id")
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .limit(500);

    if (input.direction === "outbound") query = query.eq("do_not_call", false);

    if (input.excludeCalledDays && input.excludeCalledDays > 0) {
      const cutoff = new Date(Date.now() - input.excludeCalledDays * 86_400_000).toISOString();
      query = query.or(`last_call_at.is.null,last_call_at.lt.${cutoff}`);
    }

    const { data: leads } = await query;

    if (leads && leads.length > 0) {
      const rows = leads.map((lead) => ({
        campaign_id: campaignId,
        lead_id: lead.id,
        org_id: orgId,
        status: "pending" as const,
        priority: 0,
      }));
      for (let index = 0; index < rows.length; index += 200) {
        const { error: leadError } = await supabase
          .from("campaign_leads")
          .insert(rows.slice(index, index + 200));
        if (leadError) {
          return { ok: false, message: `Campaign saved but leads failed: ${leadError.message}` };
        }
      }
      attached = rows.length;
      await supabase.from("campaigns").update({ total_leads: attached }).eq("id", campaignId);
    }
  }

  // campaign_events only has a SELECT policy for members, so writes go through
  // the service role (the worker does the same).
  await createSupabaseAdminClient().from("campaign_events").insert({
    org_id: orgId,
    campaign_id: campaignId,
    type: "created",
    actor_id: user.id,
    detail: { leads: attached, save_as: input.saveAs },
  });

  revalidatePath("/campaigns");
  revalidatePath("/overview");

  return {
    ok: true,
    id: campaignId,
    leads: attached,
    message: canStart
      ? `Campaign started with ${attached} leads. The worker will begin dialing on its next tick.`
      : canSchedule
        ? `Campaign scheduled with ${attached} leads.`
        : input.saveAs === "start"
          ? `Campaign saved with ${attached} leads. Import the leads before starting.`
          : `Draft saved with ${attached} leads.`,
  };
}

export type CampaignAction = "start" | "pause" | "resume" | "stop";

const ACTION_TRANSITIONS: Record<CampaignAction, string[]> = {
  start: ["draft", "scheduled"],
  pause: ["running", "starting"],
  resume: ["paused"],
  stop: ["draft", "scheduled", "starting", "running", "paused"],
};

const ACTION_MESSAGES: Record<CampaignAction, string> = {
  start: "Campaign started. The worker will begin dialing on its next tick.",
  pause: "Campaign paused. No new calls will be placed.",
  resume: "Campaign resumed. The worker will continue from where it stopped.",
  stop: "Campaign stopped. Remaining contacts will not be dialed.",
};

/**
 * Real campaign state transitions. The campaign worker watches the campaigns
 * table, so this is the only thing the dashboard needs to do to start, pause,
 * resume or stop dialing.
 */
export async function setCampaignStatusAction(campaignId: string, action: CampaignAction) {
  if (!isSupabaseConfigured()) {
    return { ok: false, message: "Supabase is not configured." };
  }
  if (!campaignId) return { ok: false, message: "Campaign id is missing." };

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: "Your session expired." };

  const { data: membership } = await supabase
    .from("members")
    .select("org_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  if (!membership) return { ok: false, message: "No organization found." };
  if (!["owner", "admin"].includes(membership.role)) {
    return { ok: false, message: "Only owners and admins can change campaigns." };
  }

  const orgId = membership.org_id as string;
  const { data: campaign } = await supabase
    .from("campaigns")
    .select("id, org_id, name, status")
    .eq("id", campaignId)
    .eq("org_id", orgId)
    .is("deleted_at", null)
    .maybeSingle();

  if (!campaign) return { ok: false, message: "Campaign not found." };
  if (!ACTION_TRANSITIONS[action].includes(campaign.status)) {
    return { ok: false, message: `Cannot ${action} a campaign that is ${campaign.status}.` };
  }

  const now = new Date().toISOString();
  const patch =
    action === "start"
      ? { status: "running" as const, started_at: now, paused_at: null, ended_at: null }
      : action === "pause"
        ? { status: "paused" as const, paused_at: now }
        : action === "resume"
          ? { status: "running" as const, paused_at: null }
          : { status: "stopped" as const, ended_at: now };

  const { error } = await supabase
    .from("campaigns")
    .update(patch)
    .eq("id", campaignId)
    .eq("org_id", orgId);

  if (error) return { ok: false, message: error.message };

  if (action === "stop") {
    await supabase
      .from("campaign_leads")
      .update({ status: "skipped" })
      .eq("campaign_id", campaignId)
      .eq("org_id", orgId)
      .in("status", ["pending", "callback"]);
  }

  await createSupabaseAdminClient().from("campaign_events").insert({
    org_id: orgId,
    campaign_id: campaignId,
    type: action === "start" ? "started" : action === "resume" ? "resumed" : action === "pause" ? "paused" : "stopped",
    actor_id: user.id,
    detail: { previous_status: campaign.status },
  });

  revalidatePath("/campaigns");
  revalidatePath(`/campaigns/${campaignId}`);
  revalidatePath("/overview");

  return { ok: true, message: ACTION_MESSAGES[action], status: patch.status };
}