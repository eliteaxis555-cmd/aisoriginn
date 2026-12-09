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

## Important: campaigns are a separate process

The voice agent only handles calls. Campaigns are executed by the campaign
worker:

```bash
python -m campaigns.worker
```

Deploy both. If only the agent and dashboard run, campaigns stay queued and
never dial.
