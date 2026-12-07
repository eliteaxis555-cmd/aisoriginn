# Looping report — Priya vs Varsha

Date: 2026-12-07. Based on the two latest calls and the dashboard configs.
Nothing here is committed or pushed.

---

## 1. What was applied to which agent

| Setting | Priya | Varsha | How |
|---|---|---|---|
| Soniox `stt-rt-v6` | yes | yes | code upgrades a dashboard `stt-rt-v5` to v6 at runtime |
| Endpoint 800 / 0.6 / level 3 | yes | yes | `.env` / process-level |
| VAD 0.20 / 0.6 / 0.15 / 0.3 | yes | yes | `.env` / process-level |
| `turn_detection="stt"`, min delay 0 | yes | yes | code / process-level |
| `include_reasoning=false` | yes | yes | code / process-level |
| TTS chunk 20 chars | yes | yes | code / process-level |
| Dashboard STT **field** shows v5 | still v5 | still v5 | cosmetic; runtime uses v6 |
| TTS voice | `db704b21-…` | `db704b21-…` | dashboard (not the new `d9eaf7d2`) |
| TTS speed | **1.5** | **1.5** | dashboard |
| Greeting | ~140 chars | ~88 chars | dashboard |
| Qualification flow | built-in real-estate (6 fields) | **custom (4 fields)** | dashboard |
| `voicemail_detection` | true | false | dashboard |
| `interruption_allowed` | true | true | dashboard |

So: the **latency settings apply to Varsha**. The behavioural difference is that
Varsha uses a **custom qualification flow**, and that is where the looping comes
from.

---

## 2. The two calls

### Varsha — `5ca4aadc`

- 15 turns, 130 s, `final_stage=visit_timeline`, `UNQUALIFIED`
- Latency: avg 1024 ms, p50 864 ms, p95 2020 ms, max 2671 ms
- **15 / 15 turns = `LLM_GENERATE`**
- `lead_facts.custom_fields = {}` — no custom field was ever stored
- Loop evidence:
  - syllabus asked on turns 4, 5, 6 → `policy.custom_field_attempt attempts=3
    field=syllabus` → `session.field_skipped_after_retries`
  - visit_timeline asked on turns 9, 10, 11, and 15
  - branch location answered only on turn 12, after three ignored questions

### Priya — `f850302a`

- 14 turns, `DISCONNECTED`, `final_stage=budget_rupees`, `UNQUALIFIED`
- Latency: avg 988 ms, p50 906 ms, max 1674 ms
- **14 / 14 turns = `LLM_GENERATE`**
- 8 replies logged as `[LLM Generation]` (logging artifact, see §5)
- Caller spoke English: “Who are you?” repeated; the agent kept repeating the
  disclosure and finally said goodbye.

Priya's earlier call `48a2aa03` was good (25 turns, QUALIFIED, p50 798 ms), so
Priya is inconsistent, not always good.

---

## 3. Why every turn goes to the LLM

`ALWAYS_USE_LLM=true`.

In `agent.py`, even when the policy returns `PYTHON_DIRECT` with a fixed
question, the code delegates the wording to Groq:

```
pipeline.policy_decision    mode=PYTHON_DIRECT
pipeline.llm_response_delegated
```

The call log therefore records `LLM_GENERATE` for every turn. Consequences:

- every turn pays Groq TTFT (~400–600 ms),
- the LLM can rephrase the same pending question three times, which the caller
  hears as a loop,
- Groq connection errors become visible as 1.5–2.5 s turns.

If `ALWAYS_USE_LLM=false`, qualification questions are spoken from the fixed
template (fast, deterministic) and the LLM is used only for off-script answers.

---

## 4. Why Varsha loops (root causes, in order)

1. **Custom-field extraction never fires.**
   `lead_facts.custom_fields` stayed `{}` for the whole call. `_apply_custom_extraction`
   only stores values from `extraction.custom_fields`; nothing populated them.
   Varsha's fields (`class_grade`, `syllabus`, `visit_timeline`, `consent`) have
   no regex synonyms, and the background LLM extraction runs with `grace_ms=0`,
   so the next turn usually starts before the result is merged.

2. **Attempts are counted on turns that are not answers.**
   `policy.custom_field_attempt` increments whenever the pending field is still
   missing — including “హలో”, “ఆ, చెప్పు”, “ఉహ్”, and “ask my children”.
   After `MAX_FIELD_CLARIFICATIONS=3`, the field is skipped. That is how
   `class_grade` and `syllabus` were skipped without ever being answered.

3. **Customer questions do not advance the field.**
   `policy.custom_customer_question` delegates to the LLM, answers the question,
   and leaves the field pending. The next turn re-asks it. The result is
   answer → re-ask → answer → re-ask, which feels like a loop
   (turns 9–12 and 15 in Varsha's call).

4. **`ALWAYS_USE_LLM=true` hides the repetition.**
   The same question is rephrased each time, so the caller cannot tell it is the
   same slot; it just feels like the agent is stuck.

5. **The loop cap moves the problem forward, it does not solve it.**
   After skipping a field, the agent asks the next one. The caller then talks
   about the skipped topic; the next field gets skipped too; eventually the call
   ends `UNQUALIFIED` with `custom_fields={}`.

---

## 5. The `[LLM Generation]` entries

They are **not** what the caller heard. They are a call-logger artifact: when a
reply is streamed/preemptive, `record_turn_response` stores the placeholder
instead of the final text. Audio was produced normally. It only makes reports
and debugging harder.

---

## 6. What Priya does better

Priya uses the built-in real-estate flow (`location`, `budget_rupees`,
`property_type`, `bedrooms`, `timeline`, `consent`) with mature regex extraction
in `pipeline/normalizer.py`. Those facts are usually captured from the final
transcript on the same turn, so the policy advances. Varsha's custom fields do
not have that extraction layer.

---

## 7. Recommended fixes (priority order)

1. **Do not count greetings/acks as failed attempts.**
   Only increment a field attempt when the transcript is a real answer attempt.
   Short acknowledgements (`ఆ`, `సరే`, `హలో`, `ఉహ్`) and customer questions must
   not increment. This alone stops most of the skipping.

2. **Add custom-field synonyms for Varsha.**
   - `class_grade`: 1st–12th, ordinal words, “ఐదో”, “పదో”, “first”, “fifth”.
   - `syllabus`: CBSE, ICSE, State, “రాష్ట్ర”, “స్టేట్”.
   - `visit_timeline`: today/tomorrow/weekend/weekday, “రేపు”, “శనివారం”, dates.
   - `consent`: yes/no, “అవును”, “కాదు”.
   Feed these to the regex extractor and to the LLM extraction prompt.

3. **Answer + re-ask in the same reply.**
   When the caller asks a question, the LLM prompt must produce: one sentence
   answering it, then one sentence re-asking the pending field. No alternating
   turns.

4. **Decide on `ALWAYS_USE_LLM`.**
   - `false`: deterministic, faster, no rephrasing loops; wording is less
     natural.
   - `true`: natural wording, but every turn pays LLM latency and can drift.
   A middle option: use the fixed template for the mandatory qualification
   question, and the LLM only when the caller asks something or goes off-script.

5. **Fix the `[LLM Generation]` placeholder** so reports show the real text.

6. **Update the dashboard model field** to `stt-rt-v6` for both agents
   (cosmetic today; the runtime already upgrades it).

7. **Review TTS speed 1.5.** Both agents speak at 1.5×; this may sound rushed
   and can make short Telugu endings hard to follow. 1.1–1.2 is usually safer.

---

## 8. What is already good

- Median latency: Varsha 864 ms, Priya 906 ms.
- EOU (LiveKit-added): 0–12 ms.
- TTS first audio: ~95–180 ms typical.
- No Cartesia quota errors.
- Varsha's audio and turn detection are not the problem; the qualification flow
  is.
