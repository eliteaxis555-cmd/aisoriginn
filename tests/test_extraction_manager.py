"""Async lifecycle tests for the background extraction manager (no network)."""

from __future__ import annotations

import asyncio

import pytest

from pipeline.extraction_manager import LLMExtractionManager
from pipeline.llm_extractor import ExtractionDiagnostics
from pipeline.normalizer import ExtractionResult


class FakeExtractor:
    def __init__(self, delay: float = 0.0, result: ExtractionResult | None = None):
        self.delay = delay
        self.result = result or ExtractionResult(location="Hyderabad", source="llm")
        self.calls: list[int] = []

    async def extract(self, utterance, known_facts, last_question="", turn_id=0):
        self.calls.append(turn_id)
        if self.delay:
            await asyncio.sleep(self.delay)
        return self.result, ExtractionDiagnostics(model="fake", latency_ms=self.delay * 1000)


@pytest.mark.asyncio
async def test_wait_returns_result_inside_grace_window():
    manager = LLMExtractionManager(
        FakeExtractor(delay=0.01),
        grace_ms=500,
        timeout_ms=1000,
    )
    manager.start(turn_id=1, utterance="hyd", known_facts={})
    outcome = await manager.wait(1)

    assert outcome is not None
    assert outcome.result.location == "Hyderabad"
    assert manager.peek(1) is outcome
    await manager.aclose()


@pytest.mark.asyncio
async def test_grace_timeout_does_not_cancel_background_task():
    done = asyncio.Event()
    outcomes = []

    def on_done(outcome):
        outcomes.append(outcome)
        done.set()

    manager = LLMExtractionManager(
        FakeExtractor(delay=0.06),
        grace_ms=10,
        timeout_ms=1000,
        on_done=on_done,
    )
    manager.start(turn_id=1, utterance="hyd", known_facts={})

    # Grace window expires and returns None, but the task must keep running.
    assert await manager.wait(1) is None
    await asyncio.wait_for(done.wait(), timeout=1.0)

    assert len(outcomes) == 1
    assert manager.peek(1).result.location == "Hyderabad"
    await manager.aclose()


@pytest.mark.asyncio
async def test_max_inflight_drops_oldest_not_newest():
    extractor = FakeExtractor(delay=0.05)
    manager = LLMExtractionManager(
        extractor,
        grace_ms=0,
        timeout_ms=1000,
        max_inflight=1,
    )
    manager.start(turn_id=1, utterance="one", known_facts={})
    manager.start(turn_id=2, utterance="two", known_facts={})

    outcome = await manager.wait(2, timeout_ms=500)
    assert outcome is not None
    assert outcome.turn_id == 2
    # Turn 1 was cancelled to bound concurrency.
    assert manager.peek(1) is None
    await manager.aclose()


@pytest.mark.asyncio
async def test_disabled_manager_does_nothing():
    extractor = FakeExtractor(delay=0.01)
    manager = LLMExtractionManager(extractor, enabled=False)
    assert manager.start(turn_id=1, utterance="hyd", known_facts={}) is None
    assert await manager.wait(1) is None
    assert extractor.calls == []
    await manager.aclose()


@pytest.mark.asyncio
async def test_aclose_cancels_inflight_tasks():
    extractor = FakeExtractor(delay=5.0)
    manager = LLMExtractionManager(extractor, grace_ms=0, timeout_ms=10_000)
    task = manager.start(turn_id=1, utterance="hyd", known_facts={})
    assert task is not None

    await manager.aclose()
    assert task.cancelled() or task.done()
    assert manager.peek(1) is None
