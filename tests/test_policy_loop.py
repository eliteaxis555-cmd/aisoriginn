"""Loop-protection and timeline tests for the response policy."""

from __future__ import annotations

from core.session import ConversationSession
from pipeline.context import ContextBuilder
from pipeline.normalizer import ExtractionResult, Normalizer
from pipeline.policy import (
    MAX_FIELD_CLARIFICATIONS,
    PolicySelector,
    ResponseMode,
    is_customer_question,
)


def _session_ready_for_timeline() -> ConversationSession:
    session = ConversationSession(session_id="loop-test")
    session.facts.location = "Hyderabad"
    session.facts.budget_rupees = 5_000_000.0
    session.facts.property_type = "flat"
    session.facts.bedrooms = 2
    session.stage = "timeline"
    session.next_missing_field = "timeline"
    return session


def test_timeline_is_applied_and_advances_to_consent():
    session = _session_ready_for_timeline()
    policy = PolicySelector()

    decision = policy.select(
        session,
        ExtractionResult(timeline="3_months", source="llm"),
    )

    assert session.facts.timeline == "3_months"
    assert decision.next_stage == "consent"
    assert not session.is_field_skipped("timeline")


def test_same_field_is_skipped_after_the_cap_instead_of_looping():
    session = _session_ready_for_timeline()
    policy = PolicySelector()

    for _ in range(MAX_FIELD_CLARIFICATIONS):
        decision = policy.select(session, ExtractionResult())
        # Emulate the agent updating the stage after the decision.
        session.next_missing_field = decision.next_stage
        session.stage = decision.next_stage or session.stage

    assert session.is_field_skipped("timeline")
    assert decision.next_stage == "consent"


def test_dynamic_context_uses_speculative_facts_override():
    session = _session_ready_for_timeline()
    facts = dict(session.to_context_dict()["facts"])
    facts["location"] = "Hyderabad"

    dynamic = ContextBuilder().build_dynamic_context(
        session,
        facts_override=facts,
        next_missing_override="budget_rupees",
    )

    assert "location: Hyderabad" in dynamic
    assert "Next missing field to collect: budget_rupees" in dynamic


def test_speculative_facts_are_turn_scoped():
    session = ConversationSession("spec-test")
    session.set_speculative_facts(1, {"location": "Hyderabad"})

    assert session.speculative_for_turn(1)["location"] == "Hyderabad"
    assert session.speculative_for_turn(2) == {}

    session.clear_speculative_facts()
    assert session.speculative_for_turn(1) == {}


def test_policy_returns_consent_question():
    session = _session_ready_for_timeline()
    session.facts.timeline = "1_month"
    session.next_missing_field = "consent"
    session.stage = "timeline"

    decision = PolicySelector().select(session, ExtractionResult())

    assert decision.next_stage == "consent"
    assert decision.mode == ResponseMode.PYTHON_DIRECT
    assert decision.direct_text


def test_consent_true_is_ignored_if_question_was_not_about_contact():
    session = _session_ready_for_timeline()
    session.facts.timeline = "1_month"
    session.next_missing_field = "consent"
    session.stage = "timeline"
    session.last_question = "మీరు ఒక నెలలో కొనాలనుకుంటున్నారా?"

    PolicySelector().select(session, ExtractionResult(consent=True))

    assert session.facts.consent is None


def test_consent_true_is_applied_when_question_was_about_contact():
    session = _session_ready_for_timeline()
    session.facts.timeline = "1_month"
    session.next_missing_field = "consent"
    session.stage = "timeline"
    session.last_question = "మా ఏజెంట్ మీకు కాల్ చేయవచ్చా?"

    PolicySelector().select(session, ExtractionResult(consent=True))

    assert session.facts.consent is True


def test_pending_goodbye_ends_the_call():
    session = _session_ready_for_timeline()
    session.pending_goodbye = True
    decision = PolicySelector().select(session, ExtractionResult())
    assert decision.next_stage == "ended"


def test_question_detection():
    assert is_customer_question("మీరు ఏ ప్రాంతంలో ఉన్నారు?")
    assert is_customer_question("do you have flats in vizag")
    assert not is_customer_question("3, 3.")
    assert not is_customer_question("50 lakhs")


def test_skipped_field_is_not_advertised_as_unknown_to_the_llm():
    session = _session_ready_for_timeline()
    session.skip_field("timeline")
    dynamic = ContextBuilder().build_dynamic_context(session)
    assert "- timeline" not in dynamic
    assert "- consent" in dynamic


def test_full_qualification_path_has_no_loops():
    """The fast path alone (no LLM network) must complete all six slots."""
    session = ConversationSession(session_id="happy-path")
    policy = PolicySelector()
    normalizer = Normalizer()

    answers = [
        "హైదరాబాద్",
        "50",          # bare number after the "in lakhs" question
        "ఫ్లాట్",
        "3, 3.",       # bare number after the bedrooms question
        "3 months",
        "అవును",
    ]

    for text in answers:
        expected = session.next_missing_field
        if expected == "consent":
            session.last_question = "మా ఏజెంట్ మీకు కాల్ చేయవచ్చా?"
        extraction = normalizer.extract(text, expected)
        decision = policy.select(session, extraction)
        next_missing = policy._next_missing_field(session.facts, session)
        if decision.next_stage:
            session.update_stage(decision.next_stage, next_missing)

    assert session.facts.location == "Hyderabad"
    assert session.facts.budget_rupees == 5_000_000.0
    assert session.facts.property_type == "flat"
    assert session.facts.bedrooms == 3
    assert session.facts.timeline == "3_months"
    assert session.facts.consent is True
    assert session.skipped_fields == set()
    assert session.stage == "handoff"
