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
    assert norm.normalize("**₹1.25 Cr** ఫ్లాట్") == "one point two five crore ఫ్లాట్"
    assert norm.normalize("₹2.5 Cr విల్లా") == "two point five crores విల్లా"
    assert norm.normalize("1.25 కోట్లు") == "ఒక కోటి ఇరవై ఐదు lakhs"
    assert norm.normalize("₹1.5 lakhs") == "one point five lakh"
    assert norm.normalize("₹ 30-40 లక్షలు") == "ముప్పై నుండి నలభై lakhs"
    assert norm.normalize("70-80 lakhs budget") == "seventy to eighty lakhs బడ్జెట్"
    assert norm.normalize("1,450 sq ft 3BHK") == "వెయ్యి నాలుగు వందల యాభై స్క్వేర్ ఫీట్ three BHK"
    assert norm.normalize("సైట్ విజిట్ 11:30 AM లేదా 4:00 PM") == (
        "సైట్ విజిట్ ఉదయం పదకొండు గంటలు ముప్పై నిమిషాలు "
        "లేదా సాయంత్రం నాలుగు గంటలు"
    )
    assert norm.normalize("50% loan") == "యాభై శాతం లోన్"
    assert norm.normalize("50 లక్షలు") == "యాభై lakhs"
    assert norm.normalize("9876543210") == "తొమ్మిది ఎనిమిది ఏడు ఆరు ఐదు నాలుగు మూడు రెండు ఒకటి సున్నా"


def test_indian_grouping_and_rupee_decimals():
    norm = OutputNormalizer()
    # Indian grouping must become a lakh/crore amount, not digit-by-digit.
    assert norm.normalize("₹50,00,000") == "fifty lakhs rupees"
    assert norm.normalize("₹1,50,000") == "one lakh fifty thousand rupees"
    assert norm.normalize("5000000") == "యాభై lakhs"
    assert norm.normalize("₹500") == "ఐదు వందల రూపాయలు"
    # Currency decimals become rupees + paisa (Sunitha & Sunitha Devi, §4.1.3).
    assert norm.normalize("₹4.50") == "నాలుగు రూపాయలు యాభై పైసలు"
    assert norm.normalize("₹50") == "యాభై రూపాయలు"


def test_units_loanwords_and_pronunciation():
    norm = OutputNormalizer()
    assert norm.normalize("3 years") == "మూడు సంవత్సరాలు"
    assert norm.normalize("10 months") == "పది నెలలు"
    assert norm.normalize("90 days") == "తొంభై రోజులు"
    assert norm.normalize("AP/Telangana") == "ఏపీ లేదా తెలంగాణ"
    assert norm.normalize("3 years లో") == "మూడు సంవత్సరాలలో"
    assert norm.normalize("10 months లో") == "పది నెలలలో"
    assert norm.normalize("flat budget loan") == "ఫ్లాట్ బడ్జెట్ లోన్"
    assert norm.normalize("WhatsApp లో message పంపుతాను") == "వాట్సాప్లో మెసేజ్ పంపుతాను"
    # "sir" must sound like "saar" in Telugu.
    assert norm.normalize("సర్, చెప్పండి") == "సార్, చెప్పండీ"
    assert norm.normalize("యాబై లక్షలు") == "యాభై lakhs"


def test_mixed_english_units_for_real_estate(monkeypatch):
    norm = OutputNormalizer()
    # Callers say these units in English even in a Telugu sentence.
    assert norm.normalize("2 BHK") == "two BHK"
    assert norm.normalize("3BHK") == "three BHK"
    assert norm.normalize("50 lakhs") == "fifty lakhs"
    assert norm.normalize("1.25 Cr") == "one point two five crore"
    assert norm.normalize("₹50,00,000") == "fifty lakhs rupees"
    assert norm.normalize("EMI 45,000") == "EMI నలభై ఐదు వేలు"
    # The model may already write the unit in Telugu; fix the mispronounced word.
    assert norm.normalize("యాభై లక్షలు") == "యాభై lakhs"

    # Safety switch: restore the previous all-Telugu reading.
    monkeypatch.setenv("TTS_NUMBER_STYLE", "telugu")
    telugu = OutputNormalizer()
    assert telugu.normalize("2 BHK") == "రెండు బీహెచ్‌కే"
    assert telugu.normalize("50 lakhs") == "యాభై లక్షలు"


def test_time_of_day_and_percent_range():
    norm = OutputNormalizer()
    assert norm.normalize("12:30 PM") == "మధ్యాహ్నం పన్నెండు గంటలు ముప్పై నిమిషాలు"
    assert norm.normalize("11:30 AM కి") == "ఉదయం పదకొండు గంటల ముప్పై నిమిషాలకి"
    assert norm.normalize("9:20") == "ఉదయం తొమ్మిది గంటలు ఇరవై నిమిషాలు"
    assert norm.normalize("20-30%") == "ఇరవై నుంచి ముప్పై శాతం వరకు"
    assert norm.normalize("1st floor") == "మొదటి ఫ్లోర్"
    assert norm.normalize("2.5") == "రెండు పాయింట్ ఐదు"


def test_emphasis_and_discourse_prosody():
    norm = OutputNormalizer()
    # Telugu emphasis lengthens the final short vowel, not the fact words.
    assert norm.normalize("అవును, చాలా బాగుంది!") == "అవునూ, చాలా బాగుందీ!"
    assert norm.normalize("సరే మీ బడ్జెట్ చెప్పండి") == "సరే, మీ బడ్జెట్ చెప్పండీ"
    assert norm.normalize("మీకు హైదరాబాద్లో ఫ్లాట్ కావాలా?") == "మీకు హైదరాబాద్లో ఫ్లాట్ కావాలా?"

    off = OutputNormalizer(emphasis="off")
    assert off.normalize("అవును") == "అవును"


def test_full_reply_normalization():
    norm = OutputNormalizer()
    spoken = norm.normalize("మీ బడ్జెట్ ₹50,00,000 ఉంటే, 3BHK ఫ్లాట్ చూపిస్తాను.")
    assert "fifty lakhs rupees" in spoken
    assert "three BHK" in spoken
    assert "₹" not in spoken
    assert "," not in spoken or "50,00" not in spoken


def test_stream_normalize_for_tts_async():
    async def _token_gen():
        for part in ["మీ ", "బడ్జెట్ ", "₹70 ", "lakhs ", "కదా? ", "సైట్ ", "విజిట్ ", "11:30 AM."]:
            yield part

    async def _collect():
        return [c async for c in stream_normalize_for_tts(_token_gen())]

    chunks = asyncio.run(_collect())
    joined = " ".join(c.strip() for c in chunks)
    assert "seventy lakhs" in joined
    assert "ఉదయం పదకొండు గంటలు ముప్పై నిమిషాలు" in joined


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
