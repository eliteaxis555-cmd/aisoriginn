"""
Platform client: the bridge between the LiveKit agent and the Vaani dashboard.

The agent never talks to Supabase. It authenticates with its own per-agent
secret and calls three endpoints:

    GET  /api/agent/v1/config
    GET  /api/agent/v1/lead-context
    POST /api/agent/v1/events

Everything is best-effort: if the platform is unreachable the call still runs.
Set PLATFORM_ENABLED=false (or omit the env vars) to disable it entirely.
"""

from __future__ import annotations

import asyncio
import json
import os
import time
from dataclasses import dataclass
from typing import Any, Optional

import httpx
import structlog

log = structlog.get_logger(__name__)

_TRUE = ("true", "1", "yes", "on")


@dataclass
class PlatformContext:
    """Identifiers for the current call, resolved from room metadata or env."""

    call_id: Optional[str] = None
    lead_id: Optional[str] = None
    campaign_id: Optional[str] = None
    agent_id: Optional[str] = None
    room: Optional[str] = None
    is_test: bool = False


def parse_metadata(raw: Optional[str]) -> dict[str, Any]:
    """LiveKit dispatch metadata is a JSON object, but may be empty or malformed."""
    if not raw:
        return {}
    raw = raw.strip()
    if not raw.startswith("{"):
        return {}
    try:
        value = json.loads(raw)
        return value if isinstance(value, dict) else {}
    except json.JSONDecodeError:
        return {}


def resolve_context(job_metadata: Optional[str], room_metadata: Optional[str], room_name: Optional[str]) -> PlatformContext:
    # Merge both sources: automatic dispatch usually carries room metadata,
    # while explicit dispatch can add job metadata. Job values win on conflict.
    meta = {**parse_metadata(room_metadata), **parse_metadata(job_metadata)}
    return PlatformContext(
        call_id=str(meta["call_id"]) if meta.get("call_id") else os.environ.get("PLATFORM_CALL_ID"),
        lead_id=str(meta["lead_id"]) if meta.get("lead_id") else os.environ.get("PLATFORM_LEAD_ID"),
        campaign_id=str(meta["campaign_id"]) if meta.get("campaign_id") else os.environ.get("PLATFORM_CAMPAIGN_ID"),
        agent_id=str(meta["agent_id"]) if meta.get("agent_id") else os.environ.get("PLATFORM_AGENT_ID"),
        room=room_name,
        is_test=bool(meta.get("is_test"))
        or os.environ.get("PLATFORM_IS_TEST", "").strip().lower() in _TRUE,
    )


class PlatformClient:
    # Shared across the per-call client instances in the same worker process.
    # The worker creates a new PlatformClient for every job, so an instance
    # cache would be empty on every call and could not survive a dashboard
    # hiccup between calls.
    _CONFIG_CACHE: dict[str, dict[str, Any]] = {}
    _CONFIG_CACHE_TS: dict[str, float] = {}

    def __init__(self, base_url: str, agent_id: str, secret: str, timeout: float = 5.0) -> None:
        self.enabled = True
        self.agent_id = agent_id
        self._client = httpx.AsyncClient(
            base_url=base_url.rstrip("/"),
            headers={"Authorization": f"Bearer {secret}"},
            timeout=httpx.Timeout(timeout, connect=2.5),
        )

    @classmethod
    def disabled(cls) -> "PlatformClient":
        instance = cls.__new__(cls)
        instance.enabled = False
        instance.agent_id = ""
        instance._client = None  # type: ignore[assignment]
        return instance

    @classmethod
    def from_env(cls) -> "PlatformClient":
        enabled = os.environ.get("PLATFORM_ENABLED", "").strip().lower() in _TRUE
        base_url = os.environ.get("PLATFORM_BASE_URL", "").strip()
        if base_url and not base_url.startswith(("http://", "https://")):
            # Render's fromService host is a bare hostname; add the scheme.
            base_url = f"https://{base_url}"
        agent_id = os.environ.get("PLATFORM_AGENT_ID", "").strip()
        secret = os.environ.get("PLATFORM_AGENT_SECRET", "").strip()
        if not (enabled and base_url and agent_id and secret):
            return cls.disabled()
        try:
            timeout = float(os.environ.get("PLATFORM_TIMEOUT_SECONDS", "5"))
        except ValueError:
            timeout = 5.0
        log.info("platform.client_enabled", base_url=base_url, agent_id=agent_id)
        return cls(base_url, agent_id, secret, timeout=timeout)

    async def aclose(self) -> None:
        if self._client is not None:
            await self._client.aclose()

    # ------------------------------------------------------------------
    # Reads
    # ------------------------------------------------------------------
    async def get_config(self, agent_id: Optional[str] = None) -> Optional[dict[str, Any]]:
        if not self.enabled:
            return None
        params = {}
        requested = (agent_id or "").strip()
        if requested and requested != self.agent_id:
            params["agent_id"] = requested
        cache_key = requested or self.agent_id
        # Reuse a very recent config so the greeting starts immediately on a
        # retry. A cold dashboard fetch costs 2-5s, which made callers hang up
        # before the agent said a word. Keep the TTL tiny: an agent edit must
        # apply to the very next call, not "eventually".
        ttl_s = float(os.environ.get("AGENT_CONFIG_CACHE_TTL_S", "3"))
        cached = self._CONFIG_CACHE.get(cache_key)
        cached_at = self._CONFIG_CACHE_TS.get(cache_key, 0.0)
        if cached is not None and (time.monotonic() - cached_at) < ttl_s:
            log.debug("platform.config_fresh", agent_id=cache_key, age_ms=round((time.monotonic() - cached_at) * 1000))
            return cached
        # The agent's whole personality lives in this response. Falling back to
        # .env defaults silently makes a test call sound like the wrong agent,
        # so retry once (a cold Next.js route can take longer than the timeout)
        # and then reuse the last good config for this agent.
        for attempt in (1, 2):
            try:
                response = await self._client.get("/api/agent/v1/config", params=params)
                response.raise_for_status()
                payload = response.json()
                self._CONFIG_CACHE[cache_key] = payload
                self._CONFIG_CACHE_TS[cache_key] = time.monotonic()
                agent = (payload or {}).get("agent") or {}
                tts = agent.get("tts") or {}
                llm = agent.get("llm") or {}
                # Proof in the log that the dashboard values were actually
                # loaded for this call. The dashboard's health page shows the
                # same fingerprint, so a mismatch is easy to spot.
                log.info(
                    "platform.config_loaded",
                    agent_id=agent.get("id") or cache_key,
                    agent_name=agent.get("name"),
                    version=agent.get("version"),
                    first_message_chars=len(str(agent.get("first_message") or "")),
                    first_message_preview=str(agent.get("first_message") or "")[:40],
                    voice=tts.get("voice"),
                    model=llm.get("model"),
                    temperature=llm.get("temperature"),
                    qualification_fields=len(
                        ((agent.get("behavior") or {}).get("qualification_fields") or [])
                    ),
                )
                return payload
            except Exception as exc:
                if attempt == 2:
                    cached = self._CONFIG_CACHE.get(cache_key)
                    if cached is not None:
                        log.warning(
                            "platform.config_cached",
                            error=str(exc),
                            agent_id=cache_key,
                        )
                        return cached
                    log.warning("platform.config_failed", error=str(exc))
                    return None
                await asyncio.sleep(0.5)

    async def get_lead_context(
        self, lead_id: str, call_id: Optional[str] = None
    ) -> Optional[dict[str, Any]]:
        if not self.enabled:
            return None
        params = {"lead_id": lead_id}
        if call_id:
            params["call_id"] = call_id
        try:
            response = await self._client.get("/api/agent/v1/lead-context", params=params)
            response.raise_for_status()
            return response.json()
        except Exception as exc:
            log.warning("platform.lead_context_failed", error=str(exc), lead_id=lead_id)
            return None

    # ------------------------------------------------------------------
    # Writes
    # ------------------------------------------------------------------
    async def _post_event(
        self,
        event: str,
        payload: dict[str, Any],
        idempotency_key: str,
    ) -> Optional[dict[str, Any]]:
        if not self.enabled:
            return None
        body = {"event": event, "idempotency_key": idempotency_key, **payload}
        # A single dropped POST used to lose the whole call record: the row
        # stayed "in_progress" and the dashboard never showed the transcript.
        # Retry a couple of times (the endpoint is idempotent by key) and keep
        # the exception type in the log so an empty message is still readable.
        last_exc: Optional[Exception] = None
        for attempt in range(1, 4):
            try:
                response = await self._client.post("/api/agent/v1/events", json=body)
                response.raise_for_status()
                return response.json()
            except Exception as exc:  # noqa: BLE001 - reported below
                last_exc = exc
                log.warning(
                    "platform.event_attempt_failed",
                    event_name=event,
                    attempt=attempt,
                    error=repr(exc),
                )
                if attempt < 3:
                    await asyncio.sleep(0.4 * attempt)
        log.warning(
            "platform.event_failed",
            event_name=event,
            error=repr(last_exc) if last_exc else "",
            event_id=idempotency_key,
        )
        return None

    async def call_started(
        self,
        ctx: PlatformContext,
        lead: Optional[dict[str, Any]] = None,
        direction: str = "outbound",
    ) -> Optional[dict[str, Any]]:
        lead_phone = ((lead or {}).get("lead") or {}).get("phone")
        from_number = os.environ.get("PLATFORM_FROM_NUMBER", "+910000000000")
        to_number = lead_phone or os.environ.get("PLATFORM_TO_NUMBER", "+910000000001")
        if direction == "inbound":
            from_number, to_number = to_number, from_number
        return await self._post_event(
            "call.started",
            {
                "call_id": ctx.call_id,
                "lead_id": ctx.lead_id,
                "campaign_id": ctx.campaign_id,
                "agent_id": ctx.agent_id or self.agent_id,
                "room": ctx.room,
                "direction": direction,
                "from_number": from_number,
                "to_number": to_number,
                "is_test": ctx.is_test,
            },
            idempotency_key=f"{ctx.call_id or ctx.room}:call.started",
        )

    async def call_ended(
        self,
        ctx: PlatformContext,
        call_data: dict[str, Any],
        status: str = "COMPLETED",
    ) -> Optional[dict[str, Any]]:
        payload = build_call_ended_payload(ctx, call_data, status=status)
        payload["agent_id"] = ctx.agent_id or self.agent_id
        return await self._post_event(
            "call.ended",
            payload,
            idempotency_key=f"{ctx.call_id or ctx.room}:call.ended",
        )


# ----------------------------------------------------------------------
# Mapping the agent's call log to the platform's call schema
# ----------------------------------------------------------------------

_QUALIFICATION_INTENT = {
    "FULLY_QUALIFIED": 85,
    "QUALIFIED": 70,
    "PARTIALLY_QUALIFIED": 45,
    "UNQUALIFIED": 20,
    "OPTED_OUT": 5,
}


def build_call_ended_payload(
    ctx: PlatformContext,
    call_data: dict[str, Any],
    status: str = "COMPLETED",
) -> dict[str, Any]:
    facts = call_data.get("lead_facts") or {}
    qualification = str(facts.get("qualification_status") or "UNQUALIFIED")
    opted_out = bool(facts.get("opted_out"))
    consent = facts.get("consent")

    duration = float(call_data.get("duration_seconds") or 0)
    turns_raw = call_data.get("turns") or []
    turn_starts = [
        int(turn.get("timestamp_start_ms") or 0)
        for turn in turns_raw
        if turn.get("timestamp_start_ms") is not None
    ]
    t0 = min(turn_starts) if turn_starts else 0

    turns: list[dict[str, Any]] = []
    for turn in turns_raw:
        user_text = (turn.get("caller_raw_transcript") or "").strip()
        agent_text = (turn.get("agent_response") or "").strip()
        start = int(turn.get("timestamp_start_ms") or 0)
        end = int(turn.get("timestamp_end_ms") or 0)
        if user_text:
            turns.append(
                {
                    "role": "user",
                    "text": user_text,
                    "start_ms": max(0, start - t0),
                    "end_ms": max(0, end - t0),
                }
            )
        if agent_text and agent_text != "[LLM Generation]":
            turns.append(
                {
                    "role": "agent",
                    "text": agent_text,
                    "start_ms": max(0, end - t0),
                    "end_ms": max(0, end - t0),
                }
            )

    if opted_out:
        outcome = "not_interested"
    elif qualification in ("FULLY_QUALIFIED", "QUALIFIED", "PARTIALLY_QUALIFIED"):
        outcome = "interested"
    else:
        outcome = "unknown"

    extracted = {
        "location": facts.get("location"),
        "budget_max": facts.get("budget_rupees"),
        "budget": facts.get("budget_formatted"),
        "property_type": facts.get("property_type"),
        "timeline": facts.get("timeline"),
        "intent_score": _QUALIFICATION_INTENT.get(qualification, 20),
    }
    # Per-agent qualification fields (the dashboard shows these on the call page).
    custom_fields = facts.get("custom_fields")
    if isinstance(custom_fields, dict):
        extracted.update(custom_fields)
    extracted = {key: value for key, value in extracted.items() if value not in (None, "", [])}

    summary_parts = [
        str(facts.get("qualification_description") or "Call completed."),
    ]
    if facts.get("location"):
        summary_parts.append(f"Location: {facts['location']}.")
    if facts.get("budget_formatted"):
        summary_parts.append(f"Budget: {facts['budget_formatted']}.")
    if facts.get("property_type"):
        summary_parts.append(f"Property: {facts['property_type']}.")
    if facts.get("timeline"):
        summary_parts.append(f"Timeline: {facts['timeline']}.")

    streaming = call_data.get("streaming_summary") or {}
    latency = call_data.get("latency_summary") or {}

    def _num(value: Any) -> Optional[float]:
        try:
            if value is None or value == "":
                return None
            number = float(value)
            return number if number == number else None  # drop NaN
        except (TypeError, ValueError):
            return None

    usage = {
        "seconds": round(duration),
        "turns": len(turns_raw),
        "tokens": int(_num(streaming.get("total_tokens")) or 0),
        "prompt_tokens": int(_num(streaming.get("total_prompt_tokens")) or 0),
        "completion_tokens": int(_num(streaming.get("total_completion_tokens")) or 0),
        "cached_tokens": int(_num(streaming.get("total_cached_tokens")) or 0),
        "reasoning_tokens": int(_num(streaming.get("total_reasoning_tokens")) or 0),
        "characters": int(_num(streaming.get("total_tts_characters")) or 0),
    }
    config_source = str(call_data.get("agent_config_source") or "dashboard")
    usage["config_source"] = config_source
    usage = {key: value for key, value in usage.items() if value is not None}

    latency_payload = {
        "avg_ms": _num(latency.get("avg_e2e_ms")),
        "p50_ms": _num(latency.get("p50_e2e_ms")),
        "p95_ms": _num(latency.get("p95_e2e_ms")),
        "min_ms": _num(latency.get("min_e2e_ms")),
        "max_ms": _num(latency.get("max_e2e_ms")),
        "avg_llm_ttft_ms": _num(streaming.get("avg_llm_ttft_ms")),
        "avg_tts_ttfb_ms": _num(streaming.get("avg_tts_ttfb_ms")),
        "avg_eou_ms": _num(streaming.get("avg_eou_delay_ms")),
    }
    latency_payload = {key: value for key, value in latency_payload.items() if value is not None}

    # Everything that went wrong on the call, in plain language. The dashboard
    # renders this list instead of making the operator read the raw logs.
    issues: list[str] = []
    tool_errors = [
        str(turn.get("tool_error"))
        for turn in turns_raw
        if turn.get("tool_error")
    ]
    if tool_errors:
        issues.append(f"{len(tool_errors)} tool error(s)")
    empty_replies = sum(
        1
        for turn in turns_raw
        if turn.get("caller_raw_transcript")
        and not (turn.get("agent_response") or "").strip()
    )
    if empty_replies:
        issues.append(f"{empty_replies} turn(s) with no agent reply")
    if streaming.get("preemptive_cancelled_attempts"):
        issues.append(
            f"{streaming['preemptive_cancelled_attempts']} preemptive attempt(s) cancelled"
        )
    if config_source == "default":
        issues.append(
            "greeting used the built-in default — dashboard config was not loaded"
        )
    if status and status.upper() not in ("COMPLETED", "NORMAL"):
        issues.append(f"ended with status {status.lower()}")

    interruptions = streaming.get("interruptions")
    if interruptions is None:
        interruptions = sum(1 for turn in turns_raw if turn.get("interrupted"))

    avg_response = _num(latency.get("avg_e2e_ms")) or _num(streaming.get("avg_e2e_ms"))

    return {
        "call_id": ctx.call_id,
        "lead_id": ctx.lead_id,
        "room": ctx.room,
        "status": "completed" if duration > 0 else "no_answer",
        "duration_seconds": round(duration),
        "outcome": outcome,
        "sentiment": "negative" if opted_out else "neutral",
        "summary": " ".join(summary_parts),
        "extracted": extracted,
        "turns": turns,
        "consent": bool(consent) if consent is not None else None,
        "do_not_call": opted_out,
        # The dashboard column is an integer; a float here used to make the
        # whole call.ended request fail and leave the call stuck "live".
        "avg_response_ms": round(avg_response) if avg_response else None,
        "interruption_count": interruptions,
        "end_reason": status.lower(),
        "disclosure_played": True,
        "usage": usage,
        "latency": latency_payload,
        "issues": issues,
    }
