#!/usr/bin/env python3
"""Join a LiveKit room, dispatch the agent, and record the agent's audio track.

This proves whether the agent publishes audible audio into the room,
independent of any browser/console client.

Usage:
    python scripts/record_agent_audio.py --seconds 18
"""

from __future__ import annotations

import argparse
import asyncio
import audioop
import json
import os
import sys
import time
import wave

from dotenv import load_dotenv
from livekit import api, rtc

load_dotenv()

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

SAMPLE_RATE = 48000
FRAME_SAMPLES = 480  # 10 ms
OUT = os.path.join("tts_preview", "agent_room_audio.wav")


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--seconds", type=float, default=18.0)
    parser.add_argument("--out", default=OUT)
    args = parser.parse_args()

    key = os.environ["LIVEKIT_API_KEY"]
    secret = os.environ["LIVEKIT_API_SECRET"]
    url = os.environ["LIVEKIT_URL"]
    host = url.replace("wss://", "https://").replace("ws://", "http://")

    room_name = f"vaani-record-{int(time.time())}"
    metadata = json.dumps(
        {
            "agent_id": "da39a0c2-1ad3-469a-915c-74d4c026ef01",
            "is_test": True,
            "source": "audio-recorder",
        }
    )
    lk = api.LiveKitAPI(url=host, api_key=key, api_secret=secret)
    await lk.room.create_room(
        api.CreateRoomRequest(name=room_name, metadata=metadata, empty_timeout=120)
    )

    token = (
        api.AccessToken(key, secret)
        .with_identity("recorder")
        .with_name("Recorder")
        .with_grants(api.VideoGrants(room_join=True, room=room_name))
    )

    room = rtc.Room()
    pcm_chunks: list[bytes] = []
    rate = SAMPLE_RATE
    tasks: set[asyncio.Task] = set()

    async def record_track(track: rtc.Track, participant) -> None:
        nonlocal rate
        print(f"subscribed to audio from {participant.identity}", flush=True)
        stream = rtc.AudioStream(track, sample_rate=SAMPLE_RATE, num_channels=1)
        try:
            async for event in stream:
                frame = event.frame
                rate = frame.sample_rate
                pcm_chunks.append(bytes(frame.data))
        except Exception as exc:
            print("audio stream ended:", type(exc).__name__, str(exc)[:120])

    def on_track(track: rtc.Track, publication, participant) -> None:
        if track.kind != rtc.TrackKind.KIND_AUDIO:
            return
        task = asyncio.create_task(record_track(track, participant))
        tasks.add(task)
        task.add_done_callback(tasks.discard)

    room.on("track_subscribed", on_track)
    await room.connect(url, token.to_jwt())

    # Publish a silent microphone track so RoomIO treats us as a real caller.
    source = rtc.AudioSource(SAMPLE_RATE, 1)
    track = rtc.LocalAudioTrack.create_audio_track("caller", source)
    await room.local_participant.publish_track(
        track, rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE)
    )

    silence = b"\x00\x00" * FRAME_SAMPLES
    stop = time.monotonic() + args.seconds
    while time.monotonic() < stop:
        await source.capture_frame(
            rtc.AudioFrame(
                data=silence,
                sample_rate=SAMPLE_RATE,
                num_channels=1,
                samples_per_channel=FRAME_SAMPLES,
            )
        )
        await asyncio.sleep(0.01)

    await room.disconnect()
    await lk.room.delete_room(api.DeleteRoomRequest(room=room_name))
    await lk.aclose()

    pcm = b"".join(pcm_chunks)
    os.makedirs(os.path.dirname(args.out) or ".", exist_ok=True)
    if pcm:
        with wave.open(args.out, "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(rate)
            w.writeframes(pcm)
        peak = audioop.max(pcm, 2)
        rms = audioop.rms(pcm, 2)
        duration = len(pcm) / 2 / rate
        print(
            f"RECORDED {duration:.2f}s to {args.out}  peak={peak}  rms={rms}",
            flush=True,
        )
        print("SILENT" if peak < 500 else "AUDIO PRESENT", flush=True)
    else:
        print("NO AUDIO TRACK WAS RECEIVED", flush=True)


asyncio.run(main())
