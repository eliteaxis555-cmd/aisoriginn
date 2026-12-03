# Campaign engine integration plan

> **Status:** Phases 0–2 are implemented. The engine runs in **dry-run** mode
> (real queue, concurrency, retries, completion; no telephony). Live dialing is
> blocked on a SIP trunk. See section 12 for what was built.

**Goal:** reuse the campaign scheduling/dispatch logic from the Dograh codebase
(`github.com/dograh-hq/dograh`, BSD-2) inside Vaani. No Dograh service, no Dograh
UI, no Dograh workflow agent, no Dograh branding in the product.

Vaani stays the product: Next.js dashboard + Supabase as system of record, and the
existing LiveKit Telugu agent makes the calls.

---

## 1. Source map (what we actually read)

Cloned reference: `C:\Users\user\Downloads\dograh-ref` (shallow clone, not part of
the Vaani repo).

| File | What it does |
|---|---|
| `api/services/campaign/campaign_orchestrator.py` | Long-running loop: reacts to events, schedules batches, watches completion, recovers stuck work |
| `api/services/campaign/campaign_call_dispatcher.py` | Claims contacts, enforces concurrency + rate limit, dials, releases claims |
| `api/services/campaign/campaign_retry.py` | Decides retry eligibility and schedules the retry |
| `api/services/campaign/runner.py` | Start / pause / resume / status state machine |
| `api/services/campaign/source_sync.py` | Validates contacts (E.164, duplicates, template columns) |
| `api/services/campaign/circuit_breaker.py` | Pauses a campaign on pipeline/provider failure rate |
| `api/tasks/campaign_tasks.py` | Background jobs: sync source, process batch |
| `api/db/campaign_client.py` | All SQL: atomic claim (`FOR UPDATE SKIP LOCKED`), completion, retry decision |
| `api/db/models.py` | `campaigns`, `queued_runs` models |
| `api/routes/campaign.py` | HTTP surface (create/start/pause/resume/runs) |

---

## 2. How Dograh schedules a campaign (the part we reuse)

### 2.1 States

```
created → syncing → running ⇄ paused → completed
                        ↘ failed
```

- `created`: campaign exists, no work queued yet.
- `syncing`: source (CSV/CRM) is being copied into `queued_runs`.
- `running`: dialing allowed.
- `paused`: in-flight calls finish, no new dials.
- `completed`: no queued/processing contacts and no active calls.
- `failed`: fatal batch error.

### 2.2 Work model

Every contact becomes one **queued run**:

```
queued_runs(id, campaign_id, source_uuid, context_variables, state,
            claimed_at, processed_at, retry_count, parent_queued_run_id,
            scheduled_for, retry_reason)
```

`context_variables` holds `phone_number` plus any CSV columns, which are passed to
the agent as template context.

### 2.3 The loop

1. **Start** (`runner.start_campaign`): state `created → syncing`, enqueue source sync.
2. **Sync**: validate rows (E.164, duplicates), insert one `queued_runs` row per
   contact, set `total_rows`, state `syncing → running`, publish `SyncCompleted`.
3. **Orchestrator** (`campaign_orchestrator.py`) runs two concurrent tasks:
   - listens for events (`SyncCompleted`, `BatchCompleted`, `CallCompleted`,
     `BatchFailed`, `CircuitBreakerTripped`);
   - every 60 s scans running campaigns for stuck batches, orphaned retries and
     completion.
4. On an event it calls `_schedule_next_batch(campaign_id)`:
   - campaign must be `running`/`syncing`;
   - must be inside the schedule window (`schedule_config`: timezone + day/time
     slots, fail-open if absent/invalid);
   - circuit breaker must be closed;
   - `has_dispatchable_campaign_runs` (queued rows whose `scheduled_for` is null or
     due) must be true;
   - then enqueue `PROCESS_CAMPAIGN_BATCH` with `batch_size = 20`.
   - in-memory `_batch_in_progress` + 5 s lock prevent duplicate batches.
   - if a batch found no free call capacity, it waits and rechecks after 10 s
     instead of spinning.
5. **Batch** (`campaign_call_dispatcher.process_batch_result`):
   - compute free slots: org-wide limit and optional campaign `max_concurrency`;
   - if zero slots → return `waiting_for_capacity`, claim nothing;
   - atomically claim `min(batch_size, free_slots)` rows with
     `SELECT ... FOR UPDATE SKIP LOCKED`, scheduled retries first, then random
     regular rows; mark them `processing` + `claimed_at`;
   - for each claimed row (setup concurrency 10):
     - re-check campaign is still running;
     - acquire a concurrency slot;
     - create a call/run record;
     - wait for a rate-limit token (`rate_limit_per_second`, campaign-scoped);
     - initiate the call through the telephony provider;
     - mark the contact dispatched;
   - return unprocessed claims to `queued`;
   - publish `BatchCompleted`.
6. **Retry** (`campaign_retry.py`): when a call ends with `busy`, `no_answer` or
   `voicemail`, check `retry_config` (`enabled`, `retry_on_<reason>`, `max_retries`,
   `retry_delay_seconds`). If eligible, create a new queued row with
   `retry_count + 1` and `scheduled_for = now + delay`; otherwise record the final
   decision. Decisions are idempotent (duplicate callbacks are harmless).
7. **Completion**: only when source sync is `completed`, no queued/processing
   contacts and no active calls. Future retries block completion.
8. **Circuit breaker**: pauses the campaign when the pipeline failure rate crosses
   a threshold in a rolling window (min sample size), or immediately on provider
   `401/402/403`. Resume is manual.
9. **Stale recovery**: claims older than a timeout are returned to the queue;
   uncertain dials (timeout during provider call) are never re-dialed, their slot
   is retained and reconciled later.

---

## 3. What we keep, what we replace

| Dograh piece | Vaani decision |
|---|---|
| Campaign state machine + start/pause/resume | **Keep** (copy logic) |
| Orchestrator event loop + 60 s monitor | **Keep**, simplified to one asyncio loop |
| Atomic batch claim (`SKIP LOCKED`) | **Keep**, port SQL to `campaign_leads` |
| Concurrency slots | **Keep**, implemented in Postgres (no Redis) |
| Rate limit per second | **Keep**, add column to `campaigns` |
| Retry policy | **Keep**, reuse the same `campaign_leads` row instead of creating a new row per attempt |
| Schedule windows | **Keep**, map to existing `timezone/window_start/window_end/days_of_week` |
| Completion detection | **Keep** |
| Circuit breaker | **Keep** in a later phase |
| Redis pub/sub | **Replace** with in-process asyncio + short Postgres polling |
| ARQ/Redis job queue | **Replace** with the existing `public.jobs` table (or direct asyncio tasks) |
| Telephony providers (Twilio/Vonage/Telnyx/...) | **Replace** with LiveKit SIP outbound |
| Dograh workflow/agent runtime | **Drop** — our LiveKit agent runs the conversation |
| Dograh `queued_runs` table | **Map** to `campaign_leads` |
| Dograh `workflow_runs` | **Map** to `calls` |
| Dograh UI | **Drop** — our dashboard already has the UI |

---

## 4. Data mapping

| Dograh | Vaani | Notes |
|---|---|---|
| `campaigns.state` | `campaigns.status` | `created→draft`, `syncing→starting`, `running→running`, `paused→paused`, `completed→completed`, `failed→failed` |
| `campaigns.total_rows` | `campaigns.total_leads` | already exists |
| `campaigns.processed_rows` | `campaigns.dialed` | already exists |
| `campaigns.failed_rows` | `campaigns.failed` | already exists |
| `campaigns.rate_limit_per_second` | **new column** | add in migration |
| `campaigns.retry_config` | `max_attempts`, `retry_gap_minutes` | already exists |
| `campaigns.orchestrator_metadata.schedule_config` | `timezone`, `window_start`, `window_end`, `days_of_week` | already exists |
| `campaigns.orchestrator_metadata.max_concurrency` | `campaigns.concurrency` | already exists |
| `campaigns.orchestrator_metadata.circuit_breaker` | **new `settings` jsonb** (later) | optional |
| `queued_runs` | `campaign_leads` | one row per contact |
| `queued_runs.state` | `campaign_leads.status` | `queued→pending`, `processing→calling`, `processed→done`, `failed→failed`, retry due→`callback` |
| `queued_runs.context_variables` | `campaign_leads.variables` | already exists |
| `queued_runs.retry_count` | `campaign_leads.attempts` | already exists |
| `queued_runs.scheduled_for` | `campaign_leads.next_attempt_at` | already exists |
| `queued_runs.retry_reason` | **new column** `retry_reason` | add |
| `queued_runs.claimed_at` | **new column** `claimed_at` | add (stale-claim recovery) |
| `workflow_runs` | `calls` | one row per attempt |
| `workflow_runs.id` | `calls.id` | uuid |
| `campaign_id` on run | `calls.campaign_id` | already exists |
| campaign logs | `campaign_events` | already exists |

### Migration 0003 (planned)

- `campaigns`: `rate_limit_per_second int not null default 1`,
  `settings jsonb not null default '{}'`, `last_batch_at timestamptz`,
  `last_activity_at timestamptz`.
- `campaign_leads`: `claimed_at timestamptz`, `retry_reason text`.
- Rename the unused `dograh_*` columns to neutral names
  (`engine_campaign_id`, `engine_run_id`) or drop them — they are not used yet.
- Add a partial index for claim:
  `campaign_leads (campaign_id, next_attempt_at) where status in ('pending','callback')`.

---

## 5. Target architecture

```
┌──────────────────────────────┐
│ Next.js dashboard (Vaani)    │
│ campaigns UI, start/pause    │
└──────────────┬───────────────┘
               │ server actions / reads
               ▼
┌──────────────────────────────┐
│ Supabase Postgres            │
│ campaigns, campaign_leads,   │
│ calls, campaign_events, jobs │
└───────┬───────────────▲──────┘
        │ claim/dial     │ call events
        ▼                │
┌──────────────────────────────┐        ┌─────────────────────┐
│ Python campaign worker       │───────▶│ LiveKit SIP outbound│
│ (copied Dograh logic)        │        │  → phone network    │
│ orchestrator + dispatcher    │        └──────────┬──────────┘
└──────────────────────────────┘                   │
                                                   ▼
                                        ┌─────────────────────┐
                                        │ LiveKit room +      │
                                        │ Telugu agent.py     │
                                        └─────────────────────┘
```

The worker is a separate long-running Python process, like the agent. It never
runs Dograh code as a service — it is our code, adapted from theirs.

---

## 6. Dialing path

### Phase A — dry run (no telephony needed)

- Worker claims a contact.
- Creates a `calls` row (`queued` → `in_progress`) and a LiveKit room
  `campaign-<campaign>-<call>`.
- Room metadata: `{ call_id, lead_id, campaign_id, is_test }`.
- Dispatches the existing agent (auto-dispatch already works).
- Used to validate the queue, retries, completion and dashboard updates without
  spending money.
- Limitation: nobody is on the phone, so the call has no real conversation.

### Phase B — live dialing (needs a SIP trunk)

- Same as Phase A, plus `CreateSIPParticipant` on the room with:
  - `sip_trunk_id` from `phone_numbers.sip_trunk_ref`,
  - `sip_call_to` = lead phone,
  - `participant_identity` = `sip-<call_id>`.
- LiveKit bridges the PSTN call into the room; the agent joins and talks.
- When the SIP participant disconnects, the agent posts `call.ended`; the worker
  maps status → outcome → retry decision.
- Blocked on: a SIP trunk + outbound-capable number configured in LiveKit.
  Today `phone_numbers` rows exist but `sip_trunk_ref` is empty and no trunk is
  configured.

---

## 7. Worker layout (new code in the Vaani repo)

```
campaigns/
  __init__.py
  config.py          # env, Supabase connection, limits
  db.py              # asyncpg queries (claim, complete, retry, counters)
  models.py          # dataclasses for campaign/lead/call
  schedule.py        # timezone + day/time window check (ported)
  orchestrator.py    # event loop + 60 s monitor (ported)
  dispatcher.py      # claim + concurrency + rate limit (ported)
  retry.py           # retry decision (ported)
  dialer.py          # LiveKit room/SIP dispatch (Vaani-specific)
  circuit_breaker.py # phase 4
  worker.py          # main entry point
  tests/
```

Run locally:

```powershell
.venv\Scripts\python.exe -m campaigns.worker
```

Use `asyncpg` directly against the Supabase Postgres connection string (service
role), not the PostgREST API — the claim needs `FOR UPDATE SKIP LOCKED`.

Concurrency state lives in Postgres:

- org limit: `settings.campaign_max_concurrency` (default 5),
- campaign limit: `campaigns.concurrency`,
- active count = `calls` with `status in ('queued','ringing','in_progress')`.

Rate limit: token bucket per campaign in memory, one worker process. If we later
run multiple workers, move the bucket to a Postgres row with `FOR UPDATE`.

---

## 8. Phases and acceptance

### Phase 0 — schema + safety
- Migration 0003 applied.
- Rename neutral engine columns.
- `campaigns` start/pause/resume become real server actions (today the buttons
  only change local React state and show a toast).
- **Accept:** starting a draft writes `status=running`, `started_at`, and a
  `campaign_events` row; pause/resume persist.

### Phase 1 — queue + dry-run dispatcher
- Worker claims due leads atomically, respects concurrency and windows.
- Creates `calls` rows and rooms; no SIP yet.
- **Accept:** 20 leads, concurrency 2 → never more than 2 `calling` leads; pause
  stops new claims; resume continues; no duplicate claims under two workers.

### Phase 2 — outcomes + retries + completion
- `call.ended` updates `campaign_leads` (`done`/`no_answer`/`busy`/`failed`),
  increments `attempts`, schedules `next_attempt_at` per policy.
- Campaign completes only when no pending/calling leads remain.
- **Accept:** busy/no-answer lead is retried after the gap up to `max_attempts`;
  a completed campaign stops claiming.

### Phase 3 — live SIP dialing
- `CreateSIPParticipant` wired to `phone_numbers.sip_trunk_ref`.
- **Accept:** a real phone rings, the Telugu agent speaks, hang-up writes
  `call.ended`, outcome updates the lead, retry policy applies.

### Phase 4 — hardening
- Circuit breaker (failure rate + provider 401/402/403).
- Stale claim recovery.
- Rate limit per second.
- Campaign logs surfaced in the dashboard.
- **Accept:** killing the worker mid-batch returns claims after timeout; a
  simulated provider 401 pauses the campaign.

---

## 9. What we will NOT build

- No new scheduler written from scratch — the algorithm is ported from Dograh.
- No Dograh service, container, database, Redis, ARQ or UI.
- No Dograh workflow/agent engine.
- No Dograh name in the product UI.
- No changes to the Telugu agent's pipeline or prompt logic.

---

## 10. Open questions

1. **Telephony:** which SIP trunk/provider will real calls use (Vobiz, Twilio,
   Exotel, Plivo)? We need a trunk ID + an outbound number in LiveKit before
   Phase 3. Without it we can only dry-run.
2. **Where does the worker run?** Locally next to the agent for now, or deployed
   as a service from day one?
3. **Org concurrency cap:** what is the maximum simultaneous calls you want
   (cost/telephony limit)?
4. **Neutral naming:** confirm renaming `dograh_campaign_id` / `dograh_run_id` to
   `engine_campaign_id` / `engine_run_id` (they are unused today).
5. **License notice:** BSD-2 requires keeping the copyright notice. We will keep
   it in a source header/NOTICE file, not in the UI.

---

## 11. Licensing note

Dograh is BSD-2-Clause. Reusing and adapting the campaign code is allowed,
including commercially, provided the copyright notice and license text are
retained in the source distribution. We will add a short header to adapted files
and a `NOTICE` entry; nothing appears in the product UI.

---

## 12. What was implemented (current)

### Code

| File | Purpose |
|---|---|
| `campaigns/config.py` | Env-driven worker configuration |
| `campaigns/rest.py` | Supabase PostgREST client (service role) |
| `campaigns/models.py` | Campaign / campaign-lead / lead views |
| `campaigns/schedule.py` | Timezone + day/time window checks |
| `campaigns/retry.py` | Failure classification and retry decision |
| `campaigns/dispatcher.py` | Capacity, conditional claim, call creation, outcomes, retries |
| `campaigns/orchestrator.py` | Worker loop, scheduled activation, stale recovery, completion |
| `campaigns/dialer.py` | `dry_run` / `room` / `sip` dialing strategies |
| `campaigns/worker.py` | Entry point |
| `tests/test_campaign_engine.py` | Window + retry unit tests |
| `scripts/campaign_smoke.py` | Real-Supabase end-to-end smoke test |
| `NOTICE` | BSD-2 attribution for the adapted logic |

### Dashboard

- `campaigns/actions.ts` ? `setCampaignStatusAction(id, "start" | "pause" | "resume" | "stop")`
  now persists real state, writes `campaign_events`, and marks remaining leads
  skipped on stop.
- `campaigns/[id]/campaign-controls.tsx` calls the action instead of faking it.
- "Start now" in the wizard creates the campaign as `running` (import campaigns
  stay drafts until rows exist).

### How to run

```powershell
# terminal 1
.venv\Scripts\python.exe agent.py dev

# terminal 2
.venv\Scripts\python.exe -m campaigns.worker
```

### Verified

- `pytest tests/test_campaign_engine.py` ? 9 passed.
- Dry-run smoke: 2 leads, concurrency 1 ? 2 calls, campaign completed, leads done.
- Retry smoke: `no_answer`, max attempts 2 ? 4 calls, leads `no_answer` with 2 attempts.
- Dashboard typecheck clean; all live routes return 200.
- UI: **Start campaign** persists `running` and writes a `started` event; the worker
  then creates calls and completes the campaign. **Stop** persists `stopped`,
  writes a `stopped` event and marks pending leads `skipped`.
- Campaign page shows the dry-run banner and no Dograh branding.

### Schema note

The `calls_finished` trigger has a pre-existing cast bug in its
`campaign_leads` branch (`CASE` returns text, column is an enum). The worker
therefore does not set `calls.campaign_lead_id`; it updates `campaign_leads`
itself. Campaign counters (`dialed`, `answered`, `failed`) and
`leads.call_count` still come from the trigger because `campaign_id` and
`lead_id` are set. A future migration can fix the trigger and then the worker
can rely on it again.

### Still open

- Live dialing: needs a SIP trunk + outbound number, then implement the `sip`
  dialer and switch `CAMPAIGN_DIAL_MODE=sip`.
- Campaign "Edit" and "Clone" remain disabled.
- `room` mode exists but nobody answers; it is for plumbing tests only.