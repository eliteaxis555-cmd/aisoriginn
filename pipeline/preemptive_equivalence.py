# ==============================================================================
# pipeline/preemptive_equivalence.py — Hybrid partial-vs-final equivalence
#
# IN SIMPLE WORDS:
# LiveKit's built-in check is word-for-word. If the customer says
#   partial: "I want a 2BHK flat in Hyde..."
#   final:   "Um, I want a 2BHK flat in Hyderabad please."
# it sees different words and throws away the early answer — even though the
# facts are identical.
#
# This module adds a conservative fast path:
#   - BOTH texts must be simple qualification answers (no question, no negation,
#     no condition, no personal/social talk, no correction words).
#   - The extracted FACTS must be identical (location, budget, property, bedrooms,
#     timeline).
#   - There must be at least one explicit fact.
# Only then do we keep the early reply. EVERYTHING else falls back to the
# original word-for-word check, so questions/personal talk/negation stay safe.
#
# This does NOT change how preemptive generation works. It only replaces the
# comparison decision, at the last moment.
# ==============================================================================

from __future__ import annotations

import re
from typing import Optional

import structlog

from pipeline.normalizer import (
    canonicalize_location,
    canonicalize_property_type,
    canonicalize_timeline,
    contains_phrase,
)
from pipeline.number_parser import parse_indian_amount
from pipeline.policy import is_customer_question

log = structlog.get_logger(__name__)

# If any of these appear, facts cannot be trusted to represent the meaning:
# negation, conditions, corrections, personal/social talk, or a question.
_RISKY_PHRASES = (
    # Negation, conditions, corrections, and questions/personal-intent words.
    # Social fillers ("thanks", "fine", "good", "I am") are NOT risky on their
    # own: if they are pure small talk they have no facts and fall back anyway.
    "not", "no", "never", "don't", "dont", "if", "only", "maybe", "actually",
    "instead", "how", "name",
    "కాదు", "వద్దు", "లేదు", "అయితే", "ఉంటే", "ఎలా", "పేరు",
)

_BEDROOM_PATTERN = re.compile(
    r"(\d)\s*(?:bhk|bed\s*room|bedroom|బెడ్|రూమ్)",
    re.IGNORECASE,
)


def _is_simple_qualification_answer(text: str) -> bool:
    """True only when the utterance is a plain slot-filling answer."""
    if not text or not text.strip():
        return False
    if is_customer_question(text):
        return False

    lowered = text.lower()
    for phrase in _RISKY_PHRASES:
        if contains_phrase(lowered, phrase):
            return False
    return True


def _bedrooms(text: str) -> Optional[int]:
    match = _BEDROOM_PATTERN.search(text)
    if match:
        value = int(match.group(1))
        if 1 <= value <= 10:
            return value
    return None


def _fact_signature(text: str) -> tuple:
    """
    Facts that can be compared without the current stage. Deliberately does NOT
    include consent/opt-out: "yes" vs "no" must always go through word-by-word.
    """
    budget = parse_indian_amount(text)
    return (
        canonicalize_location(text),
        float(budget) if budget is not None else None,
        canonicalize_property_type(text),
        _bedrooms(text),
        canonicalize_timeline(text),
    )


def hybrid_transcripts_equivalent(first: str, second: Optional[str]) -> bool:
    """
    Replacement for LiveKit's `_transcripts_equivalent`.

    Returns True (keep the preemptive reply) ONLY when both sides are simple
    qualification answers with identical explicit facts. Everything else is
    False, which makes LiveKit fall back to regenerating from the final
    transcript — the safe behavior.
    """
    if first == second:
        log.info(
            "preemptive.equivalence_checked",
            decision="exact",
            partial=first[:80],
        )
        return True
    if second is None:
        return False
    if not first or not second:
        return False

    if not _is_simple_qualification_answer(first):
        log.info(
            "preemptive.hybrid_fallback",
            reason="partial_has_question_negation_or_correction",
            partial=first[:80],
            final=second[:80],
        )
        return False
    if not _is_simple_qualification_answer(second):
        log.info(
            "preemptive.hybrid_fallback",
            reason="final_has_question_negation_or_correction",
            partial=first[:80],
            final=second[:80],
        )
        return False

    first_facts = _fact_signature(first)
    second_facts = _fact_signature(second)

    if first_facts != second_facts:
        log.info(
            "preemptive.hybrid_rewrite",
            reason="fact_changed",
            partial=first[:80],
            final=second[:80],
            partial_facts=first_facts,
            final_facts=second_facts,
        )
        return False

    # No explicit fact means this is probably small talk or an ambiguous
    # short answer ("yes", "3, 3."). Never take the fact fast path there.
    if all(value is None for value in first_facts):
        log.info(
            "preemptive.hybrid_fallback",
            reason="no_explicit_fact",
            partial=first[:80],
            final=second[:80],
        )
        return False

    log.info(
        "preemptive.hybrid_keep",
        reason="facts_match",
        partial=first[:80],
        final=second[:80],
    )
    return True
