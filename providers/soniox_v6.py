# ==============================================================================
# providers/soniox_v6.py — Soniox STT with agent-text input (stt-rt-v6)
#
# WHY THIS FILE EXISTS
# The installed livekit-plugins-soniox (1.8.x / 1.9.x) does not expose Soniox's
# `enable_agent_text_input` start flag. Soniox needs that flag to accept
# `{"type": "agent_text", ...}` messages on the same WebSocket as the caller's
# audio. With it, the recogniser knows what the agent just asked, so short
# Telugu answers ("అవును", "రేపు", "3BHK") are committed faster and more
# accurately.
#
# WHAT IT DOES
# - Subclasses the official plugin (no fork of the package).
# - Re-sends the same start config with `enable_agent_text_input: true`.
# - Queues agent text on the existing send task (`audio_queue` accepts str and
#   the plugin sends those as WebSocket text frames).
#
# SAFETY
# Every public method swallows errors. A Soniox feature mismatch must never
# take down a phone call or block TTS.
# ==============================================================================

from __future__ import annotations

import asyncio
import json
from dataclasses import asdict
from typing import Any, Optional

import structlog

from livekit.agents import (
    DEFAULT_API_CONNECT_OPTIONS,
    NOT_GIVEN,
    APIConnectOptions,
    NotGivenOr,
)
from livekit.plugins import soniox

log = structlog.get_logger(__name__)


class SonioxV6STT(soniox.STT):
    """Soniox STT that can stream the agent's own words back into the recogniser."""

    def __init__(
        self,
        *,
        enable_agent_text_input: bool = False,
        **kwargs: Any,
    ) -> None:
        super().__init__(**kwargs)
        self._enable_agent_text_input = bool(enable_agent_text_input)
        self._active_stream: Optional["SonioxV6SpeechStream"] = None

    @property
    def agent_text_enabled(self) -> bool:
        return self._enable_agent_text_input

    def stream(
        self,
        *,
        language: NotGivenOr[str] = NOT_GIVEN,
        conn_options: APIConnectOptions = DEFAULT_API_CONNECT_OPTIONS,
    ) -> "SonioxV6SpeechStream":
        stream = SonioxV6SpeechStream(stt=self, conn_options=conn_options)
        self._active_stream = stream
        return stream

    def send_agent_text(self, text: str, *, end_of_segment: bool = False) -> None:
        """Best-effort feed of one piece of the agent's spoken reply."""
        stream = self._active_stream
        if stream is not None:
            stream.send_agent_text(text, end_of_segment=end_of_segment)


class SonioxV6SpeechStream(soniox.stt.SpeechStream):
    """Streaming session that advertises `enable_agent_text_input`."""

    def __init__(self, stt: soniox.STT, conn_options: APIConnectOptions) -> None:
        super().__init__(stt=stt, conn_options=conn_options)
        self._agent_text_enabled = bool(
            getattr(stt, "_enable_agent_text_input", False)
        )
        self._agent_text_logged = False

    async def _connect_ws(self) -> Any:
        # Mirrors livekit-plugins-soniox 1.8.x `_connect_ws`, with one addition:
        # `enable_agent_text_input`. Keep this in sync if the plugin changes.
        params = self._stt._params

        context_raw = params.context
        if isinstance(context_raw, soniox.stt.ContextObject):
            context_value: dict[str, Any] | str | None = asdict(context_raw)
        else:
            context_value = context_raw

        config: dict[str, Any] = {
            "model": params.model,
            "audio_format": "pcm_s16le",
            "num_channels": params.num_channels or 1,
            "enable_endpoint_detection": True,
            "sample_rate": params.sample_rate,
            "language_hints": params.language_hints,
            "language_hints_strict": params.language_hints_strict,
            "context": context_value,
            "enable_speaker_diarization": params.enable_speaker_diarization,
            "enable_language_identification": params.enable_language_identification,
            "client_reference_id": params.client_reference_id,
            "max_endpoint_delay_ms": params.max_endpoint_delay_ms,
        }
        if params.endpoint_sensitivity is not None:
            config["endpoint_sensitivity"] = params.endpoint_sensitivity
        if params.endpoint_latency_adjustment_level is not None:
            config["endpoint_latency_adjustment_level"] = (
                params.endpoint_latency_adjustment_level
            )
        if params.translation is not None:
            tr = params.translation
            translation: dict[str, Any] = {"type": tr.type}
            if tr.type == "one_way":
                translation["target_language"] = tr.target_language
            elif tr.type == "two_way":
                translation["language_a"] = tr.language_a
                translation["language_b"] = tr.language_b
            config["translation"] = translation

        if self._agent_text_enabled:
            config["enable_agent_text_input"] = True

        ws = await asyncio.wait_for(
            self._ensure_session().ws_connect(
                self._stt._base_url,
                headers={"Authorization": f"Bearer {self._stt._api_key}"},
                autoping=False,
            ),
            timeout=self._conn_options.timeout,
        )
        await ws.send_str(json.dumps(config))
        if not self._agent_text_logged:
            self._agent_text_logged = True
            log.info(
                "stt.soniox_start_config",
                model=params.model,
                endpoint_delay_ms=params.max_endpoint_delay_ms,
                endpoint_sensitivity=params.endpoint_sensitivity,
                endpoint_latency_level=params.endpoint_latency_adjustment_level,
                agent_text_input=self._agent_text_enabled,
            )

        self._reported_duration_ms = 0
        self._num_output_tokens = 0
        self._reported_output_tokens = 0
        self.audio_queue = asyncio.Queue()
        return ws

    def send_agent_text(self, text: str, *, end_of_segment: bool = False) -> None:
        """Queue one agent_text frame. Never raises, never blocks the caller."""
        if not self._agent_text_enabled:
            return
        # `_ws` is assigned by the plugin's `_run` right after `_connect_ws`.
        if getattr(self, "_ws", None) is None:
            return
        payload: dict[str, Any] = {"type": "agent_text", "text": text or ""}
        if end_of_segment:
            payload["end_of_segment"] = True
        try:
            # The plugin's send task writes str payloads as WebSocket text frames.
            self.audio_queue.put_nowait(
                json.dumps(payload, ensure_ascii=False)
            )
        except Exception as exc:  # pragma: no cover - defensive
            log.debug("stt.agent_text_enqueue_failed", error=str(exc))
