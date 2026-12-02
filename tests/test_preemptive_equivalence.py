"""Hybrid partial-vs-final equivalence tests.

The rule: keep the early reply ONLY for simple qualification answers whose
explicit facts are identical. Everything else falls back to word-for-word.
"""

from __future__ import annotations

from pipeline.preemptive_equivalence import hybrid_transcripts_equivalent


def test_exact_match_is_kept():
    assert hybrid_transcripts_equivalent("I want a flat", "I want a flat")
    assert hybrid_transcripts_equivalent("yes", "yes")


def test_filler_words_do_not_force_a_rewrite():
    assert hybrid_transcripts_equivalent(
        "I want a 2BHK flat in Hyderabad",
        "Um, I want a 2BHK flat in Hyderabad please",
    )
    assert hybrid_transcripts_equivalent(
        "my budget is 30 lakhs",
        "my budget is 30 lakhs sir",
    )
    assert hybrid_transcripts_equivalent(
        "30 days",
        "Um, 30 days",
    )
    assert hybrid_transcripts_equivalent(
        "I want a flat in Hyderabad, thank you",
        "I want a flat in Hyderabad",
    )
    assert hybrid_transcripts_equivalent(
        "I am looking for a flat",
        "I am looking for a flat, thanks",
    )


def test_changed_fact_forces_a_rewrite():
    assert not hybrid_transcripts_equivalent("2BHK", "3BHK")
    assert not hybrid_transcripts_equivalent("flat", "villa")
    assert not hybrid_transcripts_equivalent("Hyderabad", "Warangal")
    assert not hybrid_transcripts_equivalent("30 lakhs", "50 lakhs")


def test_question_or_intent_change_forces_a_rewrite():
    assert not hybrid_transcripts_equivalent(
        "Do you have a 2BHK in Hyderabad?",
        "I want a 2BHK in Hyderabad",
    )
    assert not hybrid_transcripts_equivalent("How are you?", "What is your name?")


def test_negation_forces_a_rewrite():
    assert not hybrid_transcripts_equivalent(
        "I don't want a flat",
        "I want a flat",
    )
    assert not hybrid_transcripts_equivalent(
        "I want Hyderabad",
        "I want Hyderabad, no not Hyderabad",
    )
    assert not hybrid_transcripts_equivalent(
        "నాకు హైదరాబాద్ కావాలి",
        "నాకు హైదరాబాద్ కావాలి, కాదు",
    )


def test_condition_forces_a_rewrite():
    assert not hybrid_transcripts_equivalent(
        "I want a flat in Hyderabad",
        "I want a flat in Hyderabad only if near school",
    )


def test_no_explicit_fact_never_uses_the_fast_path():
    assert not hybrid_transcripts_equivalent("50", "60")
    assert not hybrid_transcripts_equivalent("yes", "no")
    assert not hybrid_transcripts_equivalent("3, 3.", "3, 4.")


def test_personal_talk_never_uses_the_fast_path():
    assert not hybrid_transcripts_equivalent("I am fine", "I am good")


def test_missing_final_is_not_equivalent():
    assert not hybrid_transcripts_equivalent("I want a flat", None)
