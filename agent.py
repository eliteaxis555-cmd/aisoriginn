# ==============================================================================
# agent.py — Telugu Real-Estate Voice Agent (LiveKit Agents 1.x Architecture)
#
# IN SIMPLE WORDS:
# This file is the "Brain and Director" of the voice agent.
# It uses the modern LiveKit Agents 1.x AgentSession architecture:
#
# 1. Welcomes caller with a clear Telugu greeting.
# 2. Listens to caller using Soniox (Telugu Speech-To-Text).
# 3. Intercepts speech before AI generation in on_user_turn_completed():
#    - Advances session turn ID
#    - Preserves exact raw Telugu transcript
#    - Normalizes numbers (Lakhs, Crores, BHK)
#    - Updates new_message content so Groq receives normalized text
#    - Injects collected real-estate facts into system instructions
#    - Distinguishes customer questions (Groq LLM) vs simple qualification (StopResponse)
# 4. Speaks replies in realistic Telugu using Cartesia TTS (Sonic 3.5).
# ==============================================================================

from __future__ import annotations

import asyncio
from collections import deque
from dataclasses import asdict, replace
import logging
import logging.handlers
import os
import re
import sys
import time
from typing import Any, AsyncIterable, Optional
import uuid
from dotenv import load_dotenv
import structlog

# Read secret API keys from the .env file
load_dotenv()

import livekit.agents as agents
from livekit.agents import (
    APIConnectOptions,
    Agent,
    AgentSession,
    JobContext,
    SessionConnectOptions,
    StopResponse,
    WorkerOptions,
    cli,
    llm as lk_llm,
)
from livekit.plugins import cartesia, openai, silero, soniox
from livekit.agents.voice.agent_session import TurnHandlingOptions

from providers.soniox_v6 import SonioxV6STT

# Internal Phase 1 modules (Normalizer, Policy, Session, Latency)
from core.session import AgentFacts, ConversationSession, QualificationField
from core.platform import PlatformClient, PlatformContext, resolve_context
from pipeline.normalizer import Normalizer, ExtractionResult
from pipeline.output_normalizer import stream_normalize_for_tts
from pipeline.policy import (
    DEFAULT_CLOSING_MESSAGE,
    PolicySelector,
    ResponseMode,
    is_customer_question,
)
from pipeline.context import ContextBuilder, END_MARKER
from pipeline.end_marker import strip_end_marker
from pipeline.llm_extractor import (
    FACT_FIELDS,
    LLMExtractor,
    merge_extraction_results,
)
from pipeline.extraction_manager import ExtractionOutcome, LLMExtractionManager
from pipeline.preemptive_equivalence import hybrid_transcripts_equivalent
from telemetry.latency import (
    LatencyTracker,
    Stage,
    metric_first_audio_ms,
    metric_first_token_ms,
)
from telemetry.call_logger import CallLogger

# Windows consoles often default to cp1252. Telugu transcripts/replies in a log
# call would then raise UnicodeEncodeError and abort the turn. UTF-8 with
# errors="replace" keeps the call alive even on an old terminal.
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        try:
            _stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

# Configure structured logging for clean terminal output
structlog.configure(
    processors=[
        structlog.stdlib.add_log_level,
        structlog.stdlib.PositionalArgumentsFormatter(),
        structlog.processors.TimeStamper(fmt="iso"),
        structlog.processors.StackInfoRenderer(),
        structlog.dev.ConsoleRenderer(),
    ],
    logger_factory=structlog.stdlib.LoggerFactory(),
    wrapper_class=structlog.stdlib.BoundLogger,
    cache_logger_on_first_use=True,
)

log = structlog.get_logger(__name__)


def _patch_roomio_subscription_wait() -> None:
    """Cap the audio-track subscription wait.

    LiveKit's RoomIO publishes the agent's audio track and then waits for a
    subscriber before it releases the first frame. If the browser never
    subscribes (ICE/media issue, or a client that connects after the track is
    published), the wait never resolves: Cartesia reports characters, but the
    agent never enters "speaking" and the caller hears nothing. Cap the wait so
    the agent starts speaking; if the subscriber arrives late it still gets the
    audio from that point on.
    """
    try:
        from livekit import rtc as _rtc
        from livekit.agents.voice.room_io._output import _ParticipantAudioOutput

        async def _publish_track(self) -> None:
            timeout_s = float(os.environ.get("ROOMIO_SUBSCRIPTION_TIMEOUT_S", "12"))
            async with self._lock:
                track = _rtc.LocalAudioTrack.create_audio_track(
                    self._track_name, self._audio_source
                )
                self._publication = await self._room.local_participant.publish_track(
                    track, self._publish_options
                )
                started = time.monotonic()
                try:
                    await asyncio.wait_for(
                        self._publication.wait_for_subscription(),
                        timeout=timeout_s,
                    )
                    log.info(
                        "roomio.subscription_ready",
                        waited_ms=round((time.monotonic() - started) * 1000.0, 1),
                    )
                except asyncio.TimeoutError:
                    log.warning(
                        "roomio.subscription_timeout",
                        timeout_s=timeout_s,
                    )
                if not self._subscribed_fut.done():
                    self._subscribed_fut.set_result(None)

        _ParticipantAudioOutput._publish_track = _publish_track
        log.info("roomio.subscription_wait_capped")
    except Exception as exc:
        log.warning("roomio.patch_failed", error=str(exc))


_patch_roomio_subscription_wait()


def _as_ms(value: Any) -> Optional[float]:
    """Converts a LiveKit metrics value in seconds to milliseconds (None-safe)."""
    if value is None:
        return None
    try:
        return round(float(value) * 1000.0, 1)
    except (TypeError, ValueError):
        return None


def _env_int(name: str, default: int) -> int:
    """Read a positive integer from the environment, falling back safely."""
    try:
        return int(os.environ.get(name, str(default)))
    except (TypeError, ValueError):
        return default


def _env_bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in ("true", "1", "yes", "on")


# Groq accepts different reasoning_effort values per model family. Qwen accepts
# "none" (and that is what makes it fast), but gpt-oss rejects "none" with an
# HTTP 400, so switching the dashboard model must not reuse the Qwen value.
_GPT_OSS_EFFORTS = {"low", "medium", "high"}


def _resolve_reasoning_effort(model: str, requested: str) -> Optional[str]:
    """Returns a reasoning effort the selected model actually accepts."""
    name = (model or "").lower()
    wanted = (requested or "").strip().lower()
    if "gpt-oss" in name:
        return wanted if wanted in _GPT_OSS_EFFORTS else "low"
    if "qwen" in name:
        return wanted or "none"
    return None if not wanted else wanted



def _install_hybrid_equivalence() -> None:
    """
    Replace ONLY LiveKit's partial-vs-final comparison with the hybrid check.

    The preemptive flow itself is untouched: it still starts from the same
    stable partial, calls Groq the same way, and plays/discards the reply the
    same way. This only changes the "is the final transcript close enough to
    keep the early reply?" decision.
    """
    try:
        import livekit.agents.voice.agent_activity as _activity

        if hasattr(_activity, "_transcripts_equivalent"):
            _activity._transcripts_equivalent = hybrid_transcripts_equivalent
            log.info("preemptive.equivalence_mode", mode="hybrid_facts")
        else:
            log.warning("preemptive.equivalence_patch_unavailable")
    except Exception as exc:
        log.warning("preemptive.equivalence_patch_failed", error=str(exc))


# session.stage values -> AgentFacts field names
_STAGE_TO_FIELD: dict[str, str] = {
    "location": "location",
    "budget": "budget_rupees",
    "budget_rupees": "budget_rupees",
    "property_type": "property_type",
    "bedrooms": "bedrooms",
    "timeline": "timeline",
    "consent": "consent",
}


# Pre-recorded / Default welcome greeting in Telugu. Used only when an agent
# has no first_message configured; keep it neutral so a new agent does not
# introduce itself as a real-estate assistant.
GREETING_TEXT = "నమస్కారం! మీకు ఏ ప్రాంతంలో ఇల్లు కావాలి?"
_DYNAMIC_CONTEXT_MARKER = "Current validated lead context:"


# gpt-oss occasionally emits a tool-call token even when the agent defines no
# tools. Groq rejects that completion ("Tool choice is none, but model called a
# tool"), and if both retries fail the turn is silent. A single harmless
# placeholder tool keeps the provider's tool parser valid: the stray call runs
# as a no-op and the model then produces its normal reply.
@lk_llm.function_tool(
    name="noop",
    description="Placeholder only. Never call this tool.",
)
async def _noop_tool() -> str:
    return ""


def _is_tool_call_error(exc: BaseException) -> bool:
    """True when Groq rejected a completion because gpt-oss called a tool."""
    seen: set[int] = set()
    current: Optional[BaseException] = exc
    while current is not None and id(current) not in seen:
        seen.add(id(current))
        text = str(current)
        if "Tool choice is none" in text or "model called a tool" in text:
            return True
        current = current.__cause__ or current.__context__
    return False

# Appended to every agent's prompt (dashboard prompt or built-in). These are
# platform rules, not per-agent copy: they keep refusals from turning into
# repeated questions and keep replies short enough to speak.
PLATFORM_RULES = f"""Platform conversation rules (always follow these):
- The "Current validated lead context" message is authoritative. A field listed under
  Known facts is already answered: never ask about it again, even if it is not visible
  in the recent conversation history.
- Ask at most ONE question per reply, and only about the field listed as
  "Next field to collect". Never ask about a different field in the same reply.
- If the caller says no, not interested, don't want it, stop, వద్దు, అక్కర్లేదు,
  is frustrated, or asks not to be called: do not ask the next qualification question.
  Apologise briefly, say a short goodbye in Telugu, and end your reply with {END_MARKER}
  on its own line.
- When the context says FINAL TURN, do not ask anything. Say one short closing sentence:
  their details are noted, our agent will contact them soon to schedule, thank them,
  and say goodbye. End with {END_MARKER}.
- Never speak, spell out, or mention {END_MARKER}. It is removed before speech.
- Never repeat a question the caller has already answered or refused.
- Reply only in Telugu. Never use Chinese, Japanese, Korean, or English words, except proper names and technical terms the caller actually said.
- If the caller asks a question, answer it in one short Telugu sentence first, then ask the next qualification question. Never ignore their question."""


class TeluguRealEstateAgent(Agent):
    """
    LiveKit 1.x Voice Agent subclass.
    Overrides `on_user_turn_completed` to run Telugu normalization, turn-tracking,
    and policy selection BEFORE Groq LLM responds!
    """

    def __init__(
        self,
        session: ConversationSession,
        latency: LatencyTracker,
        normalizer: Normalizer,
        policy: PolicySelector,
        context_builder: ContextBuilder,
        session_id: str,
        agent_session: AgentSession,
        call_logger: Optional[CallLogger] = None,
        extraction_manager: Optional[LLMExtractionManager] = None,
        instructions_override: Optional[str] = None,
        closing_message: str = "",
    ) -> None:
        system_instructions = instructions_override or context_builder.build_system_prompt()
        super().__init__(
            instructions=f"{system_instructions.rstrip()}\n\n{PLATFORM_RULES}"
        )

        self._session = session
        self._latency = latency
        self._normalizer = normalizer
        self._policy = policy
        self._context_builder = context_builder
        self._instructions_override = instructions_override
        self._session_id = session_id
        self._agent_session = agent_session
        self._call_logger = call_logger
        self._extraction_manager = extraction_manager
        self._processed_message_ids: deque[str] = deque(maxlen=128)
        self._active_response_turn_id: int = 0
        # Which turn last wrote each fact. Prevents an old background extraction
        # from overwriting a newer explicit answer.
        self._fact_sources: dict[str, int] = {}
        # Optional Soniox stt-rt-v6 agent-text bridge (set at session build time).
        self._soniox_send_agent_text: Optional[Any] = None
        # Call-ending state. `_end_after_playout` is armed when the LLM appends
        # END_MARKER or when every qualification field is collected. The session
        # closes once the goodbye has finished playing, so the caller always
        # hears it.
        self._closing_message = (closing_message or "").strip()
        self._end_after_playout = False
        self._end_reason = ""
        self._session_closed = False
        self._disconnect_task: Optional[asyncio.Task] = None
        self._agent_session.on("agent_state_changed", self._on_agent_state_changed)

    def _on_agent_state_changed(self, ev: Any) -> None:
        """Close the call after the final reply finished playing.

        This only fires on speaking -> listening transitions. It schedules a
        task; it never awaits anything, so it cannot add latency to a turn.
        """
        if not self._end_after_playout or self._session_closed:
            return
        new_state = getattr(ev, "new_state", None)
        old_state = getattr(ev, "old_state", None)
        if new_state == "listening" and old_state in ("speaking", "thinking"):
            log.info(
                "agent.farewell_played",
                turn_id=self._session.current_turn_id,
                reason=self._end_reason,
            )
            self._schedule_close(0.6)

    def request_end(self, reason: str) -> None:
        """Mark this as the last turn. Synchronous; no network, no waiting."""
        if self._end_after_playout or self._session_closed:
            return
        self._end_after_playout = True
        self._end_reason = reason
        log.info("agent.end_requested", reason=reason, turn_id=self._session.current_turn_id)
        # Backstop: if the SDK never reports speaking -> listening (empty reply,
        # provider error), still hang up instead of looping the call forever.
        self._schedule_close(12.0)

    def _schedule_close(self, delay: float) -> None:
        if self._session_closed:
            return
        self._session_closed = True

        async def _close() -> None:
            try:
                if delay > 0:
                    await asyncio.sleep(delay)
                await self._agent_session.aclose()
            except Exception as exc:
                log.warning("agent.session_aclose_failed", error=str(exc))

        self._disconnect_task = asyncio.create_task(_close())

    def _closing_text(self) -> str:
        return self._closing_message or DEFAULT_CLOSING_MESSAGE

    def _stable_prompt(self) -> str:
        """Dashboard prompt plus platform rules (stable for Groq prefix caching)."""
        base = self._instructions_override or self._context_builder.build_system_prompt()
        return f"{base.rstrip()}\n\n{PLATFORM_RULES}"

    def invalidate_active_turn(self) -> None:
        """Invalidates in-flight response generation on genuine caller interruption."""
        log.info("pipeline.turn_invalidated", previous_active_turn=self._active_response_turn_id)
        self._active_response_turn_id = -1

    # --------------------------------------------------------------------------
    # Background LLM extraction (regex is the fast path; this fills its gaps)
    # --------------------------------------------------------------------------
    def _update_speculative_facts(self, text: str, turn_id: int) -> None:
        """
        Extract facts from a PARTIAL transcript for the in-flight preemptive reply.

        These are never committed to AgentFacts. They only enrich the next LLM
        call so the preemptive reply asks the correct next question. No network,
        no waiting, no preemptive invalidation.
        """
        extraction = self._normalizer.extract(
            text,
            self._expected_field(),
            use_stage_fallback=False,
        )
        values = {
            field: getattr(extraction, field, None)
            for field in FACT_FIELDS
            if getattr(extraction, field, None) is not None
        }
        if values:
            self._session.set_speculative_facts(turn_id, values)
            log.info(
                "transcript.speculative_facts",
                turn_id=turn_id,
                fields=list(values),
            )

    def _start_background_extraction(self, turn_id: int, utterance: str) -> None:
        """Start the extraction call immediately, without blocking the reply."""
        manager = self._extraction_manager
        if manager is None:
            return
        manager.start(
            turn_id=turn_id,
            # Raw text is intentional: the LLM handles Telugu/Tanglish better
            # than the normalized copy, and raw is what the caller actually said.
            utterance=utterance,
            known_facts=(
                dict(self._session.custom_facts)
                if self._session.custom_mode
                else asdict(self._session.facts)
            ),
            last_question=self._session.last_question,
        )

    def _expected_field(self) -> Optional[str]:
        """The field the agent asked about last turn (or the current stage)."""
        return self._session.next_missing_field or _STAGE_TO_FIELD.get(self._session.stage)

    def _should_wait_for_extraction(
        self,
        regex_extraction: ExtractionResult,
        raw_text: str,
    ) -> bool:
        """
        Only spend the grace window when the regex fast path missed the field we
        just asked about. A regex hit is always 0ms added latency.
        """
        expected = self._expected_field()
        if not expected:
            return False
        if self._session.custom_mode:
            if regex_extraction.custom_fields.get(expected) is not None:
                return False
        elif getattr(regex_extraction, expected, None) is not None:
            return False
        # If the caller clearly answered a DIFFERENT slot (e.g. said "30 days"
        # while we were on budget), waiting for the asked slot is pointless.
        # Capture the volunteered field instantly instead of burning the grace.
        if not self._session.custom_mode and any(
            getattr(regex_extraction, field, None) is not None
            for field in FACT_FIELDS
            if field != expected
        ):
            return False
        if regex_extraction.opted_out or regex_extraction.goodbye:
            return False
        if is_customer_question(raw_text):
            return False
        return True

    async def _maybe_enrich_extraction(
        self,
        turn_id: int,
        regex_extraction: ExtractionResult,
        raw_text: str,
    ) -> ExtractionResult:
        """Optionally wait for the LLM result (bounded by grace_ms), then merge."""
        manager = self._extraction_manager
        if manager is None or not manager.enabled:
            return regex_extraction
        if not self._should_wait_for_extraction(regex_extraction, raw_text):
            return regex_extraction

        wait_started = time.perf_counter()
        outcome = await manager.wait(turn_id)
        wait_ms = round((time.perf_counter() - wait_started) * 1000.0, 1)

        if outcome is None or outcome.result is None:
            if self._call_logger:
                self._call_logger.record_turn_streaming_metrics(
                    turn_id,
                    llm_extraction_used=False,
                    llm_extraction_wait_ms=wait_ms,
                )
            return regex_extraction

        outcome.used_for_response = True
        merged = merge_extraction_results(regex_extraction, outcome.result)
        self._record_extraction_metrics(outcome, wait_ms=wait_ms, used=True)
        log.info(
            "extraction.used_for_response",
            turn_id=turn_id,
            wait_ms=wait_ms,
            source=merged.source,
        )
        return merged

    def _record_regex_fact_sources(
        self,
        turn_id: int,
        extraction: ExtractionResult,
    ) -> None:
        """Regex values are precise; mark them as the newest source for the turn."""
        for field in FACT_FIELDS:
            if getattr(extraction, field, None) is not None:
                self._fact_sources[field] = turn_id

    def _merge_llm_extraction(self, outcome: ExtractionOutcome) -> None:
        """
        Called when a background extraction finishes. Applies only fields that
        are newer than the fact's current source, so an old task can never
        overwrite a newer answer.
        """
        if outcome.error:
            log.warning(
                "extraction.merge_skipped",
                turn_id=outcome.turn_id,
                error=outcome.error,
            )
            return

        changed: list[str] = []
        for field in FACT_FIELDS:
            value = getattr(outcome.result, field, None)
            if value is None:
                continue
            if outcome.turn_id < self._fact_sources.get(field, -1):
                # An OLDER turn can never overwrite a newer answer. A same-turn
                # LLM result is allowed to refine the instant provisional regex
                # value (the LLM is the semantic authority; regex only primed
                # the early preemptive reply).
                continue

            current = getattr(self._session.facts, field, None)
            if current == value:
                self._fact_sources[field] = outcome.turn_id
                continue

            self._session.update_fact(
                field,
                value,
                raw_text=outcome.utterance,
                turn_id=outcome.turn_id,
            )
            self._fact_sources[field] = outcome.turn_id
            changed.append(field)

        for field, value in (outcome.result.custom_fields or {}).items():
            if value is None:
                continue
            if outcome.turn_id < self._fact_sources.get(field, -1):
                continue
            current = self._session.custom_facts.get(field)
            if current == value:
                self._fact_sources[field] = outcome.turn_id
                continue
            self._session.update_custom_fact(
                field,
                value,
                raw_text=outcome.utterance,
                turn_id=outcome.turn_id,
            )
            self._fact_sources[field] = outcome.turn_id
            changed.append(field)

        if outcome.result.goodbye:
            self._session.pending_goodbye = True

        if changed:
            for field in changed:
                self._session.reset_field_attempts(field)
            log.info(
                "extraction.facts_merged",
                turn_id=outcome.turn_id,
                fields=changed,
            )
            # Make the new facts available to the NEXT preemptive generation.
            try:
                asyncio.create_task(self.sync_rolling_chat_ctx())
            except RuntimeError:
                pass

        self._record_extraction_metrics(
            outcome,
            used=outcome.used_for_response,
        )

    def _record_extraction_metrics(
        self,
        outcome: ExtractionOutcome,
        wait_ms: Optional[float] = None,
        used: bool = False,
    ) -> None:
        if self._call_logger is None:
            return
        filled = [
            field
            for field in FACT_FIELDS
            if getattr(outcome.result, field, None) is not None
        ]
        filled.extend(
            key
            for key, value in (outcome.result.custom_fields or {}).items()
            if value is not None
        )
        self._call_logger.record_turn_streaming_metrics(
            outcome.turn_id,
            llm_extraction_used=used,
            llm_extraction_ms=outcome.diagnostics.latency_ms,
            llm_extraction_wait_ms=wait_ms,
            llm_extraction_fields=",".join(filled) or None,
            llm_extraction_rejected=",".join(outcome.diagnostics.rejected_fields) or None,
        )

    def llm_node(
        self,
        chat_ctx: lk_llm.ChatContext,
        tools: list,
        model_settings: Any,
    ):
        """
        Inject the freshest facts into every LLM call, including the PREEMPTIVE
        call that starts from a partial transcript.

        This is in-process and synchronous: it adds zero network latency. It also
        means we never have to throw away a preemptive reply just because a new
        fact arrived — the reply already saw the fact (or the stable partial that
        produced it) and asks the correct next question.
        """
        try:
            self._inject_fresh_context(chat_ctx)
        except Exception as exc:
            log.warning("pipeline.context_injection_failed", error=str(exc))
        # gpt-oss occasionally emits a tool-call token even though this agent
        # defines zero tools. Groq rejects that completion ("Tool choice is
        # none, but model called a tool") and the turn can end silent. Keep the
        # normal request tool-free (so the model does not call a placeholder on
        # every turn) and only retry with a placeholder tool if the first
        # attempt produced nothing.
        if not tools:
            # Qwen does not need a tool-choice hint when there are zero tools;
            # "auto" made it emit empty/tool-call-like first attempts, which then
            # triggered the placeholder retry and wasted 150-400 ms.
            model_name = str(getattr(self._agent_session.llm, "model", "") or "")
            choice = "none" if "qwen" in model_name.lower() else "auto"
            model_settings = replace(model_settings, tool_choice=choice)
        log.info(
            "llm.request",
            tool_count=len(tools),
            tool_names=[
                getattr(tool, "name", None)
                or getattr(getattr(tool, "info", None), "name", None)
                for tool in tools
            ][:8],
            tool_choice=str(getattr(model_settings, "tool_choice", None)),
        )
        stream = Agent.default.llm_node(self, chat_ctx, tools, model_settings)
        if tools:
            return stream
        return self._retry_with_placeholder_tool(stream, chat_ctx, model_settings)

    async def _retry_with_placeholder_tool(
        self,
        stream: AsyncIterable[Any],
        chat_ctx: lk_llm.ChatContext,
        model_settings: Any,
    ):
        """Retry a tool-free completion that Groq rejected with a no-op tool.

        Normal turns never see the placeholder tool, so they keep their full
        speed. Only the rare turn where gpt-oss emits a stray tool call pays for
        the extra attempt, and it now produces a reply instead of silence.
        """
        emitted = False
        try:
            async for chunk in stream:
                delta = getattr(chunk, "delta", None)
                if delta is not None and (
                    getattr(delta, "content", None) or getattr(delta, "tool_calls", None)
                ):
                    emitted = True
                yield chunk
        except Exception as exc:
            if not _is_tool_call_error(exc):
                raise
            log.warning("pipeline.llm_tool_hallucination", error=str(exc))
        if emitted:
            return
        log.warning("pipeline.llm_empty_retry_with_placeholder")
        retry = Agent.default.llm_node(
            self,
            chat_ctx,
            [_noop_tool],
            replace(model_settings, tool_choice="auto"),
        )
        async for chunk in retry:
            yield chunk

    def chat_ctx(self) -> lk_llm.ChatContext:
        """The SDK's canonical context, with current facts injected.

        Reading the private ``Agent._chat_ctx`` directly returns the context
        saved at the last commit, so rolling the history between turns dropped
        the newest exchange and the model could ask an answered question again.
        ``Agent.chat_ctx()`` always includes the in-flight turn.
        """
        ctx = Agent.chat_ctx(self)
        try:
            self._inject_fresh_context(ctx)
        except Exception as exc:
            log.warning("pipeline.context_injection_failed", error=str(exc))
        return ctx

    def _inject_fresh_context(self, chat_ctx: lk_llm.ChatContext) -> None:
        """Replace the dynamic-context message with the current facts + partial speculation."""
        speculation: Optional[dict[str, Any]] = None
        final_turn = self._end_after_playout or self._session.next_missing_field is None
        if self._session.custom_mode:
            facts = dict(self._session.custom_facts)
            missing = self._session.missing_custom_fields()
            next_missing = missing[0] if missing else None
            final_turn = final_turn or not missing
            dynamic_context = self._context_builder.build_dynamic_context(
                self._session,
                facts_override=facts,
                next_missing_override=next_missing,
                final_turn=final_turn,
            )
        else:
            facts = asdict(self._session.facts)
            speculation = self._session.speculative_for_turn(
                self._session.current_turn_id + 1
            )
            if speculation:
                facts.update(
                    {key: value for key, value in speculation.items() if value is not None}
                )

            merged_facts = replace(
                self._session.facts,
                **{
                    key: value
                    for key, value in facts.items()
                    if key in AgentFacts.__dataclass_fields__
                },
            )
            next_missing = self._policy._next_missing_field(merged_facts, self._session)
            final_turn = final_turn or next_missing is None
            dynamic_context = self._context_builder.build_dynamic_context(
                self._session,
                facts_override=facts,
                next_missing_override=next_missing,
                final_turn=final_turn,
            )

        # Keep the stable system prompt + conversation history byte-for-byte
        # stable for Groq prefix caching. Only the dynamic message moves.
        items = [
            item
            for item in chat_ctx.items
            if not (
                getattr(item, "role", None) == "system"
                and _DYNAMIC_CONTEXT_MARKER
                in (getattr(item, "text_content", None) or "")
            )
        ]
        if not any(getattr(item, "role", None) == "system" for item in items):
            items.insert(
                0,
                lk_llm.ChatMessage(
                    role="system",
                    content=[self._stable_prompt()],
                ),
            )
        if dynamic_context:
            # Put the state immediately BEFORE the caller's last message. A
            # trailing system message after the user turn is easy for the model
            # to under-weight, which made it ask a field that was already in
            # Known facts. Prefix caching is unaffected: the stable prompt and
            # history stay in the same order.
            insert_at = len(items)
            for index in range(len(items) - 1, -1, -1):
                if getattr(items[index], "role", None) == "user":
                    insert_at = index
                    break
            items.insert(
                insert_at,
                lk_llm.ChatMessage(role="system", content=[dynamic_context]),
            )
        chat_ctx.items[:] = items

        log.debug(
            "pipeline.context_injected",
            turn_id=self._session.current_turn_id,
            speculative=bool(speculation),
            next_missing=next_missing,
            known_facts={
                key: value for key, value in facts.items() if value is not None
            },
        )

    def tts_node(
        self,
        text: AsyncIterable[str],
        model_settings: Any,
    ):
        """
        Chunk-based output normalization before Cartesia TTS:
        buffers streamed tokens into safe speech chunks and normalizes
        currency, numbers, BHK, area units, and times for Telugu speech.

        The same normalized chunks are mirrored to Soniox (stt-rt-v6 agent
        text input) so the recogniser knows what the agent just asked. This is
        fire-and-forget and cannot delay or break synthesis.
        """
        return Agent.default.tts_node(
            self, self._stream_with_agent_text(text), model_settings
        )

    async def _stream_with_agent_text(self, text: AsyncIterable[str]):
        sender = self._soniox_send_agent_text
        turn_open = False
        # The model marks a closing turn with END_MARKER. Strip it before TTS
        # (so it is never spoken) and arm the hangup for after playout.
        filtered = strip_end_marker(
            text, on_marker=lambda: self.request_end("llm_end_marker")
        )
        try:
            async for chunk in stream_normalize_for_tts(filtered):
                if sender is not None and chunk:
                    if not turn_open:
                        turn_open = True
                    try:
                        sender(chunk, end_of_segment=False)
                    except Exception as exc:  # pragma: no cover - defensive
                        log.debug("stt.agent_text_send_failed", error=str(exc))
                yield chunk
        finally:
            if sender is not None and turn_open:
                try:
                    sender("", end_of_segment=True)
                except Exception:
                    pass

    async def sync_rolling_chat_ctx(self, max_exchanges: int = 10) -> None:
        """
        Keeps the chat context trimmed to:
          1. Stable SYSTEM_PROMPT (index 0, for Groq prefix caching)
          2. The last `max_exchanges` (user+assistant) turns
          3. Latest `dynamic_context` system message

        Kept generous on purpose: the known facts are restated in the dynamic
        context every turn, so a longer history only helps the model see that a
        question was already asked and answered.

        Updating the context between turns ensures LiveKit's `preemptive_generation`
        runs with up-to-date facts and is NOT invalidated inside `on_user_turn_completed`.
        """
        try:
            current_items = list(Agent.chat_ctx(self).items)
        except Exception:
            return

        dialogue_items = [
            item
            for item in current_items
            if getattr(item, "role", None) in ("user", "assistant")
        ]
        # Keep only the last max_exchanges (user + assistant pairs = 2 * max_exchanges)
        trimmed_dialogue = dialogue_items[-(max_exchanges * 2) :] if max_exchanges > 0 else []
        # Drop degenerate one-word assistant turns ("మ", "మీ"). If they stay in
        # the rolling context, the model mimics them and keeps replying with a
        # single syllable on every following turn.
        trimmed_dialogue = [
            item
            for item in trimmed_dialogue
            if not (
                getattr(item, "role", None) == "assistant"
                and len((getattr(item, "text_content", None) or "").strip()) < 8
            )
        ]

        # Preserve LiveKit's single stable instructions system message at index 0 if present,
        # otherwise insert SYSTEM_PROMPT once.
        stable_sys = next(
            (
                item
                for item in current_items
                if getattr(item, "role", None) == "system"
                and _DYNAMIC_CONTEXT_MARKER not in (getattr(item, "text_content", None) or "")
            ),
            None,
        )
        if stable_sys is None:
            stable_sys = lk_llm.ChatMessage(
                role="system", content=[self._stable_prompt()]
            )

        new_ctx = lk_llm.ChatContext()
        new_ctx.items.append(stable_sys)
        new_ctx.items.extend(trimmed_dialogue)

        # Ensure next_missing_field is populated before Turn 1 (starts as None on greeting)
        if self._session.next_missing_field is None and self._session.stage not in ("handoff", "ended"):
            if self._session.custom_mode:
                missing = self._session.missing_custom_fields()
                self._session.next_missing_field = missing[0] if missing else None
            else:
                self._session.next_missing_field = self._policy._next_missing_field(
                    self._session.facts, self._session
                )

        dynamic_context = self._context_builder.build_dynamic_context(self._session)
        if dynamic_context:
            new_ctx.items.append(lk_llm.ChatMessage(role="system", content=[dynamic_context]))

        await self.update_chat_ctx(new_ctx)
        log.info(
            "pipeline.rolling_ctx_synced",
            total_items=len(new_ctx.items),
            dialogue_msgs=len(trimmed_dialogue),
            stage=self._session.stage,
            next_missing=self._session.next_missing_field,
        )

    async def _handle_opt_out_farewell(self, farewell_handle: Any) -> None:
        """Waits for farewell speech playout to finish completely before disconnecting."""
        try:
            if hasattr(farewell_handle, "wait_for_playout"):
                await farewell_handle.wait_for_playout()
            elif hasattr(farewell_handle, "__await__"):
                await farewell_handle
        except Exception as e:
            log.warning("agent.opt_out_playout_error", error=str(e))
        try:
            room = getattr(self._agent_session, "room", None)
            if room:
                await room.disconnect()
        except Exception as e:
            log.warning("agent.opt_out_disconnect_error", error=str(e))

    async def _handle_final_farewell(self, farewell_handle: Any) -> None:
        """Let the closing sentence finish, then end the session and save the call."""
        try:
            if hasattr(farewell_handle, "wait_for_playout"):
                await farewell_handle.wait_for_playout()
            elif hasattr(farewell_handle, "__await__"):
                await farewell_handle
        except Exception as e:
            log.warning("agent.final_farewell_playout_error", error=str(e))
        log.info("agent.final_farewell_complete", session_id=self._session_id)
        self._schedule_close(0.6)

    async def on_user_turn_completed(
        self,
        turn_ctx: lk_llm.ChatContext,
        new_message: lk_llm.ChatMessage,
    ) -> None:
        """
        Called when caller finishes speaking, BEFORE LLM starts generating!
        1. Checks for duplicate message events via verified event identifier with bounded memory
        2. Advances Turn ID exactly once
        3. Preserves raw transcript without modification and normalizes numbers (Lakhs, Crores, BHK)
        4. Updates new_message with normalized text so LLM understands properly
        5. Extracts facts (Budget, Location, BHK) + merges partial speculation
        6. Leaves the chat context untouched; llm_node() injects fresh facts at
           request time so the preemptive reply is never invalidated
        7. Enforces turn-version protection against stale responses
        8. Selects response mode:
           - PYTHON_DIRECT: speaks direct answer & stops normal LLM via StopResponse()
           - LLM_GENERATE: lets Groq LLM answer customer queries naturally
        """
        raw_text = new_message.text_content or ""
        if not raw_text.strip():
            return

        # Phase 1: Reliable message ID duplicate detection (allows repeated sentences in different turns)
        msg_id = getattr(new_message, "id", None)
        if not msg_id:
            # Deterministic content+time fallback replacing unstable object memory address id(new_message)
            content_str = new_message.text_content or ""
            msg_id = f"{getattr(new_message, 'created_at', 0.0)}_{hash(content_str)}"

        if msg_id in self._processed_message_ids:
            log.warning("pipeline.duplicate_message_ignored", message_id=msg_id)
            return
        self._processed_message_ids.append(msg_id)

        # Advance the session turn ID exactly once per confirmed turn
        current_turn_id = self._session.advance_turn()
        self._active_response_turn_id = current_turn_id
        # Ensure latency tracker is tracking current_turn_id (capturing T0/T1 already recorded on pending turn)
        if self._latency.get_turn(current_turn_id) is None:
            self._latency.new_turn(current_turn_id)
        else:
            self._latency._current_turn_id = current_turn_id

        log.info("pipeline.turn_start", turn_id=current_turn_id, text=raw_text, message_id=msg_id)

        # 1. Clean and normalize (Telugu words, numbers, lakhs, crores)
        # Preserve original raw transcript exactly as received
        raw_transcript, normalized_transcript = self._normalizer.process(raw_text)

        # LiveKit attaches authoritative user-turn metrics to new_message BEFORE
        # calling this hook: real speech start/end plus endpointing + STT delays.
        # Use them instead of inventing "now - 1000ms" timestamps.
        user_metrics = getattr(new_message, "metrics", None) or {}
        speech_start_ms = _as_ms(user_metrics.get("started_speaking_at"))
        speech_end_ms = _as_ms(user_metrics.get("stopped_speaking_at"))
        eou_ms = _as_ms(user_metrics.get("end_of_turn_delay"))
        stt_ms = _as_ms(user_metrics.get("transcription_delay"))

        now_ms = time.time() * 1000
        self._session.commit_turn(
            raw_transcript=raw_transcript,
            normalized_transcript=normalized_transcript,
            timestamp_start_ms=speech_start_ms if speech_start_ms is not None else now_ms,
            timestamp_end_ms=speech_end_ms if speech_end_ms is not None else now_ms,
        )

        # Record T0 from the SDK's real "last caller speech" timestamp. This is
        # exact and avoids the off-by-one turn problem of user_state_changed.
        # Text-only simulations have no SDK metrics, so fall back to commit time.
        self._latency.record(
            Stage.TURN_END,
            speech_end_ms if speech_end_ms is not None else now_ms,
            turn_id=current_turn_id,
        )
        for key, value in (
            ("eou_delay_ms", eou_ms),
            ("stt_delay_ms", stt_ms),
        ):
            self._latency.set_pipeline_metric(key, value, turn_id=current_turn_id)
        if self._call_logger:
            self._call_logger.record_turn_streaming_metrics(
                current_turn_id,
                overwrite=False,
                eou_delay_ms=eou_ms,
                stt_delay_ms=stt_ms,
            )

        # Preserve original new_message.content when preemptive generation is enabled,
        # because mutating new_message.content alters raw_text_content and invalidates
        # LiveKit's preemptive LLM generation.
        if not os.environ.get("PREEMPTIVE_GENERATION", "true").lower() in ("true", "1", "yes"):
            new_message.content = [normalized_transcript]

        # 2. Extract facts. Regex is deterministic and instant; the LLM only
        # fills its gaps. We wait for the LLM only when the expected field is
        # missing (bounded by LLM_EXTRACTION_GRACE_MS), which is what stops the
        # "sorry, what was your budget?" loop.
        expected_field = self._expected_field()
        extraction = self._normalizer.extract(normalized_transcript, expected_field)
        self._record_regex_fact_sources(current_turn_id, extraction)

        # Partial-transcript facts are a FALLBACK for fields the FINAL transcript
        # missed. The final regex still wins; this only recovers a fact that was
        # audible in the partial but lost in the final/STT cleanup.
        speculation = self._session.speculative_for_turn(current_turn_id)
        if speculation:
            speculative_result = ExtractionResult(
                **{
                    key: value
                    for key, value in speculation.items()
                    if key in ExtractionResult.__dataclass_fields__
                }
            )
            extraction = merge_extraction_results(extraction, speculative_result)
            log.info(
                "pipeline.speculative_merged",
                turn_id=current_turn_id,
                fields=list(speculation),
            )

        # Start the background call only when it can add value. A question,
        # opt-out, or goodbye needs no fact extraction.
        if not (
            extraction.opted_out
            or extraction.goodbye
            or is_customer_question(raw_text)
        ):
            self._start_background_extraction(current_turn_id, raw_text)

        # Grace is 0 by default now: the preemptive reply already saw the
        # speculative facts via llm_node(). This call only records metrics and
        # merges an already-finished background result (rare).
        extraction = await self._maybe_enrich_extraction(
            current_turn_id, extraction, raw_text
        )

        # 3. Policy selector: Decide whether AI is needed or fixed answer
        decision = self._policy.select(self._session, extraction)
        self._latency.record(Stage.PYTHON_COMPLETE)

        log.info(
            "pipeline.policy_decision",
            mode=decision.mode.name,
            stage=decision.next_stage,
            turn_id=current_turn_id,
        )

        if self._session.custom_mode:
            missing = self._session.missing_custom_fields()
            next_missing = missing[0] if missing else None
        else:
            next_missing = self._policy._next_missing_field(self._session.facts, self._session)
        if decision.next_stage:
            self._session.update_stage(decision.next_stage, next_missing)

        # The final facts are now committed; the speculative overlay has served
        # its purpose for the preemptive reply. Clear it so it cannot leak into
        # the next turn.
        self._session.clear_speculative_facts()

        # Phase 1 Turn-version check: Discard response if turn advanced/invalidated while processing
        if not self._session.is_turn_current(current_turn_id) or self._active_response_turn_id != current_turn_id:
            log.warning(
                "pipeline.stale_turn_discarded",
                turn_id=current_turn_id,
                active_turn_id=self._session.current_turn_id,
                response_turn_id=self._active_response_turn_id,
            )
            try:
                self._agent_session.interrupt(force=True)
            except Exception:
                pass
            raise StopResponse()

        # 4. Handle customer opt-out ("not interested") or explicit goodbye ("bye" / "బై")
        if self._session.facts.opted_out or decision.next_stage == "ended":
            end_reply = decision.direct_text or "ధన్యవాదాలు. నమస్కారం."
            end_status = "OPTED_OUT" if self._session.facts.opted_out else "COMPLETED"
            log.info("agent.session_ended_by_caller", session_id=self._session_id, status=end_status)
            if self._call_logger:
                self._call_logger.set_status(end_status)
                self._call_logger.record_turn_response(current_turn_id, end_reply, "PYTHON_DIRECT")
            self._latency.log_turn_report(turn_id=current_turn_id)
            farewell_handle = self._agent_session.say(end_reply)
            asyncio.create_task(self._handle_opt_out_farewell(farewell_handle))
            raise StopResponse()

        # 4b. Every qualification field is collected: close the call.
        # This is state-driven, not transcript matching: the policy returns
        # "handoff" only when all required fields have a value (or were skipped
        # after the clarification cap). Previously this branch just thanked the
        # caller and kept the line open, so the next turn looped.
        if decision.next_stage == "handoff":
            closing = self._closing_text()
            log.info(
                "agent.all_fields_collected_closing",
                session_id=self._session_id,
                custom_mode=self._session.custom_mode,
                turn_id=current_turn_id,
            )
            if self._call_logger:
                self._call_logger.set_status("COMPLETED")
                self._call_logger.record_turn_response(
                    current_turn_id, closing, "PYTHON_DIRECT"
                )
            self._latency.log_turn_report(turn_id=current_turn_id)
            farewell_handle = self._agent_session.say(closing)
            asyncio.create_task(self._handle_final_farewell(farewell_handle))
            raise StopResponse()

        # 5. Handle Direct Response (qualification question)
        # Every turn is phrased by the LLM. The policy still decides which
        # field to ask next, but the wording is generated (set false only when
        # you deliberately want the fixed Python questions spoken verbatim).
        always_use_llm = os.environ.get("ALWAYS_USE_LLM", "true").lower() in ("true", "1", "yes")
        is_testing = "pytest" in sys.modules or os.environ.get("PYTEST_CURRENT_TEST") is not None
        if is_testing and os.environ.get("FORCE_LLM_TEST", "").lower() not in ("true", "1", "yes"):
            always_use_llm = False

        if (
            not always_use_llm
            and decision.mode == ResponseMode.PYTHON_DIRECT
            and decision.direct_text
        ):
            log.info(
                "pipeline.direct_response",
                text_preview=decision.direct_text[:60],
                turn_id=current_turn_id,
            )
            if self._call_logger:
                self._call_logger.record_turn_response(
                    current_turn_id, decision.direct_text, "PYTHON_DIRECT"
                )
            # Remember the exact question we asked; the consent safety check
            # uses this to make sure "yes" answers the right question.
            self._session.last_question = decision.direct_text
            self._latency.log_turn_report(turn_id=current_turn_id)
            self._agent_session.say(decision.direct_text)
            raise StopResponse()

        # 6. LLM Conversational Mode:
        # Do NOT mutate turn_ctx with dynamic facts here. llm_node() injects the
        # freshest facts at request time (including partial speculation), so the
        # preemptive reply is never invalidated and no latency is added.
        if self._call_logger:
            self._call_logger.record_turn_response(current_turn_id, "[LLM Generation]", "LLM_GENERATE")

        stable_system_prompt = self._stable_prompt()
        if not any(getattr(item, "role", None) == "system" for item in turn_ctx.items):
            turn_ctx.items.insert(
                0,
                lk_llm.ChatMessage(role="system", content=[stable_system_prompt]),
            )

        log.info(
            "pipeline.llm_response_delegated",
            turn_id=current_turn_id,
            stable_prompt_chars=len(stable_system_prompt),
            preemptive_ctx_preserved=True,
            context_injected_at_llm_node=True,
        )


_TEMPLATE_RE = re.compile(r"\{\{\s*([\w.]+)\s*\}\}")


def render_template(
    text: str, variables: dict[str, Any], *, keep_unknown: bool = False
) -> str:
    """Replace {{variable}} placeholders with lead/campaign values.

    Unknown placeholders are removed by default so template tokens are never
    spoken or sent to the model. A known key with no value becomes an empty
    string.
    """
    if not text:
        return text

    def _replace(match: re.Match[str]) -> str:
        key = match.group(1)
        if key not in variables:
            return match.group(0) if keep_unknown else ""
        value = variables.get(key)
        return "" if value is None else str(value)

    return _TEMPLATE_RE.sub(_replace, text)


def validate_environment(
    providers: Optional[dict[str, Any]] = None,
    agent_config: Optional[dict[str, Any]] = None,
) -> None:
    """Validate credentials, preferring keys configured in the dashboard."""
    providers = providers or {}
    stt_cfg = (agent_config or {}).get("stt") or {}
    stt_provider_choice = str(
        stt_cfg.get("provider") or os.environ.get("STT_PROVIDER", "soniox")
    ).strip().lower()
    if stt_provider_choice not in ("soniox", "whisper"):
        raise ValueError(
            f"Invalid STT_PROVIDER '{stt_provider_choice}'. Allowed values are 'soniox' or 'whisper'."
        )

    soniox_key = providers.get("soniox") or os.environ.get("SONIOX_API_KEY", "").strip()
    groq_key = providers.get("groq") or os.environ.get("GROQ_API_KEY", "").strip()
    cartesia_key = providers.get("cartesia") or os.environ.get("CARTESIA_API_KEY", "").strip()

    if not cartesia_key:
        raise ValueError("CARTESIA_API_KEY is required. Add it in Settings → Provider keys or .env.")
    if not groq_key:
        raise ValueError("GROQ_API_KEY is required. Add it in Settings → Provider keys or .env.")
    if stt_provider_choice == "whisper":
        return
    if not soniox_key:
        raise ValueError("SONIOX_API_KEY is required for Soniox STT. Add it in Settings → Provider keys or .env.")


async def entrypoint(ctx: JobContext) -> None:
    """
    Main job entrypoint triggered when a call arrives.
    """
    session_id = str(uuid.uuid4())[:8]

    # Persist runtime logs (including SDK errors/warnings) with rotation (5 MB x 3)
    if "pytest" not in sys.modules:
        os.makedirs("call_logs", exist_ok=True)
        root_logger = logging.getLogger()
        if not any(isinstance(h, logging.handlers.RotatingFileHandler) and h.baseFilename.endswith("runtime.log") for h in root_logger.handlers):
            fh = logging.handlers.RotatingFileHandler(
                os.path.join("call_logs", "runtime.log"),
                maxBytes=5 * 1024 * 1024,
                backupCount=3,
                encoding="utf-8",
            )
            fh.setLevel(logging.INFO)
            root_logger.addHandler(fh)

    # Install after the file handler exists so the mode line is recorded.
    _install_hybrid_equivalence()
    log.info("agent.session_start", session_id=session_id)

    # 1. Connect to the LiveKit Room
    await ctx.connect()

    # 1b. Load dashboard configuration + lead context (best effort, never blocks the call)
    # Construct the HTTP client in a worker thread: SSL context creation is
    # synchronous and otherwise blocks the audio loop for ~300ms per call.
    platform = await asyncio.to_thread(PlatformClient.from_env)
    platform_ctx = resolve_context(
        getattr(ctx.job, "metadata", None),
        getattr(ctx.room, "metadata", None),
        getattr(ctx.room, "name", None),
    )
    platform_config: Optional[dict[str, Any]] = None
    platform_lead: Optional[dict[str, Any]] = None
    if platform.enabled:
        # Fetch lead context in parallel; only the config is needed before
        # provider construction, so this saves a full round trip.
        lead_task = (
            asyncio.create_task(platform.get_lead_context(platform_ctx.lead_id, platform_ctx.call_id))
            if platform_ctx.lead_id
            else None
        )
        platform_config = await platform.get_config(platform_ctx.agent_id)
        platform_lead = await lead_task if lead_task is not None else None
        log.info(
            "platform.context_loaded",
            call_id=platform_ctx.call_id,
            lead_id=platform_ctx.lead_id,
            agent_id=platform_ctx.agent_id,
            has_config=bool(platform_config),
            has_lead=bool(platform_lead),
        )
        if not platform_config:
            # The dashboard is unreachable or rejected the agent secret. The
            # call still runs, but it will use the built-in default greeting
            # instead of the dashboard's first message. Make that impossible to
            # miss in the deployment logs.
            log.error(
                "platform.config_missing_using_defaults",
                agent_id=platform_ctx.agent_id,
                base_url=os.environ.get("PLATFORM_BASE_URL", ""),
                hint=(
                    "Check PLATFORM_BASE_URL is the public dashboard URL, "
                    "PLATFORM_AGENT_SECRET matches agent_credentials, and the "
                    "dashboard is reachable from this machine."
                ),
            )

    # 2. Initialize tracking & pipeline state
    platform_agent_cfg = (platform_config or {}).get("agent") or {}
    config_source = "dashboard" if platform_agent_cfg else "default"
    behavior_cfg = platform_agent_cfg.get("behavior") or {}
    qualification_fields = [
        QualificationField.from_dict(item)
        for item in (behavior_cfg.get("qualification_fields") or [])
        if isinstance(item, dict) and str(item.get("key") or "").strip()
    ]
    log.info(
        "agent.qualification_fields",
        mode="custom" if qualification_fields else "real_estate",
        fields=[field.key for field in qualification_fields],
    )

    session = ConversationSession(session_id=session_id, fields=qualification_fields)
    latency = LatencyTracker(session_id=session_id)
    latency.new_turn(turn_id=0)
    call_logger = CallLogger(session_id=session_id, room_name=getattr(ctx.room, "name", None))

    normalizer = Normalizer()
    policy = PolicySelector()
    context_builder = ContextBuilder()

    # 3. Initialize Provider Plugins from the dashboard configuration
    # (falls back to .env when the dashboard has no stored key)
    platform_providers = (platform_config or {}).get("providers") or {}
    stt_cfg = platform_agent_cfg.get("stt") or {}
    llm_cfg = platform_agent_cfg.get("llm") or {}
    tts_cfg = platform_agent_cfg.get("tts") or {}

    # Lead + campaign values used by {{placeholders}} in the prompt, first
    # message and disclosure. The dashboard preview uses the same names.
    platform_variables: dict[str, Any] = {}
    if platform_lead:
        platform_variables.update(platform_lead.get("variables") or {})
        lead_row = platform_lead.get("lead") or {}
        platform_variables.setdefault("lead_name", lead_row.get("name"))
        platform_variables.setdefault("city", lead_row.get("city"))
        qualification = lead_row.get("qualification") or {}
        platform_variables.setdefault("budget", qualification.get("budget_max"))
        platform_variables.setdefault("project", (lead_row.get("custom_fields") or {}).get("project"))

    system_prompt = render_template(
        str(platform_agent_cfg.get("system_prompt") or ""), platform_variables
    )
    disclosure_text = render_template(
        str(platform_agent_cfg.get("disclosure_text") or ""), platform_variables
    )
    if disclosure_text:
        system_prompt = (
            f"{system_prompt}\n\nDisclosure that must be communicated at the start "
            f"of the call:\n{disclosure_text}"
        )
    first_message = render_template(
        str(platform_agent_cfg.get("first_message") or GREETING_TEXT), platform_variables
    )
    first_message = re.sub(r"\s{2,}", " ", first_message).strip() or GREETING_TEXT
    configured_first_message = bool(str(platform_agent_cfg.get("first_message") or "").strip())
    log.info(
        "agent.template_rendered",
        variables=sorted(key for key, value in platform_variables.items() if value not in (None, "")),
        prompt_chars=len(system_prompt),
        first_message_chars=len(first_message),
        first_message_preview=first_message[:60],
        first_message_source="dashboard" if configured_first_message else "default",
        config_source=config_source,
    )

    validate_environment(platform_providers, platform_agent_cfg)

    groq_key = platform_providers.get("groq") or os.environ.get("GROQ_API_KEY", "").strip()
    soniox_key = platform_providers.get("soniox") or os.environ.get("SONIOX_API_KEY", "").strip()
    cartesia_key = platform_providers.get("cartesia") or os.environ.get("CARTESIA_API_KEY", "").strip()

    stt_provider_choice = str(
        stt_cfg.get("provider") or os.environ.get("STT_PROVIDER", "soniox")
    ).strip().lower()
    stt_language = str(stt_cfg.get("language") or "te").split("-")[0]

    if stt_provider_choice == "whisper":
        stt_model = str(stt_cfg.get("model") or "whisper-large-v3")
        log.info("stt.provider_selected", provider="openai_whisper", model=stt_model)
        stt_provider = await asyncio.to_thread(
            lambda: openai.STT(
                model=stt_model,
                language=stt_language,
                api_key=groq_key,
                base_url="https://api.groq.com/openai/v1",
            )
        )
    else:
        stt_model = str(stt_cfg.get("model") or os.environ.get("SONIOX_MODEL", "stt-rt-v6"))
        # stt-rt-v5 is deprecated (Soniox removes it 2026-12-15) and has slower
        # semantic endpointing. Treat a dashboard value of v5 as v6 unless the
        # operator explicitly opts out, so an old saved draft cannot pin us to v5.
        if stt_model == "stt-rt-v5" and not _env_bool("SONIOX_ALLOW_V5", False):
            stt_model = "stt-rt-v6"
        soniox_base_url = os.environ.get("SONIOX_BASE_URL", "wss://stt-rt.in.soniox.com/transcribe-websocket")
        soniox_endpoint_ms = max(500, min(3000, int(os.environ.get("SONIOX_ENDPOINT_DELAY_MS", "800"))))
        soniox_sensitivity = max(
            -1.0, min(1.0, float(os.environ.get("SONIOX_ENDPOINT_SENSITIVITY", "0.6")))
        )
        soniox_latency_level = max(
            0, min(3, int(os.environ.get("SONIOX_ENDPOINT_LATENCY_LEVEL", "3")))
        )
        soniox_agent_text = _env_bool("SONIOX_AGENT_TEXT_INPUT", True)
        log.info(
            "stt.provider_selected",
            provider="soniox",
            model=stt_model,
            language=stt_language,
            endpoint_delay_ms=soniox_endpoint_ms,
            endpoint_sensitivity=soniox_sensitivity,
            endpoint_latency_level=soniox_latency_level,
            agent_text_input=soniox_agent_text,
        )
        stt_provider = await asyncio.to_thread(
            lambda: SonioxV6STT(
                api_key=soniox_key,
                base_url=soniox_base_url,
                enable_agent_text_input=soniox_agent_text,
                params=soniox.stt.STTOptions(
                    model=stt_model,
                    language_hints=[stt_language, "en"],
                    max_endpoint_delay_ms=soniox_endpoint_ms,
                    endpoint_sensitivity=soniox_sensitivity,
                    endpoint_latency_adjustment_level=soniox_latency_level,
                ),
            )
        )

    # LLM: Groq (OpenAI-compatible). The dashboard can change model, temperature
    # and max tokens; prompt caching is automatic for supported models.
    llm_model = str(llm_cfg.get("model") or os.environ.get("GROQ_MODEL", "qwen/qwen3.8-27b"))
    llm_kwargs: dict[str, Any] = {
        "model": llm_model,
        "api_key": groq_key,
        "base_url": "https://api.groq.com/openai/v1",
        "temperature": float(llm_cfg.get("temperature", os.environ.get("GROQ_TEMPERATURE", "0.6"))),
        "max_completion_tokens": int(llm_cfg.get("max_tokens", os.environ.get("GROQ_MAX_COMPLETION_TOKENS", "512"))),
    }
    reasoning_effort = _resolve_reasoning_effort(
        llm_model, os.environ.get("GROQ_REASONING_EFFORT", "none")
    )
    if reasoning_effort:
        llm_kwargs["reasoning_effort"] = reasoning_effort
    # Groq returns reasoning tokens in `message.reasoning` unless this is off.
    # They do not reach the caller, but they still consume latency and TPM.
    include_reasoning = _env_bool("GROQ_INCLUDE_REASONING", False)
    if not include_reasoning:
        llm_kwargs["extra_body"] = {"include_reasoning": False}
    llm_provider = await asyncio.to_thread(lambda: openai.LLM(**llm_kwargs))
    log.info(
        "llm.provider_selected",
        provider="groq",
        model=llm_model,
        temperature=llm_kwargs["temperature"],
        max_tokens=llm_kwargs["max_completion_tokens"],
        reasoning_effort=llm_kwargs.get("reasoning_effort"),
        include_reasoning=include_reasoning,
    )

    # TTS: Cartesia. The dashboard stores the voice id; a display name falls
    # back to CARTESIA_VOICE_ID from the environment.
    voice = str(tts_cfg.get("voice") or "").strip()
    if not (len(voice) == 36 and voice.count("-") == 4):
        voice = os.environ.get("CARTESIA_VOICE_ID", "db704b21-d067-4cfd-8725-0816d5b29f39")
    tts_speed = tts_cfg.get("speed")
    tts_emotion = (
        str(tts_cfg.get("emotion") or "").strip()
        or os.environ.get("CARTESIA_EMOTION", "").strip()
        or None
    )
    tts_provider = await asyncio.to_thread(
        lambda: cartesia.TTS(
            api_key=cartesia_key,
            model=os.environ.get("CARTESIA_MODEL", "sonic-3.5"),
            voice=voice,
            language=stt_language,
            speed=float(tts_speed) if tts_speed not in (None, "") else None,
            emotion=tts_emotion,
            word_timestamps=False,
        )
    )
    log.info("tts.provider_selected", provider="cartesia", voice=voice, emotion=tts_emotion)

    # VAD: Silero Voice Activity Detector (model load is blocking; keep it off
    # the audio loop). Phone lines are 8 kHz and noisy, so the defaults are
    # tuned for telephony instead of clean desktop microphones:
    #   - 0.55 s silence was the single largest fixed delay in every turn.
    #   - 0.6 activation threshold + 0.15 s minimum speech rejects carrier hiss.
    vad_min_silence = float(os.environ.get("VAD_MIN_SILENCE_DURATION", "0.20"))
    vad_prefix_padding = float(os.environ.get("VAD_PREFIX_PADDING_DURATION", "0.30"))
    vad_min_speech = float(os.environ.get("VAD_MIN_SPEECH_DURATION", "0.15"))
    vad_threshold = float(os.environ.get("VAD_ACTIVATION_THRESHOLD", "0.60"))
    vad_provider = await asyncio.to_thread(
        lambda: silero.VAD.load(
            min_silence_duration=vad_min_silence,
            prefix_padding_duration=vad_prefix_padding,
            min_speech_duration=vad_min_speech,
            activation_threshold=vad_threshold,
        )
    )
    log.info(
        "vad.applied",
        min_silence_duration=vad_min_silence,
        prefix_padding_duration=vad_prefix_padding,
        min_speech_duration=vad_min_speech,
        activation_threshold=vad_threshold,
    )

    # 4. Create LiveKit 1.x AgentSession with dashboard behavior settings
    sensitivity = str(behavior_cfg.get("turn_sensitivity") or "medium").lower()
    endpoint_map = {"low": (0.6, 0.9), "medium": (0.3, 0.5), "high": (0.2, 0.35)}
    default_min, default_max = endpoint_map.get(sensitivity, (0.35, 0.6))
    # With turn_detection="stt" Soniox already waited for its semantic <end>.
    # Any extra endpointing delay is added latency, so the floor is 0. Soniox's
    # own max_endpoint_delay_ms still bounds how long a slow talker can hold us.
    min_endpointing = float(os.environ.get("MIN_ENDPOINTING_DELAY") or 0.0)
    max_endpointing = float(os.environ.get("MAX_ENDPOINTING_DELAY") or 1.0)
    min_interruption_duration = float(os.environ.get("MIN_INTERRUPTION_DURATION", "0.5"))
    min_interruption_words = int(os.environ.get("MIN_INTERRUPTION_WORDS", "1"))
    allow_interruptions = bool(behavior_cfg.get("interruption_allowed", True))
    max_call_seconds = int(platform_agent_cfg.get("max_call_seconds") or 600)
    silence_timeout = float(behavior_cfg.get("silence_timeout_seconds") or 0) or None
    silence_message = str(behavior_cfg.get("silence_message") or "").strip()

    turn_mode_raw = str(os.environ.get("TURN_DETECTION_MODE", "stt")).strip().lower()
    if turn_mode_raw in ("stt", "vad", "manual"):
        turn_detection_mode: Any = turn_mode_raw
    else:
        turn_detection_mode = None
    log.info(
        "behavior.applied",
        sensitivity=sensitivity,
        turn_detection=turn_detection_mode,
        allow_interruptions=allow_interruptions,
        max_call_seconds=max_call_seconds,
        silence_timeout=silence_timeout,
    )
    preemptive_enabled = os.environ.get("PREEMPTIVE_GENERATION", "true").lower() in ("true", "1", "yes")
    # Custom agents have no regex fast path for their fields, so the preemptive
    # reply (built from the partial transcript) cannot see the answer and asks
    # the same question again. Disable it for them by default: correctness beats
    # the ~200 ms it saves. Real-estate (Priya) keeps preemptive generation.
    if session.custom_mode and not _env_bool("PREEMPTIVE_GENERATION_CUSTOM", False):
        preemptive_enabled = False
    preemptive_tts_enabled = os.environ.get("PREEMPTIVE_TTS", "false").lower() in ("true", "1", "yes")
    # A preemptive call can be rejected by Groq (gpt-oss sometimes emits a tool
    # call even with tool_choice="none"). LiveKit's default 3 retries turn that
    # into a 6-7s stall. Cap it so a bad preemptive call falls back to the
    # normal call quickly instead of blocking the turn.
    llm_conn_options = APIConnectOptions(
        max_retry=int(os.environ.get("LLM_MAX_RETRIES", "1")),
        retry_interval=float(os.environ.get("LLM_RETRY_INTERVAL", "0.3")),
        timeout=float(os.environ.get("LLM_TIMEOUT_SECONDS", "8.0")),
    )
    log.info(
        "llm.retry_policy",
        max_retry=llm_conn_options.max_retry,
        retry_interval=llm_conn_options.retry_interval,
    )
    turn_handling = TurnHandlingOptions(
        turn_detection=turn_detection_mode,
        endpointing={
            "mode": "fixed",
            "min_delay": min_endpointing,
            "max_delay": max_endpointing,
        },
        interruption={
            "enabled": allow_interruptions,
            "mode": "vad",
            "discard_audio_if_uninterruptible": True,
            "min_duration": min_interruption_duration,
            "min_words": min_interruption_words,
            "resume_false_interruption": True,
        },
        preemptive_generation={
            "enabled": preemptive_enabled,
            "preemptive_tts": preemptive_tts_enabled,
            "max_speech_duration": 10.0,
            "max_retries": 3,
        },
    )
    session_voice = AgentSession(
        stt=stt_provider,
        llm=llm_provider,
        tts=tts_provider,
        vad=vad_provider,
        user_away_timeout=silence_timeout,
        turn_handling=turn_handling,
        conn_options=SessionConnectOptions(llm_conn_options=llm_conn_options),
    )

    # 5. Create Telugu Agent instance
    agent = TeluguRealEstateAgent(
        session=session,
        latency=latency,
        normalizer=normalizer,
        policy=policy,
        context_builder=context_builder,
        session_id=session_id,
        agent_session=session_voice,
        call_logger=call_logger,
        instructions_override=system_prompt or None,
        closing_message=str(behavior_cfg.get("closing_message") or ""),
    )
    if isinstance(stt_provider, SonioxV6STT) and stt_provider.agent_text_enabled:
        agent._soniox_send_agent_text = stt_provider.send_agent_text

    # 5b. Async LLM fact extraction. Disabled automatically if the key is
    # missing or initialization fails — the regex path still works, so a flaky
    # provider can never take the phone call down.
    if _env_bool("LLM_EXTRACTION_ENABLED", True):
        try:
            extractor = await asyncio.to_thread(
                LLMExtractor,
                api_key=os.environ.get("GROQ_API_KEY"),
                model=os.environ.get("LLM_EXTRACTION_MODEL"),
                timeout_s=float(
                    os.environ.get("LLM_EXTRACTION_REQUEST_TIMEOUT_S", "8")
                ),
                max_completion_tokens=_env_int("LLM_EXTRACTION_MAX_TOKENS", 400),
                reasoning_effort=os.environ.get(
                    "LLM_EXTRACTION_REASONING_EFFORT", "low"
                ),
                fields=[field.__dict__ for field in qualification_fields],
            )
            agent._extraction_manager = LLMExtractionManager(
                extractor,
                enabled=True,
                grace_ms=_env_int("LLM_EXTRACTION_GRACE_MS", 0),
                timeout_ms=_env_int("LLM_EXTRACTION_TIMEOUT_MS", 2500),
                max_inflight=_env_int("LLM_EXTRACTION_MAX_INFLIGHT", 2),
                start_delay_ms=_env_int("LLM_EXTRACTION_START_DELAY_MS", 2000),
                on_done=agent._merge_llm_extraction,
            )
            log.info(
                "llm_extraction.enabled",
                model=extractor.model,
                grace_ms=agent._extraction_manager.grace_ms,
                timeout_ms=agent._extraction_manager.timeout_ms,
            )
        except Exception as exc:
            log.warning("llm_extraction.disabled", error=str(exc))
    else:
        log.info("llm_extraction.disabled_by_env")

    # 5c. Tell the dashboard the call has started (call row appears live).
    # Fire-and-forget: the greeting must not wait for a dashboard round trip.
    if platform.enabled:
        call_started_task = asyncio.create_task(
            platform.call_started(platform_ctx, lead=platform_lead)
        )

    # 4b. Wire Phase 1 documented LiveKit session events (Transcript, Latency, & State)
    @session_voice.on("user_input_transcribed")
    def on_user_input_transcribed(ev):
        """
        Explicit Phase 1 Transcript Event Handling:
        - Logs partial transcripts (provisional, never commits facts or replies).
        - Logs final transcript segments.

        NOTE: STT_FINAL is no longer recorded here. The transcript event's
        `created_at` is not guaranteed to be the moment the final text existed,
        and creating a "pending" turn here left phantom turns in the summary.
        The authoritative transcription delay comes from the user ChatMessage
        metrics (`transcription_delay`) and is recorded in on_user_turn_completed().
        """
        pending_turn_id = session.current_turn_id + 1

        if not ev.is_final:
            # Feed the partial transcript into the speculative-facts overlay.
            # The in-flight preemptive reply reads this via llm_node(), so it
            # can ask the correct next question without waiting for the final.
            agent._update_speculative_facts(ev.transcript, pending_turn_id)
            log.info("transcript.partial", text=ev.transcript, language=str(ev.language), turn_id=pending_turn_id)
        else:
            log.info("transcript.final_segment", text=ev.transcript, language=str(ev.language), turn_id=pending_turn_id)

    @session_voice.on("user_state_changed")
    def on_user_state_changed(ev):
        """
        Detect caller barge-in (interruption).

        NOTE: T0 is NOT recorded here anymore. This event's `created_at` is backdated
        to the last speech frame and is emitted with variable delay, and it uses
        `current_turn_id + 1`, which becomes the wrong turn once the hook has run.
        T0 now comes from the SDK's `stopped_speaking_at` on the user ChatMessage.
        """
        log.info("agent.user_state_changed", old_state=ev.old_state, new_state=ev.new_state)
        if ev.new_state == "away" and silence_message:
            log.info("agent.silence_nudge", message=silence_message)
            session_voice.say(silence_message)
        if ev.new_state == "speaking" and session_voice.agent_state in ("speaking", "thinking"):
            ts_ms = (ev.created_at * 1000) if hasattr(ev, "created_at") and ev.created_at else time.time() * 1000
            pending_turn_id = session.current_turn_id + 1
            log.info("interruption.detected", turn_id=session.current_turn_id, agent_state=session_voice.agent_state)
            if latency.get_turn(pending_turn_id) is None:
                latency.new_turn(pending_turn_id)
            latency.record(Stage.INTERRUPTION_DETECTED, ts_ms, turn_id=pending_turn_id)

    @session_voice.on("agent_state_changed")
    def on_agent_state_changed(ev):
        """
        Detect when agent begins speaking audio to caller (T5) or stops speaking.
        Note: PLAYBACK_FIRST_AUDIO marks the SDK playback transition event.
        """
        log.info("agent.agent_state_changed", old_state=ev.old_state, new_state=ev.new_state)
        ts_ms = (ev.created_at * 1000) if hasattr(ev, "created_at") and ev.created_at else time.time() * 1000
        response_tid = agent._active_response_turn_id if agent._active_response_turn_id > 0 else 0
        if ev.new_state == "speaking":
            # Fallback only. The assistant ChatMessage carries the SDK's exact
            # `started_speaking_at`, which on_conversation_item_added applies.
            turn = latency.get_turn(response_tid) if response_tid > 0 else None
            if (
                turn is not None
                and turn.get(Stage.TURN_END) is not None
                and turn.get(Stage.PLAYBACK_FIRST_AUDIO) is None
            ):
                latency.record(Stage.PLAYBACK_FIRST_AUDIO, ts_ms, turn_id=response_tid)
        elif ev.old_state == "speaking" and ev.new_state != "speaking":
            # Agent finished speaking its turn response
            latency.record(Stage.PLAYBACK_COMPLETE, ts_ms, turn_id=response_tid)
            if response_tid > 0:
                latency.log_turn_report(turn_id=response_tid)

    # Track pending speech_ids created before on_user_turn_completed (preemptive hits)
    preemptive_speech_ids: set[str] = set()
    # Exact speech_id -> user turn mapping for preemptive replies. Without this,
    # metrics arriving after the turn commits were labelled one turn too high.
    speech_turn_ids: dict[str, int] = {}

    @session_voice.on("speech_created")
    def on_speech_created(ev):
        """Logs when a reply SpeechHandle is created (tracks preemptive vs normal generation)."""
        handle = getattr(ev, "speech_handle", None)
        speech_id = getattr(handle, "id", None)
        source = getattr(ev, "source", None)
        pending_turn_id = session.current_turn_id + 1

        # Do not guess from `_active_response_turn_id < pending_turn_id`: after the
        # hook runs, the active turn is N while pending is N+1, so every normal
        # reply looked "preemptive" and all metrics were shifted one turn forward.
        # The activity sets `_preemptive_generation` immediately AFTER this event,
        # so classify on the next loop tick, when the handle is registered.
        def _classify_preemptive() -> None:
            try:
                activity = getattr(session_voice, "_activity", None)
                preemptive = getattr(activity, "_preemptive_generation", None)
                preemptive_handle = getattr(preemptive, "speech_handle", None)
                if preemptive_handle is not None and getattr(preemptive_handle, "id", None) == speech_id:
                    preemptive_speech_ids.add(speech_id)
                    speech_turn_ids[speech_id] = pending_turn_id
                    call_logger.record_turn_streaming_metrics(
                        pending_turn_id, preemptive_hit=True
                    )
                    log.info(
                        "streaming.preemptive_confirmed",
                        speech_id=speech_id,
                        turn_id=pending_turn_id,
                    )
            except Exception as exc:
                log.debug("streaming.preemptive_check_failed", error=str(exc))

        if speech_id:
            asyncio.get_running_loop().call_soon(_classify_preemptive)

        log.info(
            "streaming.speech_created",
            source=source,
            speech_id=speech_id,
            user_initiated=getattr(ev, "user_initiated", None),
            pending_turn_id=pending_turn_id,
        )

    @session_voice.on("metrics_collected")
    def on_metrics_collected(ev):
        """Capture EOU, LLM, and TTS streaming/preemptive metrics and persist to call_logger."""
        m = getattr(ev, "metrics", ev)
        from livekit.agents.metrics import EOUMetrics, LLMMetrics, TTSMetrics

        active_tid = agent._active_response_turn_id if agent._active_response_turn_id > 0 else session.current_turn_id + 1
        m_speech_id = getattr(m, "speech_id", None)
        # Preemptive reply: use the exact turn captured when the speech was created.
        if m_speech_id and m_speech_id in speech_turn_ids:
            active_tid = speech_turn_ids[m_speech_id]

        if isinstance(m, EOUMetrics):
            eou_ms = round(m.end_of_utterance_delay * 1000, 1)
            stt_ms = round(m.transcription_delay * 1000, 1)
            hook_ms = round(m.on_user_turn_completed_delay * 1000, 1)
            speech_id = getattr(m, "speech_id", None)
            preemptive_hit = bool(speech_id and speech_id in preemptive_speech_ids)
            log.info(
                "latency.eou_metrics",
                turn_id=active_tid,
                eou_delay_ms=eou_ms,
                stt_delay_ms=stt_ms,
                hook_delay_ms=hook_ms,
                speech_id=speech_id,
                preemptive_hit=preemptive_hit,
            )
            # Do NOT overwrite the authoritative values recorded in
            # on_user_turn_completed() from the user ChatMessage metrics.
            call_logger.record_turn_streaming_metrics(
                active_tid,
                overwrite=False,
                eou_delay_ms=eou_ms,
                stt_delay_ms=stt_ms,
                hook_delay_ms=hook_ms,
                preemptive_hit=preemptive_hit,
            )
        elif isinstance(m, LLMMetrics):
            # LiveKit's `timestamp` is when the LLM request FINISHED. The real
            # first-token time is: start (timestamp - duration) + ttft.
            first_token_ts_ms = (
                metric_first_token_ms(m.timestamp, m.duration, m.ttft)
                if m.ttft > 0
                else round((m.timestamp - m.duration) * 1000.0, 1)
            )
            latency.record(Stage.LLM_FIRST_TOKEN, first_token_ts_ms, turn_id=active_tid)
            ttft_ms = round(m.ttft * 1000, 1) if m.ttft >= 0 else None
            dur_ms = round(m.duration * 1000, 1) if m.duration else None
            cached_toks = getattr(m, "prompt_cached_tokens", 0) or 0
            reasoning_toks = getattr(m, "reasoning_tokens", 0) or 0
            cancelled = bool(getattr(m, "cancelled", False))
            speech_id = getattr(m, "speech_id", None)
            log.info(
                "latency.llm_metrics",
                turn_id=active_tid,
                ttft_ms=ttft_ms,
                duration_ms=dur_ms,
                prompt_tokens=m.prompt_tokens,
                cached_tokens=cached_toks,
                reasoning_tokens=reasoning_toks,
                completion_tokens=m.completion_tokens,
                cancelled=cancelled,
                speech_id=speech_id,
            )
            if cancelled:
                call_logger.increment_turn_streaming_counter(active_tid, "preemptive_cancelled_count")
            else:
                call_logger.record_turn_streaming_metrics(
                    active_tid,
                    llm_ttft_ms=ttft_ms,
                    llm_duration_ms=dur_ms,
                    llm_prompt_tokens=m.prompt_tokens,
                    llm_cached_tokens=cached_toks,
                    llm_reasoning_tokens=reasoning_toks,
                    llm_completion_tokens=m.completion_tokens,
                )
        elif isinstance(m, TTSMetrics):
            # Same fix as the LLM: timestamp is the END of synthesis.
            first_audio_ts_ms = (
                metric_first_audio_ms(m.timestamp, m.duration, m.ttfb)
                if m.ttfb > 0
                else round((m.timestamp - m.duration) * 1000.0, 1)
            )
            latency.record(Stage.TTS_FIRST_AUDIO, first_audio_ts_ms, turn_id=active_tid)
            ttfb_ms = round(m.ttfb * 1000, 1) if m.ttfb >= 0 else None
            dur_ms = round(m.duration * 1000, 1) if m.duration else None
            cancelled = bool(getattr(m, "cancelled", False))
            log.info(
                "latency.tts_metrics",
                turn_id=active_tid,
                ttfb_ms=ttfb_ms,
                duration_ms=dur_ms,
                characters=m.characters_count,
                cancelled=cancelled,
                speech_id=getattr(m, "speech_id", None),
            )
            if not cancelled:
                call_logger.record_turn_streaming_metrics(
                    active_tid,
                    tts_ttfb_ms=ttfb_ms,
                    tts_duration_ms=dur_ms,
                    tts_characters=m.characters_count,
                )

    @session_voice.on("conversation_item_added")
    def on_conversation_item_added(ev):
        """
        Captures the SDK's authoritative per-turn timing + reply text.

        LiveKit attaches a `metrics` dict to each ChatMessage:
          - user message:      stopped_speaking_at, transcription_delay, end_of_turn_delay,
                               on_user_turn_completed_delay
          - assistant message: started_speaking_at, e2e_latency, llm_node_ttft,
                               tts_node_ttfb, playback_latency
        These are already scoped to the correct speech/turn, so they are immune to
        the preemptive-generation off-by-one problem that broke the event timestamps.
        """
        item = getattr(ev, "item", None)
        if not item:
            return

        role = getattr(item, "role", None)
        tid = agent._active_response_turn_id
        if tid <= 0:
            return

        metrics = getattr(item, "metrics", None) or {}

        if role == "user":
            # The hook already recorded T0/EOU/STT from new_message.metrics;
            # only the post-hook callback delay is new here.
            hook_ms = _as_ms(metrics.get("on_user_turn_completed_delay"))
            latency.set_pipeline_metric("hook_delay_ms", hook_ms, turn_id=tid)
            call_logger.record_turn_streaming_metrics(
                tid, overwrite=False, hook_delay_ms=hook_ms
            )

        elif role == "assistant":
            text = getattr(item, "text_content", "")
            if text:
                log.info("agent.llm_reply_generated", turn_id=tid, reply_preview=text[:60])
                call_logger.record_turn_response(tid, text, "LLM_GENERATE")
                # The extraction prompt uses this to resolve short answers
                # ("అవును", "yes", "అది") against the question that was asked.
                session.last_question = text

            # SDK-computed e2e: first audio frame - last caller speech frame.
            e2e_ms = _as_ms(metrics.get("e2e_latency"))
            if e2e_ms is not None:
                latency.set_e2e_ms(tid, e2e_ms)

            started_ms = _as_ms(metrics.get("started_speaking_at"))
            if started_ms is not None:
                latency.record(Stage.PLAYBACK_FIRST_AUDIO, started_ms, turn_id=tid)

            pipeline_values = {
                "llm_ttft_ms": _as_ms(metrics.get("llm_node_ttft")),
                "tts_ttfb_ms": _as_ms(metrics.get("tts_node_ttfb")),
                "playback_latency_ms": _as_ms(metrics.get("playback_latency")),
            }
            for key, value in pipeline_values.items():
                latency.set_pipeline_metric(key, value, turn_id=tid)
            # Overwrite the live metrics handler's (possibly preemptive-shifted)
            # values with this turn's own authoritative ones.
            call_logger.record_turn_streaming_metrics(tid, **pipeline_values)

            asyncio.create_task(agent.sync_rolling_chat_ctx())

    # 4c. Setup disconnect and close event handlers BEFORE greeting to guard against early disconnect
    stop_event = asyncio.Event()

    def _save_call_record(status: Optional[str] = None) -> None:
        try:
            saved_info = call_logger.save_call(
                session=session,
                latency=latency,
                status=status,
                agent_history=getattr(session_voice, "history", None),
            )
            log.info(
                "call_logger.completed",
                session_id=session_id,
                json_file=saved_info.get("json_path"),
                txt_file=saved_info.get("txt_path"),
            )
        except Exception as e:
            log.warning("call_logger.save_error", error=str(e))

    platform_end_sent = False

    async def _post_platform_end(status: str = "COMPLETED") -> None:
        """Send the final transcript + facts to the dashboard exactly once."""
        nonlocal platform_end_sent
        if platform_end_sent or not platform.enabled:
            return
        platform_end_sent = True
        try:
            call_data = call_logger._build_call_data(
                session,
                latency,
                agent_history=getattr(session_voice, "history", None),
            )
            call_data["agent_config_source"] = config_source
            await platform.call_ended(platform_ctx, call_data, status=status)
            log.info("platform.call_ended_sent", call_id=platform_ctx.call_id)
        except Exception as exc:
            log.warning("platform.call_ended_failed", error=str(exc))

    @session_voice.on("error")
    def on_session_error(ev):
        err = getattr(ev, "error", ev)
        source = getattr(ev, "source", None)
        log.error(
            "agent.session_error",
            source=type(source).__name__ if source else None,
            error=repr(err),
            recoverable=getattr(err, "recoverable", None),
        )

    @session_voice.on("close")
    def on_session_close(ev=None):
        log.info("agent.session_close_event", ev=str(ev))
        _save_call_record(status="COMPLETED")
        asyncio.create_task(_post_platform_end("COMPLETED"))
        stop_event.set()

    @ctx.room.on("disconnected")
    def on_disconnected():
        log.info("agent.room_disconnected")
        _save_call_record(status="DISCONNECTED")
        asyncio.create_task(_post_platform_end("DISCONNECTED"))
        stop_event.set()

    async def _close_after_caller_left() -> None:
        """The caller hung up: end the session so call.ended is posted immediately."""
        await asyncio.sleep(1.5)
        try:
            await session_voice.aclose()
        except Exception as exc:
            log.warning("agent.session_aclose_failed", error=str(exc))
        stop_event.set()

    async def _enforce_max_call() -> None:
        """Hang up automatically at the configured maximum call length."""
        await asyncio.sleep(max_call_seconds)
        log.info("agent.max_call_reached", seconds=max_call_seconds)
        try:
            await session_voice.aclose()
        except Exception as exc:
            log.warning("agent.session_aclose_failed", error=str(exc))
        stop_event.set()

    asyncio.create_task(_enforce_max_call())

    @ctx.room.on("participant_disconnected")
    def on_participant_disconnected(participant):
        identity = getattr(participant, "identity", "") or ""
        # Ignore the agent's own participant and any other bot participants.
        if identity.startswith("agent-"):
            return
        log.info("agent.caller_left", identity=identity)
        asyncio.create_task(_close_after_caller_left())

    # 6. Start the session in the LiveKit room
    await session_voice.start(agent, room=ctx.room)
    log.info("agent.pipeline_started", session_id=session_id)

    # 7. Greet the user in Telugu using the dashboard's first message (TTS).
    # The pre-recorded WAV greeting is intentionally disabled.
    greeting_text = first_message or GREETING_TEXT
    log.info(
        "agent.greeting_start",
        mode="tts",
        chars=len(greeting_text),
        preview=greeting_text[:60],
        config_source=config_source,
    )
    greeting_handle = session_voice.say(greeting_text)
    # SpeechHandle.wait_for_playout() provides a clean coroutine for asyncio.create_task
    if hasattr(greeting_handle, "wait_for_playout"):
        playout_coro = greeting_handle.wait_for_playout()
    else:
        async def _await_greeting():
            await greeting_handle
        playout_coro = _await_greeting()

    playout_task = asyncio.create_task(playout_coro)
    stop_task = asyncio.create_task(stop_event.wait())
    done, pending = await asyncio.wait([playout_task, stop_task], return_when=asyncio.FIRST_COMPLETED)
    for task in pending:
        task.cancel()
    log.info("agent.greeting_complete")
    await agent.sync_rolling_chat_ctx()

    try:
        # 8. Keep session active until caller disconnects or session closes
        await stop_event.wait()
    finally:
        if agent._extraction_manager is not None:
            await agent._extraction_manager.aclose()
        summary = latency.session_summary()
        log.info("agent.session_ended", session_id=session_id, latency_summary=summary)
        _save_call_record(status="COMPLETED")
        await _post_platform_end("COMPLETED")
        await platform.aclose()


if __name__ == "__main__":
    worker_kwargs: dict[str, Any] = {"entrypoint_fnc": entrypoint}
    if os.environ.get("PORT"):
        worker_kwargs["port"] = int(os.environ["PORT"])
    # Keep one process warm even in `dev` mode. The LiveKit dev default is 0,
    # which makes the first test call wait ~5s for a process to boot.
    worker_kwargs["num_idle_processes"] = int(os.environ.get("LIVEKIT_IDLE_PROCESSES", "1"))
    cli.run_app(WorkerOptions(**worker_kwargs))
