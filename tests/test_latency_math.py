"""
Regression tests for the latency calculation fixes.

The core bug: LiveKit's LLMMetrics / TTSMetrics `timestamp` is the time the
request FINISHED, not the time it started. The old code added `ttft`/`ttfb` to
that end time, making every "first token / first audio" checkpoint late by the
whole request duration.
"""

from __future__ import annotations

from telemetry.latency import (
    LatencyTracker,
    Stage,
    metric_first_audio_ms,
    metric_first_token_ms,
    percentile,
)


def test_first_token_uses_request_start_not_end() -> None:
    # Request finished at t=100s, ran for 524ms, first token after 446ms.
    # Real first-token time = 100 - 0.524 + 0.446 = 99.922s.
    assert metric_first_token_ms(100.0, 0.524, 0.446) == 99922.0

    # Old (buggy) formula would have produced 100.446s -> 524ms too late.
    assert metric_first_token_ms(100.0, 0.524, 0.446) < 100000.0


def test_first_audio_matches_observed_playback_start() -> None:
    # Values from the real call log:
    # TTS metric emitted at 04:36:46.303, duration 864.3ms, ttfb 134ms
    # -> first audio 45.573s, and the agent actually started speaking at 45.575s.
    ts = 46.303
    assert metric_first_audio_ms(ts, 0.8643, 0.134) == 45572.7
    assert metric_first_audio_ms(ts, 0.8643, 0.134) < ts * 1000.0


def test_negative_ttft_is_clamped_to_start() -> None:
    # No generated token means ttft == -1; the helper must not move backwards.
    assert metric_first_token_ms(100.0, 0.5, -1.0) == 99500.0
    assert metric_first_audio_ms(100.0, 0.5, -1.0) == 99500.0


def _tracker_with_turns() -> LatencyTracker:
    tracker = LatencyTracker(session_id="math-test")
    tracker.new_turn(0)  # greeting, never measured
    for tid, e2e in ((1, 900.0), (2, 1500.0), (3, 700.0)):
        tracker.new_turn(tid)
        tracker.record(Stage.TURN_END, 10_000.0 + tid * 10_000, turn_id=tid)
        # Deliberately wrong event timestamp; the SDK override must win.
        tracker.record(Stage.PLAYBACK_FIRST_AUDIO, 99_999.0, turn_id=tid)
        tracker.set_e2e_ms(tid, e2e)
    return tracker


def test_sdk_e2e_override_wins() -> None:
    tracker = _tracker_with_turns()
    report = tracker.get_turn(2).to_report()
    assert report["intervals_ms"]["e2e_turn_end__first_audio"] == 1500.0
    assert report["e2e_source"] == "sdk"


def test_session_summary_uses_override_and_ignores_empty_turns() -> None:
    summary = _tracker_with_turns().session_summary()
    assert summary["total_turns"] == 3
    assert summary["measured_turns"] == 3
    assert summary["avg_e2e_ms"] == 1033.3
    assert summary["p50_e2e_ms"] == 900.0
    assert summary["min_e2e_ms"] == 700.0
    assert summary["max_e2e_ms"] == 1500.0


def test_pipeline_metrics_are_reported() -> None:
    tracker = LatencyTracker(session_id="pipeline-test")
    tracker.new_turn(1)
    tracker.record(Stage.TURN_END, 1_000.0, turn_id=1)
    tracker.set_pipeline_metric("eou_delay_ms", 640.0, turn_id=1)
    tracker.set_pipeline_metric("llm_ttft_ms", 501.0, turn_id=1)
    tracker.set_pipeline_metric("tts_ttfb_ms", 104.0, turn_id=1)

    report = tracker.get_turn(1).to_report()
    assert report["pipeline_ms"] == {
        "eou_delay_ms": 640.0,
        "llm_ttft_ms": 501.0,
        "tts_ttfb_ms": 104.0,
    }


def test_percentile_still_matches_expected_values() -> None:
    assert percentile([700.0, 900.0, 1200.0], 50) == 900.0
    assert percentile([700.0, 900.0, 1200.0], 95) == 1170.0
