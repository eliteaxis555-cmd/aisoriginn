from core.session import ConversationSession, QualificationField
from pipeline.context import ContextBuilder
from pipeline.llm_extractor import parse_extraction_payload
from pipeline.normalizer import ExtractionResult
from pipeline.policy import PolicySelector, ResponseMode


FIELDS = [
    QualificationField("class_grade", "Class / Grade"),
    QualificationField("syllabus", "Preferred syllabus"),
    QualificationField("branch", "Preferred branch"),
    QualificationField("visit_timeline", "Campus visit timeline"),
    QualificationField("consent", "Consent to callback", type="boolean"),
]


def test_custom_fields_drive_the_policy_and_context():
    session = ConversationSession("test-custom", fields=FIELDS)
    assert session.custom_mode
    assert session.missing_custom_fields()[0] == "class_grade"

    session.commit_turn(
        "నా పిల్లవాడు 5th క్లాస్, CBSE కావాలి",
        "నా పిల్లవాడు 5th క్లాస్, CBSE కావాలి",
        0,
        1000,
    )
    extraction = ExtractionResult(
        source="llm",
        custom_fields={"class_grade": "5th", "syllabus": "CBSE"},
    )
    decision = PolicySelector().select(session, extraction)

    assert session.custom_facts["class_grade"] == "5th"
    assert session.custom_facts["syllabus"] == "CBSE"
    assert decision.next_stage in ("branch", "visit_timeline", "consent")
    assert decision.mode in (ResponseMode.PYTHON_DIRECT, ResponseMode.LLM_GENERATE)

    context = ContextBuilder().build_dynamic_context(session)
    assert "Class / Grade" in context
    assert "Preferred branch" in context
    assert "Next missing field to collect" in context


def test_configured_question_is_spoken_without_the_llm():
    fields = [
        QualificationField("class_grade", "Class / Grade", question="మీ పిల్లలు ఏ క్లాస్‌లో చేరాలనుకుంటున్నారు?"),
        QualificationField("syllabus", "Preferred syllabus", question="మీకు ఏ సిలబస్ కావాలి?"),
    ]
    session = ConversationSession("test-direct", fields=fields)
    session.commit_turn("సరే చెప్పండి", "సరే చెప్పండి", 0, 1000)

    decision = PolicySelector().select(session, ExtractionResult(source="regex"))

    assert decision.mode == ResponseMode.PYTHON_DIRECT
    assert decision.direct_text == fields[0].question


def test_off_script_customer_question_still_uses_the_llm():
    fields = [QualificationField("class_grade", "Class / Grade", question="ఏ క్లాస్?")]
    session = ConversationSession("test-question", fields=fields)
    session.commit_turn(
        "మీ స్కూల్ ఫీజు ఎంత?",
        "మీ స్కూల్ ఫీజు ఎంత?",
        0,
        1000,
    )

    decision = PolicySelector().select(session, ExtractionResult(source="regex"))

    assert decision.mode == ResponseMode.LLM_GENERATE


def test_custom_extraction_payload_is_validated():
    payload = {
        "class_grade": "5th",
        "syllabus": "CBSE",
        "branch": None,
        "visit_timeline": "next week",
        "consent": True,
        "opted_out": None,
        "goodbye": None,
        "evidence": {
            "class_grade": "5th",
            "syllabus": "CBSE",
            "branch": None,
            "visit_timeline": "next week",
            "consent": "అవును",
            "opted_out": None,
            "goodbye": None,
        },
    }
    result, rejected = parse_extraction_payload(
        payload,
        "నా పిల్లవాడు 5th క్లాస్, CBSE కావాలి, next week వస్తాం, అవును",
        fields=[field.__dict__ for field in FIELDS],
    )

    assert rejected == []
    assert result.custom_fields == {
        "class_grade": "5th",
        "syllabus": "CBSE",
        "visit_timeline": "next week",
        "consent": True,
    }


def test_custom_extraction_requires_evidence():
    payload = {
        "class_grade": "5th",
        "syllabus": "CBSE",
        "evidence": {"class_grade": "5th", "syllabus": "CBSE"},
    }
    result, rejected = parse_extraction_payload(
        payload,
        "నాకు ఏమీ తెలియదు",
        fields=[field.__dict__ for field in FIELDS],
    )

    assert result.custom_fields == {}
    assert "class_grade" in rejected
    assert "syllabus" in rejected
