import asyncio

from core.session import ConversationSession
from pipeline.normalizer import Normalizer
from pipeline.output_normalizer import (
    OutputNormalizer,
    SpeechChunker,
    stream_normalize_for_tts,
)
from pipeline.policy import PolicySelector, ResponseMode
from telemetry.latency import LatencyTracker, Stage, percentile


def test_speech_chunker_preserves_numbers_and_flushes():
    chunker = SpeechChunker(min_clause_chars=30)
    tokens = [
        "ధర ",
        "₹1.",
        "25 ",
        "Cr ",
        "ఉంది. ",
        "విస్తీర్ణం ",
        "1,",
        "450 ",
        "sq ft",
    ]
    emitted = []
    for tok in tokens:
        emitted.extend(chunker.feed(tok))
    tail = chunker.flush()
    if tail:
        emitted.append(tail)

    assert emitted == ["ధర ₹1.25 Cr ఉంది.", "విస్తీర్ణం 1,450 sq ft"]


def test_output_normalizer_currency_units_time_and_markdown():
    norm = OutputNormalizer()
    assert norm.normalize("**₹1.25 Cr** ఫ్లాట్") == "ఒక కోటి ఇరవై ఐదు లక్షలు ఫ్లాట్"
    assert norm.normalize("₹2.5 Cr విల్లా") == "రెండు కోట్ల యాభై లక్షలు విల్లా"
    assert norm.normalize("1.25 కోట్లు") == "ఒక కోటి ఇరవై ఐదు లక్షలు"
    assert norm.normalize("₹1.5 lakhs") == "ఒక లక్ష యాభై వేలు"
    assert norm.normalize("₹ 30-40 లక్షలు") == "ముప్పై నుండి నలభై లక్షలు"
    assert norm.normalize("70-80 lakhs budget") == "డెబ్బై నుండి ఎనభై లక్షలు budget"
    assert norm.normalize("1,450 sq ft 3BHK") == "వెయ్యి నాలుగు వందల యాభై స్క్వేర్ ఫీట్ మూడు బీహెచ్‌కే"
    assert norm.normalize("సైట్ విజిట్ 11:30 AM లేదా 4:00 PM") == "సైట్ విజిట్ పదకొండు ముప్పై ఏఎం లేదా నాలుగు పీఎం"
    assert norm.normalize("50% loan") == "యాభై శాతం loan"
    assert norm.normalize("50 లక్షలు") == "యాభై లక్షలు"
    assert norm.normalize("9876543210") == "తొమ్మిది ఎనిమిది ఏడు ఆరు ఐదు నాలుగు మూడు రెండు ఒకటి సున్నా"


def test_stream_normalize_for_tts_async():
    async def _token_gen():
        for part in ["మీ ", "బడ్జెట్ ", "₹70 ", "lakhs ", "కదా? ", "సైట్ ", "విజిట్ ", "11:30 AM."]:
            yield part

    async def _collect():
        return [c async for c in stream_normalize_for_tts(_token_gen())]

    chunks = asyncio.run(_collect())
    joined = " ".join(c.strip() for c in chunks)
    assert "డెబ్బై లక్షలు" in joined
    assert "పదకొండు ముప్పై ఏఎం" in joined


def test_goodbye_detection_and_policy_end():
    normalizer = Normalizer()
    policy = PolicySelector()
    session = ConversationSession(session_id="bye-test")

    _, norm_bye = normalizer.process("ఓకే, ఓకే. బై, బై.")
    ext_bye = normalizer.extract(norm_bye)
    assert ext_bye.goodbye is True
    assert ext_bye.opted_out is None

    decision = policy.select(session, ext_bye)
    assert decision.mode == ResponseMode.PYTHON_DIRECT
    assert decision.next_stage == "ended"
    assert session.facts.opted_out is False

    # Plain "ఓకే" without goodbye must NOT end the call
    _, norm_ok = normalizer.process("ఓకే హైదరాబాద్")
    ext_ok = normalizer.extract(norm_ok)
    assert ext_ok.goodbye is None


def test_p50_p95_latency_summary():
    assert percentile([100.0, 200.0, 300.0, 400.0, 1000.0], 50) == 300.0
    assert percentile([100.0, 200.0, 300.0, 400.0, 1000.0], 95) == 880.0

    tracker = LatencyTracker(session_id="p-test")
    for idx, e2e in enumerate((700.0, 900.0, 1200.0), start=1):
        tracker.new_turn(idx)
        tracker.record(Stage.TURN_END, 1000.0, turn_id=idx)
        tracker.record(Stage.PLAYBACK_FIRST_AUDIO, 1000.0 + e2e, turn_id=idx)

    summary = tracker.session_summary()
    assert summary["p50_e2e_ms"] == 900.0
    assert summary["p95_e2e_ms"] == 1170.0
