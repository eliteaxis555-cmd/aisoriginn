#!/usr/bin/env python3
# ==============================================================================
# scripts/tts_preview.py — Hear raw vs normalized Telugu before changing anything
#
# Synthesizes the same sentences twice with Cartesia:
#   * <name>_before.wav  -> raw LLM text (what Cartesia gets today)
#   * <name>_after.wav   -> text after pipeline.output_normalizer
#
# Usage:
#   python scripts/tts_preview.py
#   python scripts/tts_preview.py --emotion Content
#   python scripts/tts_preview.py --only 1,3,5
#
# Output: tts_preview/*.wav (24 kHz mono PCM)
# ==============================================================================

from __future__ import annotations

import argparse
import os
import sys
import wave
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from dotenv import load_dotenv

from cartesia import Cartesia
from pipeline.output_normalizer import OutputNormalizer

load_dotenv(ROOT_DIR / ".env")

# Sentences that exercise every rule, written the way the LLM actually writes.
SAMPLES: list[tuple[str, str]] = [
    ("budget_50l", "మీ బడ్జెట్ ₹50,00,000 ఉంటే, 3BHK ఫ్లాట్ చూపిస్తాను."),
    ("budget_2_5cr", "సర్, మీకు 2.5 కోట్ల బడ్జెట్ ఉందా?"),
    ("site_visit", "సైట్ విజిట్ 11:30 AM కి ప్లాన్ చేద్దాం."),
    ("timeline", "మీకు 3 years లో కొనాలని ఉందా?"),
    ("happy", "అవును, చాలా బాగుంది!"),
    ("discourse", "సరే మీ బడ్జెట్ చెప్పండి."),
    ("loan", "మీకు 50% loan కావాలా?"),
    ("service_area", "మా సేవలు AP/Telangana లో మాత్రమే అందుబాటులో ఉన్నాయి."),
]


def _write_wav(path: Path, pcm: bytes, sample_rate: int) -> None:
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(sample_rate)
        wav.writeframes(pcm)


def _synthesize(
    client: Cartesia,
    text: str,
    *,
    voice: str,
    model: str,
    sample_rate: int,
    speed: str | None,
    emotion: str | None,
) -> bytes:
    generation_config: dict[str, str] = {}
    if speed:
        generation_config["speed"] = speed
    if emotion:
        generation_config["emotion"] = emotion

    kwargs: dict = {}
    if generation_config:
        kwargs["generation_config"] = generation_config

    response = client.tts.generate(
        model_id=model,
        transcript=text,
        voice={"mode": "id", "id": voice},
        language="te",
        output_format={
            "container": "raw",
            "encoding": "pcm_s16le",
            "sample_rate": sample_rate,
        },
        **kwargs,
    )
    return response.read() if hasattr(response, "read") else response.content


def main() -> int:
    parser = argparse.ArgumentParser(description="Raw vs normalized Telugu TTS preview")
    parser.add_argument("--voice", default=os.environ.get("CARTESIA_VOICE_ID", ""))
    parser.add_argument("--model", default=os.environ.get("CARTESIA_MODEL", "sonic-3.5"))
    parser.add_argument("--emotion", default=os.environ.get("CARTESIA_EMOTION", ""))
    parser.add_argument("--speed", default=os.environ.get("CARTESIA_SPEED", ""))
    parser.add_argument("--only", default="", help="comma-separated sample numbers, e.g. 1,3,5")
    parser.add_argument("--out", default=str(ROOT_DIR / "tts_preview"))
    args = parser.parse_args()

    api_key = os.environ.get("CARTESIA_API_KEY", "").strip()
    if not api_key:
        print("CARTESIA_API_KEY is not set in .env", file=sys.stderr)
        return 1
    if not args.voice:
        print("CARTESIA_VOICE_ID is not set and --voice was not given", file=sys.stderr)
        return 1

    selected = {
        int(part.strip())
        for part in args.only.split(",")
        if part.strip().isdigit()
    }

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    sample_rate = 24000
    client = Cartesia(api_key=api_key)
    normalizer = OutputNormalizer(emphasis="on")

    print(f"voice={args.voice} model={args.model} emotion={args.emotion or '-'}")
    for idx, (name, raw) in enumerate(SAMPLES, start=1):
        if selected and idx not in selected:
            continue
        spoken = normalizer.normalize(raw)
        print(f"\n[{idx}] {name}")
        print(f"  before: {raw}")
        print(f"  after : {spoken}")

        before_path = out_dir / f"{idx:02d}_{name}_before.wav"
        after_path = out_dir / f"{idx:02d}_{name}_after.wav"

        _write_wav(
            before_path,
            _synthesize(
                client, raw,
                voice=args.voice, model=args.model, sample_rate=sample_rate,
                speed=args.speed or None, emotion=args.emotion or None,
            ),
            sample_rate,
        )
        _write_wav(
            after_path,
            _synthesize(
                client, spoken,
                voice=args.voice, model=args.model, sample_rate=sample_rate,
                speed=args.speed or None, emotion=args.emotion or None,
            ),
            sample_rate,
        )
        print(f"  saved : {before_path.name} | {after_path.name}")

    print(f"\nDone. Listen in: {out_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
