# Telugu Voice Agent — Phase 1

> LiveKit + Soniox STT + Groq GPT-OSS 20B + Cartesia TTS  
> Real-estate lead qualification in Telugu

---

## Project Structure

```
telugu-voice-agent/
├── agent.py                    ← Main entry point (LiveKit agent)
├── requirements.txt            ← Top-level runtime dependencies (livekit 1.8.x)
├── requirements.lock.txt       ← Exact working set for deployment
├── Dockerfile                  ← Production image (Python 3.11 + system audio libs)
├── DEPLOYMENT.md               ← Server/Docker deployment guide
├── .env.example                ← Copy to .env and fill API keys
├── core/
│   ├── session.py              ← Session state: facts, turn_id, transcripts
│   ├── turn_detector.py        ← Soniox STT endpointing → turn gate
│   ├── interruption.py         ← 9-step interruption recovery sequence
│   └── playback.py             ← Audio playback with stale-chunk guard
├── pipeline/
│   ├── normalizer.py           ← Two-buffer normalization + fact extraction
│   ├── policy.py               ← Response policy (Python vs LLM decision)
│   └── context.py              ← LLM context builder (rolling history + facts)
├── providers/
│   ├── stt.py                  ← Soniox STT wrapper
│   ├── llm.py                  ← Groq streaming LLM wrapper
│   └── tts.py                  ← Cartesia streaming TTS wrapper
├── audio/
│   └── greeting.py             ← WAV greeting player (separate from TTS)
├── telemetry/
│   └── latency.py              ← T0–T6 per-stage latency tracker
└── tests/
    ├── test_turn_detection.py  ← Phase 1 exit check: turn gate
    ├── test_interruption.py    ← Phase 1 exit check: interruption
    └── test_normalization.py   ← Phase 1 exit check: normalization
```

---

## Setup

### 1. Install dependencies

```bash
# exact tested set (recommended, especially on a server)
pip install -r requirements.lock.txt
```

Requires **Python 3.11**. For Docker/systemd deployment see `DEPLOYMENT.md`.

### 2. Configure environment

```bash
cp .env.example .env
# Set GROQ_API_KEY and the other provider keys in .env.
# Never commit .env.
```

### 3. Verify Groq prompt caching and latency

```bash
python scripts/test_groq_prompt_cache.py --runs 3
```

This sends sequential requests with an identical system-prompt prefix and reports
cached input tokens, cache-hit rate, first output time, and total request latency.
The first request is the cold baseline. If the production system prompt is below
Groq's model-specific cache threshold, run `--synthetic-prefix` only to verify
provider-side cache accounting. Do not pad the production prompt just to manufacture
cache hits.

### 4. Prepare the greeting WAV

```bash
mkdir assets
# Convert your greeting audio to the required format:
ffmpeg -i your_greeting.mp3 -ar 16000 -ac 1 -sample_fmt s16 assets/greeting.wav
```

### 5. Run Phase 1 tests

```bash
pytest tests/ -v
```

All 7 test checklist items from the master plan must pass before proceeding.

### 6. Run the agent

```bash
# Development mode (connects to LiveKit Sandbox/Playground for live voice testing):
python agent.py dev

# Production worker mode:
python agent.py start
```

### 7. Test Offline Simulation (No call or mic needed)

```bash
# Automated 3-turn qualification test in Telugu:
python scripts/test_call_simulation.py

# Interactive terminal conversation (type Telugu/English):
python scripts/test_call_simulation.py --interactive
```

### 8. View & Export Call Logs

All calls (live and simulated) are permanently stored in the `call_logs/` folder in structured JSON, readable TXT transcript, and JSONL master index.

```bash
# Display summary table of all recorded calls:
python scripts/view_call_logs.py

# View full dialogue transcript of the most recent call:
python scripts/view_call_logs.py --latest

# View a specific call by Session ID:
python scripts/view_call_logs.py --id <SESSION_ID>

# Export all call metrics to CSV for Excel:
python scripts/view_call_logs.py --export-csv
```

---

## Async LLM Fact Extraction

Regex is still the fast path (instant, deterministic). A small Groq JSON-mode
call fills its gaps in the background so unusual Telugu/Tanglish answers do not
cause the agent to repeat the same question.

How the latency budget works:

- **Preemptive generation starts from the partial transcript.** The preemptive
  flow itself is untouched (same stable partial, same Groq call, same
  scheduling). Only the partial-vs-final comparison is hybrid:
  - simple qualification answer + identical explicit facts → keep the early
    reply (filler words, “um”, repetitions do not force a rewrite);
  - question, personal talk, negation, condition, correction, or changed fact →
    fall back to the original word-for-word check and regenerate from the
    **full** transcript if needed.
  - This is installed as a narrow replacement for LiveKit's
    `_transcripts_equivalent` at entrypoint; it does not change how preemptive
    generation is produced or played.
- Partial transcripts are scanned with the same instant regex, and those
  speculative facts are injected into the in-flight preemptive LLM call by
  `Agent.llm_node()`. The reply therefore asks the correct next question without
  waiting for the final transcript.
- **Zero wait on the reply path by default** (`LLM_EXTRACTION_GRACE_MS=0`). The
  background Groq extraction still runs and merges its result for the next turn.
- The LLM writes every normal reply. There are no scripted qualification replies;
  the only fixed lines are the opt-out/goodbye safety path.
- The LLM context is injected at request time, not by mutating the turn context,
  so LiveKit's preemptive generation is never invalidated.
- Safety net: after `MAX_FIELD_CLARIFICATIONS` identical attempts, the field is
  skipped and the call moves on instead of looping forever.

```bash
# Disable without touching code
LLM_EXTRACTION_ENABLED=false

# 0 = never block the reply (recommended). Raise only if you accept the wait.
LLM_EXTRACTION_GRACE_MS=0
LLM_EXTRACTION_TIMEOUT_MS=2500

# Per-call isolation / concurrency
LLM_EXTRACTION_MAX_INFLIGHT=2
```

Every extraction is evidence-grounded: a field is accepted only if the model
quotes the caller's exact words and the quote is actually present. Values are
canonicalized from the quote (e.g. `విజాగ్` → Visakhapatnam, `50 లక్షలు` →
₹5,000,000), so a model geography/number mistake cannot poison the lead.

Per-turn observability in the call log:

```
llm_extraction_used        true/false
llm_extraction_ms          background call duration
llm_extraction_wait_ms     time actually spent on the reply path
llm_extraction_fields      fields accepted
llm_extraction_rejected    fields rejected by validation
```

---

## Phase 1 Exit Checklist

Before moving to Phase 2, all of these must pass:

- [ ] Short pause does NOT trigger premature response
- [ ] Partial text does NOT commit a budget or fire an LLM call
- [ ] Raw and normalized text are separately inspectable in logs
- [ ] A genuine caller interruption stops stale audible output
- [ ] Noise/backchannel false interruption is logged (not acted upon)
- [ ] Per-stage latency timestamps (T0–T6) collected in every call
- [ ] Exact package versions + event names are pinned (see `requirements.txt`)

---

## Key Design Rules (from Master Plan)

| Rule | Enforced In |
|---|---|
| Partials never trigger pipeline | `turn_detector.py` |
| Raw transcript is immutable | `normalizer.py` → `session.commit_turn()` |
| Turn ID advances BEFORE pipeline starts | `turn_detector._emit_turn_complete()` |
| Audio stops BEFORE LLM cancelled | `interruption.py` steps 3→4→5 |
| WAV greeting uses NO LLM or TTS | `greeting.py` + `agent.py` |
| Fillers are OFF until timing verified | `playback.play_filler()` (stubbed) |
| All facts committed only after TURN_COMPLETE | `pipeline/policy.py` |

---

## What Is Deferred to Phase 2

- Telugu-aware pause classification (advanced turn tuning)
- Backchannel/noise/filler ML classifier
- Full Telugu number parser (word-based amounts beyond basic patterns)
- Date parsing, negation, confidence scoring
- WAV playback hardening and dynamic fillers
- CRM integration and context compaction
- Streaming optimization (chunk size, buffering)

---

## Pinned SDK Versions

| Package | Version | Notes |
|---|---|---|
| `livekit-agents` | 0.12.16 | Event names verified |
| `livekit-plugins-soniox` | 0.12.5 | `SpeechEventType.FINAL_TRANSCRIPT` confirmed |
| `livekit-plugins-cartesia` | 0.12.5 | `.synthesize()` streaming confirmed |
| `soniox` | 2.1.0 | Telugu + English code-switching |
| `groq` | 0.11.0 | OpenAI-compatible streaming |
| `cartesia` | 1.4.1 | `sonic-multilingual` model |
