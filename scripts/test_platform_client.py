"""
Integration test for core.platform against a running dashboard.

    .venv\\Scripts\\python.exe scripts\\test_platform_client.py

Requires PLATFORM_* in .env and the dashboard listening (default 3100 here).
"""

from __future__ import annotations

import asyncio
import os
import sys
import time
from pathlib import Path

from dotenv import load_dotenv

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
load_dotenv()
os.environ["PLATFORM_BASE_URL"] = os.environ.get("PLATFORM_TEST_BASE_URL", "http://localhost:3100")

from core.platform import PlatformClient, PlatformContext  # noqa: E402


async def main() -> None:
    client = PlatformClient.from_env()
    if not client.enabled:
        raise SystemExit("Platform disabled: check PLATFORM_* env")

    config = await client.get_config()
    print("config:", (config or {}).get("agent", {}).get("name"), "| tools:", len((config or {}).get("tools", [])))

    lead_id = os.environ.get("PLATFORM_TEST_LEAD_ID", "")
    if not lead_id:
        raise SystemExit("Set PLATFORM_TEST_LEAD_ID")

    lead = await client.get_lead_context(lead_id)
    print("lead:", (lead or {}).get("lead", {}).get("name"))

    ctx = PlatformContext(
        call_id=None,
        lead_id=lead_id,
        room=f"vaani-py-test-{int(time.time())}",
    )
    started = await client.call_started(ctx, lead=lead)
    print("call.started:", started)
    ctx.call_id = started.get("call_id") if started else None

    call_data = {
        "duration_seconds": 38,
        "lead_facts": {
            "location": "Benz Circle",
            "budget_rupees": 6500000,
            "budget_formatted": "₹65 Lakhs",
            "property_type": "3BHK",
            "timeline": "1-3 months",
            "consent": True,
            "opted_out": False,
            "qualification_status": "FULLY_QUALIFIED",
            "qualification_description": "Location, Budget, and Property Type captured",
        },
        "turns": [
            {
                "caller_raw_transcript": "నాకు బెంజ్ సర్కిల్ దగ్గర మూడు బెడ్ రూమ్ ఫ్లాట్ కావాలి.",
                "agent_response": "సరే అండి, మీ బడ్జెట్ ఎంత వరకు ఉంటుంది?",
                "timestamp_start_ms": 100_000,
                "timestamp_end_ms": 104_500,
            },
            {
                "caller_raw_transcript": "అరవై ఐదు లక్షల లోపు.",
                "agent_response": "తప్పకుండా, ఆ బడ్జెట్‌లో రెండు ప్రాజెక్టులు ఉన్నాయి.",
                "timestamp_start_ms": 105_000,
                "timestamp_end_ms": 109_000,
            },
        ],
        "streaming_summary": {"avg_e2e_ms": 720},
    }
    ended = await client.call_ended(ctx, call_data)
    print("call.ended:", ended)

    await client.aclose()


if __name__ == "__main__":
    asyncio.run(main())
