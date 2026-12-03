-- Local smoke test. Run after both migrations in a plain Postgres container.
\set ON_ERROR_STOP on

truncate table auth.users cascade;
delete from public.organizations;

insert into auth.users (id, email, raw_user_meta_data)
values ('11111111-1111-1111-1111-111111111111', 'ravi@test.in', '{"full_name":"Ravi Kumar"}');

select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);

select public.bootstrap_organization('Sri Vaastu Realty', 'Asia/Kolkata') as org_id \gset

select 'org' as check, count(*) as n from public.organizations where id = :'org_id'
union all select 'members', count(*) from public.members where org_id = :'org_id'
union all select 'locations', count(*) from public.locations where org_id = :'org_id'
union all select 'availability', count(*) from public.availability_rules where org_id = :'org_id'
union all select 'templates', count(*) from public.notification_templates where org_id = :'org_id'
union all select 'integrations', count(*) from public.integrations where org_id = :'org_id'
union all select 'agents', count(*) from public.agents where org_id = :'org_id'
union all select 'agent_tools', count(*) from public.agent_tools where org_id = :'org_id';

select 'is_member' as check, public.is_member(:'org_id') as value;

insert into public.leads (org_id, name, phone, city)
values (:'org_id', 'Srinivas Rao', '+919876510000', 'Vijayawada')
returning id as lead_id \gset

insert into public.leads (org_id, name, phone, do_not_call)
values (:'org_id', 'DNC Lead', '+919876510001', true)
returning id as dnc_id \gset

-- DNC guard: inserting into a campaign must force do_not_call
insert into public.campaigns (org_id, name, agent_id, phone_number_id)
select :'org_id', 'Smoke campaign', a.id, null from public.agents a where a.org_id = :'org_id' limit 1
returning id as campaign_id \gset

insert into public.campaign_leads (campaign_id, lead_id, org_id, status)
values (:'campaign_id', :'dnc_id', :'org_id', 'pending');

select 'dnc_forced' as check, status from public.campaign_leads
where campaign_id = :'campaign_id' and lead_id = :'dnc_id';

-- Availability + atomic booking
select 'slots' as check, count(*) as n from public.get_available_slots(
  :'org_id',
  (select id from public.locations where org_id = :'org_id' limit 1),
  current_date + 1,
  current_date + 3
);

select slot_start, slot_end
from public.get_available_slots(
  :'org_id',
  (select id from public.locations where org_id = :'org_id' limit 1),
  current_date + 1,
  current_date + 3
) limit 1 \gset

select public.book_appointment(
  :'org_id', :'lead_id', null,
  (select id from public.locations where org_id = :'org_id' limit 1),
  :'slot_start', :'slot_end', 'Site visit', 'agent', 'idem-1', null, null
);

select count(*) = 1 as booked_once
from public.appointments
where org_id = :'org_id' and idempotency_key = 'idem-1';

-- Idempotent retry returns the same row
select 'idempotent' as check,
  (select count(*) from public.appointments where org_id = :'org_id' and idempotency_key = 'idem-1') as rows,
  (select id from public.book_appointment(
    :'org_id', :'lead_id', null,
    (select id from public.locations where org_id = :'org_id' limit 1),
    :'slot_start', :'slot_end', 'Site visit', 'agent', 'idem-1', null, null
  )) = (select id from public.appointments where org_id = :'org_id' and idempotency_key = 'idem-1') as same_id;

-- A different key for the same slot must fail
do $$
begin
  perform public.book_appointment(
    (select id from public.organizations limit 1),
    (select id from public.leads where name = 'Srinivas Rao' limit 1),
    null,
    (select id from public.locations limit 1),
    (select starts_at from public.appointments limit 1),
    (select ends_at from public.appointments limit 1),
    'Duplicate', 'agent', 'idem-2', null, null
  );
  raise exception 'double booking was allowed';
exception when others then
  if sqlerrm = 'double booking was allowed' then raise; end if;
  raise notice 'double booking blocked: %', sqlerrm;
end $$;

-- Reschedule + cancel
select public.reschedule_appointment(
  :'org_id',
  (select id from public.appointments where idempotency_key = 'idem-1'),
  :'slot_start'::timestamptz + interval '1 day',
  :'slot_end'::timestamptz + interval '1 day',
  'Customer request'
);

select count(*) = 1 as rescheduled
from public.appointments
where rescheduled_from = (select id from public.appointments where idempotency_key = 'idem-1');

select public.cancel_appointment(
  :'org_id',
  (select id from public.appointments where idempotency_key = 'idem-1'),
  'Travelling'
);

select status = 'cancelled' as cancelled
from public.appointments
where idempotency_key = 'idem-1';

-- Usage rollup + retention should run without error
select public.aggregate_usage(:'org_id', 3);
select public.purge_expired();

select 'done' as result;
