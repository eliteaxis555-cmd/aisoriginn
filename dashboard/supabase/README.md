# Supabase schema

Two forward-only migrations. Run them in order in **SQL Editor**.

| File | Contents |
| --- | --- |
| `0001_schema.sql` | extensions, 20 enums, 38 tables, indexes, `updated_at` trigger, immutability guard on `agent_versions`, integrity triggers (profile creation, DNC, lead status history, call counters) |
| `0002_rls_and_functions.sql` | access helpers, RLS on every table, viewer-safe views, booking + availability + retrieval functions, storage buckets/policies, onboarding RPC, aggregation + retention, cron |

## Extensions

`pgcrypto`, `citext`, `pg_trgm`, `btree_gist`, `vector` (pgvector), optional `pg_cron`.

## Tables (38)

**Tenancy & access** — `organizations`, `profiles`, `members`, `invites`, `api_keys`

**Agents** — `agents`, `agent_versions`, `agent_tools`, `agent_credentials`

**Numbers** — `phone_numbers`

**Leads** — `leads`, `lead_imports`, `lead_notes`, `segments`, `lead_status_history`

**Campaigns** — `campaigns`, `campaign_leads`, `campaign_events`

**Calls** — `calls`, `call_turns`, `call_notes`, `call_tags`

**Appointments** — `calendar_connections`, `locations`, `availability_rules`,
`availability_exceptions`, `holidays`, `appointments`, `notification_templates`, `notifications`

**Knowledge** — `kb_documents`, `kb_chunks`, `agent_knowledge`, `kb_queries`, `kb_test_cases`

**Platform** — `integrations`, `webhook_events`, `outgoing_webhooks`,
`outgoing_webhook_deliveries`, `events`, `usage_daily`, `audit_log`, `data_requests`, `jobs`

## Key guarantees

- Every business table has `org_id` and an RLS policy built on `is_member()` / `has_role()`.
- Leads are unique per organization by phone (`deleted_at is null`); campaigns and agents are
  unique by name per organization.
- `appointments` uses a GiST exclusion constraint on
  `(org_id, location_id, time_range)` for `booked`/`rescheduled`, so two callers cannot take
  the same slot. `book_appointment()` also takes an advisory lock and honours
  `idempotency_key` so a retried tool call never double-books.
- `agent_versions` is immutable: update/delete raises.
- A DNC trigger forces `campaign_leads.status = 'do_not_call'` for any lead flagged DNC, so a
  bad import cannot queue a protected number.
- Call counters (`leads.call_count`, campaign `dialed/answered/booked/failed/cost_total`) are
  updated by a trigger when a call reaches a terminal status — never by the browser.
- Viewer role reads `leads_masked` / `calls_masked`; phone numbers are masked in the database.

## RPCs

| Function | Purpose |
| --- | --- |
| `bootstrap_organization(name, tz)` | Creates org + owner membership + defaults + starter agent |
| `get_available_slots(org, location, from, to)` | Applies rules, holidays, notice period, existing bookings |
| `book_appointment(...)` | Atomic, idempotent booking; raises `SLOT_TAKEN` |
| `reschedule_appointment(...)` | Marks old row rescheduled, inserts the new slot |
| `cancel_appointment(org, id, reason)` | Requires a reason, clears queued reminders |
| `match_chunks(org, agent, embedding, text, limit)` | Hybrid 0.75 vector + 0.25 keyword retrieval |
| `aggregate_usage(org, days)` | Rebuilds `usage_daily` from `calls` |
| `purge_expired()` | Applies retention and hard-deletes soft-deleted rows |
| `reconcile_dograh(org)` | Queues a reconciliation job |

## Storage buckets

| Bucket | Path | Access |
| --- | --- | --- |
| `recordings` | `{org_id}/{yyyy}/{mm}/{call_id}.mp3` | private; owner/admin only, signed URLs |
| `documents` | `{org_id}/{document_id}/{filename}` | private; members read, owner/admin write |
| `imports` | `{org_id}/{import_id}.csv` | private; owner/admin |
| `exports` | `{org_id}/{export_id}.csv` | private; members read |
| `avatars` | `{user_id}.png` | public read, owner write |

## Two databases (important)

This schema is **our system of record**. Dograh keeps its own Postgres for execution state
(queue position, dialer workers, live attempts). We only mirror what the dashboard needs:

- `campaigns.dograh_campaign_id` + `dograh_sync_status` + `dograh_sync_error`
- `campaign_leads.dograh_run_id`
- `calls.dograh_run_id`
- `webhook_events` as the raw, replayable inbox (`unique (source, idempotency_key)`)

When Dograh's source is copied in, its adapter should read/write only those columns. If the two
stores disagree, Supabase plus the latest webhook wins and `reconcile_dograh` fixes drift.
