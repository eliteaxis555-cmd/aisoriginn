# Vaani — voice agent console

The dashboard from *Telugu Voice Agent Platform — Product, UX, Backend and Database Plan*.
Next.js 15 (App Router) · TypeScript · Tailwind v4 · shadcn-style Radix primitives ·
Supabase Postgres/Auth/Storage · Recharts.

**It runs with zero configuration.** With no Supabase keys the app uses a bundled Telugu
real-estate dataset (5 campaigns, 78 calls, Telugu + English transcripts, appointments,
knowledge base, 30 days of usage) so every page is explorable immediately.

---

## 1. Run it

```bash
cd dashboard
npm install
npm run dev          # http://localhost:3000
```

Optional production check:

```bash
npm run build && npm start
```

No env file is needed for demo mode. Copy `.env.example` to `.env.local` only when you are
ready to connect Supabase.

---

## 2. Connect Supabase (live data)

1. Create a Supabase project (Postgres 15+).
2. **SQL Editor → New query**, paste and run, in this order:
   1. `supabase/migrations/0001_schema.sql`
   2. `supabase/migrations/0002_rls_and_functions.sql`
3. **Authentication → Providers** → enable Email (and Google if you want).
4. **Authentication → Users → Add user** to create the first account.
5. Copy the project URL and the **anon** key into `.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOi...
```

6. Sign in at `/login`. The workspace is gated by `src/middleware.ts`.
7. Create the organization. Either call the onboarding RPC from the SQL editor:

```sql
select public.bootstrap_organization('Sri Vaastu Realty', 'Asia/Kolkata');
```

…or sign up through the UI and insert the organization + owner membership. The RPC also seeds
default notification templates, Mon–Sat availability, six integration rows and a starter
Telugu agent with the built-in tools attached.

> `NEXT_PUBLIC_*` keys are safe in the browser. Never put the **service role** key in a
> `NEXT_PUBLIC_*` variable. It is only for the future worker/webhook process.

### What the data layer does

`src/lib/data/index.ts` exposes one typed function per page (`listCampaigns`, `getCall`,
`getDashboardSummary`, …). Each function checks `isSupabaseConfigured()`:

- **not configured** → returns the demo dataset (`src/lib/demo/data.ts`, server-only)
- **configured** → queries Supabase with the signed-in user's session, so RLS applies

That means pages, tables, filters and charts are identical in both modes. Aggregations are
computed in TypeScript today; move them to the `usage_daily` rollup (`aggregate_usage()`)
as data grows.

---

## 3. Routes

| Area | Routes |
| --- | --- |
| Auth | `/login`, `/reset`, `/mfa`, `/orgs`, `/invite/:token` |
| Home | `/overview` (range switch: today / 7d / 30d) |
| Campaigns | `/campaigns`, `/campaigns/new` (5-step wizard), `/campaigns/:id` (overview, leads, calls, settings, activity) |
| Leads | `/leads`, `/leads/import` (real CSV parse + validation), `/leads/:id` |
| Calls | `/calls`, `/calls/:id` (player, Telugu/English transcript, tool trace, review, cost) |
| Appointments | `/appointments` (list / week / month), `/appointments/settings` |
| Knowledge | `/knowledge` (documents, gaps, retrieval test), `/knowledge/:id` |
| Agents | `/agents`, `/agents/:id` (9-tab editor, publish flow, versions) |
| Reports | `/reports` (performance, funnel, cost, quality, appointments) |
| Settings | `/settings`, `/members`, `/numbers`, `/integrations`, `/api`, `/audit`, `/billing` |

Global search is **Ctrl/Cmd + K**. Sidebar collapse state persists in `localStorage`.
Light and dark themes are both defined as tokens in `src/app/globals.css`.

---

## 4. Structure

```
src/
  app/
    (auth)/            split-screen auth pages
    (app)/             sidebar shell + every workspace page
    globals.css        design tokens (colors, radii, typography)
  components/
    ui/                button, card, table, dialog, select, tabs, primitives…
    app/               sidebar, topbar, page header, data table, stat tile…
    charts/            Recharts wrappers
  lib/
    types.ts           domain model (mirrors the SQL schema)
    constants.ts       status vocabulary, labels and tones
    data/index.ts      the single data-access surface (demo ⇄ Supabase)
    demo/data.ts       seeded Telugu real-estate dataset
    supabase/          server client, browser client, env guard
    format.ts          dates, currency, duration, phone masking
supabase/migrations/   0001_schema.sql, 0002_rls_and_functions.sql
```

### Design rules applied

- Telugu always renders in **Noto Sans Telugu at line-height 1.7**, never truncated mid-glyph.
- Status is never color-only: every badge has a text label.
- Phone numbers are masked for the `viewer` role in the UI **and** by the
  `leads_masked` / `calls_masked` database views.
- Destructive actions (stop campaign, cancel appointment) state the consequence; stopping a
  campaign requires typing its name.
- Every list has search, filters, an empty state with a next action, and a pagination footer.
- Loading uses skeletons; the workspace has an error boundary with a retry.

---

## 5. Live mode and the agent API

With `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `.env.local`,
the same pages read your real project. Session cookies are refreshed in
`src/middleware.ts`; `/api/agent/*` is excluded from the browser gate.

Agent-facing endpoints (server-side, secret auth, service-role data access):

| Endpoint | Purpose |
| --- | --- |
| `GET /api/agent/v1/config` | prompt, first message, disclosure, voice settings, enabled tools |
| `GET /api/agent/v1/lead-context?lead_id=&call_id=` | lead, qualification, variables, previous calls |
| `POST /api/agent/v1/events` | `call.started`, `call.ended`, `turn` |

`GET /config` also returns the decrypted provider keys saved in
**Settings → Provider keys** (Groq, Soniox, Cartesia, LiveKit). Keys are AES-256-GCM
encrypted at rest in `organizations.settings`; only the last four characters are shown in
the UI. The agent prefers these over `.env`, so keys can be rotated without a redeploy.

`POST /events` writes the call row, every transcript turn, the summary, extracted
fields and cost, then updates the lead's qualification and status. Every event is
idempotent through `webhook_events (source='agent')`.

Provision an agent secret:

```bash
node --env-file=.env.local scripts/provision-agent.mjs
```

The Python side is documented in `../PLATFORM_INTEGRATION.md`.

### Verified on the live project

- `scripts/smoke-supabase.mjs` — RLS insert/update/delete, qualification and tags
  classification, duplicate phone rejection, `lead_imports` lifecycle.
- `scripts/smoke-dashboard.mjs` — signs in, renders 17 authenticated routes, and
  confirms the Telugu transcript renders on a live call.
- `../scripts/test_platform_client.py` — agent → dashboard config, lead context,
  `call.started`, `call.ended` with Telugu turns.

## 6. Deliberately not built yet

- **Campaign engine is integrated.** The Python worker in `../campaigns/` is adapted from
  Dograh's campaign scheduling code (BSD-2; see `../NOTICE`). Start / pause / resume / stop
  persist, and the worker claims leads, respects concurrency and calling windows, retries
  failures and completes idle campaigns. It runs in **dry-run** mode until a SIP trunk is
  connected, so call rows are created but no phone is dialed.
- **Voice pipeline settings are applied** (STT, LLM, TTS, sensitivity, interruptions, max
  call length). Silence-timeout message, voicemail detection, end-call phrases and transfer
  are not wired yet.
- **Tool endpoints are not wired yet** (availability, booking, knowledge search). The schema,
  `book_appointment()`, `get_available_slots()` and `match_chunks()` are ready.
- **File processing and embeddings are not implemented.** Knowledge upload creates UI state
  only; `kb_chunks.embedding` and `match_chunks()` are ready for the worker.
- Notification sending, calendar OAuth and billing are UI shells.

## 7. Running the campaign worker

```powershell
# from the repository root, next to the voice agent
.venv\Scripts\python.exe -m campaigns.worker
```

Required in the root `.env`: `CAMPAIGN_SUPABASE_URL`, `CAMPAIGN_SUPABASE_SERVICE_KEY`
(copy from `dashboard/.env.local`). Optional: `CAMPAIGN_DIAL_MODE=dry_run|room|sip`,
`CAMPAIGN_ORG_CONCURRENCY`, `CAMPAIGN_RATE_LIMIT_PER_SECOND`, `CAMPAIGN_POLL_SECONDS`.

Smoke tests:

```powershell
.venv\Scripts\python.exe -m pytest tests\test_campaign_engine.py -q
.venv\Scripts\python.exe scripts\campaign_smoke.py
```

## 8. Next steps

1. Import your real leads (CSV) and create the first campaign.
2. Wire the tool endpoints: availability, booking, knowledge search.
3. Connect a SIP trunk and implement the `sip` dialer, then set `CAMPAIGN_DIAL_MODE=sip`.
