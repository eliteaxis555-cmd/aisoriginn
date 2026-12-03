# Voice agent ↔ dashboard integration

The Python agent is now a client of the Vaani dashboard API. It never talks to
Supabase directly: it authenticates with a per-agent secret and the dashboard
resolves the organization server-side.

## Flow

```
LiveKit dispatch (room metadata: call_id, lead_id, campaign_id)
        │
        ▼
agent entrypoint ──► GET  /api/agent/v1/config          (prompt, greeting, voice, tools)
        │        ──► GET  /api/agent/v1/lead-context   (name, budget, project, past calls)
        │        ──► POST /api/agent/v1/events         (call.started)
        ▼
   conversation (STT → LLM → TTS, unchanged)
        ▼
   call ends ──────► POST /api/agent/v1/events         (call.ended: turns, facts, outcome)
        ▼
dashboard: live call, transcript, extracted fields, lead status
```

Everything is **best-effort**: if the dashboard is down, the call continues and
the agent only logs a warning. `PLATFORM_ENABLED=false` disables it completely.

## 1. Provision the agent secret

From `dashboard/`:

```bash
node --env-file=.env.local scripts/provision-agent.mjs
```

This inserts a SHA-256 hash into `agent_credentials`, writes
`PLATFORM_AGENT_ID` / `PLATFORM_AGENT_SECRET` into `../.env`, and prints the agent
name. Rotate by inserting a new row and revoking the old one.

## 2. Configure the agent

`.env` (already written by the script):

```env
PLATFORM_ENABLED=true
PLATFORM_BASE_URL=http://localhost:3000
PLATFORM_AGENT_ID=<uuid>
PLATFORM_AGENT_SECRET=<secret>
PLATFORM_FROM_NUMBER=+918065432100
```

For a deployed agent, set `PLATFORM_BASE_URL` to your public dashboard URL.

## 3. Dispatch metadata

Put the identifiers on the LiveKit job/room metadata when dispatching:

```json
{ "call_id": "<uuid>", "lead_id": "<uuid>", "campaign_id": "<uuid>" }
```

`core/platform.py` reads `ctx.job.metadata` first, then `ctx.room.metadata`, then
falls back to `PLATFORM_CALL_ID` / `PLATFORM_LEAD_ID` env vars.

If `call_id` is omitted, the dashboard creates the call keyed by the room name,
so the transcript still lands correctly.

## 4. Test without a phone call

```bash
.venv\Scripts\python.exe scripts\test_platform_client.py
```

Set `PLATFORM_TEST_LEAD_ID` to a lead UUID first. The script fetches config and
lead context, posts `call.started`, then posts a `call.ended` with Telugu turns,
and prints the resulting call id. Verified against the live project.

## What is applied from the dashboard today

- **System prompt** replaces the built-in prompt (`instructions_override`).
- **First message** is spoken through Cartesia TTS. The pre-recorded WAV greeting is disabled.
- **Voice pipeline** is applied: STT provider/model/language, LLM model/temperature/max tokens,
  TTS voice/speed, turn sensitivity, interruptions and maximum call length.
- **Provider keys** saved in Settings → Provider keys (Groq, Soniox, Cartesia, LiveKit) are
  decrypted server-side and preferred over `.env`.
- **Call events** create/complete the call row and write every turn, so the
  dashboard shows the conversation, summary, extracted fields, cost and lead status.

Not yet applied: silence-timeout message, voicemail detection, end-call phrases, transfer,
custom tools and knowledge retrieval (agreed later).

## Idempotency

Every event carries `idempotency_key`. The dashboard stores it in
`webhook_events (source='agent')` and returns `{ duplicate: true }` on replay, so
a retried `call.ended` can never double-write turns or double-count a call.
