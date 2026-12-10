"""Tests for the LLM end-of-call marker and the state-driven hangup.

These pin two things that used to break real calls:
  * the model can mark its reply as the last one without the marker ever being
    spoken;
  * every qualification field being answered closes the call instead of looping.
"""

from __future__ import annotations

import asyncio

import pytest

from pipeline.context import END_MARKER, ContextBuilder
from pipeline.end_marker import strip_end_marker
from pipeline.policy import PolicySelector
from core.session import ConversationSession


def run(coro):
    return asyncio.run(coro)


async def async_chunks(*parts: str):
    for part in parts:
        yield part


def collect(parts: list[str]) -> tuple[str, bool]:
    seen = {"hit": False}
    out: list[str] = []

    async def go() -> None:
        async for piece in strip_end_marker(
            async_chunks(*parts), on_marker=lambda: seen.update(hit=True)
        ):
            out.append(piece)

    run(go())
    return "".join(out), seen["hit"]


def test_marker_removed_from_middle_of_stream() -> None:
    text, hit = collect(["మీ వివరాలు నమోదు చేసాం. ", "<<END", ">>"])
    assert text == "మీ వివరాలు నమోదు చేసాం. "
    assert hit is True


def test_marker_split_across_three_chunks() -> None:
    text, hit = collect(["ధన్యవాదాలు", "<", "<EN", "D>", ">"])
    assert text == "ధన్యవాదాలు"
    assert hit is True


def test_marker_at_start_is_fully_removed() -> None:
    text, hit = collect(["<<END>>", "సెలవు"])
    assert text == "సెలవు"
    assert hit is True


def test_text_without_marker_is_unchanged() -> None:
    text, hit = collect(["మీ బడ్జెట్ ఎంత? ", "50 లక్షల", "ా 1 కోటి?"])
    assert text == "మీ బడ్జెట్ ఎంత? 50 లక్షలా 1 కోటి?"
    assert hit is False


def test_partial_marker_at_end_is_held_then_dropped() -> None:
    # The stream ends on a prefix of the marker: it must not be spoken.
    text, hit = collect(["ధన్యవాదాలు", "<<"])
    assert text == "ధన్యవాదాలు"
    assert hit is False


def test_lt_lt_in_normal_text_is_not_swallowed() -> None:
    text, _ = collect(["a < b <<b", "ok>> fine"])
    assert text == "a < b <<bok>> fine"


def _session() -> ConversationSession:
    return ConversationSession("t1")


def test_dynamic_context_lists_answered_fields_and_never_asks_them() -> None:
    session = _session()
    session.update_fact("location", "Hyderabad")
    session.update_fact("budget_rupees", 5_000_000)
    session.next_missing_field = "property_type"

    ctx = ContextBuilder().build_dynamic_context(session)

    assert "Known facts (already answered" in ctx
    assert "location: Hyderabad" in ctx
    assert "budget_rupees: 5000000" in ctx
    assert "Next field to collect: property_type" in ctx
    assert "do not ask" in ctx.lower()


def test_dynamic_context_final_turn_asks_nothing() -> None:
    session = _session()
    for field, value in {
        "location": "Guntur",
        "budget_rupees": 6_000_000,
        "property_type": "flat",
        "bedrooms": 3,
        "timeline": "3_months",
        "consent": True,
    }.items():
        session.update_fact(field, value)

    ctx = ContextBuilder().build_dynamic_context(session, final_turn=True)

    assert "FINAL TURN" in ctx
    assert "Do NOT ask any question" in ctx
    assert END_MARKER in ctx


def test_policy_returns_handoff_when_all_facts_collected() -> None:
    session = _session()
    facts = {
        "location": "Vijayawada",
        "budget_rupees": 5_000_000,
        "property_type": "flat",
        "bedrooms": 2,
        "timeline": "immediate",
        "consent": True,
    }
    for field, value in facts.items():
        session.update_fact(field, value)

    from pipeline.normalizer import ExtractionResult

    decision = PolicySelector().select(session, ExtractionResult())
    assert decision.next_stage == "handoff"
    assert decision.direct_text


def test_speculative_facts_do_not_hide_a_still_missing_field() -> None:
    """Showing partial facts must not make the prompt claim a field is unknown."""
    session = _session()
    session.next_missing_field = "budget_rupees"
    facts = {
        "location": "Hyderabad",
        "budget_rupees": 5_000_000,
        "property_type": None,
        "bedrooms": None,
        "timeline": None,
        "consent": None,
    }
    ctx = ContextBuilder().build_dynamic_context(
        session, facts_override=facts, next_missing_override="property_type"
    )
    assert "budget_rupees" not in ctx.split("Still missing:")[1].split("Current")[0]
    assert "Next field to collect: property_type" in ctx
