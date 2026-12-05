#!/usr/bin/env python3
"""Drive a real test call with synthesized Telugu speech.

Creates a LiveKit room, joins as a caller, publishes Cartesia-generated Telugu
audio and waits for the agent. The agent's own latency log is the measurement.

Usage:
    python scripts/simulate_call.py                 # Varsha (default)
    python scripts/simulate_call.py --agent priya   # Priya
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

import httpx
from dotenv import load_dotenv
from livekit import api, rtc

load_dotenv()

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

SAMPLE_RATE = 48000
CHUNK_BYTES = 960  # 10 ms of s16le mono at 48 kHz

AGENTS = {
    "priya": "da39a0c2-1ad3-469a-915c-74d4c026ef01",
    "varsha": "ecebf1e7-0742-48ee-860c-b7290473a414",
}

VARSHAs_TURNS = [
    "నమస్కారం, చెప్పండి.",
    "నా పిల్లవాడు ఐదో క్లాస్‌లో చేరాలి, CBSE కావాలి.",
    "కంప్యూటర్ సైన్స్ బ్రాంచ్ కావాలి.",
    "వచ్చే సోమవారం క్యాంపస్ చూడాలనుకుంటున్నాను.",
    "అవును, కాల్ చేయవచ్చు.",
]

PRIYAS_TURNS = [
    "నమస్కారం, చెప్పండి.",
    "నాకు హైదరాబాద్‌లో ఫ్లాట్ కావాలి.",
    "బడ్జెట్ యాభై లక్షలు, రెండు బీహెచ్‌కే.",
    "వచ్చే నెలలో చూడాలనుకుంటున్నాను.",
    "అవును, కాల్ చేయవచ్చు.",
]


def load_wav_pcm(path: str) -> bytes:
    """Read a WAV file and return 48 kHz s16le mono PCM."""
    with wave.open(path, "rb") as handle:
        channels = handle.getnchannels()
        width = handle.getsampwidth()
        rate = handle.getframerate()
        data = handle.readframes(handle.getnframes())
    if width != 2:
        data = audioop.lin2lin(data, width, 2)
    if channels > 1:
        data = audioop.tomono(data, 2, 0.5, 0.5)
    if rate != SAMPLE_RATE:
        data, _ = audioop.ratecv(data, 2, 1, rate, SAMPLE_RATE, None)
    return data


async def synthesize(text: str) -> bytes:
    """Return raw 48 kHz s16le mono PCM for one Telugu sentence."""
    key = os.environ["CARTESIA_API_KEY"]
    voice = os.environ.get("CARTESIA_VOICE_ID", "902c6d4a-08ed-42c5-b01a-7bf8f8ce4ed3")
    payload = {
        "model_id": os.environ.get("CARTESIA_MODEL", "sonic-3.5"),
        "transcript": text,
        "voice": {"mode": "id", "id": voice},
        "language": "te",
        "output_format": {
            "container": "raw",
            "encoding": "pcm_s16le",
            "sample_rate": SAMPLE_RATE,
        },
    }
    headers = {
        "X-API-Key": key,
        "Cartesia-Version": "2025-04-16",
        "Content-Type": "application/json",
    }
    async with httpx.AsyncClient(timeout=60) as client:
        response = await client.post(
            "https://api.cartesia.ai/tts/bytes", json=payload, headers=headers
        )
        if response.status_code >= 400:
            first_error = response.text
            payload["model_id"] = "sonic-2"
            response = await client.post(
                "https://api.cartesia.ai/tts/bytes", json=payload, headers=headers
            )
            if response.status_code >= 400:
                raise RuntimeError(
                    f"Cartesia TTS failed ({response.status_code}): {response.text} (sonic-3.5 said: {first_error})"
                )
        return response.content


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--agent", choices=sorted(AGENTS), default="varsha")
    parser.add_argument("--turns", type=int, default=5)
    parser.add_argument(
        "--wav",
        help="Replay this WAV file as the caller instead of Cartesia TTS (for offline tests).",
    )
    args = parser.parse_args()

    key = os.environ["LIVEKIT_API_KEY"]
    secret = os.environ["LIVEKIT_API_SECRET"]
    url = os.environ["LIVEKIT_URL"]
    host = url.replace("wss://", "https://").replace("ws://", "http://")

    room_name = f"vaani-sim-{int(time.time())}"
    metadata = json.dumps(
        {
            "agent_id": AGENTS[args.agent],
            "is_test": True,
            "source": "simulator",
        }
    )
    lk = api.LiveKitAPI(url=host, api_key=key, api_secret=secret)
    await lk.room.create_room(
        api.CreateRoomRequest(name=room_name, metadata=metadata, empty_timeout=300)
    )

    token = (
        api.AccessToken(key, secret)
        .with_identity("sim-caller")
        .with_name("Sim Caller")
        .with_grants(api.VideoGrants(room_join=True, room=room_name))
    )
    room = rtc.Room()
    await room.connect(url, token.to_jwt())
    print(f"room={room_name} agent={args.agent}", flush=True)

    source = rtc.AudioSource(SAMPLE_RATE, 1)
    track = rtc.LocalAudioTrack.create_audio_track("caller", source)
    await room.local_participant.publish_track(
        track, rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE)
    )
    await asyncio.sleep(1.5)

    silence = b"\x00\x00" * (CHUNK_BYTES // 2)

    async def stream(pcm: bytes) -> None:
        for offset in range(0, len(pcm), CHUNK_BYTES):
            chunk = pcm[offset : offset + CHUNK_BYTES]
            if len(chunk) < CHUNK_BYTES:
                chunk = chunk + b"\x00\x00" * ((CHUNK_BYTES - len(chunk)) // 2)
            await source.capture_frame(
                rtc.AudioFrame(
                    data=chunk,
                    sample_rate=SAMPLE_RATE,
                    num_channels=1,
                    samples_per_channel=len(chunk) // 2,
                )
            )
            await asyncio.sleep(0.01)

    async def keep_silent(seconds: float) -> None:
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            await source.capture_frame(
                rtc.AudioFrame(
                    data=silence,
                    sample_rate=SAMPLE_RATE,
                    num_channels=1,
                    samples_per_channel=len(silence) // 2,
                )
            )
            await asyncio.sleep(0.01)

    turns = VARSHAs_TURNS if args.agent == "varsha" else PRIYAS_TURNS
    wav_pcm = load_wav_pcm(args.wav) if args.wav else None
    await keep_silent(10)  # let the greeting finish
    for index, text in enumerate(turns[: args.turns], start=1):
        print(f"caller {index}: {text}", flush=True)
        await stream(wav_pcm if wav_pcm is not None else await synthesize(text))
        await keep_silent(7)
        if not room.remote_participants:
            print("agent left the room", flush=True)
            break

    print("done", flush=True)
    await room.disconnect()
    await lk.room.delete_room(api.DeleteRoomRequest(room=room_name))
    await lk.aclose()


if __name__ == "__main__":
    asyncio.run(main())
