import "server-only";

import { cache } from "react";
import type { User } from "@supabase/supabase-js";

import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getSupabaseUser } from "@/lib/supabase/server";
import type {
  Agent,
  AgentTool,
  AgentVersion,
  ApiKey,
  Appointment,
  AuditEntry,
  AvailabilityRule,
  Call,
  CalendarConnection,
  Campaign,
  CampaignEvent,
  CampaignLead,
  DashboardSummary,
  Integration,
  KbChunk,
  KbDocument,
  KbQuery,
  Lead,
  LeadImport,
  Location,
  Member,
  Notification,
  NotificationTemplate,
  OrgRole,
  Organization,
  PhoneNumber,
  Segment,
  UsageDay,
} from "@/lib/types";
import {
  DEMO_AGENTS,
  DEMO_AGENT_TOOLS,
  DEMO_AGENT_VERSIONS,
  DEMO_API_KEYS,
  DEMO_APPOINTMENTS,
  DEMO_AUDIT,
  DEMO_AVAILABILITY,
  DEMO_CALENDAR,
  DEMO_CALLS,
  DEMO_CAMPAIGNS,
  DEMO_CAMPAIGN_EVENTS,
  DEMO_CAMPAIGN_LEADS,
  DEMO_IMPORTS,
  DEMO_INTEGRATIONS,
  DEMO_KB_CHUNKS,
  DEMO_KB_DOCUMENTS,
  DEMO_KB_GAPS,
  DEMO_KB_QUERIES,
  DEMO_LEADS,
  DEMO_LOCATIONS,
  DEMO_MEMBERS,
  DEMO_NOTIFICATIONS,
  DEMO_ORG,
  DEMO_PHONE_NUMBERS,
  DEMO_SEGMENTS,
  DEMO_TEMPLATES,
  DEMO_USAGE,
  DEMO_USER,
} from "@/lib/demo/data";

/* ------------------------------------------------------------------ */
/*  Session + organization context                                     */
/* ------------------------------------------------------------------ */

export interface SessionContext {
  user: { id: string; email: string; name: string; role: OrgRole };
  org: Organization;
  members: Member[];
  demoMode: boolean;
  supabaseUser?: User;
}

export const getSessionContext = cache(async (): Promise<SessionContext> => {
  if (!isSupabaseConfigured()) {
    return {
      user: { id: DEMO_USER.id, email: DEMO_USER.email, name: DEMO_USER.name, role: DEMO_USER.role },
      org: DEMO_ORG,
      members: DEMO_MEMBERS,
      demoMode: true,
    };
  }

  const { supabase, user } = await getSupabaseUser();
  if (!user) {
    throw new Error("NOT_AUTHENTICATED");
  }

  const { data: membership, error } = await supabase
    .from("members")
    .select("org_id, role, status, organizations(*)")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();

  if (error || !membership) {
    throw new Error("NO_ORGANIZATION");
  }

  const org = (membership as unknown as { organizations: Organization }).organizations;
  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name")
    .eq("user_id", user.id)
    .maybeSingle();

  const { data: memberRows } = await supabase
    .from("members")
    .select("*")
    .eq("org_id", org.id);

  const userIds = ((memberRows ?? []) as Array<{ user_id: string }>).map((row) => row.user_id);
  const { data: profileRows } = userIds.length
    ? await supabase
        .from("profiles")
        .select("user_id, email, full_name, phone, avatar_path")
        .in("user_id", userIds)
    : { data: [] as Array<Record<string, unknown>> };

  const profileById = new Map(
    ((profileRows ?? []) as Array<Record<string, unknown>>).map((row) => [row.user_id as string, row]),
  );

  const members = ((memberRows ?? []) as Array<Record<string, unknown>>).map((row) => {
    const profile = profileById.get(row.user_id as string);
    return {
      ...row,
      full_name: (profile?.full_name as string | null) ?? null,
      email: (profile?.email as string | null) ?? "",
      phone: (profile?.phone as string | null) ?? null,
      avatar_path: (profile?.avatar_path as string | null) ?? null,
    };
  }) as unknown as Member[];

  return {
    user: {
      id: user.id,
      email: user.email ?? "",
      name: (profile as { full_name?: string } | null)?.full_name ?? user.email ?? "User",
      role: (membership as { role: OrgRole }).role,
    },
    org,
    members,
    demoMode: false,
    supabaseUser: user,
  };
});

/* ------------------------------------------------------------------ */
/*  Dashboard                                                          */
/* ------------------------------------------------------------------ */

export type RangeKey = "today" | "7d" | "30d";

function rangeLength(range: RangeKey) {
  return range === "today" ? 1 : range === "7d" ? 7 : 30;
}

function sum<T>(rows: T[], read: (row: T) => number) {
  return rows.reduce((total, row) => total + read(row), 0);
}

function delta(current: number, previous: number) {
  if (!previous) return current ? 100 : 0;
  return ((current - previous) / previous) * 100;
}

export async function getDashboardSummary(range: RangeKey = "7d"): Promise<DashboardSummary> {
  const { org } = await getSessionContext();
  const days = rangeLength(range);

  let usage: UsageDay[];
  let calls: Call[];
  let campaigns: Campaign[];
  let appointments: Appointment[];
  let integrations: Integration[];

  if (!isSupabaseConfigured()) {
    usage = DEMO_USAGE;
    calls = DEMO_CALLS;
    campaigns = DEMO_CAMPAIGNS;
    appointments = DEMO_APPOINTMENTS;
    integrations = DEMO_INTEGRATIONS;
  } else {
    const { createSupabaseServerClient } = await import("@/lib/supabase/server");
    const sb = await createSupabaseServerClient();
    const from = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
    const prevFrom = new Date(Date.now() - days * 2 * 86_400_000).toISOString().slice(0, 10);

    const [usageRes, callsRes, campaignsRes, apptRes, integrationsRes] = await Promise.all([
      sb.from("usage_daily").select("*").eq("org_id", org.id).gte("date", prevFrom),
      sb.from("calls").select("*").eq("org_id", org.id).eq("is_test", false).gte("created_at", new Date(Date.now() - 31 * 86_400_000).toISOString()).order("created_at", { ascending: false }).limit(500),
      sb.from("campaigns").select("*, agent:agents(id,name,language), phone_number:phone_numbers(id,e164,label)").eq("org_id", org.id).is("deleted_at", null).order("created_at", { ascending: false }),
      sb.from("appointments").select("*, lead:leads(id,name,phone), location:locations(id,name)").eq("org_id", org.id).gte("starts_at", new Date().toISOString().slice(0, 10)).order("starts_at"),
      sb.from("integrations").select("*").eq("org_id", org.id),
    ]);

    usage = (usageRes.data ?? []) as UsageDay[];
    calls = (callsRes.data ?? []) as unknown as Call[];
    campaigns = (campaignsRes.data ?? []) as unknown as Campaign[];
    appointments = (apptRes.data ?? []) as unknown as Appointment[];
    integrations = (integrationsRes.data ?? []) as Integration[];
  }

  const recentDates = new Set(
    Array.from({ length: days }).map((_, index) =>
      new Date(Date.now() - index * 86_400_000).toISOString().slice(0, 10),
    ),
  );
  const previousDates = new Set(
    Array.from({ length: days }).map((_, index) =>
      new Date(Date.now() - (index + days) * 86_400_000).toISOString().slice(0, 10),
    ),
  );

  const currentUsage = usage.filter((row) => recentDates.has(row.date));
  const previousUsage = usage.filter((row) => previousDates.has(row.date));

  const callsCount = sum(currentUsage, (row) => row.calls);
  const answeredCount = sum(currentUsage, (row) => row.answered);
  const qualifiedCount = sum(currentUsage, (row) => row.qualified);
  const bookedCount = sum(currentUsage, (row) => row.appointments_booked);
  const minutes = sum(currentUsage, (row) => row.minutes);
  const cost = sum(currentUsage, (row) => row.cost_total);

  const prevCalls = sum(previousUsage, (row) => row.calls);
  const prevAnswered = sum(previousUsage, (row) => row.answered);
  const prevQualified = sum(previousUsage, (row) => row.qualified);
  const prevBooked = sum(previousUsage, (row) => row.appointments_booked);
  const prevMinutes = sum(previousUsage, (row) => row.minutes);
  const prevCost = sum(previousUsage, (row) => row.cost_total);

  const seriesMap = new Map<string, { date: string; answered: number; no_answer: number; failed: number }>();
  for (const row of [...currentUsage].sort((a, b) => a.date.localeCompare(b.date))) {
    const failed = Math.round((row.calls - row.answered) * 0.25);
    seriesMap.set(row.date, {
      date: row.date,
      answered: row.answered,
      no_answer: Math.max(0, row.calls - row.answered - failed),
      failed,
    });
  }

  const today = new Date().toISOString().slice(0, 10);
  const todayAppointments = appointments.filter((appointment) => appointment.starts_at.slice(0, 10) === today);

  const alerts: DashboardSummary["alerts"] = [];
  const brokenIntegrations = integrations.filter((item) => item.status === "error");
  if (brokenIntegrations.length) {
    alerts.push({
      id: "integration-error",
      tone: "danger",
      title: `${brokenIntegrations[0].name} needs attention`,
      description: brokenIntegrations[0].last_error ?? "The integration reported an error on its last health check.",
    });
  }
  const disconnected = integrations.filter((item) => item.status === "disconnected");
  if (disconnected.length) {
    alerts.push({
      id: "integration-disconnected",
      tone: "info",
      title: `${disconnected.length} integration${disconnected.length > 1 ? "s" : ""} not connected`,
      description: "Connect them to unlock booking, messaging and CRM sync.",
    });
  }
  const syncErrors = campaigns.filter((campaign) => campaign.dograh_sync_status === "error");
  if (syncErrors.length) {
    alerts.push({
      id: "campaign-sync",
      tone: "warning",
      title: `Campaign sync failed: ${syncErrors[0].name}`,
      description: syncErrors[0].dograh_sync_error ?? "The campaign engine rejected the last update.",
    });
  }

  return {
    calls: callsCount,
    answer_rate: callsCount ? (answeredCount / callsCount) * 100 : 0,
    qualified: qualifiedCount,
    booked: bookedCount,
    avg_duration_seconds: answeredCount ? (minutes * 60) / answeredCount : 0,
    cost,
    deltas: {
      calls: delta(callsCount, prevCalls),
      answer_rate: delta(callsCount ? answeredCount / callsCount : 0, prevCalls ? prevAnswered / prevCalls : 0),
      qualified: delta(qualifiedCount, prevQualified),
      booked: delta(bookedCount, prevBooked),
      avg_duration_seconds: delta(answeredCount ? (minutes * 60) / answeredCount : 0, prevAnswered ? (prevMinutes * 60) / prevAnswered : 0),
      cost: delta(cost, prevCost),
    },
    series: Array.from(seriesMap.values()),
    live_calls: calls.filter((call) => call.status === "in_progress"),
    running_campaigns: campaigns.filter((campaign) => ["running", "starting", "paused"].includes(campaign.status)),
    recent_calls: calls.filter((call) => call.status === "completed").slice(0, 5),
    appointments_today: todayAppointments,
    alerts,
  };
}

/* ------------------------------------------------------------------ */
/*  Campaigns                                                          */
/* ------------------------------------------------------------------ */

export async function listCampaigns(filters: {
  q?: string;
  status?: string;
  direction?: string;
  agent?: string;
} = {}) {
  const { org } = await getSessionContext();

  let campaigns: Campaign[];
  if (!isSupabaseConfigured()) {
    campaigns = DEMO_CAMPAIGNS;
  } else {
    const { createSupabaseServerClient } = await import("@/lib/supabase/server");
    const sb = await createSupabaseServerClient();
    const { data } = await sb
      .from("campaigns")
      .select("*, agent:agents(id,name,language), phone_number:phone_numbers(id,e164,label)")
      .eq("org_id", org.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });
    campaigns = (data ?? []) as unknown as Campaign[];
  }

  return campaigns.filter((campaign) => {
    if (filters.q && !campaign.name.toLowerCase().includes(filters.q.toLowerCase())) return false;
    if (filters.status && filters.status !== "all" && campaign.status !== filters.status) return false;
    if (filters.direction && filters.direction !== "all" && campaign.direction !== filters.direction) return false;
    if (filters.agent && filters.agent !== "all" && campaign.agent_id !== filters.agent) return false;
    return true;
  });
}

export async function getCampaign(id: string) {
  const { org } = await getSessionContext();

  if (!isSupabaseConfigured()) {
    const campaign = DEMO_CAMPAIGNS.find((item) => item.id === id) ?? null;
    if (!campaign) return null;
    return {
      campaign,
      leads: DEMO_CAMPAIGN_LEADS.filter((row) => row.campaign_id === id),
      events: DEMO_CAMPAIGN_EVENTS.filter((row) => row.campaign_id === id),
      calls: DEMO_CALLS.filter((row) => row.campaign_id === id),
      agent: DEMO_AGENTS.find((item) => item.id === campaign.agent_id) ?? null,
    };
  }

  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  const sb = await createSupabaseServerClient();
  const { data: campaignRow } = await sb
    .from("campaigns")
    .select("*, agent:agents(id,name,language), phone_number:phone_numbers(id,e164,label)")
    .eq("org_id", org.id)
    .eq("id", id)
    .maybeSingle();
  if (!campaignRow) return null;

  const campaign = campaignRow as unknown as Campaign;

  const [{ data: leads }, { data: events }, { data: calls }, { data: agent }] =
    await Promise.all([
      sb.from("campaign_leads").select("*, lead:leads(*)").eq("campaign_id", id).order("priority", { ascending: false }).limit(500),
      sb.from("campaign_events").select("*").eq("campaign_id", id).order("created_at", { ascending: false }).limit(50),
      sb.from("calls").select("*, lead:leads(id,name,phone,status,intent_score), agent:agents(id,name)").eq("campaign_id", id).order("created_at", { ascending: false }).limit(100),
      sb.from("agents").select("*").eq("org_id", org.id).eq("id", campaign.agent_id).maybeSingle(),
    ]);

  return {
    campaign,
    leads: (leads ?? []) as unknown as CampaignLead[],
    events: (events ?? []) as unknown as CampaignEvent[],
    calls: (calls ?? []) as unknown as Call[],
    agent: (agent ?? null) as unknown as Agent | null,
  };
}

/* ------------------------------------------------------------------ */
/*  Leads                                                              */
/* ------------------------------------------------------------------ */

export interface LeadFilters {
  q?: string;
  status?: string;
  source?: string;
  tag?: string;
  city?: string;
  owner?: string;
  dnc?: string;
}

export async function listLeads(filters: LeadFilters = {}) {
  const { org } = await getSessionContext();

  let leads: Lead[];
  if (!isSupabaseConfigured()) {
    leads = DEMO_LEADS;
  } else {
    const { createSupabaseServerClient } = await import("@/lib/supabase/server");
    const sb = await createSupabaseServerClient();
    let query = sb.from("leads").select("*").eq("org_id", org.id).is("deleted_at", null).order("created_at", { ascending: false }).limit(500);
    if (filters.status && filters.status !== "all") query = query.eq("status", filters.status);
    if (filters.source && filters.source !== "all") query = query.eq("source", filters.source);
    const { data } = await query;
    leads = (data ?? []) as Lead[];
  }

  const q = filters.q?.trim().toLowerCase();
  return leads.filter((lead) => {
    if (q && !(lead.name ?? "").toLowerCase().includes(q) && !lead.phone.includes(q)) return false;
    if (filters.status && filters.status !== "all" && lead.status !== filters.status) return false;
    if (filters.source && filters.source !== "all" && lead.source !== filters.source) return false;
    if (filters.tag && filters.tag !== "all" && !lead.tags.includes(filters.tag)) return false;
    if (filters.city && filters.city !== "all" && lead.city !== filters.city) return false;
    if (filters.owner && filters.owner !== "all" && lead.owner_id !== filters.owner) return false;
    if (filters.dnc === "yes" && !lead.do_not_call) return false;
    if (filters.dnc === "no" && lead.do_not_call) return false;
    return true;
  });
}

export async function getLead(id: string) {
  const { org } = await getSessionContext();

  if (!isSupabaseConfigured()) {
    const lead = DEMO_LEADS.find((item) => item.id === id) ?? null;
    if (!lead) return null;
    const calls = DEMO_CALLS.filter((call) => call.lead_id === id);
    const appointments = DEMO_APPOINTMENTS.filter((appointment) => appointment.lead_id === id);
    const campaigns = DEMO_CAMPAIGN_LEADS.filter((row) => row.lead_id === id).map((row) => ({
      ...row,
      campaign: DEMO_CAMPAIGNS.find((campaign) => campaign.id === row.campaign_id),
    }));
    return { lead, calls, appointments, campaigns, notes: [] };
  }

  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  const sb = await createSupabaseServerClient();
  const [{ data: lead }, { data: calls }, { data: appointments }, { data: campaigns }] = await Promise.all([
    sb.from("leads").select("*").eq("org_id", org.id).eq("id", id).maybeSingle(),
    sb.from("calls").select("*, campaign:campaigns(id,name), agent:agents(id,name)").eq("lead_id", id).order("created_at", { ascending: false }).limit(50),
    sb.from("appointments").select("*, location:locations(id,name)").eq("lead_id", id).order("starts_at", { ascending: false }),
    sb.from("campaign_leads").select("*, campaign:campaigns(id,name,status)").eq("lead_id", id),
  ]);

  if (!lead) return null;
  return {
    lead: lead as Lead,
    calls: (calls ?? []) as unknown as Call[],
    appointments: (appointments ?? []) as unknown as Appointment[],
    campaigns: (campaigns ?? []) as unknown as Array<CampaignLead & { campaign?: Campaign }>,
    notes: [],
  };
}

export async function listImports() {
  if (!isSupabaseConfigured()) return DEMO_IMPORTS;
  const { org } = await getSessionContext();
  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  const sb = await createSupabaseServerClient();
  const { data } = await sb.from("lead_imports").select("*").eq("org_id", org.id).order("created_at", { ascending: false }).limit(30);
  return (data ?? []) as LeadImport[];
}

export async function listSegments() {
  if (!isSupabaseConfigured()) return DEMO_SEGMENTS;
  const { org } = await getSessionContext();
  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  const sb = await createSupabaseServerClient();
  const { data } = await sb.from("segments").select("*").eq("org_id", org.id).order("name");
  return (data ?? []) as Segment[];
}

/* ------------------------------------------------------------------ */
/*  Calls                                                              */
/* ------------------------------------------------------------------ */

export interface CallFilters {
  q?: string;
  status?: string;
  outcome?: string;
  campaign?: string;
  agent?: string;
  direction?: string;
  flagged?: string;
  hasRecording?: string;
  from?: string;
  to?: string;
}

export async function listCalls(filters: CallFilters = {}) {
  const { org } = await getSessionContext();

  let calls: Call[];
  if (!isSupabaseConfigured()) {
    calls = DEMO_CALLS;
  } else {
    const { createSupabaseServerClient } = await import("@/lib/supabase/server");
    const sb = await createSupabaseServerClient();
    let query = sb
      .from("calls")
      .select("*, lead:leads(id,name,phone,status,intent_score), campaign:campaigns(id,name), agent:agents(id,name)")
      .eq("org_id", org.id)
      .order("created_at", { ascending: false })
      .limit(300);
    if (filters.status && filters.status !== "all") query = query.eq("status", filters.status);
    if (filters.outcome && filters.outcome !== "all") query = query.eq("outcome", filters.outcome);
    if (filters.campaign && filters.campaign !== "all") query = query.eq("campaign_id", filters.campaign);
    if (filters.agent && filters.agent !== "all") query = query.eq("agent_id", filters.agent);
    if (filters.direction && filters.direction !== "all") query = query.eq("direction", filters.direction);
    if (filters.flagged === "yes") query = query.eq("flagged", true);
    if (filters.hasRecording === "yes") query = query.not("recording_path", "is", null);
    const { data } = await query;
    calls = (data ?? []) as unknown as Call[];
  }

  const q = filters.q?.trim().toLowerCase();
  return calls.filter((call) => {
    if (q) {
      const haystack = [call.lead?.name, call.lead?.phone, call.campaign?.name, call.summary]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    if (filters.status && filters.status !== "all" && call.status !== filters.status) return false;
    if (filters.outcome && filters.outcome !== "all" && call.outcome !== filters.outcome) return false;
    if (filters.campaign && filters.campaign !== "all" && call.campaign_id !== filters.campaign) return false;
    if (filters.agent && filters.agent !== "all" && call.agent_id !== filters.agent) return false;
    if (filters.direction && filters.direction !== "all" && call.direction !== filters.direction) return false;
    if (filters.flagged === "yes" && !call.flagged) return false;
    if (filters.hasRecording === "yes" && !call.recording_path) return false;
    return true;
  });
}

export async function getCall(id: string) {
  const { org } = await getSessionContext();

  if (!isSupabaseConfigured()) {
    const call = DEMO_CALLS.find((item) => item.id === id) ?? null;
    if (!call) return null;
    return {
      call,
      turns: call.turns ?? [],
      notes: call.notes ?? [],
      appointment: DEMO_APPOINTMENTS.find((appointment) => appointment.call_id === id) ?? null,
    };
  }

  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  const sb = await createSupabaseServerClient();
  const [{ data: call }, { data: turns }, { data: notes }, { data: appointment }] = await Promise.all([
    sb.from("calls").select("*, lead:leads(id,name,phone,status,intent_score), campaign:campaigns(id,name), agent:agents(id,name)").eq("org_id", org.id).eq("id", id).maybeSingle(),
    sb.from("call_turns").select("*").eq("call_id", id).order("seq"),
    sb.from("call_notes").select("*").eq("call_id", id).order("created_at", { ascending: false }),
    sb.from("appointments").select("*").eq("call_id", id).maybeSingle(),
  ]);

  if (!call) return null;
  return {
    call: call as unknown as Call,
    turns: (turns ?? []) as unknown as Call["turns"],
    notes: (notes ?? []) as unknown as Call["notes"],
    appointment: (appointment ?? null) as unknown as Appointment | null,
  };
}

/* ------------------------------------------------------------------ */
/*  Appointments                                                       */
/* ------------------------------------------------------------------ */

export async function listAppointments(filters: { status?: string; location?: string; from?: string; to?: string } = {}) {
  const { org } = await getSessionContext();

  let appointments: Appointment[];
  let locations: Location[];
  let calendar: CalendarConnection | null;
  let rules: AvailabilityRule[];

  if (!isSupabaseConfigured()) {
    appointments = DEMO_APPOINTMENTS;
    locations = DEMO_LOCATIONS;
    calendar = DEMO_CALENDAR;
    rules = DEMO_AVAILABILITY;
  } else {
    const { createSupabaseServerClient } = await import("@/lib/supabase/server");
    const sb = await createSupabaseServerClient();
    const [apptRes, locRes, calRes, ruleRes] = await Promise.all([
      sb.from("appointments").select("*, lead:leads(id,name,phone), location:locations(id,name)").eq("org_id", org.id).order("starts_at"),
      sb.from("locations").select("*").eq("org_id", org.id).eq("active", true),
      sb.from("calendar_connections").select("*").eq("org_id", org.id).maybeSingle(),
      sb.from("availability_rules").select("*").eq("org_id", org.id),
    ]);
    appointments = (apptRes.data ?? []) as unknown as Appointment[];
    locations = (locRes.data ?? []) as Location[];
    calendar = (calRes.data ?? null) as unknown as CalendarConnection | null;
    rules = (ruleRes.data ?? []) as AvailabilityRule[];
  }

  const filtered = appointments.filter((appointment) => {
    if (filters.status && filters.status !== "all" && appointment.status !== filters.status) return false;
    if (filters.location && filters.location !== "all" && appointment.location_id !== filters.location) return false;
    return true;
  });

  return { appointments: filtered, locations, calendar, rules };
}

/* ------------------------------------------------------------------ */
/*  Knowledge base                                                     */
/* ------------------------------------------------------------------ */

export async function listDocuments() {
  const { org } = await getSessionContext();

  if (!isSupabaseConfigured()) return DEMO_KB_DOCUMENTS;

  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  const sb = await createSupabaseServerClient();
  const { data } = await sb.from("kb_documents").select("*").eq("org_id", org.id).is("deleted_at", null).order("created_at", { ascending: false });
  return (data ?? []) as KbDocument[];
}

export async function listChunks(limit = 40): Promise<KbChunk[]> {
  if (!isSupabaseConfigured()) return DEMO_KB_CHUNKS.slice(0, limit);
  const { org } = await getSessionContext();
  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  const sb = await createSupabaseServerClient();
  const { data } = await sb
    .from("kb_chunks")
    .select("id,org_id,document_id,position,content,token_count,enabled,meta")
    .eq("org_id", org.id)
    .eq("enabled", true)
    .order("position")
    .limit(limit);
  return (data ?? []) as KbChunk[];
}

export async function listKbQueries(limit = 12): Promise<KbQuery[]> {
  if (!isSupabaseConfigured()) return DEMO_KB_QUERIES.slice(0, limit);
  const { org } = await getSessionContext();
  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  const sb = await createSupabaseServerClient();
  const { data } = await sb
    .from("kb_queries")
    .select("*")
    .eq("org_id", org.id)
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as KbQuery[];
}

export async function listKbGaps() {
  if (!isSupabaseConfigured()) return DEMO_KB_GAPS;
  const { org } = await getSessionContext();
  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  const sb = await createSupabaseServerClient();
  const { data } = await sb
    .from("kb_gaps")
    .select("*")
    .eq("org_id", org.id)
    .order("created_at", { ascending: false })
    .limit(20);
  return data ?? [];
}

export async function getDocument(id: string) {  const { org } = await getSessionContext();

  if (!isSupabaseConfigured()) {
    const document = DEMO_KB_DOCUMENTS.find((item) => item.id === id) ?? null;
    if (!document) return null;
    return {
      document,
      chunks: DEMO_KB_CHUNKS.filter((chunk) => chunk.document_id === id),
      gaps: DEMO_KB_GAPS,
      queries: DEMO_KB_QUERIES,
    };
  }

  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  const sb = await createSupabaseServerClient();
  const [{ data: document }, { data: chunks }, { data: gaps }, { data: queries }] = await Promise.all([
    sb.from("kb_documents").select("*").eq("org_id", org.id).eq("id", id).maybeSingle(),
    sb.from("kb_chunks").select("id,org_id,document_id,position,content,token_count,enabled,meta").eq("document_id", id).order("position"),
    sb.from("kb_gaps").select("*").eq("org_id", org.id).order("created_at", { ascending: false }).limit(20),
    sb.from("kb_queries").select("*").eq("org_id", org.id).order("created_at", { ascending: false }).limit(12),
  ]);

  if (!document) return null;
  return {
    document: document as KbDocument,
    chunks: (chunks ?? []) as KbChunk[],
    gaps: gaps ?? [],
    queries: (queries ?? []) as KbQuery[],
  };
}

/* ------------------------------------------------------------------ */
/*  Agents                                                             */
/* ------------------------------------------------------------------ */

export async function listAgents(): Promise<Agent[]> {
  const { org } = await getSessionContext();

  if (!isSupabaseConfigured()) return DEMO_AGENTS;

  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  const sb = await createSupabaseServerClient();
  const [{ data }, { data: versionRows }] = await Promise.all([
    sb.from("agents").select("*").eq("org_id", org.id).is("deleted_at", null).order("created_at"),
    sb
      .from("agent_versions")
      .select("id, agent_id, version")
      .eq("org_id", org.id)
      .order("version", { ascending: false }),
  ]);
  const versionNumberById = new Map<string, number>();
  const latestByAgent = new Map<string, number>();
  for (const row of (versionRows ?? []) as Array<{ id: string; agent_id: string; version: number }>) {
    versionNumberById.set(row.id, row.version);
    if (!latestByAgent.has(row.agent_id)) latestByAgent.set(row.agent_id, row.version);
  }

  return ((data ?? []) as Agent[]).map((agent) => ({
    ...agent,
    published_version:
      (agent.active_version_id ? versionNumberById.get(agent.active_version_id) : undefined) ??
      latestByAgent.get(agent.id) ??
      null,
  }));
}

export async function getAgent(id: string) {
  const { org } = await getSessionContext();

  if (!isSupabaseConfigured()) {
    const agent = DEMO_AGENTS.find((item) => item.id === id) ?? null;
    if (!agent) return null;
    const readyDocuments = DEMO_KB_DOCUMENTS.filter((doc) => doc.status === "ready");
    return {
      agent,
      versions: DEMO_AGENT_VERSIONS.filter((version) => version.agent_id === id),
      tools: DEMO_AGENT_TOOLS.filter((tool) => tool.agent_id === id),
      documents: readyDocuments.map((document, index) => ({
        ...document,
        linked: index < (agent.knowledge_count ?? 0),
      })),
    };
  }

  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  const sb = await createSupabaseServerClient();
  const [{ data: agent }, { data: versions }, { data: tools }, { data: links }, { data: documents }] =
    await Promise.all([
      sb.from("agents").select("*").eq("org_id", org.id).eq("id", id).maybeSingle(),
      sb.from("agent_versions").select("*").eq("agent_id", id).order("version", { ascending: false }),
      sb.from("agent_tools").select("*").eq("agent_id", id).order("tool_key"),
      sb.from("agent_knowledge").select("document_id").eq("agent_id", id),
      sb.from("kb_documents").select("*").eq("org_id", org.id).is("deleted_at", null),
    ]);

  if (!agent) return null;
  const linkedIds = new Set(((links ?? []) as Array<{ document_id: string }>).map((row) => row.document_id));
  const versionRows = (versions ?? []) as AgentVersion[];
  const activeVersion = agent.active_version_id
    ? versionRows.find((version) => version.id === agent.active_version_id)
    : undefined;
  return {
    agent: {
      ...(agent as Agent),
      published_version: activeVersion?.version ?? versionRows[0]?.version ?? null,
    },
    versions: versionRows,
    tools: (tools ?? []) as AgentTool[],
    documents: ((documents ?? []) as KbDocument[]).map((doc) => ({ ...doc, linked: linkedIds.has(doc.id) })),
  };
}

/* ------------------------------------------------------------------ */
/*  Settings + platform                                                */
/* ------------------------------------------------------------------ */

export async function listPhoneNumbers() {
  if (!isSupabaseConfigured()) return DEMO_PHONE_NUMBERS;
  const { org } = await getSessionContext();
  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  const sb = await createSupabaseServerClient();
  const { data } = await sb.from("phone_numbers").select("*").eq("org_id", org.id);
  return (data ?? []) as PhoneNumber[];
}

export async function listIntegrations() {
  if (!isSupabaseConfigured()) return DEMO_INTEGRATIONS;
  const { org } = await getSessionContext();
  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  const sb = await createSupabaseServerClient();
  const { data } = await sb.from("integrations").select("*").eq("org_id", org.id);
  return (data ?? []) as Integration[];
}

export async function listMembers() {
  if (!isSupabaseConfigured()) return DEMO_MEMBERS;
  const { members } = await getSessionContext();
  return members;
}

export async function listApiKeys() {
  if (!isSupabaseConfigured()) return DEMO_API_KEYS;
  const { org } = await getSessionContext();
  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  const sb = await createSupabaseServerClient();
  const { data } = await sb.from("api_keys").select("*").eq("org_id", org.id).is("revoked_at", null);
  return (data ?? []) as ApiKey[];
}

export async function listAudit(limit = 50) {
  if (!isSupabaseConfigured()) return DEMO_AUDIT;
  const { org } = await getSessionContext();
  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  const sb = await createSupabaseServerClient();
  const { data } = await sb.from("audit_log").select("*").eq("org_id", org.id).order("created_at", { ascending: false }).limit(limit);
  return (data ?? []) as AuditEntry[];
}

export async function listUsage(days = 30) {
  if (!isSupabaseConfigured()) return DEMO_USAGE.slice(-days);
  const { org } = await getSessionContext();
  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  const sb = await createSupabaseServerClient();
  const { data } = await sb.from("usage_daily").select("*").eq("org_id", org.id).order("date").limit(days);
  return (data ?? []) as UsageDay[];
}

export async function listNotifications(limit = 30) {
  if (!isSupabaseConfigured()) return DEMO_NOTIFICATIONS;
  const { org } = await getSessionContext();
  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  const sb = await createSupabaseServerClient();
  const { data } = await sb.from("notifications").select("*").eq("org_id", org.id).order("scheduled_at", { ascending: false }).limit(limit);
  return (data ?? []) as Notification[];
}

export async function listNotificationTemplates() {
  if (!isSupabaseConfigured()) return DEMO_TEMPLATES;
  const { org } = await getSessionContext();
  const { createSupabaseServerClient } = await import("@/lib/supabase/server");
  const sb = await createSupabaseServerClient();
  const { data } = await sb.from("notification_templates").select("*").eq("org_id", org.id);
  return (data ?? []) as NotificationTemplate[];
}

/* ------------------------------------------------------------------ */
/*  Global search + notifications centre                               */
/* ------------------------------------------------------------------ */

export async function getSearchIndex() {
  const [campaigns, leads, calls, documents, agents] = await Promise.all([
    listCampaigns(),
    listLeads(),
    listCalls(),
    listDocuments(),
    listAgents(),
  ]);

  return [
    ...leads.slice(0, 25).map((lead) => ({
      id: lead.id,
      type: "Lead" as const,
      title: lead.name ?? lead.phone,
      subtitle: [lead.phone, lead.city].filter(Boolean).join(" · "),
      href: `/leads/${lead.id}`,
    })),
    ...campaigns.map((campaign) => ({
      id: campaign.id,
      type: "Campaign" as const,
      title: campaign.name,
      subtitle: `${campaign.total_leads.toLocaleString("en-IN")} leads · ${campaign.status}`,
      href: `/campaigns/${campaign.id}`,
    })),
    ...calls.slice(0, 20).map((call) => ({
      id: call.id,
      type: "Call" as const,
      title: call.lead?.name ?? call.to_number,
      subtitle: `${call.campaign?.name ?? "Inbound"} · ${call.outcome.replace(/_/g, " ")}`,
      href: `/calls/${call.id}`,
    })),
    ...documents.map((document) => ({
      id: document.id,
      type: "Document" as const,
      title: document.title,
      subtitle: `${document.chunk_count} chunks · ${document.status}`,
      href: `/knowledge/${document.id}`,
    })),
    ...agents.map((agent) => ({
      id: agent.id,
      type: "Agent" as const,
      title: agent.name,
      subtitle: `${agent.language} · ${agent.status}`,
      href: `/agents/${agent.id}`,
    })),
    ...["Overview", "Campaigns", "Leads", "Calls", "Appointments", "Knowledge", "Reports", "Settings"].map((page) => ({
      id: page.toLowerCase(),
      type: "Page" as const,
      title: page,
      href: `/${page.toLowerCase()}`,
    })),
  ];
}

export async function getNotificationsCentre() {
  const integrations = await listIntegrations();
  const campaigns = await listCampaigns();

  const notifications: Array<{
    id: string;
    title: string;
    description: string;
    tone: "success" | "danger" | "info";
  }> = [];

  for (const integration of integrations.filter((item) => item.status === "error")) {
    notifications.push({
      id: integration.id,
      title: `${integration.name} error`,
      description: integration.last_error ?? "Health check failed.",
      tone: "danger",
    });
  }

  const completed = campaigns.find((campaign) => campaign.status === "completed");
  if (completed) {
    notifications.push({
      id: completed.id,
      title: `Campaign completed: ${completed.name}`,
      description: `${completed.booked} appointments booked from ${completed.dialed.toLocaleString("en-IN")} dialled.`,
      tone: "success",
    });
  }

  notifications.push({
    id: "kb-4",
    title: "Document processed",
    description: "Price list — December 2026 is ready for the agent.",
    tone: "success",
  });

  return notifications;
}
