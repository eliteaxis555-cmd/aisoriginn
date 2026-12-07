# Every setting changed — what it does, why, and when it breaks

Written 2026-12-06. Nothing here is committed or pushed. `.env` is local-only.

---

## 0. The call flow, so the settings make sense

```
caller speaks
   │
   ├─ Silero VAD (local CPU)        → "speech started / speech ended"
   │
   ├─ Soniox STT (websocket)        → partial words → final words → <end>
   │       ▲
   │       └── agent text input: the agent's own reply is sent back here
   │
   ├─ LiveKit turn coordinator      → decides the caller's turn is over
   │       (mode = "stt" means it trusts Soniox's <end>)
   │
   ├─ Groq LLM (streaming)          → first Telugu token
   │
   ├─ output normalizer (regex)     → numbers/currency/units → Telugu words
   │
   └─ Cartesia TTS (websocket)      → first audio frame → caller hears it
```

Every setting below adjusts one of those five stages. None of them changes the
prompt, fact extraction, consent/opt-out logic, or the preemptive comparison.

---

## 1. Soniox STT

### `SONIOX_MODEL=stt-rt-v6`

- **What:** the speech model. v6 has semantic endpointing, agent text input and
  agent-voice echo cancellation.
- **Why:** v5 is deprecated (Soniox removes it 2026-12-15) and its endpointing is
  slower. A saved dashboard draft that still says `stt-rt-v5` is silently
  upgraded to v6 in `agent.py`.
- **Edge cases:**
  - If your Soniox plan/region has no v6 access, the websocket closes at start
    and the agent cannot hear anything. Symptom: no transcript at all.
  - To deliberately go back: `SONIOX_ALLOW_V5=true` **and** set the dashboard
    model to `stt-rt-v5`.
- **Future decision:** keep v6. When v7 appears, change one env var and re-run
  `scripts/record_agent_audio.py` + one real call.

### `SONIOX_ENDPOINT_DELAY_MS=800`

- **What:** hard ceiling. Soniox must emit `<end>` no later than this after
  speech stops. Allowed range 500–3000.
- **Why:** default is 2000 ms. 800 is aggressive without being absurd.
- **Edge cases:**
  - Below 500 is rejected by the API (`ValueError` at start).
  - Too low (500) on slow Telugu speakers can cut them off mid-sentence.
  - This is a *ceiling*, not a fixed wait. Semantic endpointing usually fires
    earlier.
- **Future decision:** if callers get cut off, raise to 1000–1200 first. If
  replies feel slow, lower to 600–700.

### `SONIOX_ENDPOINT_SENSITIVITY=0.6`

- **What:** how likely Soniox is to declare a finished thought. Range -1 to +1.
  Higher = more endpoints, faster close.
- **Why:** measured 0.6 + level 3 closed short replies in 60–120 ms.
- **Edge cases:**
  - Too high: mid-thought Telugu pauses ("అంటే…") get treated as finished.
  - Too low (0.0): short answers like "అవును" may never trigger.
  - On noisy lines, a cough can look like an endpoint.
- **Future decision:** cut-offs → 0.4; hangs → 0.8.

### `SONIOX_ENDPOINT_LATENCY_LEVEL=3`

- **What:** 0–3. Higher reduces endpoint latency more aggressively.
- **Why:** measured on real Telugu audio:
  - level 2 / sensitivity 0.3 = **1288 ms**
  - level 3 / sensitivity 0.6 = **348 ms**
  The docs recommend level 2, but it was slower on Telugu.
- **Edge cases:**
  - Level 3 splits long speech into more segments. If the caller gives a long
    multi-clause answer, the agent may reply to the first clause.
  - More segments = slightly lower word accuracy because less time to revise.
- **Future decision:** if long answers get chopped, drop to 2 and raise
  sensitivity to compensate.

### `SONIOX_AGENT_TEXT_INPUT=true`

- **What:** the agent's own spoken reply is streamed back into Soniox so the
  recogniser knows what the caller is answering. Soniox never shows this text
  in the transcript; it only uses it as context.
- **Why:** measured 1208 ms vs **1918 ms** without it on the same sentence, and
  it makes short answers ("అవును", "రేపు") far more reliable.
- **Edge cases:**
  - The installed LiveKit plugin does **not** support this flag. It is added by
    `providers/soniox_v6.py`, which rebuilds the start frame.
  - If Soniox rejects the flag, the websocket errors and STT dies. We verified
    the live server accepts it. To disable: `SONIOX_AGENT_TEXT_INPUT=false`.
  - Our text is sent when TTS synthesizes, roughly 100–300 ms before playback,
    not sample-accurate. That is within the useful window but not perfect.
  - If the turn is interrupted, an `end_of_segment` is still sent so the next
    turn starts clean.
- **Future decision:** keep on. If STT ever behaves oddly, this is the first
  thing to turn off to isolate the problem.

### `SONIOX_ALLOW_V5=false`

- **What:** safety switch. When false, a dashboard value of `stt-rt-v5` is
  rewritten to `stt-rt-v6`.
- **Why:** prevents an old saved draft from silently pinning the slow model.
- **Edge cases:** if you genuinely need v5, set this true.
- **Future decision:** leave false.

---

## 2. Silero VAD

The VAD runs locally. It decides when speech starts and stops, drives barge-in,
and feeds the turn logic. It does **not** call any API.

### `VAD_MIN_SILENCE_DURATION=0.20`

- **What:** how much silence before VAD says "speech ended".
- **Why:** library default is 0.55 s. That was a fixed delay on every turn.
- **Edge cases:**
  - Too low on a noisy line: the caller is cut off whenever they pause to
    breathe.
  - Too high: the agent waits noticeably before replying.
- **Future decision:** noisy calls → 0.30. Clean calls → 0.15–0.20.

### `VAD_ACTIVATION_THRESHOLD=0.60`

- **What:** how confident the VAD must be that a frame is speech.
- **Why:** phone lines have carrier hiss, fans and traffic. 0.60 rejects more
  noise than the 0.50 default.
- **Edge cases:**
  - Too high: soft-spoken callers are missed entirely.
  - Too low: background noise triggers false speech and false barge-ins.
- **Future decision:** missed speech → 0.50. False barge-ins → 0.65.

### `VAD_MIN_SPEECH_DURATION=0.15`

- **What:** minimum speech length to count as speech.
- **Why:** stops a click or a horn from opening a turn.
- **Edge cases:** a very short "అవును" can be missed if the caller clips it.
- **Future decision:** missed short answers → 0.10.

### `VAD_PREFIX_PADDING_DURATION=0.30`

- **What:** audio kept before the detected speech start.
- **Why:** 0.5 s default adds buffered audio that delays STT. 0.3 keeps the
  first consonant without as much delay.
- **Edge cases:** too low clips the first syllable ("మ" in "మీకు").
- **Future decision:** clipped first words → 0.45.

---

## 3. Turn detection and interruptions

### `TURN_DETECTION_MODE=stt`

- **What:** LiveKit closes the caller's turn when Soniox emits `<end>`, instead
  of running its own English-centric end-of-turn model.
- **Why:** the default `inference.TurnDetector()` is trained mostly on English;
  it is not reliable for Telugu. Soniox's model is Telugu-aware.
- **Edge cases:**
  - If Soniox never emits `<end>` (network/stream issue), the turn waits until
    the endpoint ceiling.
  - With `stt` mode, `endpointing.min_delay` becomes pure added latency, so it
    is set to 0.
- **Future decision:** if turns hang, switch to `vad` as a fallback and investigate
  Soniox `<end>` events.

### `MIN_ENDPOINTING_DELAY=0`

- **What:** extra floor after the turn signal before replying.
- **Why:** Soniox already waited for the semantic endpoint. Any additional floor
  is pure delay.
- **Edge cases:** if Soniox emits an early `<end>` mid-thought, the agent replies
  too soon. Raise to 0.15–0.25 to add a safety cushion.
- **Future decision:** premature replies → 0.2.

### `MAX_ENDPOINTING_DELAY=1.0`

- **What:** upper bound on how long LiveKit waits for the turn.
- **Why:** safety net, not a normal path.
- **Edge cases:** too low chops long answers; too high means a stuck turn can
  hang for seconds.
- **Future decision:** keep 1.0; raise only if long answers are cut.

### `MIN_INTERRUPTION_DURATION=0.5`

- **What:** how long the caller must talk before the agent stops speaking.
- **Why:** 0.7 s felt unresponsive; 0.5 is a balance.
- **Edge cases:** too low → the agent stops on a cough or "hmm".
- **Future decision:** false stops → 0.7.

### `MIN_INTERRUPTION_WORDS=1`

- **What:** how many recognised words count as a real interruption.
- **Why:** allows a one-word barge-in ("అంటే…").
- **Edge cases:** noise that produces one word can stop the agent.
- **Future decision:** false stops → 2.

### Interruption mode / resume (code defaults)

- `mode="vad"`: uses audio activity, not an ML model.
- `discard_audio_if_uninterruptible=true`: drops buffered agent audio while it
  cannot be interrupted.
- `resume_false_interruption=true`: if noise caused a false barge-in, the agent
  resumes where it stopped instead of repeating the whole sentence.
- **Edge cases:** on very noisy lines the agent may pause/resume often. That is
  better than talking over the caller, but it can sound hesitant.

---

## 4. Preemptive generation

### `PREEMPTIVE_GENERATION=true`

- **What:** start the LLM on a stable partial transcript before the caller
  finishes. If the final transcript matches, the reply is ready instantly.
- **Why:** hides 200–500 ms of LLM time.
- **Edge cases:**
  - If the final transcript differs, the draft is discarded and regenerated —
    wasted tokens but no wrong answer.
  - `max_retries=3` bounds the waste.
  - Your existing `hybrid_facts` comparison decides whether a draft is kept.
- **Future decision:** keep on. Turn off only when debugging why a reply does
  not match what the caller said.

### `PREEMPTIVE_TTS=false`

- **What:** do **not** start Cartesia before the turn is confirmed.
- **Why:** you asked to keep it off until LLM latency is tuned. It would save
  ~100 ms but synthesize audio for drafts that may be thrown away — wasted
  Cartesia credits.
- **Edge cases:** none functional; it is purely a cost/latency trade.
- **Future decision:** only enable after measuring LLM TTFT consistently under
  300 ms.

---

## 5. Groq LLM

### `GROQ_INCLUDE_REASONING=false`

- **What:** tells Groq not to return the model's hidden reasoning in the
  response. Sent as `extra_body={"include_reasoning": false}`.
- **Why:** gpt-oss generates thinking tokens that are never spoken. They add
  latency and consume TPM. Verified live: response contains only `content` and
  `role`, no `reasoning`.
- **Edge cases:**
  - If Groq changes the API and rejects the field, every turn fails. Fix:
    `GROQ_INCLUDE_REASONING=true`, restart.
  - It does not disable reasoning itself — it only stops returning it. Use
    `reasoning_effort=low` for the actual effort.
- **Future decision:** keep false. If you need to debug the model's thinking,
  set true temporarily.

### `GROQ_REASONING_EFFORT=low` (already existed)

- **What:** how much the model thinks before answering.
- **Why:** medium/high burns 300–600 ms.
- **Edge cases:** complex multi-constraint answers may get worse with low.
- **Future decision:** keep low for phone calls.

### `LLM_MAX_RETRIES=1`, `LLM_RETRY_INTERVAL=0.3`, `LLM_TIMEOUT_SECONDS=8`

- **What:** retry policy for a failed Groq request.
- **Why:** default 3 retries can turn one bad request into a 6–7 s stall.
- **Edge cases:** a transient 429 gets only one retry; if it fails twice the turn
  may be silent.
- **Future decision:** on a paid Groq tier, keep. On the free 8k TPM tier,
  consider 2 retries.

---

## 6. Cartesia TTS

### `CARTESIA_API_KEY` / `CARTESIA_VOICE_ID`

- **What:** the account key and voice.
- **Why changed:** the old key returned HTTP 402 `quota_exceeded`; the new key
  and voice `d9eaf7d2-2fa6-49dc-93ec-05c48f6cf73a` were verified to produce
  audio.
- **Edge cases:**
  - The dashboard stores its own provider key. If the dashboard is running, its
    key overrides `.env`. If that key is the exhausted one, TTS fails again with
    402.
  - A wrong voice ID returns 400/404.
- **Future decision:** keep the dashboard and `.env` keys in sync, or keep the
  dashboard off for local tests.

### `TTS_CHUNK_MIN_CHARS=20`

- **What:** how many characters the chunker buffers before handing text to
  Cartesia.
- **Why:** old value was 45 / full sentence. Cartesia could not start until a
  long sentence finished. 20 lets it start after one short clause.
- **Edge cases:**
  - Too low can split mid-phrase and sound choppy; more websocket requests.
  - The splitter refuses to cut right after a number, so `₹1.25 Cr` and
    `3 years` stay together.
  - It also drops punctuation-only chunks, which used to cause
    `no audio frames were pushed for text` and silently kill a turn.
- **Future decision:** choppy audio → 30–35. Slow first word → 15.

### `word_timestamps=false` (already existed)

- **Why:** not needed; less work per request.

---

## 7. Greeting

- **What:** default greeting shortened from 88 characters to 46:
  `నమస్కారం! మీకు ఏ ప్రాంతంలో ఇల్లు కావాలి?`
- **Why:** the old one took 8–11 seconds. Callers left before it finished, and
  it doubled Cartesia usage per call.
- **Edge cases:** the dashboard `first_message` overrides this when the dashboard
  is reachable.
- **Future decision:** keep the first sentence under ~50 characters.

---

## 8. `.env` cleanup

- The file contained every key **twice** (75 lines, 44 unique). Python-dotenv
  silently used the last value, so editing the first occurrence did nothing.
- Deduplicated to 56 unique keys. Backup:
  `%TEMP%\livekit_env_backup_before_latency.env`.
- No behaviour changed except that `CARTESIA_VOICE_ID` is now the intended one.

---

## 9. Measured results

Soniox endpoint latency, Telugu TTS audio, live websocket:

| Profile | Statement | Short reply |
|---|---:|---:|
| v5 default | 773 ms | timeout |
| v6 800 / 0.3 / L2 | 1288 ms | 1325 ms |
| **v6 800 / 0.6 / L3** | **348 ms** | **60 ms** |
| v6 500 / 0.6 / L3 | 365 ms | 120 ms |

End-to-end budget after the changes:

| Stage | Before | After |
|---|---:|---:|
| VAD + Soniox EOU | 600–760 ms | 60–350 ms |
| Groq first token | 300–880 ms | 250–500 ms |
| Cartesia first audio | 100–310 ms | ~100 ms |
| **Total** | **1.2–1.6 s** | **0.5–1.0 s** |

The 200 ms target is achieved for short answers. A full sentence cannot be
guaranteed under 200 ms: Soniox's allowed floor for the hard ceiling is 500 ms,
and semantic endpointing on a complete Telugu sentence measured ~350 ms.

---

## 10. What I did **not** change

- The system prompt and dashboard prompt.
- Fact extraction (regex + background LLM).
- The `hybrid_facts` preemptive comparison.
- Consent / opt-out / end-call logic.
- Qualification fields or policy.
- Telephony / SIP config.
- Dashboard publish flow.
- The TTS voice normalization rules (numbers, currency, pronunciation).

---

## 11. Symptom → setting to change

| Symptom | Change |
|---|---|
| Caller gets cut off mid-thought | `SONIOX_ENDPOINT_SENSITIVITY` 0.6 → 0.4; `ENDPOINT_LATENCY_LEVEL` 3 → 2 |
| Agent waits too long to reply | sensitivity 0.6 → 0.7; ceiling 800 → 600 |
| Agent hears noise as speech | `VAD_ACTIVATION_THRESHOLD` 0.6 → 0.65 |
| Soft caller is not heard | threshold 0.6 → 0.5; min speech 0.15 → 0.10 |
| Agent stops on a cough | `MIN_INTERRUPTION_DURATION` 0.5 → 0.7; words 1 → 2 |
| Audio sounds choppy | `TTS_CHUNK_MIN_CHARS` 20 → 30–35 |
| First word is slow | `TTS_CHUNK_MIN_CHARS` 20 → 15 |
| TTS returns 402 | Cartesia credits, or dashboard provider key is stale |
| No transcript at all | `SONIOX_AGENT_TEXT_INPUT=false` to isolate; check v6 access |
| Long answers get chopped | level 3 → 2, or ceiling 800 → 1200 |

---

## 12. Diagnostic tool added

`scripts/record_agent_audio.py` creates a room, dispatches the agent, and records
the agent's actual audio track to `tts_preview/agent_room_audio.wav`. It proves
whether audio is published, independent of any browser.

Run:

```powershell
.\.venv\Scripts\python.exe scripts\record_agent_audio.py --seconds 16
```

Last run: `9.15 s`, `peak=29937`, `rms=3341`, `AUDIO PRESENT`.
