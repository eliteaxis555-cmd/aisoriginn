/* ------------------------------------------------------------------
   Domain model — mirrors the Supabase schema in supabase/migrations.
   Kept hand-written (not generated) so the demo data source and the
   Supabase data source share one contract.
   ------------------------------------------------------------------ */

export type OrgRole = "owner" | "admin" | "agent" | "viewer";
export type MemberStatus = "active" | "disabled";
export type AgentStatus = "draft" | "published" | "archived";
export type CampaignDirection = "outbound" | "inbound";
export type CampaignStatus =
  | "draft"
  | "scheduled"
  | "starting"
  | "running"
  | "paused"
  | "completed"
  | "stopped"
  | "failed";
export type CampaignLeadStatus =
  | "pending"
  | "calling"
  | "answered"
  | "no_answer"
  | "busy"
  | "failed"
  | "callback"
  | "done"
  | "skipped"
  | "do_not_call";
export type LeadStatus =
  | "new"
  | "contacted"
  | "qualified"
  | "nurturing"
  | "converted"
  | "lost"
  | "do_not_call";
export type CallDirection = "outbound" | "inbound";
export type CallStatus =
  | "queued"
  | "ringing"
  | "in_progress"
  | "completed"
  | "no_answer"
  | "busy"
  | "failed"
  | "cancelled";
export type CallOutcome =
  | "appointment_booked"
  | "interested"
  | "callback_requested"
  | "not_interested"
  | "wrong_number"
  | "voicemail"
  | "no_answer"
  | "failed"
  | "unknown";
export type TurnRole = "agent" | "user" | "tool" | "system";
export type AppointmentStatus = "booked" | "rescheduled" | "cancelled" | "completed" | "no_show";
export type DocStatus = "queued" | "processing" | "ready" | "failed";
export type NotifChannel = "whatsapp" | "sms" | "email";
export type NotifStatus = "queued" | "sent" | "delivered" | "read" | "failed";
export type IntegrationKind =
  | "livekit"
  | "dograh"
  | "calendar"
  | "crm"
  | "whatsapp"
  | "sms"
  | "email"
  | "mcp";
export type IntegrationStatus = "disconnected" | "connected" | "error";
export type SyncStatus = "pending" | "synced" | "error";
export type Sentiment = "positive" | "neutral" | "negative";

export interface Organization {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  locale: string;
  plan: string;
  status: "active" | "suspended";
  daily_cost_cap: number | null;
  retention_recordings_days: number;
  retention_transcripts_days: number;
  created_at: string;
  settings?: Record<string, unknown>;
}

export interface Profile {
  user_id: string;
  full_name: string | null;
  email: string;
  phone: string | null;
  avatar_path: string | null;
  role: OrgRole;
}

export interface Member extends Profile {
  org_id: string;
  status: MemberStatus;
  invited_by: string | null;
  created_at: string;
  last_active_at: string | null;
}

export interface PhoneNumber {
  id: string;
  org_id: string;
  e164: string;
  label: string | null;
  provider: string;
  provider_ref?: string | null;
  direction: "inbound" | "outbound" | "both";
  sip_trunk_ref?: string | null;
  caller_id_registered: boolean;
  status: string;
  inbound_agent_id: string | null;
}

export interface Agent {
  id: string;
  org_id: string;
  name: string;
  description: string | null;
  language: string;
  status: AgentStatus;
  first_message: string | null;
  disclosure_text: string;
  system_prompt: string;
  variables: AgentVariable[];
  stt: VoiceSettings["stt"];
  llm: VoiceSettings["llm"];
  tts: VoiceSettings["tts"];
  behavior: AgentBehavior;
  max_call_seconds: number;
  recording_enabled: boolean;
  livekit_agent_name: string | null;
  active_version_id: string | null;
  published_version: number | null;
  last_heartbeat_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  calls_last_7d?: number;
  tools_count?: number;
  knowledge_count?: number;
}

export interface AgentVariable {
  name: string;
  label: string;
  sample: string;
  source: string;
}

export interface VoiceSettings {
  stt: { provider: string; model: string; language: string };
  llm: { provider: string; model: string; temperature: number; max_tokens: number };
  tts: { provider: string; voice: string; speed: number; emotion?: string };
}

export interface AgentBehavior {
  turn_sensitivity: "low" | "medium" | "high";
  interruption_allowed: boolean;
  silence_timeout_seconds: number;
  silence_message: string;
  voicemail_detection: boolean;
  end_call_phrases: string[];
  transfer_enabled: boolean;
  qualification_fields?: QualificationField[];
}

export interface QualificationField {
  key: string;
  label: string;
  question: string;
  type: "text" | "number" | "boolean";
  required: boolean;
}

export interface AgentVersion {
  id: string;
  org_id: string;
  agent_id: string;
  version: number;
  note: string | null;
  published_by: string;
  published_at: string;
  snapshot?: Record<string, unknown>;
}

export interface AgentTool {
  id: string;
  org_id: string;
  agent_id: string;
  tool_key: string;
  kind: "builtin" | "custom" | "mcp";
  enabled: boolean;
  display_name: string;
  description: string | null;
  input_schema: Record<string, unknown> | null;
  endpoint_url: string | null;
  http_method: string | null;
  timeout_ms: number;
  config: Record<string, unknown>;
}

export interface Lead {
  id: string;
  org_id: string;
  name: string | null;
  phone: string;
  alt_phone: string | null;
  email: string | null;
  city: string | null;
  source: string | null;
  source_detail: string | null;
  tags: string[];
  status: LeadStatus;
  intent_score: number | null;
  qualification: Qualification;
  custom_fields: Record<string, string>;
  do_not_call: boolean;
  dnc_reason: string | null;
  consent_status: "unknown" | "granted" | "denied";
  consent_at?: string | null;
  owner_id: string | null;
  crm_id?: string | null;
  crm_synced_at?: string | null;
  last_call_at: string | null;
  call_count: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface Qualification {
  budget_min?: number | null;
  budget_max?: number | null;
  location?: string | null;
  property_type?: string | null;
  bhk?: string | null;
  timeline?: string | null;
  financing?: string | null;
  manual_edits?: string[];
}

export interface LeadImport {
  id: string;
  org_id: string;
  file_name: string;
  status: "uploaded" | "validating" | "ready" | "importing" | "done" | "failed" | "undone";
  duplicate_strategy: "skip" | "update";
  total_rows: number;
  valid_rows: number;
  duplicate_rows: number;
  invalid_rows: number;
  created_at: string;
  finished_at: string | null;
}

export interface Segment {
  id: string;
  org_id: string;
  name: string;
  filter: Record<string, unknown>;
  is_dynamic: boolean;
}

export interface Campaign {
  id: string;
  org_id: string;
  name: string;
  description: string | null;
  direction: CampaignDirection;
  status: CampaignStatus;
  agent_id: string;
  agent_version_id: string | null;
  phone_number_id: string | null;
  segment_id: string | null;
  timezone: string;
  window_start: string;
  window_end: string;
  days_of_week: number[];
  start_at: string | null;
  end_at: string | null;
  concurrency: number;
  max_attempts: number;
  retry_gap_minutes: number;
  daily_cap: number | null;
  exclude_called_within_days: number | null;
  dograh_campaign_id: string | null;
  dograh_sync_status: SyncStatus;
  dograh_sync_error: string | null;
  total_leads: number;
  dialed: number;
  answered: number;
  qualified: number;
  booked: number;
  failed: number;
  cost_total: number;
  started_at: string | null;
  paused_at: string | null;
  ended_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  agent?: Pick<Agent, "id" | "name" | "language">;
  phone_number?: Pick<PhoneNumber, "id" | "e164" | "label">;
  last_activity_at?: string | null;
}

export interface CampaignLead {
  campaign_id: string;
  lead_id: string;
  org_id: string;
  status: CampaignLeadStatus;
  attempts: number;
  priority: number;
  last_attempt_at: string | null;
  next_attempt_at: string | null;
  last_outcome: CallOutcome | null;
  dograh_run_id: string | null;
  last_call_id: string | null;
  lead?: Lead;
}

export interface CampaignEvent {
  id: string;
  org_id: string;
  campaign_id: string;
  type: string;
  actor_id: string | null;
  detail: Record<string, unknown>;
  created_at: string;
}

export interface CallTurn {
  id: number;
  org_id: string;
  call_id: string;
  seq: number;
  role: TurnRole;
  text: string | null;
  text_en: string | null;
  start_ms: number | null;
  end_ms: number | null;
  interrupted: boolean;
  tool_name: string | null;
  tool_input: Record<string, unknown> | null;
  tool_output: Record<string, unknown> | null;
  tool_latency_ms: number | null;
  tool_error: string | null;
}

export interface Call {
  id: string;
  org_id: string;
  campaign_id: string | null;
  campaign_lead_id: string | null;
  lead_id: string | null;
  agent_id: string;
  agent_version_id: string | null;
  phone_number_id: string | null;
  direction: CallDirection;
  from_number: string;
  to_number: string;
  is_test: boolean;
  status: CallStatus;
  outcome: CallOutcome;
  end_reason: string | null;
  livekit_room: string | null;
  dograh_run_id: string | null;
  provider_call_id: string | null;
  attempt_number: number | null;
  queued_at: string | null;
  ringing_at: string | null;
  answered_at: string | null;
  ended_at: string | null;
  duration_seconds: number | null;
  recording_path: string | null;
  recording_status: "none" | "processing" | "ready" | "failed";
  transcript_status: "none" | "processing" | "ready" | "failed";
  summary: string | null;
  summary_en: string | null;
  sentiment: Sentiment | null;
  extracted: Record<string, unknown>;
  tool_error_count: number;
  interruption_count: number | null;
  avg_response_ms: number | null;
  review_score: number | null;
  review_tags: string[];
  flagged: boolean;
  cost_total: number;
  cost_breakdown: { telephony?: number; stt?: number; llm?: number; tts?: number };
  usage: {
    seconds?: number;
    tokens?: number;
    prompt_tokens?: number;
    completion_tokens?: number;
    cached_tokens?: number;
    reasoning_tokens?: number;
    characters?: number;
    turns?: number;
    latency?: {
      avg_ms?: number;
      p50_ms?: number;
      p95_ms?: number;
      min_ms?: number;
      max_ms?: number;
      avg_llm_ttft_ms?: number;
      avg_tts_ttfb_ms?: number;
      avg_eou_ms?: number;
    };
    issues?: string[];
  };
  disclosure_played: boolean | null;
  created_at: string;
  lead?: Pick<Lead, "id" | "name" | "phone" | "status" | "intent_score">;
  campaign?: Pick<Campaign, "id" | "name">;
  agent?: Pick<Agent, "id" | "name">;
  has_appointment?: boolean;
  turns?: CallTurn[];
  notes?: CallNote[];
}

export interface CallNote {
  id: string;
  org_id: string;
  call_id: string;
  author_id: string | null;
  author_name?: string;
  body: string;
  created_at: string;
}

export interface Location {
  id: string;
  org_id: string;
  name: string;
  address: string | null;
  map_url: string | null;
  calendar_connection_id: string | null;
  active: boolean;
}

export interface CalendarConnection {
  id: string;
  org_id: string;
  provider: string;
  account_email: string | null;
  calendar_id: string;
  timezone: string;
  status: IntegrationStatus;
  last_synced_at: string | null;
  last_error: string | null;
}

export interface AvailabilityRule {
  id: string;
  org_id: string;
  location_id: string | null;
  weekday: number;
  start_time: string;
  end_time: string;
  slot_minutes: number;
  buffer_minutes: number;
  min_notice_minutes: number;
  max_per_day: number | null;
  capacity_per_slot: number;
}

export interface Appointment {
  id: string;
  org_id: string;
  lead_id: string;
  call_id: string | null;
  location_id: string | null;
  calendar_connection_id: string | null;
  title: string;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  booked_by: string;
  assigned_to: string | null;
  external_event_id: string | null;
  external_sync_status: SyncStatus | null;
  cancel_reason: string | null;
  notes: string | null;
  reminder_state: Record<string, string>;
  lead?: Pick<Lead, "id" | "name" | "phone">;
  location?: Pick<Location, "id" | "name">;
  call?: Pick<Call, "id" | "outcome">;
}

export interface KbDocument {
  id: string;
  org_id: string;
  title: string;
  source_type: "file" | "text" | "faq" | "url";
  source_url: string | null;
  storage_path: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  language: "te" | "en" | "mixed" | null;
  status: DocStatus;
  status_detail: string | null;
  enabled: boolean;
  quality: "normal" | "low" | null;
  chunk_count: number;
  version: number;
  created_at: string;
  updated_at: string;
  used_by_agents?: number;
  created_by_name?: string | null;
}

export interface KbChunk {
  id: string;
  org_id: string;
  document_id: string;
  position: number;
  content: string;
  token_count: number | null;
  enabled: boolean;
  meta: { page?: number; heading?: string };
}

export interface KbQuery {
  id: number;
  org_id: string;
  agent_id: string;
  call_id: string | null;
  query_text: string;
  chunk_ids: string[];
  top_score: number | null;
  latency_ms: number | null;
  created_at: string;
}

export interface Integration {
  id: string;
  org_id: string;
  kind: IntegrationKind;
  name: string;
  config: Record<string, unknown>;
  status: IntegrationStatus;
  last_checked_at: string | null;
  last_error: string | null;
}

export interface AuditEntry {
  id: number;
  org_id: string;
  actor_id: string | null;
  actor_name?: string;
  actor_type: "user" | "api_key" | "system";
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  summary: Record<string, unknown>;
  ip: string | null;
  created_at: string;
}

export interface UsageDay {
  org_id: string;
  date: string;
  calls: number;
  answered: number;
  minutes: number;
  cost_telephony: number;
  cost_stt: number;
  cost_llm: number;
  cost_tts: number;
  cost_total: number;
  appointments_booked: number;
  qualified: number;
}

export interface ApiKey {
  id: string;
  org_id: string;
  name: string;
  prefix: string;
  scopes: string[];
  last_used_at: string | null;
  created_at: string;
  revoked_at: string | null;
}

export interface NotificationTemplate {
  id: string;
  org_id: string;
  key: string;
  channel: NotifChannel;
  language: string;
  body: string;
  active: boolean;
}

export interface Notification {
  id: string;
  org_id: string;
  lead_id: string | null;
  appointment_id: string | null;
  channel: NotifChannel;
  to_address: string;
  status: NotifStatus;
  scheduled_at: string | null;
  sent_at: string | null;
  error: string | null;
}

export interface DashboardSummary {
  calls: number;
  answer_rate: number;
  qualified: number;
  booked: number;
  avg_duration_seconds: number;
  cost: number;
  deltas: {
    calls: number;
    answer_rate: number;
    qualified: number;
    booked: number;
    avg_duration_seconds: number;
    cost: number;
  };
  series: Array<{ date: string; answered: number; no_answer: number; failed: number }>;
  live_calls: Call[];
  running_campaigns: Campaign[];
  recent_calls: Call[];
  appointments_today: Appointment[];
  alerts: Array<{ id: string; tone: "danger" | "warning" | "info"; title: string; description: string }>;
}
