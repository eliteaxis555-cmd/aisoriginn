"""Streaming filter for the LLM's end-of-call marker.

The model decides to close the call by appending ``<<END>>`` to its reply. The
marker must never reach Cartesia (it would be spoken) or the saved transcript.
Because tokens arrive in arbitrary chunks, the filter holds back the longest
suffix that could still become the marker, then flushes it at the end.

Pure and dependency-free so it can be tested without LiveKit.
"""

from __future__ import annotations

from typing import AsyncIterable, AsyncIterator, Callable, Optional

from pipeline.context import END_MARKER


def _partial_marker_suffix(buffer: str) -> str:
    """Longest suffix of ``buffer`` that is a prefix of END_MARKER."""
    for size in range(min(len(buffer), len(END_MARKER) - 1), 0, -1):
        if END_MARKER.startswith(buffer[-size:]):
            return buffer[-size:]
    return ""


async def strip_end_marker(
    chunks: AsyncIterable[str],
    on_marker: Optional[Callable[[], None]] = None,
) -> AsyncIterator[str]:
    """Yields text with END_MARKER removed, calling ``on_marker`` once if seen."""
    buffer = ""
    seen = False

    async for chunk in chunks:
        if not chunk:
            continue
        buffer += chunk
        if END_MARKER in buffer:
            buffer = buffer.replace(END_MARKER, "")
            if not seen:
                seen = True
                if on_marker is not None:
                    on_marker()
        hold = _partial_marker_suffix(buffer)
        if len(buffer) > len(hold):
            cut = len(buffer) - len(hold)
            piece = buffer[:cut]
            buffer = buffer[cut:]
            if piece:
                yield piece

    if buffer:
        # A partial marker at end-of-stream can never complete, so it is dropped
        # instead of being spoken as "<". Ordinary text is flushed as-is.
        if not _partial_marker_suffix(buffer):
            yield buffer
