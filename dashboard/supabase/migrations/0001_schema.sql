-- =====================================================================
-- Vaani — Voice agent console
-- Supabase / Postgres schema, part 1 of 2
--
-- HOW TO APPLY
--   1. Supabase dashboard → SQL Editor → New query
--   2. Paste this whole file, run it once.
--   3. Then run 0002_rls_and_functions.sql.
--
-- Naming: snake_case, tables plural, UUID primary keys.
-- Tenancy: every business table carries org_id and is protected by RLS.
-- =====================================================================

create extension if not exists pgcrypto;
create extension if not exists citext;
create extension if not exists pg_trgm;
create extension if not exists btree_gist;
create extension if not exists vector;

-- pg_cron is optional (retention + nightly aggregation).
do $$
begin
  create extension if not exists pg_cron;
exception when others then
  raise notice 'pg_cron not available on this plan; schedule jobs externally.';
end $$;

-- =====================================================================
-- 1. Enumerated types
-- =====================================================================

do $$ begin
  create type org_role as enum ('owner', 'admin', 'agent', 'viewer');
exception when duplicate_object then null; end $$;

do $$ begin
  create type member_status as enum ('active', 'disabled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type agent_status as enum ('draft', 'published', 'archived');
exception when duplicate_object then null; end $$;

do $$ begin
  create type campaign_direction as enum ('outbound', 'inbound');
exception when duplicate_object then null; end $$;

do $$ begin
  create type campaign_status as enum (
    'draft', 'scheduled', 'starting', 'running', 'paused',
    'completed', 'stopped', 'failed'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type campaign_lead_status as enum (
    'pending', 'calling', 'answered', 'no_answer', 'busy',
    'failed', 'callback', 'done', 'skipped', 'do_not_call'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type lead_status as enum (
    'new', 'contacted', 'qualified', 'nurturing', 'converted', 'lost', 'do_not_call'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type call_direction as enum ('outbound', 'inbound');
exception when duplicate_object then null; end $$;

do $$ begin
  create type call_status as enum (
    'queued', 'ringing', 'in_progress', 'completed',
    'no_answer', 'busy', 'failed', 'cancelled'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type call_outcome as enum (
    'appointment_booked', 'interested', 'callback_requested', 'not_interested',
    'wrong_number', 'voicemail', 'no_answer', 'failed', 'unknown'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type turn_role as enum ('agent', 'user', 'tool', 'system');
exception when duplicate_object then null; end $$;

do $$ begin
  create type appointment_status as enum ('booked', 'rescheduled', 'cancelled', 'completed', 'no_show');
exception when duplicate_object then null; end $$;

do $$ begin
  create type doc_status as enum ('queued', 'processing', 'ready', 'failed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type notif_channel as enum ('whatsapp', 'sms', 'email');
exception when duplicate_object then null; end $$;

do $$ begin
  create type notif_status as enum ('queued', 'sent', 'delivered', 'read', 'failed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type integration_kind as enum ('livekit', 'dograh', 'calendar', 'crm', 'whatsapp', 'sms', 'email', 'mcp');
exception when duplicate_object then null; end $$;

do $$ begin
  create type integration_status as enum ('disconnected', 'connected', 'error');
exception when duplicate_object then null; end $$;

do $$ begin
  create type sync_status as enum ('pending', 'synced', 'error');
exception when duplicate_object then null; end $$;

-- =====================================================================
-- 2. Tenancy, identity and access
-- =====================================================================

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug citext not null unique,
  timezone text not null default 'Asia/Kolkata',
  locale text not null default 'en',
  plan text not null default 'trial',
  status text not null default 'active' check (status in ('active', 'suspended')),
  retention_recordings_days int not null default 90 check (retention_recordings_days between 7 and 3650),
  retention_transcripts_days int not null default 365 check (retention_transcripts_days between 7 and 3650),
  retention_webhooks_days int not null default 30 check (retention_webhooks_days between 1 and 365),
  daily_cost_cap numeric(12,2),
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email citext,
  full_name text,
  phone text check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$'),
  avatar_path text,
  locale text not null default 'en',
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.members (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role org_role not null default 'viewer',
  status member_status not null default 'active',
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index if not exists members_user_idx on public.members (user_id);

create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  email citext not null,
  role org_role not null default 'agent',
  token_hash text not null unique,
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists invites_pending_idx
  on public.invites (org_id, email) where accepted_at is null;

create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default '{}',
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists api_keys_org_idx on public.api_keys (org_id);

-- =====================================================================
-- 3. Agents
-- =====================================================================

create table if not exists public.agents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  description text,
  language text not null default 'te-IN',
  status agent_status not null default 'draft',
  first_message text,
  disclosure_text text not null default '',
  system_prompt text not null default '',
  variables jsonb not null default '[]'::jsonb,
  stt jsonb not null default '{"provider":"deepgram","model":"nova-3","language":"te"}'::jsonb,
  llm jsonb not null default '{"provider":"groq","model":"llama-3.3-70b-versatile","temperature":0.4,"max_tokens":220}'::jsonb,
  tts jsonb not null default '{"provider":"elevenlabs","voice":"Telugu — Meera","speed":1.0}'::jsonb,
  behavior jsonb not null default '{}'::jsonb,
  max_call_seconds int not null default 600 check (max_call_seconds between 30 and 3600),
  recording_enabled boolean not null default true,
  livekit_agent_name text,
  active_version_id uuid,
  last_heartbeat_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index if not exists agents_org_name_idx
  on public.agents (org_id, name) where deleted_at is null;
create index if not exists agents_org_status_idx on public.agents (org_id, status);

create table if not exists public.agent_versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete cascade,
  version int not null,
  snapshot jsonb not null default '{}'::jsonb,
  note text,
  published_by uuid references auth.users(id) on delete set null,
  published_at timestamptz not null default now(),
  unique (agent_id, version)
);
create index if not exists agent_versions_agent_idx on public.agent_versions (agent_id, version desc);

do $$ begin
  alter table public.agents
    add constraint agents_active_version_fk
    foreign key (active_version_id) references public.agent_versions(id) on delete set null;
exception when duplicate_object then null; end $$;

create table if not exists public.agent_tools (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete cascade,
  tool_key text not null,
  kind text not null default 'builtin' check (kind in ('builtin', 'custom', 'mcp')),
  enabled boolean not null default true,
  display_name text,
  description text,
  input_schema jsonb,
  endpoint_url text check (endpoint_url is null or endpoint_url ~ '^https://'),
  http_method text check (http_method is null or http_method in ('GET', 'POST', 'PUT', 'PATCH', 'DELETE')),
  headers_secret_ref text,
  timeout_ms int not null default 5000 check (timeout_ms between 500 and 30000),
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (agent_id, tool_key)
);

create table if not exists public.agent_credentials (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete cascade,
  secret_hash text not null,
  created_at timestamptz not null default now(),
  rotated_at timestamptz,
  revoked_at timestamptz
);
create index if not exists agent_credentials_agent_idx on public.agent_credentials (agent_id) where revoked_at is null;

-- =====================================================================
-- 4. Phone numbers
-- =====================================================================

create table if not exists public.phone_numbers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  e164 text not null check (e164 ~ '^\+[1-9][0-9]{7,14}$'),
  label text,
  provider text not null default 'vobiz',
  provider_ref text,
  direction text not null default 'both' check (direction in ('inbound', 'outbound', 'both')),
  sip_trunk_ref text,
  inbound_agent_id uuid references public.agents(id) on delete set null,
  caller_id_registered boolean not null default false,
  status text not null default 'active' check (status in ('active', 'disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, e164)
);

-- =====================================================================
-- 5. Leads
-- =====================================================================

create table if not exists public.lead_imports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  file_name text not null,
  file_path text not null,
  mapping jsonb not null default '{}'::jsonb,
  duplicate_strategy text not null default 'skip' check (duplicate_strategy in ('skip', 'update')),
  status text not null default 'uploaded'
    check (status in ('uploaded', 'validating', 'ready', 'importing', 'done', 'failed', 'undone')),
  total_rows int not null default 0,
  valid_rows int not null default 0,
  duplicate_rows int not null default 0,
  invalid_rows int not null default 0,
  error_file_path text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists lead_imports_org_idx on public.lead_imports (org_id, created_at desc);

create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text,
  phone text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  alt_phone text check (alt_phone is null or alt_phone ~ '^\+[1-9][0-9]{7,14}$'),
  email citext,
  city text,
  source text,
  source_detail text,
  tags text[] not null default '{}',
  status lead_status not null default 'new',
  intent_score smallint check (intent_score between 0 and 100),
  qualification jsonb not null default '{}'::jsonb,
  custom_fields jsonb not null default '{}'::jsonb,
  do_not_call boolean not null default false,
  dnc_reason text,
  dnc_at timestamptz,
  consent_status text not null default 'unknown' check (consent_status in ('unknown', 'granted', 'denied')),
  consent_at timestamptz,
  owner_id uuid references auth.users(id) on delete set null,
  crm_id text,
  crm_synced_at timestamptz,
  last_call_at timestamptz,
  call_count int not null default 0,
  import_id uuid references public.lead_imports(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index if not exists leads_org_phone_idx
  on public.leads (org_id, phone) where deleted_at is null;
create index if not exists leads_org_status_idx on public.leads (org_id, status);
create index if not exists leads_org_owner_idx on public.leads (org_id, owner_id);
create index if not exists leads_org_created_idx on public.leads (org_id, created_at desc);
create index if not exists leads_tags_idx on public.leads using gin (tags);
create index if not exists leads_name_trgm_idx on public.leads using gin (name gin_trgm_ops);
create index if not exists leads_qualification_idx on public.leads using gin (qualification jsonb_path_ops);

create table if not exists public.lead_notes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  body text not null check (char_length(body) <= 4000),
  created_at timestamptz not null default now()
);
create index if not exists lead_notes_lead_idx on public.lead_notes (lead_id, created_at desc);

create table if not exists public.segments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  filter jsonb not null default '{}'::jsonb,
  is_dynamic boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, name)
);

-- =====================================================================
-- 6. Campaigns
-- =====================================================================

create table if not exists public.campaigns (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  description text,
  direction campaign_direction not null default 'outbound',
  status campaign_status not null default 'draft',
  agent_id uuid not null references public.agents(id) on delete restrict,
  agent_version_id uuid references public.agent_versions(id) on delete set null,
  phone_number_id uuid references public.phone_numbers(id) on delete set null,
  segment_id uuid references public.segments(id) on delete set null,
  timezone text not null default 'Asia/Kolkata',
  window_start time not null default '10:00',
  window_end time not null default '19:00',
  days_of_week smallint[] not null default '{1,2,3,4,5,6}',
  start_at timestamptz,
  end_at timestamptz,
  concurrency int not null default 5 check (concurrency between 1 and 100),
  max_attempts int not null default 3 check (max_attempts between 1 and 10),
  retry_gap_minutes int not null default 120 check (retry_gap_minutes between 0 and 10080),
  daily_cap int,
  exclude_called_within_days int,
  dograh_campaign_id text,
  dograh_sync_status sync_status not null default 'pending',
  dograh_sync_error text,
  dograh_synced_at timestamptz,
  total_leads int not null default 0,
  dialed int not null default 0,
  answered int not null default 0,
  qualified int not null default 0,
  booked int not null default 0,
  failed int not null default 0,
  cost_total numeric(12,4) not null default 0,
  started_at timestamptz,
  paused_at timestamptz,
  ended_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint campaigns_window_check check (window_start < window_end)
);
create unique index if not exists campaigns_org_name_idx
  on public.campaigns (org_id, name) where deleted_at is null;
create unique index if not exists campaigns_dograh_idx
  on public.campaigns (dograh_campaign_id) where dograh_campaign_id is not null;
create index if not exists campaigns_org_status_idx on public.campaigns (org_id, status);
create index if not exists campaigns_org_created_idx on public.campaigns (org_id, created_at desc);

create table if not exists public.campaign_leads (
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  status campaign_lead_status not null default 'pending',
  attempts int not null default 0,
  priority int not null default 0,
  last_attempt_at timestamptz,
  next_attempt_at timestamptz,
  last_outcome call_outcome,
  dograh_run_id text,
  variables jsonb not null default '{}'::jsonb,
  last_call_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (campaign_id, lead_id)
);
create index if not exists campaign_leads_status_idx on public.campaign_leads (campaign_id, status);
create index if not exists campaign_leads_lead_idx on public.campaign_leads (lead_id);
create index if not exists campaign_leads_queue_idx
  on public.campaign_leads (org_id, next_attempt_at)
  where status in ('pending', 'callback');
create index if not exists campaign_leads_run_idx on public.campaign_leads (dograh_run_id);

create table if not exists public.campaign_events (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  type text not null,
  actor_id uuid references auth.users(id) on delete set null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists campaign_events_campaign_idx on public.campaign_events (campaign_id, created_at desc);

-- =====================================================================
-- 7. Calls
-- =====================================================================

create table if not exists public.calls (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  campaign_id uuid references public.campaigns(id) on delete set null,
  campaign_lead_id uuid,
  lead_id uuid references public.leads(id) on delete set null,
  agent_id uuid not null references public.agents(id) on delete restrict,
  agent_version_id uuid references public.agent_versions(id) on delete set null,
  phone_number_id uuid references public.phone_numbers(id) on delete set null,
  direction call_direction not null default 'outbound',
  from_number text not null check (from_number ~ '^\+[1-9][0-9]{7,14}$'),
  to_number text not null check (to_number ~ '^\+[1-9][0-9]{7,14}$'),
  is_test boolean not null default false,
  status call_status not null default 'queued',
  outcome call_outcome not null default 'unknown',
  end_reason text,
  livekit_room text,
  dograh_run_id text,
  provider_call_id text,
  attempt_number int,
  queued_at timestamptz,
  ringing_at timestamptz,
  answered_at timestamptz,
  ended_at timestamptz,
  duration_seconds int check (duration_seconds is null or duration_seconds >= 0),
  recording_path text,
  recording_status text not null default 'none'
    check (recording_status in ('none', 'processing', 'ready', 'failed')),
  transcript_status text not null default 'none'
    check (transcript_status in ('none', 'processing', 'ready', 'failed')),
  summary text,
  summary_en text,
  sentiment text check (sentiment is null or sentiment in ('positive', 'neutral', 'negative')),
  extracted jsonb not null default '{}'::jsonb,
  tool_error_count int not null default 0,
  interruption_count int,
  avg_response_ms int,
  review_score smallint check (review_score is null or review_score between 1 and 5),
  review_tags text[] not null default '{}',
  flagged boolean not null default false,
  cost_total numeric(12,4) not null default 0,
  cost_breakdown jsonb not null default '{}'::jsonb,
  usage jsonb not null default '{}'::jsonb,
  disclosure_played boolean,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists calls_livekit_room_idx
  on public.calls (livekit_room) where livekit_room is not null;
create index if not exists calls_org_created_idx on public.calls (org_id, created_at desc);
create index if not exists calls_org_campaign_idx on public.calls (org_id, campaign_id, created_at desc);
create index if not exists calls_lead_idx on public.calls (lead_id, created_at desc);
create index if not exists calls_org_outcome_idx on public.calls (org_id, outcome);
create index if not exists calls_live_idx on public.calls (org_id) where status = 'in_progress';
create index if not exists calls_dograh_run_idx on public.calls (dograh_run_id);
create index if not exists calls_summary_fts_idx
  on public.calls using gin (to_tsvector('simple', coalesce(summary, '')));

alter table public.campaign_leads
  drop constraint if exists campaign_leads_last_call_fk;
alter table public.campaign_leads
  add constraint campaign_leads_last_call_fk
  foreign key (last_call_id) references public.calls(id) on delete set null;

create table if not exists public.call_turns (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  call_id uuid not null references public.calls(id) on delete cascade,
  seq int not null,
  role turn_role not null,
  text text,
  text_en text,
  start_ms int,
  end_ms int,
  interrupted boolean not null default false,
  tool_name text,
  tool_input jsonb,
  tool_output jsonb,
  tool_latency_ms int,
  tool_error text,
  created_at timestamptz not null default now(),
  unique (call_id, seq)
);
create index if not exists call_turns_call_idx on public.call_turns (call_id, seq);
create index if not exists call_turns_fts_idx
  on public.call_turns using gin (to_tsvector('simple', coalesce(text, '') || ' ' || coalesce(text_en, '')));
create index if not exists call_turns_text_trgm_idx on public.call_turns using gin (text gin_trgm_ops);

create table if not exists public.call_notes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  call_id uuid not null references public.calls(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  body text not null check (char_length(body) <= 4000),
  created_at timestamptz not null default now()
);
create index if not exists call_notes_call_idx on public.call_notes (call_id, created_at desc);

create table if not exists public.call_tags (
  call_id uuid not null references public.calls(id) on delete cascade,
  tag text not null,
  org_id uuid not null references public.organizations(id) on delete cascade,
  primary key (call_id, tag)
);

-- =====================================================================
-- 8. Appointments and notifications
-- =====================================================================

create table if not exists public.calendar_connections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null default 'google',
  account_email text,
  calendar_id text not null default 'primary',
  timezone text not null default 'Asia/Kolkata',
  credentials_ref text not null default '',
  status integration_status not null default 'disconnected',
  sync_token text,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists calendar_connections_org_idx on public.calendar_connections (org_id);

create table if not exists public.locations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  address text,
  map_url text,
  calendar_connection_id uuid references public.calendar_connections(id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists locations_org_idx on public.locations (org_id) where active;

create table if not exists public.availability_rules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  location_id uuid references public.locations(id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  start_time time not null,
  end_time time not null,
  slot_minutes int not null default 30 check (slot_minutes between 5 and 480),
  buffer_minutes int not null default 0 check (buffer_minutes between 0 and 240),
  min_notice_minutes int not null default 120 check (min_notice_minutes between 0 and 10080),
  max_per_day int,
  capacity_per_slot int not null default 1 check (capacity_per_slot between 1 and 50),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint availability_window_check check (start_time < end_time)
);
create index if not exists availability_rules_org_idx on public.availability_rules (org_id, weekday);

create table if not exists public.availability_exceptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  location_id uuid references public.locations(id) on delete cascade,
  date date not null,
  kind text not null default 'closed' check (kind in ('closed', 'custom_hours')),
  start_time time,
  end_time time,
  label text,
  created_at timestamptz not null default now()
);
create index if not exists availability_exceptions_org_idx on public.availability_exceptions (org_id, date);

create table if not exists public.holidays (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  date date not null,
  label text,
  created_at timestamptz not null default now(),
  unique (org_id, date)
);

create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete restrict,
  call_id uuid references public.calls(id) on delete set null,
  location_id uuid references public.locations(id) on delete set null,
  calendar_connection_id uuid references public.calendar_connections(id) on delete set null,
  title text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  time_range tstzrange generated always as (tstzrange(starts_at, ends_at, '[)')) stored,
  status appointment_status not null default 'booked',
  booked_by text not null default 'agent',
  assigned_to uuid references auth.users(id) on delete set null,
  external_event_id text,
  external_sync_status sync_status,
  cancel_reason text,
  notes text,
  idempotency_key text,
  reminder_state jsonb not null default '{}'::jsonb,
  rescheduled_from uuid references public.appointments(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint appointments_time_check check (ends_at > starts_at),
  constraint appointments_cancel_reason_check
    check (status <> 'cancelled' or (cancel_reason is not null and length(cancel_reason) > 0))
);
create index if not exists appointments_org_start_idx on public.appointments (org_id, starts_at);
create index if not exists appointments_lead_idx on public.appointments (lead_id, starts_at desc);
create unique index if not exists appointments_idempotency_idx
  on public.appointments (org_id, idempotency_key) where idempotency_key is not null;

-- Prevent double booking for the same location. Capacity > 1 is handled in
-- book_appointment() by relaxing this in a later phase; start with 1.
alter table public.appointments drop constraint if exists appointments_no_overlap;
alter table public.appointments
  add constraint appointments_no_overlap
  exclude using gist (org_id with =, location_id with =, time_range with &&)
  where (status in ('booked', 'rescheduled') and location_id is not null);

create table if not exists public.notification_templates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  key text not null,
  channel notif_channel not null default 'whatsapp',
  language text not null default 'te',
  body text not null,
  provider_template_id text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, key, channel, language)
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  appointment_id uuid references public.appointments(id) on delete set null,
  template_id uuid references public.notification_templates(id) on delete set null,
  channel notif_channel not null,
  to_address text not null,
  status notif_status not null default 'queued',
  scheduled_at timestamptz,
  sent_at timestamptz,
  delivered_at timestamptz,
  provider_message_id text,
  error text,
  attempts int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists notifications_queue_idx
  on public.notifications (status, scheduled_at) where status = 'queued';
create index if not exists notifications_org_idx on public.notifications (org_id, created_at desc);
create index if not exists notifications_provider_idx on public.notifications (provider_message_id);

-- =====================================================================
-- 9. Knowledge base
-- =====================================================================

create table if not exists public.kb_documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  title text not null,
  source_type text not null default 'file' check (source_type in ('file', 'text', 'faq', 'url')),
  source_url text,
  storage_path text,
  mime_type text,
  size_bytes bigint,
  language text check (language is null or language in ('te', 'en', 'mixed')),
  status doc_status not null default 'queued',
  status_detail text,
  enabled boolean not null default true,
  quality text check (quality is null or quality in ('normal', 'low')),
  chunk_count int not null default 0,
  content_hash text,
  embedding_model text,
  version int not null default 1,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists kb_documents_org_idx on public.kb_documents (org_id, updated_at desc);

create table if not exists public.kb_chunks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  document_id uuid not null references public.kb_documents(id) on delete cascade,
  position int not null,
  content text not null,
  token_count int,
  embedding vector(1536),
  enabled boolean not null default true,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists kb_chunks_document_idx on public.kb_chunks (org_id, document_id, position);
create index if not exists kb_chunks_embedding_idx
  on public.kb_chunks using hnsw (embedding vector_cosine_ops);
create index if not exists kb_chunks_fts_idx
  on public.kb_chunks using gin (to_tsvector('simple', content));

create table if not exists public.agent_knowledge (
  agent_id uuid not null references public.agents(id) on delete cascade,
  document_id uuid not null references public.kb_documents(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (agent_id, document_id)
);

create table if not exists public.kb_queries (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  agent_id uuid references public.agents(id) on delete set null,
  call_id uuid references public.calls(id) on delete set null,
  query_text text not null,
  chunk_ids uuid[] not null default '{}',
  top_score real,
  latency_ms int,
  created_at timestamptz not null default now()
);
create index if not exists kb_queries_org_idx on public.kb_queries (org_id, created_at desc);
create index if not exists kb_queries_gap_idx on public.kb_queries (org_id, top_score) where top_score < 0.45;

create table if not exists public.kb_test_cases (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  agent_id uuid references public.agents(id) on delete cascade,
  question text not null,
  expected_contains text[] not null default '{}',
  last_result jsonb,
  last_run_at timestamptz,
  created_at timestamptz not null default now()
);

-- =====================================================================
-- 10. Integrations, events, audit, jobs
-- =====================================================================

create table if not exists public.integrations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  kind integration_kind not null,
  name text not null,
  config jsonb not null default '{}'::jsonb,
  secret_ref text,
  status integration_status not null default 'disconnected',
  last_checked_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, kind, name)
);

create table if not exists public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.organizations(id) on delete cascade,
  source text not null,
  idempotency_key text not null,
  event_type text,
  payload jsonb not null,
  signature_valid boolean not null default false,
  processed_at timestamptz,
  attempts int not null default 0,
  error text,
  received_at timestamptz not null default now(),
  unique (source, idempotency_key)
);
create index if not exists webhook_events_queue_idx
  on public.webhook_events (received_at) where processed_at is null;

create table if not exists public.outgoing_webhooks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  url text not null check (url ~ '^https://'),
  events text[] not null default '{}',
  secret_ref text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.outgoing_webhook_deliveries (
  id bigint generated always as identity primary key,
  webhook_id uuid not null references public.outgoing_webhooks(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  event_type text not null,
  payload jsonb not null,
  status_code int,
  attempts int not null default 0,
  next_attempt_at timestamptz,
  delivered_at timestamptz,
  error text,
  created_at timestamptz not null default now()
);
create index if not exists outgoing_deliveries_retry_idx
  on public.outgoing_webhook_deliveries (next_attempt_at) where delivered_at is null;

create table if not exists public.events (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  type text not null,
  entity_type text,
  entity_id uuid,
  campaign_id uuid references public.campaigns(id) on delete set null,
  agent_id uuid references public.agents(id) on delete set null,
  props jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists events_org_type_idx on public.events (org_id, type, created_at desc);

create table if not exists public.usage_daily (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  date date not null,
  campaign_id uuid references public.campaigns(id) on delete cascade,
  agent_id uuid references public.agents(id) on delete cascade,
  calls int not null default 0,
  answered int not null default 0,
  minutes int not null default 0,
  cost_telephony numeric(12,4) not null default 0,
  cost_stt numeric(12,4) not null default 0,
  cost_llm numeric(12,4) not null default 0,
  cost_tts numeric(12,4) not null default 0,
  cost_total numeric(12,4) not null default 0,
  appointments_booked int not null default 0,
  qualified int not null default 0,
  updated_at timestamptz not null default now()
);
create unique index if not exists usage_daily_key_idx
  on public.usage_daily (org_id, date, coalesce(campaign_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(agent_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists usage_daily_org_date_idx on public.usage_daily (org_id, date desc);

create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  actor_type text not null default 'user' check (actor_type in ('user', 'api_key', 'system')),
  action text not null,
  entity_type text,
  entity_id uuid,
  summary jsonb not null default '{}'::jsonb,
  ip inet,
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_org_idx on public.audit_log (org_id, created_at desc);

create table if not exists public.data_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  lead_id uuid references public.leads(id) on delete set null,
  kind text not null check (kind in ('access', 'erasure')),
  status text not null default 'open' check (status in ('open', 'in_progress', 'completed', 'rejected')),
  requested_at timestamptz not null default now(),
  completed_at timestamptz,
  handled_by uuid references auth.users(id) on delete set null,
  notes text
);

create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.organizations(id) on delete cascade,
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  run_at timestamptz not null default now(),
  attempts int not null default 0,
  last_error text,
  locked_by text,
  locked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists jobs_queue_idx on public.jobs (run_at) where status = 'queued';

-- =====================================================================
-- 11. updated_at trigger
-- =====================================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'organizations', 'profiles', 'members', 'agents', 'agent_tools',
    'phone_numbers', 'leads', 'segments', 'campaigns', 'campaign_leads',
    'calls', 'calendar_connections', 'locations', 'availability_rules',
    'appointments', 'notification_templates', 'notifications',
    'kb_documents', 'integrations', 'jobs'
  ]
  loop
    execute format('drop trigger if exists set_updated_at on public.%I', t);
    execute format(
      'create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()',
      t
    );
  end loop;
end $$;

-- agent_versions is immutable
create or replace function public.block_agent_version_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'agent_versions is immutable; publish a new version instead';
end;
$$;

drop trigger if exists agent_versions_immutable on public.agent_versions;
create trigger agent_versions_immutable
  before update or delete on public.agent_versions
  for each row execute function public.block_agent_version_mutation();

-- =====================================================================
-- 12. Data integrity triggers
-- =====================================================================

-- Profile row for every new auth user
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (user_id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(coalesce(new.email, ''), '@', 1))
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Do-not-call guard: a lead flagged DNC can never be queued as pending
create or replace function public.enforce_dnc()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dnc boolean;
begin
  select do_not_call into v_dnc from public.leads where id = new.lead_id;
  if coalesce(v_dnc, false) then
    new.status := 'do_not_call';
  end if;
  return new;
end;
$$;

drop trigger if exists campaign_leads_dnc on public.campaign_leads;
create trigger campaign_leads_dnc
  before insert or update of lead_id, status on public.campaign_leads
  for each row execute function public.enforce_dnc();

-- Lead status history
create or replace function public.log_lead_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status is distinct from old.status then
    insert into public.lead_status_history (org_id, lead_id, from_status, to_status, changed_by)
    values (new.org_id, new.id, old.status, new.status, auth.uid());
  end if;
  return new;
end;
$$;

create table if not exists public.lead_status_history (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  from_status lead_status,
  to_status lead_status not null,
  changed_by uuid references auth.users(id) on delete set null,
  call_id uuid references public.calls(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists lead_status_history_lead_idx
  on public.lead_status_history (lead_id, created_at desc);

drop trigger if exists leads_status_history on public.leads;
create trigger leads_status_history
  after update of status on public.leads
  for each row execute function public.log_lead_status();

-- When a call reaches a terminal state, keep lead and campaign counters honest.
create or replace function public.on_call_finished()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status is distinct from old.status
     and new.status in ('completed', 'no_answer', 'busy', 'failed', 'cancelled')
     and not new.is_test then

    if new.lead_id is not null then
      update public.leads
         set call_count = call_count + 1,
             last_call_at = coalesce(new.ended_at, now())
       where id = new.lead_id;
    end if;

    if new.campaign_id is not null then
      update public.campaigns
         set dialed = dialed + 1,
             answered = answered + case when new.status = 'completed' then 1 else 0 end,
             failed = failed + case when new.status = 'failed' then 1 else 0 end,
             booked = booked + case when new.outcome = 'appointment_booked' then 1 else 0 end,
             cost_total = cost_total + coalesce(new.cost_total, 0),
             qualified = qualified + case
               when new.outcome in ('appointment_booked', 'interested') then 1 else 0 end
       where id = new.campaign_id;
    end if;

    if new.campaign_lead_id is not null then
      update public.campaign_leads
         set attempts = attempts + 1,
             last_attempt_at = coalesce(new.ended_at, now()),
             last_call_id = new.id,
             last_outcome = new.outcome,
             status = case
               when new.outcome = 'appointment_booked' then 'done'
               when new.outcome = 'callback_requested' then 'callback'
               when new.outcome = 'no_answer' then 'no_answer'
               when new.status = 'failed' then 'failed'
               else 'answered'
             end
       where campaign_id = new.campaign_id and lead_id = new.lead_id;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists calls_finished on public.calls;
create trigger calls_finished
  after update of status on public.calls
  for each row execute function public.on_call_finished();
