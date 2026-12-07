"""Model-switch guards: the reasoning_effort sent to Groq must match the model."""

import pytest

from agent import _resolve_reasoning_effort


@pytest.mark.parametrize(
    ("model", "requested", "expected"),
    [
        # Qwen: "none" is valid and is what makes it fast.
        ("qwen/qwen3.8-27b", "none", "none"),
        ("qwen/qwen3.8-27b", "", "none"),
        # Groq rejects reasoning_effort=none for gpt-oss (HTTP 400) -> clamp.
        ("openai/gpt-oss-120b", "none", "low"),
        ("openai/gpt-oss-120b", "", "low"),
        ("openai/gpt-oss-120b", "medium", "medium"),
        ("openai/gpt-oss-20b", "none", "low"),
        # Other models only receive an explicit effort.
        ("llama-3.3-70b-versatile", "none", "none"),
        ("llama-3.3-70b-versatile", "", None),
    ],
)
def test_reasoning_effort_matches_model(model, requested, expected):
    assert _resolve_reasoning_effort(model, requested) == expected
