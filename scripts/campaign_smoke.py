"""End-to-end smoke test for the campaign worker (dry-run).

Creates a throwaway campaign + leads in Supabase, runs a few orchestrator
ticks, checks that calls were created and the campaign completed, then deletes
everything it created.

    .venv\\Scripts\\python.exe scripts\\campaign_smoke.py

Environment:
    SMOKE_OUTCOME=completed|no_answer|busy|failed|voicemail
    SMOKE_MAX_ATTEMPTS=1
"""

from __future__ import annotations

import asyncio
import os
import sys
import uuid
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from campaigns.config import CampaignConfig
from campaigns.dialer import DryRunDialer
from campaigns.dispatcher import CampaignDispatcher
from campaigns.orchestrator import CampaignOrchestrator
from campaigns.rest import SupabaseRest

SUFFIX = uuid.uuid4().hex[:6]
DIGITS = str(int(SUFFIX, 16)).rjust(6, "0")[:5]
ORG_ID = os.environ.get("SMOKE_ORG_ID", "106a833f-1472-418c-82e1-7112af389db3")
AGENT_ID = os.environ.get("SMOKE_AGENT_ID", "da39a0c2-1ad3-469a-915c-74d4c026ef01")
PHONES = [f"+9199999{DIGITS}1", f"+9199999{DIGITS}2"]
OUTCOME = os.environ.get("SMOKE_OUTCOME", "completed").strip().lower()
MAX_ATTEMPTS = int(
    os.environ.get("SMOKE_MAX_ATTEMPTS", "2" if OUTCOME != "completed" else "1")
)
EXPECTED_CALLS = len(PHONES) * MAX_ATTEMPTS


async def main() -> None:
    config = CampaignConfig.from_env()
    config = type(config)(
        **{
            **config.__dict__,
            "dry_run_seconds": 0.3,
            "dry_run_outcome": OUTCOME,
            "poll_seconds": 0.2,
        }
    )
    rest = SupabaseRest(config.rest_url, config.service_key)
    dispatcher = CampaignDispatcher(rest, config, DryRunDialer())
    orchestrator = CampaignOrchestrator(rest, dispatcher, config)

    lead_ids: list[str] = []
    campaign_id = None
    try:
        now = datetime.now(timezone.utc).isoformat()
        leads = await rest.insert(
            "leads",
            [
                {"org_id": ORG_ID, "name": f"Smoke {i + 1}", "phone": phone, "status": "new"}
                for i, phone in enumerate(PHONES)
            ],
        )
        lead_ids = [row["id"] for row in leads]

        campaign = await rest.insert(
            "campaigns",
            {
                "org_id": ORG_ID,
                "name": f"__campaign_smoke_{SUFFIX}",
                "status": "draft",
                "direction": "outbound",
                "agent_id": AGENT_ID,
                "timezone": "Asia/Kolkata",
                "window_start": "00:00",
                "window_end": "23:59",
                "days_of_week": [1, 2, 3, 4, 5, 6, 7],
                "concurrency": 1,
                "max_attempts": MAX_ATTEMPTS,
                "retry_gap_minutes": 0,
                "total_leads": len(lead_ids),
            },
        )
        campaign_id = campaign[0]["id"]

        await rest.insert(
            "campaign_leads",
            [
                {
                    "campaign_id": campaign_id,
                    "lead_id": lead_id,
                    "org_id": ORG_ID,
                    "status": "pending",
                }
                for lead_id in lead_ids
            ],
        )
        await rest.update(
            "campaigns",
            [("id", f"eq.{campaign_id}")],
            {"status": "running", "started_at": now},
        )

        for _ in range(60):
            await orchestrator.tick()
            row = await rest.select_one(
                "campaigns", [("id", f"eq.{campaign_id}"), ("select", "status")]
            )
            if row and row["status"] == "completed":
                break
            await asyncio.sleep(0.2)

        calls = await rest.select(
            "calls",
            [("campaign_id", f"eq.{campaign_id}"), ("select", "id,status,outcome,to_number")],
        )
        final = await rest.select_one(
            "campaigns", [("id", f"eq.{campaign_id}"), ("select", "status,dialed,answered")]
        )
        leads_after = await rest.select(
            "campaign_leads",
            [("campaign_id", f"eq.{campaign_id}"), ("select", "status,attempts")],
        )

        print("campaign:", final)
        print("calls:", calls)
        print("leads:", leads_after)

        assert len(calls) == EXPECTED_CALLS, f"expected {EXPECTED_CALLS} calls, got {len(calls)}"
        assert final and final["status"] == "completed", "campaign did not complete"
        expected_status = "done" if OUTCOME == "completed" else "no_answer"
        assert all(lead["status"] == expected_status for lead in leads_after), leads_after
        assert all(lead["attempts"] == MAX_ATTEMPTS for lead in leads_after), leads_after
        print("SMOKE OK")
    finally:
        if campaign_id:
            await rest.delete("calls", [("campaign_id", f"eq.{campaign_id}")])
            await rest.delete("campaign_leads", [("campaign_id", f"eq.{campaign_id}")])
            await rest.delete("campaign_events", [("campaign_id", f"eq.{campaign_id}")])
            await rest.delete("campaigns", [("id", f"eq.{campaign_id}")])
        for lead_id in lead_ids:
            await rest.delete("leads", [("id", f"eq.{lead_id}")])
        await rest.aclose()


if __name__ == "__main__":
    asyncio.run(main())
