# ==============================================================================
# pipeline/llm_extractor.py — Async LLM Fact Extraction (background, no latency hit)
#
# IN SIMPLE WORDS:
# The regex extractor is the fast path: it catches explicit "50 lakhs", "2BHK",
# "Hyderabad" in about a microsecond. But callers say things like
#   "నేను హైదరాబాద్ లో ఉండే ఫ్లాట్ కావాలి, బడ్జెట్ ఐదు కోట్లు"
# and the regex may miss one or two fields. Missing facts make the agent ask the
# same question again — the "loop".
#
# This module asks a small LLM to extract the same fields as STRICT JSON. It runs
# in the background (see pipeline/extraction_manager.py), so the reply is never
# blocked by it. Validation is deliberately paranoid:
#   - every non-null field must have an evidence quote from the caller
#   - locations/property types/timelines are canonicalized
#   - budgets are range-checked and unit-corrected ("50" + "లక్షలు" -> 5,000,000)
#   - unknown or contradictory values are dropped, never guessed
# ==============================================================================

from __future__ import annotations

import asyncio
import json
import os
import re
import time
from dataclasses import dataclass, field
from typing import Any, Optional

import structlog
from openai import AsyncOpenAI

from pipeline.normalizer import (
    OPT_OUT_PHRASES,
    ExtractionResult,
    canonicalize_location,
    canonicalize_property_type,
    canonicalize_timeline,
    contains_phrase,
    is_consent_question,
)
from pipeline.number_parser import parse_indian_amount

log = structlog.get_logger(__name__)

# Fields that live in AgentFacts and can be committed from an extraction result.
FACT_FIELDS = (
    "location",
    "budget_rupees",
    "property_type",
    "bedrooms",
    "timeline",
    "consent",
    "opted_out",
)

# The LLM must return these keys. Unknown extra keys are ignored.
_EMPTY_PAYLOAD: dict[str, Any] = {
    "location": None,
    "budget_rupees": None,
    "property_type": None,
    "bedrooms": None,
    "timeline": None,
    "consent": None,
    "opted_out": None,
    "goodbye": None,
    "evidence": {},
}


# ------------------------------------------------------------------------------
# Stable system prompt (kept byte-for-byte stable for Groq prompt caching)
# ------------------------------------------------------------------------------
EXTRACTION_SYSTEM_PROMPT = """You are a strict structured-data extractor for a Telugu real-estate lead-qualification phone call.
Return ONLY one valid JSON object. No markdown, no explanation, no extra keys.

JSON schema:
{
  "location": string|null,
  "budget_rupees": number|null,
  "property_type": "flat"|"villa"|"independent_house"|"plot"|"gated_community"|null,
  "bedrooms": integer|null,
  "timeline": "immediate"|"1_month"|"3_months"|"6_months"|"1_year"|null,
  "consent": boolean|null,
  "opted_out": boolean|null,
  "goodbye": boolean|null,
  "evidence": {
    "location": string|null,
    "budget_rupees": string|null,
    "property_type": string|null,
    "bedrooms": string|null,
    "timeline": string|null,
    "consent": string|null,
    "opted_out": string|null,
    "goodbye": string|null
  }
}

Rules:
1. Extract ONLY from the caller's current utterance. Never infer an answer from the agent's question.
2. The utterance may be Telugu, English, or mixed Tanglish. Understand both scripts.
3. Normalize values:
   - location: canonical city name (Hyderabad, Vijayawada, Guntur, Visakhapatnam, Warangal, ...).
   - budget_rupees: absolute rupees. 1 lakh = 100000, 1 crore = 10000000.
     "50 lakhs" = 5000000. "1.2 crore" = 12000000.
   - bedrooms: 2 for "2BHK" / "రెండు BHK".
   - property_type: flat, villa, independent_house, plot, gated_community.
   - timeline: immediate, 1_month, 3_months, 6_months, 1_year.
4. If the caller corrects an earlier value ("no, 60 lakhs"), return the corrected value.
5. If a field is not explicitly stated in this utterance, use null. Never guess.
6. For EVERY non-null field, copy the exact caller words that prove it into evidence.
   If you cannot quote evidence, set that field to null.
7. "అవును", "సరే", "yes", "ok" means consent=true ONLY when the last agent question
   was about calling/contacting them. Otherwise consent=null.
8. opted_out=true ONLY for an explicit request to stop contact:
   "stop calling", "do not call", "remove me", "unsubscribe",
   "కాల్ చేయవద్దు", "మళ్ళీ కాల్ చేయవద్దు", "నంబర్ తీసేయండి".
   goodbye=true when the caller clearly refuses the offer or ends the call:
   "not interested", "no", "don't want", "వద్దు", "అక్కర్లేదు", "ఆసక్తి లేదు",
   "bye", "బై", "goodbye", "సెలవు".
   If the caller says "no" to one option but keeps engaging ("no, I want a villa"),
   goodbye=null.
9. Output valid JSON only.

Examples:
Caller: "హైదరాబాద్ లో 2BHK ఫ్లాట్ కావాలి, బడ్జెట్ 50 లక్షలు"
{"location":"Hyderabad","budget_rupees":5000000,"property_type":"flat","bedrooms":2,"timeline":null,"consent":null,"opted_out":null,"goodbye":null,"evidence":{"location":"హైదరాబాద్","budget_rupees":"50 లక్షలు","property_type":"ఫ్లాట్","bedrooms":"2BHK","timeline":null,"consent":null,"opted_out":null,"goodbye":null}}

Caller: "మూడు నెలల్లో కావాలి"
{"location":null,"budget_rupees":null,"property_type":null,"bedrooms":null,"timeline":"3_months","consent":null,"opted_out":null,"goodbye":null,"evidence":{"location":null,"budget_rupees":null,"property_type":null,"bedrooms":null,"timeline":"మూడు నెలల్లో","consent":null,"opted_out":null,"goodbye":null}}

Caller: "అవును, కాల్ చేయవచ్చు"  (last agent question: "మా ఏజెంట్ మీకు కాల్ చేయవచ్చా?")
{"location":null,"budget_rupees":null,"property_type":null,"bedrooms":null,"timeline":null,"consent":true,"opted_out":null,"goodbye":null,"evidence":{"location":null,"budget_rupees":null,"property_type":null,"bedrooms":null,"timeline":null,"consent":"అవును","opted_out":null,"goodbye":null}}

Caller: "ఒక కోటి ఇరవై లక్షలు"
{"location":null,"budget_rupees":12000000,"property_type":null,"bedrooms":null,"timeline":null,"consent":null,"opted_out":null,"goodbye":null,"evidence":{"location":null,"budget_rupees":"ఒక కోటి ఇరవై లక్షలు","property_type":null,"bedrooms":null,"timeline":null,"consent":null,"opted_out":null,"goodbye":null}}
"""


# ------------------------------------------------------------------------------
# Diagnostics returned alongside every extraction
# ------------------------------------------------------------------------------
@dataclass
class ExtractionDiagnostics:
    model: str = ""
    latency_ms: Optional[float] = None
    prompt_tokens: int = 0
    completion_tokens: int = 0
    error: Optional[str] = None
    rejected_fields: list[str] = field(default_factory=list)
    raw_preview: str = ""


# ------------------------------------------------------------------------------
# Validation helpers
# ------------------------------------------------------------------------------
def _decode_json_object(content: str) -> dict[str, Any]:
    """
    Parse a JSON object even if the model wrapped it in markdown fences or added
    a sentence around it. Raises ValueError if no object can be decoded.
    """
    text = (content or "").strip()
    if not text:
        raise ValueError("empty content")

    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)

    try:
        decoded = json.loads(text)
    except json.JSONDecodeError:
        start = text.find("{")
        end = text.rfind("}")
        if start == -1 or end <= start:
            raise
        decoded = json.loads(text[start : end + 1])

    if not isinstance(decoded, dict):
        raise ValueError("extraction payload is not a JSON object")
    return decoded


def _norm_text(value: str) -> str:
    """Lowercase and collapse punctuation/whitespace so quotes can be compared."""
    return re.sub(r"[^\w\u0C00-\u0C7F]+", " ", str(value).lower()).strip()


def _evidence_matches(evidence: Any, utterance: str) -> bool:
    """
    Accept a quote only when it is truly present in the caller's utterance.
    STT may add/remove a suffix, so fall back to token overlap >= 60%.
    """
    if not evidence or not isinstance(evidence, str):
        return False
    ev = _norm_text(evidence)
    utt = _norm_text(utterance)
    if not ev or not utt:
        return False
    if ev in utt:
        return True
    ev_tokens = set(ev.split())
    utt_tokens = set(utt.split())
    if not ev_tokens:
        return False
    return len(ev_tokens & utt_tokens) / len(ev_tokens) >= 0.6


def _coerce_bool(value: Any) -> Optional[bool]:
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        lowered = value.strip().lower()
        if lowered in ("true", "yes", "y", "1"):
            return True
        if lowered in ("false", "no", "n", "0"):
            return False
    return None


def _coerce_int(value: Any, minimum: int, maximum: int) -> Optional[int]:
    if isinstance(value, bool):
        return None
    try:
        number = int(float(value))
    except (TypeError, ValueError):
        return None
    return number if minimum <= number <= maximum else None


def _coerce_number(value: Any) -> Optional[float | int]:
    """Coerce a generic numeric field without real-estate range assumptions."""
    if value is None or isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        try:
            number = float(re.sub(r"[^\d.-]", "", str(value)))
        except (TypeError, ValueError):
            return None
    if number != number:  # NaN
        return None
    return int(number) if number.is_integer() else number


def build_custom_extraction_prompt(fields: list[dict[str, Any]]) -> str:
    """Build a stable extractor prompt for an agent-defined field schema."""
    keys = [str(field.get("key")) for field in fields if field.get("key")]
    schema_lines = []
    for field in fields:
        key = str(field.get("key"))
        field_type = str(field.get("type") or "text").lower()
        json_type = "number" if field_type == "number" else "boolean" if field_type == "boolean" else "string"
        schema_lines.append(f'  "{key}": {json_type}|null,')
    schema_lines.append('  "opted_out": boolean|null,')
    schema_lines.append('  "goodbye": boolean|null,')
    evidence_lines = [f'    "{key}": string|null,' for key in keys]
    evidence_lines.append('    "opted_out": string|null,')
    evidence_lines.append('    "goodbye": string|null')

    field_lines = [
        f'- {field.get("key")} ({field.get("type") or "text"}): '
        f'{field.get("label") or field.get("key")}'
        for field in fields
    ]

    return (
        "You are a strict structured-data extractor for a Telugu phone call.\n"
        "Return ONLY one valid JSON object. No markdown, no explanation, no extra keys.\n\n"
        "JSON schema:\n"
        "{\n"
        + "\n".join(schema_lines)
        + '\n  "evidence": {\n'
        + "\n".join(evidence_lines)
        + "\n  }\n}\n\n"
        "Fields to extract:\n"
        + "\n".join(field_lines)
        + "\n\nRules:\n"
        "1. Extract only facts stated by the caller in the current utterance. Do not invent facts.\n"
        "2. The caller often answers with a short reply (అవును / లేదు / yes / no / a number / one word). "
        "Resolve that reply against the last agent question and fill the field that question was asking. "
        "Copy the caller's words as both the value and the evidence.\n"
        "3. The utterance may be Telugu, English, or mixed Tanglish. Understand both scripts.\n"
        "4. If a field is not answered in this utterance, use null. Never guess.\n"
        "5. For EVERY non-null field, copy the exact caller words that prove it into evidence.\n"
        "   If you cannot quote evidence, set that field to null.\n"
        "6. opted_out=true ONLY for an explicit request to stop contact:\n"
        "   stop calling, do not call, remove me, unsubscribe, కాల్ చేయవద్దు, మళ్ళీ కాల్ చేయవద్దు.\n"
        "7. goodbye=true when the caller clearly refuses the offer or ends the call:\n"
        "   not interested, no, don't want, వద్దు, అక్కర్లేదు, ఆసక్తి లేదు, bye, బై, goodbye, సెలవు.\n"
        "   If the caller says no to one option but keeps engaging (no, I want a villa), goodbye=null.\n"
        "8. Output valid JSON only."
    )


def _coerce_budget(value: Any, evidence: str, utterance: str) -> Optional[float]:
    """Return absolute rupees, or None. Never invent a budget."""
    if value is None or isinstance(value, bool):
        return None

    raw = value
    if isinstance(value, str):
        parsed = parse_indian_amount(value)
        if parsed is not None:
            value = parsed
        else:
            try:
                value = float(re.sub(r"[^\d.]", "", value))
            except (TypeError, ValueError):
                return None

    try:
        amount = float(value)
    except (TypeError, ValueError):
        return None

    if amount <= 0:
        return None

    # The model sometimes returns "50" when the caller said "50 లక్షలు".
    # Only correct it when the evidence/utterance actually contains a lakh word.
    combined = f"{evidence} {utterance}".lower()
    if amount < 100_000:
        if re.search(r"lakh|lac|లక్ష", combined):
            amount *= 100_000
        elif re.search(r"crore|కోటి", combined):
            amount *= 10_000_000
        elif re.search(r"thousand|వేల", combined):
            amount *= 1_000

    # Real-estate sanity bounds: ₹1 lakh .. ₹100 crore.
    if not (100_000 <= amount <= 10_000_000_000):
        return None
    return float(amount)


def parse_extraction_payload(
    payload: Any,
    utterance: str,
    last_question: str = "",
    fields: Optional[list[dict[str, Any]]] = None,
) -> tuple[ExtractionResult, list[str]]:
    """
    Convert the LLM's JSON into a validated ExtractionResult.

    Returns (result, rejected_fields). A field is rejected when its evidence is
    missing/not found in the utterance, or its value is outside the allowed set.
    When `fields` is provided, the agent's generic schema is used instead of the
    built-in real-estate schema.
    """
    result = ExtractionResult(source="llm")
    rejected: list[str] = []

    if not isinstance(payload, dict):
        return result, ["payload_not_object"]

    evidence = payload.get("evidence")
    if not isinstance(evidence, dict):
        evidence = {}

    def ev(field: str) -> str:
        value = evidence.get(field)
        return value if isinstance(value, str) else ""

    def reject(field: str) -> None:
        rejected.append(field)

    if fields:
        for field in fields:
            key = str(field.get("key") or "")
            if not key:
                continue
            raw = payload.get(key)
            if raw in (None, "", "null"):
                continue
            if not _evidence_matches(ev(key), utterance):
                reject(key)
                continue
            field_type = str(field.get("type") or "text").lower()
            if field_type == "boolean":
                value = _coerce_bool(raw)
            elif field_type == "number":
                value = _coerce_number(raw)
            else:
                value = str(raw).strip()[:300] or None
            if value is not None:
                result.custom_fields[key] = value
            else:
                reject(key)

        opted_out = _coerce_bool(payload.get("opted_out"))
        if opted_out is not None:
            evidence_text = _norm_text(ev("opted_out"))
            explicit_request = any(
                contains_phrase(evidence_text, phrase) for phrase in OPT_OUT_PHRASES
            )
            if opted_out and not explicit_request:
                reject("opted_out")
            elif _evidence_matches(ev("opted_out"), utterance):
                result.opted_out = opted_out
            else:
                reject("opted_out")

        goodbye = _coerce_bool(payload.get("goodbye"))
        if goodbye is not None and _evidence_matches(ev("goodbye"), utterance):
            result.goodbye = goodbye
        elif goodbye is not None:
            reject("goodbye")

        return result, rejected

    # Location -------------------------------------------------------------
    # IMPORTANT: canonicalize from the caller's EVIDENCE quote first, not from
    # the model's city guess. The model can map a Telugu nickname to the wrong
    # city; the quote is the ground truth. ("విజాగ్" must become Visakhapatnam.)
    loc_raw = payload.get("location")
    loc_ev = ev("location")
    if loc_raw not in (None, "", "null"):
        canonical = canonicalize_location(loc_ev) or canonicalize_location(str(loc_raw))
        if canonical and _evidence_matches(loc_ev, utterance):
            result.location = canonical
        elif canonical is None and _evidence_matches(loc_ev, utterance):
            # Unknown but explicitly quoted city: keep a clean title-case value.
            cleaned = re.sub(r"\s+", " ", str(loc_raw)).strip().title()
            if 2 <= len(cleaned) <= 40:
                result.location = cleaned
            else:
                reject("location")
        else:
            reject("location")

    # Property type --------------------------------------------------------
    prop_raw = payload.get("property_type")
    prop_ev = ev("property_type")
    if prop_raw not in (None, "", "null"):
        canonical = canonicalize_property_type(prop_ev) or canonicalize_property_type(
            str(prop_raw)
        )
        if canonical and _evidence_matches(prop_ev, utterance):
            result.property_type = canonical
        else:
            reject("property_type")

    # Bedrooms -------------------------------------------------------------
    bed_raw = payload.get("bedrooms")
    bed_ev = ev("bedrooms")
    if bed_raw not in (None, "", "null"):
        # "2BHK" in the quote is more reliable than the model's integer.
        bed_match = re.search(r"(\d)\s*bhk", bed_ev, re.IGNORECASE)
        bedrooms = int(bed_match.group(1)) if bed_match else _coerce_int(bed_raw, 1, 10)
        if (
            bedrooms is not None
            and 1 <= bedrooms <= 10
            and _evidence_matches(bed_ev, utterance)
        ):
            result.bedrooms = bedrooms
        else:
            reject("bedrooms")

    # Budget ---------------------------------------------------------------
    budget_raw = payload.get("budget_rupees")
    budget_ev = ev("budget_rupees")
    if budget_raw not in (None, "", "null"):
        # Parse the quote directly: "50 లక్షలు" -> 5,000,000, even if the model
        # returned 50. This is the single biggest accuracy win for Telugu.
        evidence_amount = parse_indian_amount(budget_ev)
        if evidence_amount is not None and 100_000 <= float(evidence_amount) <= 10_000_000_000:
            budget = float(evidence_amount)
        else:
            # The quote may be a bare "50"; let the utterance supply the unit.
            budget = _coerce_budget(budget_raw, budget_ev, utterance)
        if budget is not None and _evidence_matches(budget_ev, utterance):
            result.budget_rupees = budget
        else:
            reject("budget_rupees")

    # Timeline -------------------------------------------------------------
    timeline_raw = payload.get("timeline")
    timeline_ev = ev("timeline")
    if timeline_raw not in (None, "", "null"):
        canonical = canonicalize_timeline(timeline_ev) or canonicalize_timeline(
            str(timeline_raw)
        )
        if canonical and _evidence_matches(timeline_ev, utterance):
            result.timeline = canonical
        else:
            reject("timeline")

    # Consent / opt-out / goodbye -----------------------------------------
    consent = _coerce_bool(payload.get("consent"))
    if consent is not None and _evidence_matches(ev("consent"), utterance):
        # A "yes" only means consent if the agent actually asked about being
        # contacted. Otherwise it is just an answer to another question.
        if last_question and not is_consent_question(last_question):
            reject("consent")
        else:
            result.consent = consent
    elif consent is not None:
        reject("consent")

    opted_out = _coerce_bool(payload.get("opted_out"))
    if opted_out is not None:
        evidence_text = _norm_text(ev("opted_out"))
        explicit_request = any(
            contains_phrase(evidence_text, phrase) for phrase in OPT_OUT_PHRASES
        )
        if opted_out and not explicit_request:
            # A plain "no" / "వద్దు" is not an opt-out. This protects valid leads.
            reject("opted_out")
        elif _evidence_matches(ev("opted_out"), utterance):
            result.opted_out = opted_out
        else:
            reject("opted_out")

    goodbye = _coerce_bool(payload.get("goodbye"))
    if goodbye is not None and _evidence_matches(ev("goodbye"), utterance):
        result.goodbye = goodbye
    elif goodbye is not None:
        reject("goodbye")

    return result, rejected


def merge_extraction_results(
    regex_result: ExtractionResult,
    llm_result: ExtractionResult,
) -> ExtractionResult:
    """
    Merge with regex as the precision source and the LLM as the gap filler.

    Regex wins whenever it found a value (it is deterministic and auditable).
    The LLM only fills fields regex left as None.
    """
    merged = ExtractionResult(
        budget_rupees=regex_result.budget_rupees,
        location=regex_result.location,
        property_type=regex_result.property_type,
        bedrooms=regex_result.bedrooms,
        timeline=regex_result.timeline,
        opted_out=regex_result.opted_out,
        goodbye=regex_result.goodbye,
        consent=regex_result.consent,
        needs_clarification=list(regex_result.needs_clarification),
        custom_fields=dict(llm_result.custom_fields),
        source="merged",
    )

    for field_name in FACT_FIELDS + ("goodbye",):
        if getattr(merged, field_name, None) is None:
            value = getattr(llm_result, field_name, None)
            if value is not None:
                setattr(merged, field_name, value)

    if not any(
        getattr(llm_result, f, None) is not None for f in FACT_FIELDS + ("goodbye",)
    ):
        merged.source = "regex"
    return merged


# ------------------------------------------------------------------------------
# LLMExtractor
# ------------------------------------------------------------------------------
class LLMExtractor:
    """
    One small Groq JSON-mode call per turn. Designed to run in the background.

    The client has max_retries=0 so a bad provider day cannot queue up multiple
    requests and burn the call's time. The manager adds a hard timeout.
    """

    def __init__(
        self,
        api_key: Optional[str] = None,
        base_url: Optional[str] = None,
        model: Optional[str] = None,
        timeout_s: float = 8.0,
        max_completion_tokens: int = 400,
        reasoning_effort: Optional[str] = "low",
        fields: Optional[list[dict[str, Any]]] = None,
    ) -> None:
        self._api_key = api_key or os.environ.get("GROQ_API_KEY", "")
        if not self._api_key:
            raise EnvironmentError("GROQ_API_KEY is required for LLM extraction")

        self._fields = [
            field for field in (fields or []) if str(field.get("key") or "").strip()
        ]
        self._custom_mode = bool(self._fields)
        self._system_prompt = (
            build_custom_extraction_prompt(self._fields)
            if self._custom_mode
            else EXTRACTION_SYSTEM_PROMPT
        )

        self._base_url = base_url or os.environ.get(
            "GROQ_EXTRACTION_BASE_URL", "https://api.groq.com/openai/v1"
        )
        self.model = model or os.environ.get(
            "LLM_EXTRACTION_MODEL", os.environ.get("GROQ_MODEL", "openai/gpt-oss-20b")
        )
        self._timeout_s = timeout_s
        self._max_completion_tokens = max_completion_tokens
        self._reasoning_effort = (reasoning_effort or "").strip() or None

        self._client = AsyncOpenAI(
            api_key=self._api_key,
            base_url=self._base_url,
            max_retries=0,
            timeout=timeout_s,
        )
        log.info(
            "llm_extractor.initialized",
            model=self.model,
            timeout_s=timeout_s,
            reasoning_effort=self._reasoning_effort,
        )

    async def extract(
        self,
        utterance: str,
        known_facts: dict[str, Any],
        last_question: str = "",
        turn_id: int = 0,
    ) -> tuple[ExtractionResult, ExtractionDiagnostics]:
        """Run one extraction call. Raises only on cancellation/timeout."""
        started = time.perf_counter()
        diagnostics = ExtractionDiagnostics(model=self.model)

        user_prompt = self._build_user_prompt(utterance, known_facts, last_question)
        request: dict[str, Any] = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": self._system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": 0.0,
            "max_completion_tokens": self._max_completion_tokens,
            "response_format": {"type": "json_object"},
        }
        if self._reasoning_effort:
            request["reasoning_effort"] = self._reasoning_effort

        try:
            response = await asyncio.wait_for(
                self._client.chat.completions.create(**request),
                timeout=self._timeout_s,
            )
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            error_text = f"{type(exc).__name__}: {exc}"
            body = getattr(exc, "body", None)
            if body:
                error_text += f" | body={str(body)[:300]}"

            # Groq occasionally rejects its own JSON generation with
            # 400 "Failed to generate JSON". Retry once WITHOUT JSON mode;
            # _decode_json_object can still extract the object from the reply.
            if "Failed to generate JSON" in str(exc):
                log.warning(
                    "llm_extractor.retry_without_json_mode",
                    turn_id=turn_id,
                    error=error_text,
                )
                fallback_request = dict(request)
                fallback_request.pop("response_format", None)
                try:
                    response = await asyncio.wait_for(
                        self._client.chat.completions.create(**fallback_request),
                        timeout=self._timeout_s,
                    )
                except asyncio.CancelledError:
                    raise
                except Exception as retry_exc:
                    error_text += (
                        f" | retry: {type(retry_exc).__name__}: {retry_exc}"
                    )
                    diagnostics.error = error_text
                    diagnostics.latency_ms = round(
                        (time.perf_counter() - started) * 1000, 1
                    )
                    log.warning(
                        "llm_extractor.request_failed",
                        turn_id=turn_id,
                        error=diagnostics.error,
                        latency_ms=diagnostics.latency_ms,
                    )
                    return ExtractionResult(source="llm"), diagnostics
            else:
                diagnostics.error = error_text
                diagnostics.latency_ms = round(
                    (time.perf_counter() - started) * 1000, 1
                )
                log.warning(
                    "llm_extractor.request_failed",
                    turn_id=turn_id,
                    error=diagnostics.error,
                    latency_ms=diagnostics.latency_ms,
                )
                return ExtractionResult(source="llm"), diagnostics

        diagnostics.latency_ms = round((time.perf_counter() - started) * 1000, 1)
        content = ""
        try:
            content = response.choices[0].message.content or ""
            payload = _decode_json_object(content)
        except Exception as exc:
            diagnostics.error = f"JSON parse failed: {exc}"
            diagnostics.raw_preview = content[:200]
            log.warning(
                "llm_extractor.json_failed",
                turn_id=turn_id,
                error=diagnostics.error,
                raw_preview=diagnostics.raw_preview,
            )
            return ExtractionResult(source="llm"), diagnostics

        usage = getattr(response, "usage", None)
        if usage is not None:
            diagnostics.prompt_tokens = int(getattr(usage, "prompt_tokens", 0) or 0)
            diagnostics.completion_tokens = int(
                getattr(usage, "completion_tokens", 0) or 0
            )

        result, rejected = parse_extraction_payload(
            payload,
            utterance,
            last_question=last_question,
            fields=self._fields if self._custom_mode else None,
        )
        diagnostics.rejected_fields = rejected

        log.info(
            "llm_extractor.result",
            turn_id=turn_id,
            latency_ms=diagnostics.latency_ms,
            prompt_tokens=diagnostics.prompt_tokens,
            completion_tokens=diagnostics.completion_tokens,
            location=result.location,
            budget_rupees=result.budget_rupees,
            property_type=result.property_type,
            bedrooms=result.bedrooms,
            timeline=result.timeline,
            consent=result.consent,
            opted_out=result.opted_out,
            goodbye=result.goodbye,
            custom_fields=result.custom_fields or None,
            rejected=rejected,
        )
        return result, diagnostics

    async def aclose(self) -> None:
        """Close the HTTP client when the call ends."""
        try:
            await self._client.close()
        except Exception:
            pass

    def _build_user_prompt(
        self,
        utterance: str,
        known_facts: dict[str, Any],
        last_question: str,
    ) -> str:
        # Keep this compact: only facts that can resolve a correction/consent.
        if self._custom_mode:
            known = {
                key: value
                for key, value in known_facts.items()
                if value is not None and key != "opted_out"
            }
            field_spec = "\n".join(
                f"- {field.get('key')}: {field.get('label') or field.get('key')} "
                f"({field.get('type') or 'text'})"
                for field in self._fields
            )
            return (
                f"Fields to extract:\n{field_spec}\n\n"
                f"Known facts (do not repeat unless the caller changes them): "
                f"{json.dumps(known, ensure_ascii=False)}\n"
                f"Last agent question: {json.dumps(last_question or '', ensure_ascii=False)}\n"
                f"Caller utterance: {json.dumps(utterance, ensure_ascii=False)}\n"
                "Return the JSON object now."
            )

        known = {
            key: known_facts.get(key)
            for key in ("location", "budget_rupees", "property_type", "bedrooms", "timeline", "consent")
            if known_facts.get(key) is not None
        }
        return (
            f"Known facts (do not repeat unless the caller changes them): "
            f"{json.dumps(known, ensure_ascii=False)}\n"
            f"Last agent question: {json.dumps(last_question or '', ensure_ascii=False)}\n"
            f"Caller utterance: {json.dumps(utterance, ensure_ascii=False)}\n"
            "Return the JSON object now."
        )
