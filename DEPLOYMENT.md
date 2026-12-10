# Deploying the voice agent

> Deploying on Render? Use **`RENDER_DEPLOY.md`** — it covers the dashboard web
> service, the voice agent worker, and the campaign worker together.

The agent is a **long-running LiveKit worker**, not a web server. It registers
with LiveKit over outbound WebSocket and waits for calls. It does not need an
open inbound port.

## Why the old deployment failed

`requirements.txt` was stale. It pinned `livekit-agents==0.12.16` and the 0.12
plugins, while `agent.py` uses the 1.x API (`AgentSession`,
`PreemptiveGenerationOptions`, `WorkerOptions`). It was also missing
`livekit-plugins-silero`, which `agent.py` imports for VAD.

A fresh server install therefore failed in one of two ways:

- pip resolved an old stack, then the agent crashed on import; or
- `ModuleNotFoundError: No module named 'livekit.plugins.silero'`.

Both are fixed now:

- `requirements.txt` pins the tested 1.8.x stack.
- `requirements.lock.txt` is the exact working set (including transitive
  dependencies) and is what the Dockerfile installs.
- Python is pinned to **3.11** (`runtime.txt`, `.python-version`).

## Option A — Docker (recommended)

```bash
docker build -t vaani-agent .
docker run --env-file .env --restart unless-stopped vaani-agent
```

The image:

- uses `python:3.11-slim`,
- installs PortAudio / libsndfile / FFmpeg (needed by `sounddevice` and `av`),
- installs `requirements.lock.txt`,
- pre-downloads Silero VAD with `python -m livekit.agents download-files`,
- starts with `python agent.py start` (not `dev`).

## Option B — bare server (systemd / supervisor)

```bash
python3.11 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install -r requirements.lock.txt
python -m livekit.agents download-files
python agent.py start
```

Keep it alive with systemd or supervisor. Do not use `dev` in production.

## Required environment variables

```bash
# LiveKit
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=...
LIVEKIT_API_SECRET=...

# Dashboard integration (recommended)
PLATFORM_ENABLED=true
PLATFORM_BASE_URL=https://your-dashboard.example.com
PLATFORM_AGENT_ID=<agent uuid>
PLATFORM_AGENT_SECRET=<per-agent secret>

# Provider keys — either here or in the dashboard (Settings → Provider keys)
GROQ_API_KEY=...
SONIOX_API_KEY=...
CARTESIA_API_KEY=...
CARTESIA_VOICE_ID=...
```

When `PLATFORM_ENABLED=true`, the agent prefers the keys and pipeline settings
saved in the dashboard, so you can rotate them without redeploying.

## Success check

After start, the log should show the worker registering and then waiting:

```
registered worker
...
worker registered
```

Then start a test call from **Agents → Priya → Test → Start test call**. The
log should show:

```
platform.context_loaded
stt.provider_selected   provider=soniox ...
llm.provider_selected   provider=groq ...
tts.provider_selected   provider=cartesia ...
agent.greeting_start    mode=tts
```

## Common errors

| Error | Cause | Fix |
|---|---|---|
| `No module named 'livekit.plugins.silero'` | Old requirements | Install `requirements.lock.txt` |
| `ImportError: cannot import name 'PreemptiveGenerationOptions'` | `livekit-agents` 0.12.x | Use the pinned 1.8.x stack |
| `OSError: PortAudio library not found` | Missing system lib | `apt install libportaudio2` (already in Dockerfile) |
| `ModuleNotFoundError: No module named 'tzdata'` | Windows/Linux zoneinfo | Already pinned in requirements |
| Agent registers then disconnects | Wrong `LIVEKIT_*` keys or URL | Recheck LiveKit project credentials |
| Agent joins but no audio | Provider key invalid or out of credits | Check dashboard provider keys |
| Greeting is the built-in "మీకు ఏ ప్రాంతంలో ఇల్లు కావాలి?" | Dashboard config did not load, so `GREETING_TEXT` was used | Run `python scripts/check_platform.py`; check the `platform.config_missing_using_defaults` log |
| Call row appears but stays "live" with no details | `call.ended` never reached the dashboard (URL, secret, or old dashboard build) | Open Settings → System health on the deployed dashboard; redeploy from the latest commit |

## Google Cloud notes

- The **dashboard** can run on Cloud Run, but `/api/agent/v1/*` must be
  reachable from the agent. Either allow unauthenticated invocations on the
  service (the app has its own login) or send a Google ID token. A 403 from
  Cloud Run looks exactly like "config did not load".
- The **agent** is a long-running LiveKit worker, not a web service. Run it on a
  GCE VM, GKE, or a Cloud Run service with `min-instances=1`, CPU always
  allocated, and no request timeout. A request-driven Cloud Run instance can be
  frozen or scaled to zero and will drop the LiveKit WebSocket.
- `PLATFORM_BASE_URL` must be the **public** dashboard URL, not `localhost` and
  not an internal container address.
- After deploying, run this on the agent host:

```bash
python scripts/check_platform.py
```

It prints the exact agent, first message, voice and model the call will use, or
the reason the config failed. The agent log should contain
`platform.config_loaded`; if it contains
`platform.config_missing_using_defaults`, the greeting will be the built-in
default and the dashboard never received the call details.

## Debugging a Google Cloud deployment

Set these once so the commands below are copy-paste:

```bash
PROJECT=your-project-id
REGION=asia-south1
DASHBOARD=vaani-dashboard
AGENT=vaani-agent
```

**1. Is the dashboard healthy and public?**

```bash
DASH_URL=$(gcloud run services describe $DASHBOARD --region=$REGION --format='value(status.url)')
curl -i "$DASH_URL/api/health"
```

`200 {"ok":true,"db":true,...}` is good. `503` means the dashboard cannot reach
Supabase. `403` means Cloud Run IAM is blocking you (see step 2).

**2. Can the agent reach the dashboard?**

Cloud Run requires authentication by default. The agent only sends its own
secret, so you must allow unauthenticated invocations on the dashboard (the app
has its own login):

```bash
gcloud run services add-iam-policy-binding $DASHBOARD \
  --region=$REGION \
  --member=allUsers \
  --role=roles/run.invoker
```

Then test the exact endpoint the agent uses:

```bash
curl -i "$DASH_URL/api/agent/v1/config?agent_id=$PLATFORM_AGENT_ID" \
  -H "Authorization: Bearer $PLATFORM_AGENT_SECRET"
```

- `200` + JSON → the agent will load the dashboard greeting.
- `401` → wrong `PLATFORM_AGENT_SECRET` (must match `agent_credentials`).
- `404` → the dashboard uses a different Supabase project / agent id.
- `403` → IAM is still blocking; repeat step 2.

**3. Run the diagnostic on the agent host**

On a GCE VM (or `docker exec` / `gcloud compute ssh`):

```bash
python scripts/check_platform.py --send-test-event
```

It prints the loaded agent, first message, voice, model, keys, and the result of
a test `call.started`/`call.ended`. A `403`/`401`/connection error here is the
same error the real call hits.

**4. Read the agent logs**

```bash
gcloud logging read \
  'resource.type="cloud_run_revision" AND resource.labels.service_name="'$AGENT'"' \
  --limit=100 --format='value(textPayload)'
```

Look for:

| Log line | Meaning |
|---|---|
| `platform.config_loaded ... first_message_source=dashboard` | Correct config |
| `platform.config_missing_using_defaults` | Config failed → built-in greeting |
| `platform.event_attempt_failed` / `platform.event_failed` | Call record could not be saved |
| `403` / `401` near the platform URL | Cloud Run IAM / wrong secret |

**5. Keep the agent alive**

The agent is a WebSocket worker. On Cloud Run it must not be request-driven:

```bash
gcloud run services update $AGENT \
  --region=$REGION \
  --min-instances=1 \
  --no-cpu-throttling \
  --timeout=3600
```

A request-driven instance can be frozen between requests and drop the LiveKit
connection. A GCE VM or GKE deployment is simpler and recommended.

**6. Dashboard version**

`/api/health` returns the Cloud Run revision, so you can confirm the latest
build is live. If `call.ended` still leaves rows "live", redeploy the dashboard
from the latest commit — the integer `avg_response_ms` bug was fixed in
`762d6ee`.

## Client demo app (`demo/`, deploy to Vercel)

The client demo is a **standalone Next.js app** in its own top-level folder, not
part of the dashboard. Send clients the demo URL instead of an app link: no
login, no navigation, one **Talk to Priya** button that starts a real browser
call.

```
demo/
├── app/page.tsx            landing page
├── app/demo-call.tsx       LiveKit room client (relay first, direct fallback)
├── app/api/token/route.ts  public token endpoint
├── lib/server.ts           Supabase + LiveKit server helpers
├── middleware.ts           optional Origin allowlist + CORS
└── .env.example
```

Deploy to Vercel:

1. Push this repo to GitHub (already done).
2. Vercel → **Add New → Project**, import the repo, set **Root Directory** to
   `demo`, framework Next.js.
3. Add the env vars from `demo/.env.example` (Supabase service role, LiveKit
   key/secret, `DEMO_AGENT_ID`, optional `DEMO_ACCESS_CODE`).
4. Deploy. The root URL is the demo page; `/api/token` mints the room.

Locally: `cd demo && npm install && npm run dev` → http://localhost:3001
(the dashboard keeps port 3000).

Safety:

- The token endpoint can only start a call with `DEMO_AGENT_ID` (Priya). A
  shared link cannot reach other agents.
- Calls are created with `is_test = true`, so they never enter campaign
  reports and are never called back.
- Limits: one call per `DEMO_COOLDOWN_SECONDS` (60) and `DEMO_CALLS_PER_HOUR`
  (6) per IP, plus `DEMO_DAILY_CALL_LIMIT` (200). The call hard-stops at
  `DEMO_MAX_CALL_SECONDS` (240).
- `DEMO_ALLOWED_ORIGINS` restricts which browser origins may request a token.

Rate limiting is in-memory per Vercel instance; the daily cap is the backstop.

## How calls end

There is no transcript keyword matching for "no". Two mechanisms close a call:

1. **Every field is collected.** When the policy returns `handoff`, the agent
   speaks one closing sentence ("details noted, our agent will call you to
   schedule…") and ends the session. This is state-driven (an empty field list),
   so it cannot loop.
2. **The model decides to close.** The prompt says: if the caller refuses, is
   frustrated, or asks to stop, apologise, say goodbye, and end the reply with
   `<<END>>`. That marker is stripped by `pipeline/end_marker.py` before TTS,
   so it is never spoken, and the agent hangs up after the goodbye finishes.

The only hardcoded end is an explicit opt-out ("stop calling / కాల్ చేయవద్దు"),
which writes `do_not_call` and uses a fixed, unambiguous farewell.

Why the agent used to re-ask answered questions, and what changed:

- The dynamic "lead context" is now inserted **before** the caller's message
  (and the rules say never to re-ask a Known fact), instead of trailing the
  whole prompt where it was easy to under-weight.
- Missing fields are computed from the same facts the model is shown, so
  speculative (partial-transcript) facts can no longer make the prompt
  contradict itself.
- `sync_rolling_chat_ctx` now reads `Agent.chat_ctx()`. The old code read the
  private `_chat_ctx` (the last committed state), so rolling the history
  between turns could drop the newest exchange.
- History window raised from 2 to 10 exchanges.
- Preemptive generation is unchanged for every agent. Earlier this fix
  disabled it for custom agents; that changed the live pipeline, so it was
  reverted. Priya and custom agents both keep their existing settings.

### Latency

None of the above adds a network call or an await on the turn path:
`build_dynamic_context` measured at ~7 µs/call, the marker filter at ~0.2 ms for
a full reply, and the `chat_ctx` read is in-process. `sync_rolling_chat_ctx`
stays an async task, never awaited inline.

Set `behavior.closing_message` on an agent to customise the closing sentence.

## Cost per minute

`scripts/cost_report.py` reads the real `calls.usage` JSONB and prints tokens,
characters and cost per minute:

```bash
python scripts/cost_report.py --days 30
python scripts/cost_report.py --days 30 --agent Priya --csv calls.csv
```

It skips failed/stale rows and calls with implausible TTS characters. Prices
come from `PRICE_*` environment variables (see `.env.example`). With the
defaults (Qwen3-32B, Cartesia, Soniox, LiveKit) a measured Priya call is about
**$0.025/minute**; Cartesia characters are ~80% of that, the LLM is ~5%.

**Qwen prompt caching does not exist on Groq.** Caching is only available for
`openai/gpt-oss-20b`, `gpt-oss-120b` and `gpt-oss-safeguard-20b`, so
`cached_tokens` will stay 0 and input is billed at the full rate. Moving to
`openai/gpt-oss-120b` gives a 50% cached-input discount and is cheaper per
input token than Qwen, if the Telugu quality holds.

## Important: campaigns are a separate process

The voice agent only handles calls. Campaigns are executed by the campaign
worker:

```bash
python -m campaigns.worker
```

Deploy both. If only the agent and dashboard run, campaigns stay queued and
never dial.
