# ==============================================================================
# telemetry/latency.py — Response Time Stopwatch & Telemetry
#
# IN SIMPLE WORDS:
# For voice agents, speed is everything. If the agent takes 3 seconds to reply,
# the phone call feels awkward and robotic.
#
# This file acts as a precision "digital stopwatch" that clicks at every step:
#   T0 (TURN_END): When the caller stops speaking.
#   T1 (STT_FINAL): When Soniox finishes translating voice to text.
#   T2 (PYTHON_COMPLETE): When our code finishes extracting facts & picking a question.
#   T3 (LLM_FIRST_TOKEN): When OpenRouter / Groq sends its first response word.
#   T4 (TTS_FIRST_AUDIO): When Cartesia finishes converting that word to sound.
#   T5 (PLAYBACK_FIRST_AUDIO): When the sound actually hits the caller's ears!
#
# Total End-to-End Latency = Time from T0 to T5 (Goal: Under 1000 milliseconds / 1 second!).
# ==============================================================================

from __future__ import annotations

import time
from collections import defaultdict
from enum import Enum, auto
from typing import Optional
import structlog

log = structlog.get_logger(__name__)


# ------------------------------------------------------------------------------
# SDK metric timestamp helpers
#
# IMPORTANT: LiveKit emits LLMMetrics / TTSMetrics *after* the request finishes.
# Its `timestamp` is the END time, while `duration` is the whole request time and
# `ttft` / `ttfb` are measured from the START. So the real first-token / first-audio
# wall-clock time is:
#
#     start = timestamp - duration
#     first = start + ttft  (or ttfb)
#
# The old code did `timestamp + ttft`, which placed the event a full request
# duration LATE and produced impossible intervals (negative values, TTS after
# playback, etc.).
# ------------------------------------------------------------------------------
def metric_first_token_ms(timestamp_s: float, duration_s: float, ttft_s: float) -> float:
    """Real wall-clock time (ms) of the first LLM token from an SDK LLMMetrics sample."""
    return round((timestamp_s - duration_s + max(0.0, ttft_s)) * 1000.0, 1)


def metric_first_audio_ms(timestamp_s: float, duration_s: float, ttfb_s: float) -> float:
    """Real wall-clock time (ms) of the first TTS audio frame from an SDK TTSMetrics sample."""
    return round((timestamp_s - duration_s + max(0.0, ttfb_s)) * 1000.0, 1)


# ------------------------------------------------------------------------------
# Stage — Checkpoints along the call pipeline
# ------------------------------------------------------------------------------
class Stage(Enum):
    # Pipeline milestones
    TURN_END = auto()                   # T0: Caller stopped talking
    STT_FINAL = auto()                  # T1: Speech-to-text text confirmed
    PYTHON_COMPLETE = auto()            # T2: Fact extraction & logic decision done
    LLM_FIRST_TOKEN = auto()            # T3: First word from OpenRouter / Groq
    TTS_FIRST_AUDIO = auto()            # T4: First audio packet from Cartesia
    PLAYBACK_FIRST_AUDIO = auto()       # T5: Caller begins hearing audio in speaker
    PLAYBACK_COMPLETE = auto()          # T6: Agent finished entire response

    # Interruption milestones
    INTERRUPTION_DETECTED = auto()      # The moment caller starts talking over agent
    INTERRUPTION_AUDIO_STOPPED = auto() # The moment speaker audio cuts off
    INTERRUPTION_GENERATION_CANCELLED = auto() # The moment background AI generation aborts


# ------------------------------------------------------------------------------
# TurnLatency — Stopwatch record for one question-and-answer turn
# ------------------------------------------------------------------------------
class TurnLatency:
    """
    Keeps all timestamp recordings for a single conversation exchange.
    """

    def __init__(self, turn_id: int, session_id: str) -> None:
        self.turn_id = turn_id
        self.session_id = session_id
        self._timestamps: dict[Stage, float] = {}
        # SDK-authoritative end-to-end latency (first audio - last caller speech).
        # When set, this overrides the timestamp subtraction in to_report().
        self._e2e_ms: Optional[float] = None
        # SDK-authoritative per-stage durations in milliseconds (ttft, ttfb, EOU...).
        self._pipeline_ms: dict[str, float] = {}

    def set_e2e_ms(self, e2e_ms: Optional[float]) -> None:
        """Stores the SDK-computed end-to-end latency for this turn."""
        if e2e_ms is not None:
            self._e2e_ms = round(float(e2e_ms), 2)

    @property
    def e2e_ms(self) -> Optional[float]:
        if self._e2e_ms is not None:
            return self._e2e_ms
        return self.interval_ms(Stage.TURN_END, Stage.PLAYBACK_FIRST_AUDIO)

    def set_pipeline_metric(self, key: str, value_ms: Optional[float]) -> None:
        """Stores one authoritative stage duration (e.g. llm_ttft_ms) for this turn."""
        if value_ms is not None:
            self._pipeline_ms[key] = round(float(value_ms), 1)

    def record(self, stage: Stage, timestamp_ms: Optional[float] = None) -> None:
        """Saves current clock time (in milliseconds) for a given stage."""
        ts = timestamp_ms if timestamp_ms is not None else time.time() * 1000
        self._timestamps[stage] = ts
        log.debug(
            "latency.stage_recorded",
            stage=stage.name,
            ts_ms=round(ts, 1),
            turn_id=self.turn_id,
        )

    def get(self, stage: Stage) -> Optional[float]:
        """Returns the recorded timestamp for a specific stage."""
        return self._timestamps.get(stage)

    def interval_ms(self, from_stage: Stage, to_stage: Stage) -> Optional[float]:
        """Calculates the time elapsed (in milliseconds) between two checkpoints."""
        t0 = self._timestamps.get(from_stage)
        t1 = self._timestamps.get(to_stage)
        if t0 is None or t1 is None:
            return None
        return round(t1 - t0, 2)

    def to_report(self) -> dict:
        """
        Creates a clean summary showing how many milliseconds each part took:
        - How long Speech-to-Text took
        - How long Python logic took
        - How long the AI took to generate words
        - How long the Voice Synthesizer took
        - Total round-trip delay heard by the customer!
        """
        report: dict = {
            "turn_id": self.turn_id,
            "session_id": self.session_id,
            "stages_ms": {s.name: round(ts, 1) for s, ts in self._timestamps.items()},
            "intervals_ms": {},
        }

        intervals = [
            ("turn_end__stt_final",         Stage.TURN_END,         Stage.STT_FINAL),
            ("turn_end__python_complete",   Stage.TURN_END,         Stage.PYTHON_COMPLETE),
            ("python__llm_first_token",     Stage.PYTHON_COMPLETE,  Stage.LLM_FIRST_TOKEN),
            ("llm_first__tts_first_audio",  Stage.LLM_FIRST_TOKEN,  Stage.TTS_FIRST_AUDIO),
            ("tts_first__playback_start",   Stage.TTS_FIRST_AUDIO,  Stage.PLAYBACK_FIRST_AUDIO),
            ("e2e_turn_end__first_audio",   Stage.TURN_END,         Stage.PLAYBACK_FIRST_AUDIO),
            ("intr_detect__audio_stopped",  Stage.INTERRUPTION_DETECTED, Stage.INTERRUPTION_AUDIO_STOPPED),
            ("intr_audio_stop__gen_cancel", Stage.INTERRUPTION_AUDIO_STOPPED, Stage.INTERRUPTION_GENERATION_CANCELLED),
        ]

        for key, from_s, to_s in intervals:
            val = self.interval_ms(from_s, to_s)
            if val is not None:
                report["intervals_ms"][key] = val

        # The SDK's own e2e measurement is the source of truth when available.
        if self._e2e_ms is not None:
            report["intervals_ms"]["e2e_turn_end__first_audio"] = self._e2e_ms
            report["e2e_source"] = "sdk"

        if self._pipeline_ms:
            report["pipeline_ms"] = dict(self._pipeline_ms)

        return report


def percentile(values: list[float], pct: float) -> Optional[float]:
    """Calculates a linear-interpolated percentile (e.g. 50 or 95) for a list of floats."""
    if not values:
        return None
    ordered = sorted(values)
    if len(ordered) == 1:
        return round(ordered[0], 1)
    rank = (pct / 100.0) * (len(ordered) - 1)
    low = int(rank)
    high = min(low + 1, len(ordered) - 1)
    frac = rank - low
    val = ordered[low] + frac * (ordered[high] - ordered[low])
    return round(val, 1)


# ------------------------------------------------------------------------------
# LatencyTracker — Master Call Stopwatch
# ------------------------------------------------------------------------------
class LatencyTracker:
    """
    Tracks and averages performance across all turns in a phone call.
    """

    def __init__(self, session_id: str) -> None:
        self._session_id = session_id
        self._turns: dict[int, TurnLatency] = {}
        self._current_turn_id: int = -1

    def new_turn(self, turn_id: int) -> TurnLatency:
        """Starts a fresh stopwatch record for a new turn."""
        self._current_turn_id = turn_id
        record = TurnLatency(turn_id, self._session_id)
        self._turns[turn_id] = record
        log.debug("latency.new_turn", turn_id=turn_id)
        return record

    def record(
        self,
        stage: Stage,
        timestamp_ms: Optional[float] = None,
        turn_id: Optional[int] = None,
    ) -> None:
        """Clicks the stopwatch at a milestone for the specified (or active) turn."""
        tid = turn_id if turn_id is not None else self._current_turn_id
        if tid < 0:
            log.warning("latency.record_before_turn_start", stage=stage.name)
            return
        turn = self._turns.get(tid)
        if turn is None:
            turn = self.new_turn(tid)
        turn.record(stage, timestamp_ms)

    def set_e2e_ms(self, turn_id: int, e2e_ms: Optional[float]) -> None:
        """Stores the SDK-computed end-to-end latency on a specific turn."""
        turn = self._turns.get(turn_id) or self.new_turn(turn_id)
        turn.set_e2e_ms(e2e_ms)

    def set_pipeline_metric(
        self,
        key: str,
        value_ms: Optional[float],
        turn_id: Optional[int] = None,
    ) -> None:
        """Stores an authoritative stage duration on the specified (or active) turn."""
        tid = turn_id if turn_id is not None else self._current_turn_id
        if tid < 0 or value_ms is None:
            return
        turn = self._turns.get(tid) or self.new_turn(tid)
        turn.set_pipeline_metric(key, value_ms)

    def get_turn(self, turn_id: int) -> Optional[TurnLatency]:
        """Returns the timing record for a specific turn."""
        return self._turns.get(turn_id)

    def log_turn_report(self, turn_id: Optional[int] = None) -> None:
        """Prints the millisecond breakdown to terminal logs."""
        tid = turn_id if turn_id is not None else self._current_turn_id
        turn = self._turns.get(tid)
        if turn:
            report = turn.to_report()
            log.info("latency.turn_report", **report)
        else:
            log.warning("latency.no_turn_record", turn_id=tid)

    def session_summary(self) -> dict:
        """Averages latency numbers across the whole call when it ends."""
        total_e2e: list[float] = []
        real_turns = 0
        for turn in self._turns.values():
            # Only count turns that actually completed a caller utterance.
            # Pending/partial-only turns are internal bookkeeping, not call turns.
            if turn.get(Stage.TURN_END) is None:
                continue
            real_turns += 1
            # Prefer the SDK-computed value; fall back to event timestamp subtraction.
            e2e = turn.e2e_ms
            if e2e is not None:
                total_e2e.append(e2e)

        avg_e2e = sum(total_e2e) / len(total_e2e) if total_e2e else None
        return {
            "total_turns": real_turns,
            "measured_turns": len(total_e2e),
            "avg_e2e_ms": round(avg_e2e, 1) if avg_e2e is not None else None,
            "p50_e2e_ms": percentile(total_e2e, 50),
            "p95_e2e_ms": percentile(total_e2e, 95),
            "min_e2e_ms": min(total_e2e) if total_e2e else None,
            "max_e2e_ms": max(total_e2e) if total_e2e else None,
        }
