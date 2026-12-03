-- =====================================================================
-- Vaani — Voice agent console
-- Supabase / Postgres schema, part 2 of 2
--
-- Run AFTER 0001_schema.sql.
-- Contains: access helpers, row-level security, booking + retrieval
-- functions, storage buckets, onboarding RPC, aggregation and retention.
-- =====================================================================

-- =====================================================================
-- 1. Access helpers (security definer so they can read members safely)
-- =====================================================================

create or replace function public.is_member(target_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members m
    where m.org_id = target_org
      and m.user_id = auth.uid()
      and m.status = 'active'
  );
$$;

create or replace function public.has_role(target_org uuid, allowed org_role[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members m
    where m.org_id = target_org
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role = any (allowed)
  );
$$;

create or replace function public.shares_org(target_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.members me
    join public.members other on other.org_id = me.org_id
    where me.user_id = auth.uid()
      and other.user_id = target_user
  );
$$;

-- Role escalation guard: only an owner may grant the owner role.
create or replace function public.guard_owner_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role = 'owner'
     and (tg_op = 'INSERT' or old.role is distinct from 'owner')
     and exists (select 1 from public.members m where m.org_id = new.org_id)
     and not public.has_role(new.org_id, array['owner']::org_role[]) then
    raise exception 'Only an owner can grant the owner role';
  end if;
  return new;
end;
$$;

drop trigger if exists members_owner_guard on public.members;
create trigger members_owner_guard
  before insert or update of role on public.members
  for each row execute function public.guard_owner_role();

-- =====================================================================
-- 2. Row-level security
-- =====================================================================

alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.members enable row level security;
alter table public.invites enable row level security;
alter table public.api_keys enable row level security;
alter table public.agents enable row level security;
alter table public.agent_versions enable row level security;
alter table public.agent_tools enable row level security;
alter table public.agent_credentials enable row level security;
alter table public.phone_numbers enable row level security;
alter table public.lead_imports enable row level security;
alter table public.leads enable row level security;
alter table public.lead_notes enable row level security;
alter table public.segments enable row level security;
alter table public.lead_status_history enable row level security;
alter table public.campaigns enable row level security;
alter table public.campaign_leads enable row level security;
alter table public.campaign_events enable row level security;
alter table public.calls enable row level security;
alter table public.call_turns enable row level security;
alter table public.call_notes enable row level security;
alter table public.call_tags enable row level security;
alter table public.calendar_connections enable row level security;
alter table public.locations enable row level security;
alter table public.availability_rules enable row level security;
alter table public.availability_exceptions enable row level security;
alter table public.holidays enable row level security;
alter table public.appointments enable row level security;
alter table public.notification_templates enable row level security;
alter table public.notifications enable row level security;
alter table public.kb_documents enable row level security;
alter table public.kb_chunks enable row level security;
alter table public.agent_knowledge enable row level security;
alter table public.kb_queries enable row level security;
alter table public.kb_test_cases enable row level security;
alter table public.integrations enable row level security;
alter table public.webhook_events enable row level security;
alter table public.outgoing_webhooks enable row level security;
alter table public.outgoing_webhook_deliveries enable row level security;
alter table public.events enable row level security;
alter table public.usage_daily enable row level security;
alter table public.audit_log enable row level security;
alter table public.data_requests enable row level security;
alter table public.jobs enable row level security;

-- Helper macro: drop then create a policy if it already exists.
do $$
declare
  r record;
begin
  for r in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
  loop
    execute format('drop policy if exists %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

-- organizations
create policy org_select on public.organizations
  for select using (public.is_member(id));
create policy org_update on public.organizations
  for update using (public.has_role(id, array['owner']::org_role[]))
  with check (public.has_role(id, array['owner']::org_role[]));

-- profiles
create policy profiles_select on public.profiles
  for select using (user_id = auth.uid() or public.shares_org(user_id));
create policy profiles_update on public.profiles
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- members / invites / api_keys
create policy members_select on public.members
  for select using (public.is_member(org_id));
create policy members_write on public.members
  for insert with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));
create policy members_update on public.members
  for update using (public.has_role(org_id, array['owner', 'admin']::org_role[]))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));
create policy members_delete on public.members
  for delete using (public.has_role(org_id, array['owner', 'admin']::org_role[]));

create policy invites_all on public.invites
  for all using (public.has_role(org_id, array['owner', 'admin']::org_role[]))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));

create policy api_keys_all on public.api_keys
  for all using (public.has_role(org_id, array['owner', 'admin']::org_role[]))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));

-- agents
create policy agents_select on public.agents
  for select using (public.is_member(org_id));
create policy agents_insert on public.agents
  for insert with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));
create policy agents_update on public.agents
  for update using (public.has_role(org_id, array['owner', 'admin']::org_role[]))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));
create policy agents_delete on public.agents
  for delete using (public.has_role(org_id, array['owner', 'admin']::org_role[]));

create policy agent_versions_select on public.agent_versions
  for select using (public.is_member(org_id));
create policy agent_versions_insert on public.agent_versions
  for insert with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));
-- no update/delete policy: versions are immutable

create policy agent_tools_select on public.agent_tools
  for select using (public.is_member(org_id));
create policy agent_tools_write on public.agent_tools
  for all using (public.has_role(org_id, array['owner', 'admin']::org_role[]))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));

-- Credentials are never readable by the browser role.
create policy agent_credentials_none on public.agent_credentials
  for select using (false);

-- phone numbers / integrations / calendar
create policy phone_numbers_select on public.phone_numbers
  for select using (public.is_member(org_id));
create policy phone_numbers_write on public.phone_numbers
  for all using (public.has_role(org_id, array['owner', 'admin']::org_role[]))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));

create policy integrations_select on public.integrations
  for select using (public.has_role(org_id, array['owner', 'admin']::org_role[]));
create policy integrations_write on public.integrations
  for all using (public.has_role(org_id, array['owner', 'admin']::org_role[]))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));

create policy calendar_select on public.calendar_connections
  for select using (public.has_role(org_id, array['owner', 'admin']::org_role[]));
create policy calendar_write on public.calendar_connections
  for all using (public.has_role(org_id, array['owner', 'admin']::org_role[]))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));

-- leads
create policy leads_select on public.leads
  for select using (public.is_member(org_id));
create policy leads_insert on public.leads
  for insert with check (public.has_role(org_id, array['owner', 'admin', 'agent']::org_role[]));
create policy leads_update on public.leads
  for update using (public.has_role(org_id, array['owner', 'admin', 'agent']::org_role[]))
  with check (public.has_role(org_id, array['owner', 'admin', 'agent']::org_role[]));
create policy leads_delete on public.leads
  for delete using (public.has_role(org_id, array['owner', 'admin']::org_role[]));

create policy lead_notes_select on public.lead_notes
  for select using (public.is_member(org_id));
create policy lead_notes_write on public.lead_notes
  for insert with check (public.has_role(org_id, array['owner', 'admin', 'agent']::org_role[]));

create policy segments_all on public.segments
  for all using (public.is_member(org_id))
  with check (public.has_role(org_id, array['owner', 'admin', 'agent']::org_role[]));

create policy lead_imports_select on public.lead_imports
  for select using (public.is_member(org_id));
create policy lead_imports_write on public.lead_imports
  for all using (public.has_role(org_id, array['owner', 'admin']::org_role[]))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));

create policy lead_status_history_select on public.lead_status_history
  for select using (public.is_member(org_id));

-- campaigns
create policy campaigns_select on public.campaigns
  for select using (public.is_member(org_id));
create policy campaigns_write on public.campaigns
  for all using (public.has_role(org_id, array['owner', 'admin']::org_role[]))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));

create policy campaign_leads_select on public.campaign_leads
  for select using (public.is_member(org_id));
create policy campaign_leads_write on public.campaign_leads
  for all using (public.has_role(org_id, array['owner', 'admin']::org_role[]))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));

create policy campaign_events_select on public.campaign_events
  for select using (public.is_member(org_id));

-- calls: everyone reads, only the service role writes call content
create policy calls_select on public.calls
  for select using (public.is_member(org_id));
create policy call_turns_select on public.call_turns
  for select using (public.is_member(org_id));
create policy call_tags_select on public.call_tags
  for select using (public.is_member(org_id));

create policy call_notes_select on public.call_notes
  for select using (public.is_member(org_id));
create policy call_notes_insert on public.call_notes
  for insert with check (public.has_role(org_id, array['owner', 'admin', 'agent']::org_role[]));

-- appointments
create policy locations_select on public.locations
  for select using (public.is_member(org_id));
create policy locations_write on public.locations
  for all using (public.has_role(org_id, array['owner', 'admin']::org_role[]))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));

create policy availability_select on public.availability_rules
  for select using (public.is_member(org_id));
create policy availability_write on public.availability_rules
  for all using (public.has_role(org_id, array['owner', 'admin']::org_role[]))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));

create policy availability_exceptions_all on public.availability_exceptions
  for all using (public.is_member(org_id))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));

create policy holidays_all on public.holidays
  for all using (public.is_member(org_id))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));

create policy appointments_select on public.appointments
  for select using (public.is_member(org_id));
create policy appointments_write on public.appointments
  for all using (public.has_role(org_id, array['owner', 'admin', 'agent']::org_role[]))
  with check (public.has_role(org_id, array['owner', 'admin', 'agent']::org_role[]));

create policy templates_all on public.notification_templates
  for all using (public.is_member(org_id))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));

create policy notifications_select on public.notifications
  for select using (public.is_member(org_id));
create policy notifications_write on public.notifications
  for all using (public.has_role(org_id, array['owner', 'admin', 'agent']::org_role[]))
  with check (public.has_role(org_id, array['owner', 'admin', 'agent']::org_role[]));

-- knowledge
create policy kb_documents_select on public.kb_documents
  for select using (public.is_member(org_id));
create policy kb_documents_write on public.kb_documents
  for all using (public.has_role(org_id, array['owner', 'admin']::org_role[]))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));

create policy kb_chunks_select on public.kb_chunks
  for select using (public.is_member(org_id));
create policy kb_chunks_write on public.kb_chunks
  for all using (public.has_role(org_id, array['owner', 'admin']::org_role[]))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));

create policy agent_knowledge_all on public.agent_knowledge
  for all using (public.is_member(org_id))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));

create policy kb_queries_select on public.kb_queries
  for select using (public.is_member(org_id));

create policy kb_test_cases_all on public.kb_test_cases
  for all using (public.is_member(org_id))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));

-- integrations / events / audit
create policy outgoing_webhooks_all on public.outgoing_webhooks
  for all using (public.has_role(org_id, array['owner', 'admin']::org_role[]))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));

create policy outgoing_deliveries_select on public.outgoing_webhook_deliveries
  for select using (public.has_role(org_id, array['owner', 'admin']::org_role[]));

create policy usage_daily_select on public.usage_daily
  for select using (public.is_member(org_id));

create policy events_select on public.events
  for select using (public.is_member(org_id));

create policy audit_select on public.audit_log
  for select using (public.has_role(org_id, array['owner']::org_role[]));

create policy data_requests_all on public.data_requests
  for all using (public.has_role(org_id, array['owner', 'admin']::org_role[]))
  with check (public.has_role(org_id, array['owner', 'admin']::org_role[]));

-- webhook_events and jobs: no policy for authenticated users (service role only).

-- =====================================================================
-- 3. Viewer-safe views (mask phone numbers at the database level)
-- =====================================================================

create or replace view public.leads_masked
with (security_invoker = true)
as
select
  id, org_id, name,
  left(phone, 3) || ' •••••• ' || right(phone, 2) as phone,
  email, city, source, source_detail, tags, status, intent_score,
  qualification, do_not_call, consent_status, owner_id,
  last_call_at, call_count, created_at, updated_at
from public.leads
where deleted_at is null;

create or replace view public.calls_masked
with (security_invoker = true)
as
select
  id, org_id, campaign_id, lead_id, agent_id, direction,
  left(from_number, 3) || ' ••••' as from_number,
  left(to_number, 3) || ' ••••' as to_number,
  status, outcome, duration_seconds, sentiment, cost_total,
  recording_status, transcript_status, flagged, created_at
from public.calls;

grant select on public.leads_masked to authenticated;
grant select on public.calls_masked to authenticated;

-- =====================================================================
-- 4. Availability + booking (atomic, idempotent)
-- =====================================================================

create or replace function public.get_available_slots(
  p_org uuid,
  p_location uuid,
  p_from date,
  p_to date
)
returns table (slot_start timestamptz, slot_end timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  with days as (
    select d::date as day
    from generate_series(p_from, p_to, interval '1 day') d
  ),
  rules as (
    select * from public.availability_rules
    where org_id = p_org
      and (location_id = p_location or location_id is null)
  ),
  org as (
    select timezone from public.organizations where id = p_org
  ),
  generated as (
    select
      gs as slot_start,
      gs + make_interval(mins => r.slot_minutes) as slot_end,
      r.min_notice_minutes
    from days
    join rules r on r.weekday = extract(isodow from days.day)::smallint
    cross join org
    cross join lateral generate_series(
      ((days.day::text || ' ' || r.start_time::text)::timestamp) at time zone org.timezone,
      (((days.day::text || ' ' || r.end_time::text)::timestamp) at time zone org.timezone)
        - make_interval(mins => r.slot_minutes),
      make_interval(mins => r.slot_minutes + r.buffer_minutes)
    ) gs
    where not exists (
      select 1 from public.availability_exceptions e
      where e.org_id = p_org and e.date = days.day and e.kind = 'closed'
        and (e.location_id = p_location or e.location_id is null)
    )
    and not exists (
      select 1 from public.holidays h where h.org_id = p_org and h.date = days.day
    )
  )
  select g.slot_start, g.slot_end
  from generated g
  where g.slot_start >= now() + make_interval(mins => g.min_notice_minutes)
    and not exists (
      select 1 from public.appointments a
      where a.org_id = p_org
        and a.location_id = p_location
        and a.status in ('booked', 'rescheduled')
        and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(g.slot_start, g.slot_end, '[)')
    )
  order by g.slot_start;
$$;

create or replace function public.book_appointment(
  p_org uuid,
  p_lead uuid,
  p_call uuid,
  p_location uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_title text,
  p_booked_by text default 'agent',
  p_idempotency_key text default null,
  p_notes text default null,
  p_assigned_to uuid default null
)
returns public.appointments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.appointments;
begin
  -- Idempotency: a retried tool call returns the original booking.
  if p_idempotency_key is not null then
    select * into v_row
    from public.appointments
    where org_id = p_org and idempotency_key = p_idempotency_key;
    if found then
      return v_row;
    end if;
  end if;

  -- Serialise competing bookings on the same location and minute.
  perform pg_advisory_xact_lock(
    hashtext(p_org::text || coalesce(p_location::text, '') || p_starts_at::text)
  );

  if exists (
    select 1 from public.appointments a
    where a.org_id = p_org
      and a.location_id = p_location
      and a.status in ('booked', 'rescheduled')
      and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(p_starts_at, p_ends_at, '[)')
  ) then
    raise exception 'SLOT_TAKEN' using errcode = 'P0001';
  end if;

  insert into public.appointments (
    org_id, lead_id, call_id, location_id, title,
    starts_at, ends_at, status, booked_by,
    idempotency_key, notes, assigned_to
  )
  values (
    p_org, p_lead, p_call, p_location, p_title,
    p_starts_at, p_ends_at, 'booked', p_booked_by,
    p_idempotency_key, p_notes, p_assigned_to
  )
  returning * into v_row;

  insert into public.notifications (org_id, lead_id, appointment_id, channel, to_address, status, scheduled_at)
  select p_org, l.id, v_row.id, 'whatsapp', l.phone, 'queued', now()
  from public.leads l where l.id = p_lead;

  return v_row;
exception
  when exclusion_violation then
    raise exception 'SLOT_TAKEN' using errcode = 'P0001';
end;
$$;

create or replace function public.reschedule_appointment(
  p_org uuid,
  p_appointment uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_reason text default null
)
returns public.appointments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old public.appointments;
  v_new public.appointments;
begin
  select * into v_old from public.appointments
   where id = p_appointment and org_id = p_org
   for update;
  if not found then
    raise exception 'APPOINTMENT_NOT_FOUND';
  end if;

  update public.appointments
     set status = 'rescheduled',
         cancel_reason = coalesce(p_reason, 'Rescheduled')
   where id = v_old.id;

  insert into public.appointments (
    org_id, lead_id, call_id, location_id, calendar_connection_id, title,
    starts_at, ends_at, status, booked_by, assigned_to, notes, rescheduled_from
  )
  values (
    v_old.org_id, v_old.lead_id, v_old.call_id, v_old.location_id, v_old.calendar_connection_id, v_old.title,
    p_starts_at, p_ends_at, 'booked', v_old.booked_by, v_old.assigned_to, v_old.notes, v_old.id
  )
  returning * into v_new;

  return v_new;
exception
  when exclusion_violation then
    raise exception 'SLOT_TAKEN' using errcode = 'P0001';
end;
$$;

create or replace function public.cancel_appointment(
  p_org uuid,
  p_appointment uuid,
  p_reason text
)
returns public.appointments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.appointments;
begin
  if p_reason is null or length(trim(p_reason)) = 0 then
    raise exception 'REASON_REQUIRED';
  end if;

  update public.appointments
     set status = 'cancelled', cancel_reason = p_reason
   where id = p_appointment and org_id = p_org
  returning * into v_row;

  if not found then
    raise exception 'APPOINTMENT_NOT_FOUND';
  end if;

  delete from public.notifications
   where appointment_id = v_row.id and status = 'queued';

  return v_row;
end;
$$;

-- =====================================================================
-- 5. Knowledge retrieval (hybrid vector + keyword)
-- =====================================================================

create or replace function public.match_chunks(
  p_org uuid,
  p_agent uuid,
  p_query_embedding vector(1536),
  p_query_text text,
  p_limit int default 6
)
returns table (
  chunk_id uuid,
  document_id uuid,
  document_title text,
  content text,
  score real
)
language sql
stable
security definer
set search_path = public
as $$
  select
    c.id as chunk_id,
    c.document_id,
    d.title as document_title,
    c.content,
    (
      0.75 * (1 - (c.embedding <=> p_query_embedding))
      + 0.25 * ts_rank(
          to_tsvector('simple', c.content),
          plainto_tsquery('simple', coalesce(p_query_text, ''))
        )
    )::real as score
  from public.kb_chunks c
  join public.kb_documents d on d.id = c.document_id
  join public.agent_knowledge ak on ak.document_id = d.id and ak.agent_id = p_agent
  where c.org_id = p_org
    and c.enabled
    and d.enabled
    and d.status = 'ready'
    and d.deleted_at is null
  order by score desc
  limit greatest(1, least(p_limit, 20));
$$;

-- =====================================================================
-- 6. Usage aggregation + retention
-- =====================================================================

create or replace function public.aggregate_usage(p_org uuid, p_days int default 3)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.usage_daily
   where org_id = p_org
     and date >= (current_date - (p_days || ' days')::interval)::date;

  insert into public.usage_daily (
    org_id, date, campaign_id, agent_id,
    calls, answered, minutes,
    cost_telephony, cost_stt, cost_llm, cost_tts, cost_total,
    appointments_booked, qualified
  )
  select
    c.org_id,
    (c.created_at at time zone 'utc')::date as date,
    c.campaign_id,
    c.agent_id,
    count(*) as calls,
    count(*) filter (where c.status = 'completed') as answered,
    coalesce(sum(c.duration_seconds) / 60, 0)::int as minutes,
    coalesce(sum((c.cost_breakdown->>'telephony')::numeric), 0) as cost_telephony,
    coalesce(sum((c.cost_breakdown->>'stt')::numeric), 0) as cost_stt,
    coalesce(sum((c.cost_breakdown->>'llm')::numeric), 0) as cost_llm,
    coalesce(sum((c.cost_breakdown->>'tts')::numeric), 0) as cost_tts,
    coalesce(sum(c.cost_total), 0) as cost_total,
    count(*) filter (where c.outcome = 'appointment_booked') as appointments_booked,
    count(*) filter (where c.outcome in ('appointment_booked', 'interested')) as qualified
  from public.calls c
  where c.org_id = p_org
    and not c.is_test
    and c.created_at >= (current_date - (p_days || ' days')::interval)
  group by c.org_id, (c.created_at at time zone 'utc')::date, c.campaign_id, c.agent_id;
end;
$$;

create or replace function public.purge_expired()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org record;
begin
  for v_org in select * from public.organizations loop
    -- Drop recording pointers past retention (objects are removed by a worker).
    update public.calls
       set recording_path = null, recording_status = 'none'
     where org_id = v_org.id
       and created_at < now() - make_interval(days => v_org.retention_recordings_days)
       and recording_path is not null;

    update public.calls
       set summary = null, summary_en = null, transcript_status = 'none'
     where org_id = v_org.id
       and created_at < now() - make_interval(days => v_org.retention_transcripts_days);

    delete from public.call_turns
     where org_id = v_org.id
       and created_at < now() - make_interval(days => v_org.retention_transcripts_days);

    delete from public.webhook_events
     where org_id = v_org.id
       and received_at < now() - make_interval(days => v_org.retention_webhooks_days);

    -- Hard-delete soft-deleted records after 30 days.
    delete from public.leads
     where org_id = v_org.id and deleted_at < now() - interval '30 days';

    delete from public.kb_documents
     where org_id = v_org.id and deleted_at < now() - interval '30 days';

    delete from public.campaigns
     where org_id = v_org.id and deleted_at < now() - interval '30 days';

    delete from public.agents a
     where a.org_id = v_org.id
       and a.deleted_at < now() - interval '30 days'
       and not exists (select 1 from public.calls c where c.agent_id = a.id);
  end loop;
end;
$$;

create or replace function public.reconcile_dograh(p_org uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Queues a reconciliation job; the worker talks to the campaign engine.
  insert into public.jobs (org_id, type, payload)
  values (p_org, 'reconcile_dograh', '{}'::jsonb);
end;
$$;

-- =====================================================================
-- 7. Onboarding RPC — creates the org, owner membership and defaults
-- =====================================================================

create or replace function public.bootstrap_organization(
  p_name text,
  p_timezone text default 'Asia/Kolkata'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org uuid;
  v_slug citext;
  v_agent uuid;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  v_slug := (
    lower(regexp_replace(trim(p_name), '[^a-zA-Z0-9]+', '-', 'g'))
    || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)
  )::citext;

  insert into public.organizations (name, slug, timezone)
  values (trim(p_name), v_slug, coalesce(p_timezone, 'Asia/Kolkata'))
  returning id into v_org;

  insert into public.members (org_id, user_id, role)
  values (v_org, auth.uid(), 'owner');

  insert into public.locations (org_id, name)
  values (v_org, 'Head office');

  insert into public.availability_rules (org_id, location_id, weekday, start_time, end_time)
  select v_org, null, w, '10:00', '18:30' from generate_series(1, 6) as w;

  insert into public.notification_templates (org_id, key, channel, language, body)
  values
    (v_org, 'appointment_confirmation', 'whatsapp', 'te',
     'నమస్కారం {{name}}, మీ సైట్ విజిట్ {{date}} న {{time}} కి బుక్ అయింది. చిరునామా: {{location}}.'),
    (v_org, 'reminder_24h', 'whatsapp', 'te',
     'గుర్తు చేస్తున్నాము: రేపు {{time}} కి మీ సైట్ విజిట్ ఉంది. {{location}}.'),
    (v_org, 'reminder_2h', 'whatsapp', 'te',
     'మీ సైట్ విజిట్ ఈ రోజు {{time}} కి ఉంది. {{location}}.'),
    (v_org, 'cancellation', 'whatsapp', 'te',
     'మీ సైట్ విజిట్ {{date}} రద్దు చేయబడింది. కారణం: {{reason}}.'),
    (v_org, 'no_show_followup', 'whatsapp', 'te',
     'మీరు ఈ రోజు సైట్ విజిట్‌కు రాలేదు. మళ్లీ సమయం ఏర్పాటు చేయాలా?')
  on conflict do nothing;

  insert into public.integrations (org_id, kind, name)
  values
    (v_org, 'livekit', 'LiveKit'),
    (v_org, 'dograh', 'Dograh campaign engine'),
    (v_org, 'calendar', 'Google Calendar'),
    (v_org, 'whatsapp', 'WhatsApp Business'),
    (v_org, 'crm', 'CRM'),
    (v_org, 'mcp', 'MCP servers')
  on conflict do nothing;

  insert into public.agents (
    org_id, name, description, language, status,
    first_message, disclosure_text, system_prompt,
    behavior, created_by
  )
  values (
    v_org,
    'Priya — Site Visit Qualifier',
    'Starter outbound agent. Edit the prompt and publish when ready.',
    'te-IN',
    'draft',
    'నమస్కారం అండి! నేను శ్రీ వాస్తు రియల్టీ నుండి ప్రియా మాట్లాడుతున్నాను. ఈ కాల్ ఆటోమేటేడ్ అసిస్టెంట్ ద్వారా జరుగుతోంది మరియు రికార్డ్ అవుతుంది.',
    'This call is handled by an automated assistant and is recorded for quality and training purposes. ఈ కాల్ రికార్డ్ కావడానికి మీరు అంగీకరిస్తున్నారా?',
    'You are a Telugu-speaking site-visit coordinator. Keep answers to one or two sentences because they are spoken aloud. Answer only from the knowledge base. Never invent prices, approvals or amenities. Offer two site-visit slots and book one with the booking tool.',
    '{"turn_sensitivity":"medium","interruption_allowed":true,"silence_timeout_seconds":6,"silence_message":"హలో, మీరు వినిపిస్తున్నారా?","voicemail_detection":true,"end_call_phrases":["ధన్యవాదాలు"],"transfer_enabled":false}'::jsonb,
    auth.uid()
  )
  returning id into v_agent;

  insert into public.agent_tools (org_id, agent_id, tool_key, kind, enabled, display_name)
  select v_org, v_agent, t.key, 'builtin', t.enabled, t.label
  from (values
    ('knowledge_search', true, 'Knowledge search'),
    ('check_availability', true, 'Check availability'),
    ('book_appointment', true, 'Book appointment'),
    ('reschedule_appointment', false, 'Reschedule appointment'),
    ('cancel_appointment', true, 'Cancel appointment'),
    ('crm_update', false, 'Update CRM'),
    ('send_notification', false, 'Send notification')
  ) as t(key, enabled, label);

  insert into public.audit_log (org_id, actor_id, actor_type, action, entity_type, entity_id, summary)
  values (v_org, auth.uid(), 'user', 'organization.create', 'organization', v_org,
          jsonb_build_object('name', p_name));

  return v_org;
end;
$$;

-- =====================================================================
-- 8. Storage buckets and policies
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit)
values
  ('recordings', 'recordings', false, 524288000),
  ('documents', 'documents', false, 20971520),
  ('imports', 'imports', false, 10485760),
  ('exports', 'exports', false, 104857600),
  ('avatars', 'avatars', true, 2097152)
on conflict (id) do nothing;

do $$
declare
  r record;
begin
  for r in
    select policyname from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname like 'vaani_%'
  loop
    execute format('drop policy if exists %I on storage.objects', r.policyname);
  end loop;
end $$;

create policy vaani_recordings_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'recordings'
    and public.has_role(((storage.foldername(name))[1])::uuid, array['owner', 'admin']::org_role[])
  );

create policy vaani_documents_read on storage.objects
  for select to authenticated
  using (bucket_id = 'documents' and public.is_member(((storage.foldername(name))[1])::uuid));

create policy vaani_documents_write on storage.objects
  for all to authenticated
  using (
    bucket_id = 'documents'
    and public.has_role(((storage.foldername(name))[1])::uuid, array['owner', 'admin']::org_role[])
  )
  with check (
    bucket_id = 'documents'
    and public.has_role(((storage.foldername(name))[1])::uuid, array['owner', 'admin']::org_role[])
  );

create policy vaani_imports_write on storage.objects
  for all to authenticated
  using (
    bucket_id = 'imports'
    and public.has_role(((storage.foldername(name))[1])::uuid, array['owner', 'admin']::org_role[])
  )
  with check (
    bucket_id = 'imports'
    and public.has_role(((storage.foldername(name))[1])::uuid, array['owner', 'admin']::org_role[])
  );

create policy vaani_exports_read on storage.objects
  for select to authenticated
  using (bucket_id = 'exports' and public.is_member(((storage.foldername(name))[1])::uuid));

create policy vaani_avatars_read on storage.objects
  for select using (bucket_id = 'avatars');

create policy vaani_avatars_write on storage.objects
  for all to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- =====================================================================
-- 9. Grants
-- =====================================================================

revoke all on function public.is_member(uuid) from public;
revoke all on function public.has_role(uuid, org_role[]) from public;
revoke all on function public.shares_org(uuid) from public;
revoke all on function public.bootstrap_organization(text, text) from public;
revoke all on function public.get_available_slots(uuid, uuid, date, date) from public;
revoke all on function public.book_appointment(uuid, uuid, uuid, uuid, timestamptz, timestamptz, text, text, text, text, uuid) from public;
revoke all on function public.reschedule_appointment(uuid, uuid, timestamptz, timestamptz, text) from public;
revoke all on function public.cancel_appointment(uuid, uuid, text) from public;
revoke all on function public.match_chunks(uuid, uuid, vector, text, int) from public;
revoke all on function public.aggregate_usage(uuid, int) from public;
revoke all on function public.purge_expired() from public;
revoke all on function public.reconcile_dograh(uuid) from public;

grant execute on function public.is_member(uuid) to authenticated;
grant execute on function public.has_role(uuid, org_role[]) to authenticated;
grant execute on function public.shares_org(uuid) to authenticated;
grant execute on function public.bootstrap_organization(text, text) to authenticated;
grant execute on function public.get_available_slots(uuid, uuid, date, date) to authenticated;
grant execute on function public.book_appointment(uuid, uuid, uuid, uuid, timestamptz, timestamptz, text, text, text, text, uuid) to authenticated;
grant execute on function public.reschedule_appointment(uuid, uuid, timestamptz, timestamptz, text) to authenticated;
grant execute on function public.cancel_appointment(uuid, uuid, text) to authenticated;
grant execute on function public.match_chunks(uuid, uuid, vector, text, int) to authenticated;
grant execute on function public.aggregate_usage(uuid, int) to authenticated;
grant execute on function public.reconcile_dograh(uuid) to authenticated;

revoke update, delete on public.agent_versions from authenticated;
revoke update, delete on public.audit_log from authenticated;

-- Service role (workers, webhook receivers) needs access to everything.
grant usage on schema public to service_role;
grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all routines in schema public to service_role;

-- =====================================================================
-- 10. Optional schedules (pg_cron)
-- =====================================================================

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job
      where jobname in ('vaani-aggregate-usage', 'vaani-purge');

    perform cron.schedule(
      'vaani-aggregate-usage', '*/10 * * * *',
      $job$select public.aggregate_usage(id, 3) from public.organizations$job$
    );

    perform cron.schedule(
      'vaani-purge', '15 2 * * *',
      $job$select public.purge_expired()$job$
    );
  end if;
exception when others then
  raise notice 'pg_cron scheduling skipped: %', sqlerrm;
end $$;

-- =====================================================================
-- Done. Next: create a user in Auth → Users, sign in, then call
--   select public.bootstrap_organization('Sri Vaastu Realty');
-- or create the organization from the app.
-- =====================================================================
