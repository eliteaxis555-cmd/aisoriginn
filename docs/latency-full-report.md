# Full latency report — what is actually slow

Date: 2026-12-07. Based on three real calls:
Varsha `5ca4aadc`, Priya `f850302a`, Priya `48a2aa03`.

---

## 1. The correction I owe you

The number I quoted (`p50 798 ms`) is **not** “caller stops talking → hears
audio”. It is measured from LiveKit's `TURN_END` timestamp, which is already
**after Soniox decided the turn was over**. Two costs are missing from it:

1. **Soniox semantic endpoint wait** — measured separately at 60–120 ms for
   short replies and **~350 ms for a full sentence**.
2. **Failed Groq attempts** — `llm_ttft_ms` reports only the successful
   attempt. The end-to-end number includes the failed one.

So the real caller-perceived time is:

```
caller-perceived = Soniox endpoint wait
                 + logged E2E
                 + any hidden Groq retry
                 + playback queueing
```

That is why it feels like 1.2–1.5 s even when the log says 800 ms.

---

## 2. Real per-stage numbers

### Varsha `5ca4aadc` — 13 measured turns

| Stage | median | p95 | max |
|---|---:|---:|---:|
| EOU (after Soniox) | 3 ms | 11 ms | 12 ms |
| LLM first token | **528 ms** | 914 ms | 1333 ms |
| Cartesia first audio | 131 ms | 259 ms | 272 ms |
| Playback wait | 1 ms | 3 ms | 5 ms |
| Judge/policy | 28 ms | 88 ms | 135 ms |
| **Logged E2E** | **864 ms** | **2020 ms** | **2671 ms** |

Worst turn: E2E 2671 ms, but LLM 411 ms, TTS 108 ms, playback 0 ms.
**~2100 ms is a hidden Groq retry** — the failed attempt is not in `llm_ttft_ms`.

### Priya `f850302a` — 6 measured turns

| Stage | median | p95 | max |
|---|---:|---:|---:|
| EOU | 5 ms | 13 ms | 15 ms |
| LLM | 553 ms | 772 ms | 835 ms |
| TTS | 128 ms | 149 ms | 152 ms |
| **Logged E2E** | **906 ms** | **1505 ms** | **1674 ms** |

Worst turn: 1674 ms with LLM 835 + TTS 106 + judge 117 = 1058 ms.
**~600 ms hidden retry/wait.**

### Priya `48a2aa03` — 22 measured turns

| Stage | median | p95 | max |
|---|---:|---:|---:|
| EOU | 3 ms | 6 ms | 6 ms |
| LLM | 512 ms | 811 ms | 1157 ms |
| TTS | 115 ms | 223 ms | 262 ms |
| Playback wait | 1 ms | **970 ms** | **1013 ms** |
| **Logged E2E** | **798 ms** | **1936 ms** | **2006 ms** |

Three turns waited ~1 s for the previous agent speech to finish. That is a
**barge-in failure**, not TTS.

---

## 3. The four real causes of latency

### Cause 1 — Every turn calls Groq (`ALWAYS_USE_LLM=true`)

Evidence: Varsha **15/15** turns and Priya **14/14** turns were
`LLM_GENERATE`, even when the policy chose `PYTHON_DIRECT`.

Every qualification question waits **400–600 ms** for Groq before Cartesia can
speak. This is the largest controllable cost.

### Cause 2 — Hidden Groq connection retries

`APIConnectionError` appears in both calls. The retry is not reflected in
`llm_ttft_ms`, but it is inside E2E. It produced the 2.0–2.7 s turns.

### Cause 3 — Playback queueing / weak barge-in

When the caller speaks while the agent is talking, the new reply is queued
behind the old audio. `MIN_INTERRUPTION_DURATION=0.5` means short interjections
(`ఆ.`, `Hey.`) do not stop the agent, so playback waits 0.7–1.0 s.

### Cause 4 — Soniox endpoint wait

Measured on Telugu audio: **60–120 ms** for short replies, **~350 ms** for a
full sentence. Soniox's hard floor is 500 ms for `max_endpoint_delay_ms`; we are
already at level 3 / sensitivity 0.6. This cannot go much lower without
splitting sentences.

---

## 4. Why Varsha loops (separate from latency)

See `docs/looping-report.md`. Short version:

- `lead_facts.custom_fields = {}` for the whole call — no custom answer was
  stored.
- Attempts are counted on greetings/acks (`హలో`, `ఆ`, `ఉహ్`), so after 3 the
  field is skipped.
- Questions are answered without advancing the pending field, so the next turn
  re-asks it.
- `ALWAYS_USE_LLM=true` rephrases the same question, so it feels like a loop.

The 15-turn Varsha call should have been ~6 turns. The loop made the call feel
long even though each turn was ~0.9 s.

---

## 5. Did the settings actually apply?

Yes. They are process-level in `agent.py` / `.env`:

```
stt.soniox_start_config  model=stt-rt-v6  endpoint_delay_ms=800
                         endpoint_latency_level=3  endpoint_sensitivity=0.6
                         agent_text_input=True
vad.applied              min_silence_duration=0.2  activation_threshold=0.6
behavior.applied         turn_detection=stt
llm.provider_selected    include_reasoning=False  reasoning_effort=low
```

The current `runtime.log` was truncated by the auto-restart, so the exact lines
for those two calls are gone; the live lines were observed earlier and the code
is the same. The call JSON confirms every turn used the new pipeline
(`LLM_GENERATE`, Cartesia audio, no 402).

One per-agent catch: the dashboard still stores `stt-rt-v5` for both agents.
`agent.py` rewrites it to `stt-rt-v6` at runtime. The dashboard field is
cosmetic until you change it.

---

## 6. Action plan, with expected savings

| # | Change | Expected saving | Risk |
|---|---|---|---|
| 1 | `MIN_INTERRUPTION_DURATION` 0.5 → **0.3** | **0.7–1.0 s** on queued turns | cough may stop agent |
| 2 | `ALWAYS_USE_LLM=false` for fixed qualification questions | **400–600 ms on most turns** | wording becomes template; LLM still used for off-script |
| 3 | `TTS_CHUNK_MIN_CHARS` 20 → **14** | 30–80 ms first audio | slightly choppier |
| 4 | Fix Groq retry visibility / fallback | removes 1.5–2.5 s spikes | network-dependent |
| 5 | Fix preemptive invalidation (only 2/10 hits) | 200–400 ms | code change, more testing |
| 6 | Fix loop attempt counting + Varsha field extraction | fewer turns; not per-turn latency | policy change |

With 1+2+3:

- logged E2E: ~**300–450 ms**,
- caller-perceived: ~**0.7–0.9 s** for short answers,
- Groq network failures can still produce 2 s turns.

That is the realistic floor on this stack. A guaranteed sub-1 s on every turn is
not possible while every reply waits for Groq and Soniox has a 500 ms endpoint
floor.

---

## 7. My recommendation

Do **1 + 3 now** (safe, no wording change), then **2** if you accept template
wording for the mandatory qualification question. Keep the LLM for greetings,
customer questions and off-script answers.

Nothing here is committed or pushed.
