# Latency settings — Telugu voice agent

Every knob that affects time-to-first-audio, where it lives, and what was
measured on real Telugu audio. Last updated 2026-12-06.

---

## 1. Three config layers

| Layer | Location | Scope |
|---|---|---|
| Process env | `.env` on the agent machine | VAD, endpointing, preemptive, chunking, retries |
| Dashboard DB | `agents.stt / llm / tts / behavior` | model, voice, temperature, max tokens, prompt |
| Code defaults | `agent.py` (`build_session`) | fallbacks when neither of the above sets a value |

Dashboard wins for model/voice/temperature/max_tokens. Env wins for VAD,
turn detection and endpointing.

> `.env` used to contain every key twice (pasted twice). It was deduplicated
> on 2026-12-06. A backup is at `%TEMP%\livekit_env_backup_before_latency.env`.

---

## 2. Soniox STT (the EOU source)

`agent.py` → `providers/soniox_v6.py`

| Setting | Value | Why |
|---|---|---|
| `SONIOX_MODEL` | `stt-rt-v6` | v5 is deprecated (removed 2026-12-15) and slower |
| `SONIOX_ENDPOINT_DELAY_MS` | `800` | Hard ceiling; Soniox allowed range is 500–3000 |
| `SONIOX_ENDPOINT_SENSITIVITY` | `0.6` | More likely to commit a finished Telugu thought |
| `SONIOX_ENDPOINT_LATENCY_LEVEL` | `3` | Most aggressive; measured fastest |
| `SONIOX_AGENT_TEXT_INPUT` | `true` | Sends the agent's own reply back to Soniox |
| `SONIOX_ALLOW_V5` | `false` | Safety: a saved dashboard draft cannot pin v5 |

`stt-rt-v6` + agent text input is implemented in `providers/soniox_v6.py` as a
subclass of the official plugin. The installed plugin (1.8.x and even 1.9.1)
does not expose `enable_agent_text_input`, so the start frame is rebuilt with
that flag and `agent_text` messages are queued on the plugin's existing text
frame path. Failures are swallowed and can never break TTS.

### Measured endpoint latency (Telugu TTS audio, 16 kHz, 2 trials)

Time from last speech sample to Soniox `<end>`:

| Profile | Statement (2.2 s) | Short reply (1.8 s) |
|---|---:|---:|
| v5 default (2000 ms, no tuning) | 773 ms | timeout |
| v5 tuned (800 / 0.3 / L2) | 414 ms | 2020 ms |
| v6 default | 709 ms | timeout |
| v6 (800 / 0.3 / L2 + agent text) | 1288 ms | 1325 ms |
| **v6 (800 / 0.6 / L3 + agent text)** | **348 ms** | **60 ms** |
| v6 (500 / 0.6 / L3 + agent text) | 365 ms | 120 ms |

The recommended 0.3 / level 2 profile from the Soniox docs was **slower** than
level 3 on Telugu. Level 3 + sensitivity 0.6 is the profile shipped here.

With agent text disabled the same statement took **1918 ms** instead of
1208 ms (level 2 / 0.3), so the agent-text feed is a real speed + accuracy win.

---

## 3. VAD (Silero)

`agent.py` → `silero.VAD.load(...)`

| Setting | Old | New |
|---|---:|---:|
| `VAD_MIN_SILENCE_DURATION` | 0.55 (library default) | **0.20** |
| `VAD_PREFIX_PADDING_DURATION` | 0.50 | 0.30 |
| `VAD_MIN_SPEECH_DURATION` | 0.05 | **0.15** |
| `VAD_ACTIVATION_THRESHOLD` | 0.50 | **0.60** |

Old effective silence wait was ~550 ms on every turn. This is the single
largest fixed delay that was removed. The new values are telephony-tuned:
0.6 threshold and 0.15 s minimum speech reject carrier hiss, fan noise and
clipped trailing Telugu consonants.

---

## 4. Turn detection and endpointing

| Setting | Value | Notes |
|---|---|---|
| `TURN_DETECTION_MODE` | `stt` | LiveKit closes the turn on Soniox `END_OF_SPEECH` |
| `MIN_ENDPOINTING_DELAY` | `0` | Soniox already waited; any floor is pure added latency |
| `MAX_ENDPOINTING_DELAY` | `1.0` | Safety ceiling only |
| `MIN_INTERRUPTION_DURATION` | `0.5` | Barge-in responsiveness |
| `MIN_INTERRUPTION_WORDS` | `1` | Allows one-word interruptions |
| `resume_false_interruption` | `true` | Resume speech if noise caused a false barge-in |
| `PREEMPTIVE_GENERATION` | `true` | LLM starts on stable partials |
| `PREEMPTIVE_TTS` | `false` | Keep off until LLM latency is tuned |

Previously LiveKit used its default `inference.TurnDetector()` model (an
English-centric EOU model) and `min_endpointing_delay` 0.3. With
`turn_detection="stt"` the Soniox semantic endpoint is authoritative.

---

## 5. Groq LLM

`agent.py`

| Setting | Value |
|---|---|
| model | `openai/gpt-oss-20b` |
| `GROQ_TEMPERATURE` | 0.6 |
| `GROQ_MAX_COMPLETION_TOKENS` | 512 (dashboard) |
| `GROQ_REASONING_EFFORT` | `low` |
| `GROQ_INCLUDE_REASONING` | `false` |
| LLM retries | 1 retry / 0.3 s / 8 s timeout |

`include_reasoning: false` is sent through `extra_body`. Verified against the
live Groq API: HTTP 200 and `message` contains only `content` and `role`
(no `reasoning` field), so no thinking tokens are generated or returned.

Background fact extraction is separate and unchanged: `gpt-oss-20b`,
grace 0, timeout 2500 ms, max 2 in flight.

---

## 6. Cartesia TTS

`agent.py`

| Setting | Value |
|---|---|
| model | `sonic-3.5` |
| language | `te` |
| `word_timestamps` | `false` |
| `text_pacing` | `false` (plugin default) |
| `TTS_CHUNK_MIN_CHARS` | **20** |

The chunker now splits at a word boundary around 20 characters when no comma
is available, instead of waiting for a full sentence (`min_clause_chars` was
45). Cartesia starts speaking after one short clause, removing ~300 ms from
time-to-first-audio on long replies. Punctuation-only chunks are dropped:
they made Cartesia return zero frames and LiveKit raised
`no audio frames were pushed for text`, which silently killed a turn.

---

## 7. What is faster and what is not

| Stage | Before | After (expected) |
|---|---:|---:|
| VAD + Soniox EOU | 600–760 ms | 60–350 ms |
| LLM first token after turn | 300–880 ms | 250–500 ms |
| Cartesia first audio | 100–310 ms | ~100 ms |
| **End-to-end** | **1.2–1.6 s** | **0.5–1.0 s** |

A guaranteed sub-200 ms EOU for long statements is not physically possible on
this stack: Soniox's own allowed floor for `max_endpoint_delay_ms` is 500 ms,
and semantic endpointing on a full sentence measured ~350 ms even at the most
aggressive setting. Short Telugu answers (`అవును`, `రేపు`) measured 60–120 ms,
which is the case that matters most for a qualification call.

Telephony adds network jitter on top (SIP + carrier). The numbers above are
from the agent process to provider, not from the caller's ear.

---

## 8. Verify after a restart

```
python agent.py dev
```

Look for:

```
vad.applied                  min_silence_duration=0.2 activation_threshold=0.6
stt.provider_selected        model=stt-rt-v6 endpoint_delay_ms=800
                             endpoint_sensitivity=0.6 endpoint_latency_level=3
                             agent_text_input=True
llm.provider_selected        include_reasoning=False reasoning_effort=low
tts.provider_selected        ...
behavior.applied             turn_detection=stt
```

Then after one call:

```
Select-String -Path .\call_logs\runtime.log -Pattern 'latency.turn_report' |
  Select-Object -Last 5
```

Compare `eou_delay_ms`, `llm_ttft_ms`, `tts_ttfb_ms` and `e2e_turn_end__first_audio`.

---

## 9. Rollback

- `TURN_DETECTION_MODE=vad` restores LiveKit's VAD turn detection.
- `MIN_ENDPOINTING_DELAY=0.3` restores the old floor.
- `SONIOX_ENDPOINT_SENSITIVITY=0.0` + `SONIOX_ENDPOINT_LATENCY_LEVEL=0` restores Soniox defaults.
- `SONIOX_AGENT_TEXT_INPUT=false` disables the agent-text feed.
- `VAD_MIN_SILENCE_DURATION=0.55` restores the old VAD timing.
