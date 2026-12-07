"""Latency rehaul guards: Soniox v6 endpoint config, agent text, chunk pacing."""

import asyncio

from livekit.plugins import soniox

from pipeline.output_normalizer import SpeechChunker, stream_normalize_for_tts
from providers.soniox_v6 import SonioxV6STT, SonioxV6SpeechStream


def _stt(enable_agent_text_input: bool = True) -> SonioxV6STT:
    return SonioxV6STT(
        api_key="test-key",
        enable_agent_text_input=enable_agent_text_input,
        params=soniox.stt.STTOptions(
            model="stt-rt-v6",
            language_hints=["te", "en"],
            max_endpoint_delay_ms=800,
            endpoint_sensitivity=0.3,
            endpoint_latency_adjustment_level=2,
        ),
    )


def test_soniox_v6_low_latency_params_survive_construction():
    stt = _stt()
    assert stt.model == "stt-rt-v6"
    assert stt.agent_text_enabled is True
    assert stt._params.max_endpoint_delay_ms == 800
    assert stt._params.endpoint_sensitivity == 0.3
    assert stt._params.endpoint_latency_adjustment_level == 2


def _bare_stream(enabled: bool = True, connected: bool = True) -> SonioxV6SpeechStream:
    """Build the stream without starting its network lifecycle."""
    stream = object.__new__(SonioxV6SpeechStream)
    stream._agent_text_enabled = enabled
    stream._ws = object() if connected else None
    stream.audio_queue = asyncio.Queue()
    return stream


def test_agent_text_is_safe_before_the_socket_exists():
    stream = _bare_stream(connected=False)
    # Must not raise: the call may not have connected yet.
    stream.send_agent_text("సరే", end_of_segment=False)
    stream.send_agent_text("", end_of_segment=True)
    assert stream.audio_queue.empty()


def test_agent_text_payload_uses_the_plugin_text_frame_queue():
    stream = _bare_stream()
    stream.send_agent_text("అవును", end_of_segment=True)
    payload = stream.audio_queue.get_nowait()
    assert '"type": "agent_text"' in payload
    assert '"text": "అవును"' in payload
    assert '"end_of_segment": true' in payload


def test_agent_text_is_disabled_when_flag_is_off():
    stream = _bare_stream(enabled=False)
    stream.send_agent_text("అవును", end_of_segment=True)
    assert stream.audio_queue.empty()


def test_chunker_splits_the_first_clause_around_twenty_chars():
    chunker = SpeechChunker(min_clause_chars=20)
    emitted = []
    for token in ["సరే", ", ", "మీకు ", "ఏ ", "ప్రాంతంలో ", "ఇల్లు ", "కావాలి", "?"]:
        emitted.extend(chunker.feed(token))
    emitted.append(chunker.flush())
    flat = [chunk for chunk in emitted if chunk]
    assert flat
    assert len(flat[0]) <= 28, flat


def test_chunker_never_separates_a_number_from_its_unit():
    chunker = SpeechChunker(min_clause_chars=10)
    emitted = []
    for token in ["బడ్జెట్ ", "₹1.25 ", "Cr ", "ఉంది. "]:
        emitted.extend(chunker.feed(token))
    emitted.append(chunker.flush())
    chunks = [chunk for chunk in emitted if chunk]
    assert any("₹1.25 Cr" in chunk for chunk in chunks), chunks


def test_stream_drops_punctuation_only_chunks():
    async def source():
        yield "... "
        yield "సరే, "
        yield "మీరు "
        yield "ఎక్కడ "
        yield "ఉన్నారు?"

    async def collect():
        return [chunk async for chunk in stream_normalize_for_tts(source())]

    chunks = asyncio.run(collect())
    assert chunks
    assert all(any(ch.isalnum() for ch in chunk) for chunk in chunks)


def test_normalizer_strips_cjk_leak():
    from pipeline.output_normalizer import OutputNormalizer

    cleaned = OutputNormalizer().normalize("మీరు ఏ哪个 ప్రాంతంలో?")
    assert "哪" not in cleaned and "个" not in cleaned
    assert "ప్రాంతంలో" in cleaned
