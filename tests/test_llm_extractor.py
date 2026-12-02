"""Unit tests for the async LLM extraction parser/validator (no network)."""

from __future__ import annotations

from pipeline.llm_extractor import (
    _decode_json_object,
    merge_extraction_results,
    parse_extraction_payload,
)
from pipeline.normalizer import ExtractionResult, Normalizer

UTTERANCE = "హైదరాబాద్ లో 2BHK ఫ్లాట్ కావాలి, బడ్జెట్ 50 లక్షలు, మూడు నెలల్లో"


def _payload(**overrides):
    base = {
        "location": "Hyderabad",
        "budget_rupees": 50,
        "property_type": "flat",
        "bedrooms": 2,
        "timeline": "3_months",
        "consent": None,
        "opted_out": None,
        "goodbye": None,
        "evidence": {
            "location": "హైదరాబాద్",
            "budget_rupees": "50 లక్షలు",
            "property_type": "ఫ్లాట్",
            "bedrooms": "2BHK",
            "timeline": "మూడు నెలల్లో",
            "consent": None,
            "opted_out": None,
            "goodbye": None,
        },
    }
    base.update(overrides)
    return base


def test_full_telugu_extraction_is_validated_and_canonicalized():
    result, rejected = parse_extraction_payload(_payload(), UTTERANCE)

    assert rejected == []
    assert result.location == "Hyderabad"
    assert result.budget_rupees == 5_000_000.0  # "50" + "లక్షలు" corrected
    assert result.property_type == "flat"
    assert result.bedrooms == 2
    assert result.timeline == "3_months"
    assert result.source == "llm"


def test_nickname_is_canonicalized():
    payload = _payload(
        location="vizag",
        evidence={**_payload()["evidence"], "location": "vizag"},
    )
    result, _rejected = parse_extraction_payload(payload, "vizag lo flat kavali")
    assert result.location == "Visakhapatnam"


def test_hallucinated_location_is_rejected():
    payload = _payload(
        location="Mumbai",
        evidence={**_payload()["evidence"], "location": "ముంబై"},
    )
    result, rejected = parse_extraction_payload(payload, UTTERANCE)
    assert result.location is None
    assert "location" in rejected


def test_value_without_evidence_is_rejected():
    payload = _payload(
        budget_rupees=9_000_000,
        evidence={**_payload()["evidence"], "budget_rupees": None},
    )
    result, rejected = parse_extraction_payload(payload, UTTERANCE)
    assert result.budget_rupees is None
    assert "budget_rupees" in rejected


def test_absurd_budget_is_rejected():
    payload = _payload(
        budget_rupees=12,  # 12 rupees, no lakh/crore hint in evidence
        evidence={**_payload()["evidence"], "budget_rupees": "12"},
    )
    result, rejected = parse_extraction_payload(payload, "12")
    assert result.budget_rupees is None
    assert "budget_rupees" in rejected


def test_consent_requires_evidence_quote():
    payload = _payload(
        consent=True,
        evidence={**_payload()["evidence"], "consent": "అవును"},
    )
    result, rejected = parse_extraction_payload(payload, "అవును, కాల్ చేయవచ్చు")
    assert result.consent is True
    assert "consent" not in rejected

    bad_payload = _payload(
        consent=True,
        evidence={**_payload()["evidence"], "consent": None},
    )
    bad_result, bad_rejected = parse_extraction_payload(bad_payload, UTTERANCE)
    assert bad_result.consent is None
    assert "consent" in bad_rejected


def test_merge_prefers_regex_and_fills_only_gaps():
    regex_result = Normalizer().extract(
        "హైదరాబాద్ లో 2BHK ఫ్లాట్ కావాలి, బడ్జెట్ 50 లక్షలు"
    )
    llm_result, _ = parse_extraction_payload(_payload(), UTTERANCE)

    merged = merge_extraction_results(regex_result, llm_result)

    # Regex found location/budget/property/bedrooms; LLM adds the timeline.
    assert merged.location == "Hyderabad"
    assert merged.budget_rupees == 5_000_000.0
    assert merged.property_type == "flat"
    assert merged.bedrooms == 2
    assert merged.timeline == "3_months"
    assert merged.source == "merged"


def test_plain_no_is_not_an_opt_out():
    payload = _payload(
        opted_out=True,
        evidence={**_payload()["evidence"], "opted_out": "వద్దు"},
    )
    result, rejected = parse_extraction_payload(payload, "వద్దు")
    assert result.opted_out is None
    assert "opted_out" in rejected


def test_explicit_not_interested_is_an_opt_out():
    payload = _payload(
        opted_out=True,
        evidence={**_payload()["evidence"], "opted_out": "not interested"},
    )
    result, rejected = parse_extraction_payload(payload, "not interested")
    assert result.opted_out is True
    assert "opted_out" not in rejected


def test_yes_is_not_consent_when_the_question_was_not_about_contact():
    payload = _payload(
        consent=True,
        evidence={**_payload()["evidence"], "consent": "yes"},
    )
    result, rejected = parse_extraction_payload(
        payload, "yes", last_question="How many bedrooms do you want?"
    )
    assert result.consent is None
    assert "consent" in rejected

    result2, rejected2 = parse_extraction_payload(
        payload, "yes", last_question="Can our agent call you?"
    )
    assert result2.consent is True
    assert "consent" not in rejected2


def test_json_decoder_strips_markdown_and_surrounding_text():
    assert _decode_json_object('{"location": "Hyderabad"}') == {
        "location": "Hyderabad"
    }
    assert _decode_json_object(
        '```json\n{"location": "Hyderabad"}\n```'
    ) == {"location": "Hyderabad"}
    assert _decode_json_object(
        'Here is the result: {"location": "Hyderabad"} done.'
    ) == {"location": "Hyderabad"}


def test_json_decoder_rejects_non_object():
    import pytest

    with pytest.raises(ValueError):
        _decode_json_object("[1, 2, 3]")


def test_invalid_payload_returns_empty_result():
    result, rejected = parse_extraction_payload("not a dict", UTTERANCE)
    assert isinstance(result, ExtractionResult)
    assert rejected == ["payload_not_object"]


def test_regex_timeline_and_stage_fallbacks():
    normalizer = Normalizer()

    assert normalizer.extract("మూడు నెలల్లో కావాలి").timeline == "3_months"
    assert normalizer.extract("ఆ, అవును, 30 డేస్.").timeline == "1_month"
    assert normalizer.extract("I don't know").timeline is None  # "now" must not match "know"
    # "3, 3." after the bedrooms question should not loop.
    assert normalizer.extract("3, 3.", expected_field="bedrooms").bedrooms == 3
    # "50" after the "in lakhs" budget question means 50 lakhs.
    assert (
        normalizer.extract("50", expected_field="budget_rupees").budget_rupees
        == 5_000_000.0
    )
    # A decimal is ambiguous; do not guess.
    assert (
        normalizer.extract("1.5", expected_field="budget_rupees").budget_rupees
        is None
    )
