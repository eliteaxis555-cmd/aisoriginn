# Deploying Vaani to Render

Three services are required. Do not skip the campaign worker.

| Service | Render type | Runtime | What it does |
|---|---|---|---|
| `vaani-dashboard` | Web Service | Node 20 | Next.js UI + API |
| `vaani-voice-agent` | Background Worker | Docker | LiveKit Telugu agent |
| `vaani-campaign-worker` | Background Worker | Python 3.11 | Campaign queue, retries, completion |

Background workers require a **paid instance type** on Render (Starter or higher).
The free plan only covers web services and they spin down when idle.

---

## Option A — Blueprint (recommended)

The repo contains `render.yaml`, so Render can create all three services at once.

1. Push the repo to GitHub.
2. Render Dashboard → **New** → **Blueprint**.
3. Connect the repository and branch.
4. Render reads `render.yaml` and asks for the `sync: false` values.
5. Fill them in (tables below) and click **Apply**.
6. Wait for:
   - dashboard build (`npm ci && npm run build`),
   - agent Docker build (about 10 minutes; image is ~1.5 GB),
   - campaign worker pip install (fast).

### Secrets to fill

**Dashboard**
| Key | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<project>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role key (server only) |
| `LIVEKIT_URL` | `wss://<project>.livekit.cloud` |
| `LIVEKIT_API_KEY` | LiveKit API key |
| `LIVEKIT_API_SECRET` | LiveKit API secret |
| `SECRETS_ENCRYPTION_KEY` | 32-byte base64, e.g. `openssl rand -base64 32` |

**Voice agent**
| Key | Value |
|---|---|
| `LIVEKIT_URL` | same as dashboard |
| `LIVEKIT_API_KEY` | same |
| `LIVEKIT_API_SECRET` | same |
| `PLATFORM_AGENT_ID` | agent UUID from the dashboard |
| `PLATFORM_AGENT_SECRET` | per-agent secret (`node dashboard/scripts/provision-agent.mjs`) |
| `GROQ_API_KEY` | Groq key |
| `SONIOX_API_KEY` | Soniox key |
| `CARTESIA_API_KEY` | Cartesia key |
| `CARTESIA_VOICE_ID` | Cartesia voice ID |

`PLATFORM_BASE_URL` is set automatically from the dashboard service host.
`core/platform.py` adds `https://` when Render supplies a bare hostname.

**Campaign worker**
| Key | Value |
|---|---|
| `CAMPAIGN_SUPABASE_URL` | same Supabase URL |
| `CAMPAIGN_SUPABASE_SERVICE_KEY` | same service role key |

The rest (`CAMPAIGN_DIAL_MODE=dry_run`, concurrency, poll interval) is already in
`render.yaml`.

---

## Option B — Manual services

### 1. Dashboard (Web Service)

- **Root Directory:** `dashboard`
- **Runtime:** Node
- **Build Command:** `npm ci && npm run build`
- **Start Command:** `npm start`
- **Health Check Path:** `/login`
- **Node version:** set `NODE_VERSION=20`

Environment variables: the dashboard list above.

### 2. Voice agent (Background Worker, Docker)

- **Runtime:** Docker
- **Dockerfile Path:** `./Dockerfile`
- **Docker Build Context:** `.` (repo root)
- **Start Command:** leave empty; the Dockerfile uses `python agent.py start`

Environment variables: the agent list above.

> Do **not** deploy the agent as a native Python service. It needs PortAudio
> (`libportaudio2`), which the Dockerfile installs. Native Render builds cannot
> `apt-get install` it, and `sounddevice` will fail to import.

### 3. Campaign worker (Background Worker, Python)

- **Runtime:** Python
- **Build Command:** `pip install -r requirements.campaigns.txt`
- **Start Command:** `python -m campaigns.worker`
- **Python version:** `PYTHON_VERSION=3.11.9`

Environment variables: the campaign list above.

---

## Post-deploy checks

1. Open `https://vaani-dashboard.onrender.com/login`.
2. Agent logs should show the worker registering:
   ```
   registered worker
   ```
3. Campaign worker logs should show:
   ```
   campaign.worker_started  mode=dry_run ...
   ```
4. In the dashboard, create a small test campaign, click **Start campaign**.
   The campaign worker should create call rows within a few seconds (dry-run).
5. For a real conversation test: **Agents → Priya → Test → Start test call**.

---

## Important notes

- **`PLATFORM_BASE_URL`**: with the Blueprint it comes from the dashboard host
  automatically. If you rename the dashboard service, update
  `render.yaml` and redeploy the agent.
- **Secrets**: `SUPABASE_SERVICE_ROLE_KEY`, `CAMPAIGN_SUPABASE_SERVICE_KEY`,
  `PLATFORM_AGENT_SECRET` and provider keys are server-only. Never put them in
  `NEXT_PUBLIC_*`.
- **Redeploy after changing `NEXT_PUBLIC_*`**: Next.js bakes those at build time.
- **Dry run**: campaigns create real queue/call rows but do not dial phones until
  a LiveKit SIP trunk is connected and `CAMPAIGN_DIAL_MODE=sip`.
- **Dashboard spin-down**: on a free web plan the dashboard sleeps. The agent
  still works, but the first call's config fetch can be slow. Use Starter for
  production.
- **Agent image size**: ~1.55 GB because of ONNX Runtime and LiveKit local
  inference. That is expected; Render caches layers between deploys.

---

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `PortAudio library not found` | Agent deployed as native Python | Use the Dockerfile |
| `No module named 'livekit.plugins.silero'` | Old requirements | Use `requirements.lock.txt` / Docker |
| Agent starts then disconnects | Bad `LIVEKIT_*` | Recheck LiveKit project keys/URL |
| Agent joins but no audio | Provider key/credit | Check Groq / Soniox / Cartesia |
| Campaigns stay `running`, no calls | Campaign worker not deployed or crashed | Check its logs; it is a separate service |
| Campaign worker logs `CAMPAIGN_SUPABASE_URL required` | Missing env | Add the Supabase URL + service key |
| Dashboard 502 | Build/health check failed | Check build logs; health path is `/login` |
| `fromService` error in Blueprint | Dashboard service renamed | Update `render.yaml` service name |
