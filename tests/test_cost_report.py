"""Unit tests for the per-minute cost model.

The report itself reads Supabase; these tests pin the arithmetic so a price or
token change cannot silently change the numbers we quote to clients.
"""

from __future__ import annotations

import pytest

from scripts.cost_report import Prices, Totals, cost_of, has_usage


def make_totals(**overrides: float) -> Totals:
    totals = Totals(
        calls=1,
        seconds=120.0,
        turns=4,
        prompt=2400,
        cached=0,
        completion=120,
        characters=900,
    )
    for key, value in overrides.items():
        setattr(totals, key, value)
    return totals


def test_cost_breakdown_for_two_minute_call() -> None:
    prices = Prices()
    cost = cost_of(make_totals(), prices)

    assert cost["llm"] == pytest.approx(2400 / 1e6 * 0.29 + 120 / 1e6 * 0.59)
    assert cost["tts"] == pytest.approx(0.9 * 0.045)
    assert cost["stt"] == pytest.approx(2 * 0.002)
    assert cost["livekit"] == pytest.approx(2 * 2 * 0.0005)
    assert cost["per_minute"] == pytest.approx(cost["total"] / 2)


def test_cached_tokens_are_not_billed_at_full_rate() -> None:
    prices = Prices(llm_input_per_m=0.29, llm_cached_input_per_m=0.145)
    totals = make_totals(prompt=2000, cached=1000, characters=0, completion=0)

    assert totals.input_billable == 1000
    expected = 1000 / 1e6 * 0.29 + 1000 / 1e6 * 0.145
    assert cost_of(totals, prices)["llm"] == pytest.approx(expected)


def test_has_usage_ignores_empty_latency_objects() -> None:
    assert has_usage({"usage": {"latency": {}, "issues": []}}) is False
    assert has_usage({"usage": {"prompt_tokens": 10}}) is True
    assert has_usage({"usage": {"completion_tokens": 1}}) is True


def test_zero_minutes_does_not_divide_by_zero() -> None:
    totals = Totals(calls=1, seconds=0, prompt=10, completion=1, characters=5)
    assert cost_of(totals, Prices())["per_minute"] == 0.0
