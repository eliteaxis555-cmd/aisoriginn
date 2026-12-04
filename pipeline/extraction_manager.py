# ==============================================================================
# pipeline/extraction_manager.py — Background extraction lifecycle
#
# IN SIMPLE WORDS:
# The reply must never wait for the extraction LLM in the common case. This
# manager starts the extraction as a background task at turn commit, lets the
# caller's reply continue, and merges the result into the session as soon as it
# arrives (ready for the NEXT turn).
#
# The only time we wait is the "grace window": if the regex fast path missed the
# field the agent just asked about, we wait up to N ms for the LLM. That turns a
# likely loop ("sorry, what was your budget?") into a correct next question,
# while the common case (regex hit) adds 0 ms.
# ==============================================================================

from __future__ import annotations

import asyncio
from dataclasses import dataclass
from typing import Any, Callable, Optional

import structlog

from pipeline.llm_extractor import ExtractionDiagnostics, LLMExtractor
from pipeline.normalizer import ExtractionResult

log = structlog.get_logger(__name__)


@dataclass
class ExtractionOutcome:
    """Everything one background extraction attempt produced."""

    turn_id: int
    result: ExtractionResult
    diagnostics: ExtractionDiagnostics
    utterance: str = ""
    used_for_response: bool = False
    error: Optional[str] = None

    @property
    def has_facts(self) -> bool:
        if self.result.custom_fields:
            return True
        return any(
            getattr(self.result, field, None) is not None
            for field in (
                "location",
                "budget_rupees",
                "property_type",
                "bedrooms",
                "timeline",
                "consent",
                "opted_out",
                "goodbye",
            )
        )


class LLMExtractionManager:
    """
    Owns the in-flight extraction tasks for one call.

    Unlike a simple "cancel previous task" manager, this allows up to
    `max_inflight` tasks so a fast-talking caller cannot throw away turn N's
    extraction before it finishes. Results are merged with a turn-version guard
    by the caller, so out-of-order completion is safe.
    """

    def __init__(
        self,
        extractor: LLMExtractor,
        *,
        enabled: bool = True,
        grace_ms: int = 0,
        timeout_ms: int = 1500,
        max_inflight: int = 2,
        start_delay_ms: int = 0,
        on_done: Optional[Callable[[ExtractionOutcome], None]] = None,
    ) -> None:
        self._extractor = extractor
        self.enabled = enabled
        self.grace_ms = max(0, int(grace_ms))
        self.timeout_ms = max(100, int(timeout_ms))
        self.max_inflight = max(1, int(max_inflight))
        # Give the response LLM the first shot at Groq. On the free tier a
        # background extraction call started at the same instant competes for
        # the same rate limit and pushes the reply's TTFT up.
        self.start_delay_s = max(0.0, int(start_delay_ms) / 1000.0)
        self._on_done = on_done
        self._tasks: dict[int, asyncio.Task[Optional[ExtractionOutcome]]] = {}
        self._outcomes: dict[int, ExtractionOutcome] = {}
        self._closed = False

    def start(
        self,
        turn_id: int,
        utterance: str,
        known_facts: dict[str, Any],
        last_question: str = "",
    ) -> Optional[asyncio.Task[Optional[ExtractionOutcome]]]:
        """Schedule extraction for a turn. Never awaits the network."""
        if not self.enabled or self._closed or not utterance.strip():
            return None

        # Bound concurrency by dropping the OLDEST task, never the newest.
        if len(self._tasks) >= self.max_inflight:
            oldest_tid = min(self._tasks)
            oldest = self._tasks.pop(oldest_tid, None)
            if oldest is not None and not oldest.done():
                oldest.cancel()
                log.warning(
                    "extraction.dropped_oldest",
                    turn_id=oldest_tid,
                    max_inflight=self.max_inflight,
                )

        task = asyncio.create_task(
            self._run(
                turn_id=turn_id,
                utterance=utterance,
                known_facts=dict(known_facts),
                last_question=last_question,
            ),
            name=f"llm-extraction-{turn_id}",
        )
        self._tasks[turn_id] = task
        task.add_done_callback(lambda _t, tid=turn_id: self._tasks.pop(tid, None))
        return task

    async def _run(
        self,
        turn_id: int,
        utterance: str,
        known_facts: dict[str, Any],
        last_question: str,
    ) -> Optional[ExtractionOutcome]:
        try:
            if self.start_delay_s > 0:
                await asyncio.sleep(self.start_delay_s)
            result, diagnostics = await asyncio.wait_for(
                self._extractor.extract(
                    utterance=utterance,
                    known_facts=known_facts,
                    last_question=last_question,
                    turn_id=turn_id,
                ),
                timeout=self.timeout_ms / 1000.0,
            )
            outcome = ExtractionOutcome(
                turn_id=turn_id,
                result=result,
                diagnostics=diagnostics,
                utterance=utterance,
                error=diagnostics.error,
            )
        except asyncio.CancelledError:
            log.debug("extraction.cancelled", turn_id=turn_id)
            raise
        except asyncio.TimeoutError:
            outcome = ExtractionOutcome(
                turn_id=turn_id,
                result=ExtractionResult(source="llm"),
                diagnostics=ExtractionDiagnostics(error="manager_timeout"),
                utterance=utterance,
                error="timeout",
            )
            log.warning("extraction.timeout", turn_id=turn_id, timeout_ms=self.timeout_ms)
        except Exception as exc:
            outcome = ExtractionOutcome(
                turn_id=turn_id,
                result=ExtractionResult(source="llm"),
                diagnostics=ExtractionDiagnostics(error=f"{type(exc).__name__}: {exc}"),
                utterance=utterance,
                error=str(exc),
            )
            log.warning("extraction.failed", turn_id=turn_id, error=str(exc))

        self._outcomes[turn_id] = outcome
        if self._on_done is not None:
            try:
                self._on_done(outcome)
            except Exception as exc:
                log.warning("extraction.on_done_failed", turn_id=turn_id, error=str(exc))
        return outcome

    async def wait(
        self,
        turn_id: int,
        timeout_ms: Optional[int] = None,
    ) -> Optional[ExtractionOutcome]:
        """
        Wait at most `timeout_ms` (defaults to grace_ms) for this turn's result.

        The task is shielded, so a timeout here does NOT cancel the background
        extraction. Its result will still merge when it finishes.
        """
        task = self._tasks.get(turn_id)
        if task is None:
            return self._outcomes.get(turn_id)

        budget_ms = self.grace_ms if timeout_ms is None else max(0, int(timeout_ms))
        if budget_ms <= 0:
            return self._outcomes.get(turn_id)

        try:
            await asyncio.wait_for(asyncio.shield(task), timeout=budget_ms / 1000.0)
        except asyncio.TimeoutError:
            log.info("extraction.grace_timeout", turn_id=turn_id, grace_ms=budget_ms)
            return None
        except asyncio.CancelledError:
            return None

        return self._outcomes.get(turn_id)

    def peek(self, turn_id: int) -> Optional[ExtractionOutcome]:
        """Return an already-finished outcome without waiting."""
        return self._outcomes.get(turn_id)

    def cancel(self, turn_id: int) -> None:
        task = self._tasks.pop(turn_id, None)
        if task is not None and not task.done():
            task.cancel()

    async def aclose(self) -> None:
        """Cancel all in-flight work when the call ends."""
        self._closed = True
        tasks = list(self._tasks.values())
        self._tasks.clear()
        for task in tasks:
            if not task.done():
                task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
        close_extractor = getattr(self._extractor, "aclose", None)
        if close_extractor is not None:
            try:
                await close_extractor()
            except Exception:
                pass
        log.info("extraction.closed", pending=len(tasks))
