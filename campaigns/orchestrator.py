"""Campaign orchestrator, adapted from Dograh's ``campaign_orchestrator.py``.

Dograh reacts to Redis events and runs a 60-second completion sweep. Vaani runs
one worker process, so the same responsibilities are a single loop:

* recover claims abandoned by a dead worker,
* activate scheduled campaigns whose start time has arrived,
* dispatch due contacts for every running campaign,
* reconcile finished calls into retry decisions,
* mark idle campaigns completed.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone

import structlog

from campaigns.config import CampaignConfig
from campaigns.dispatcher import CampaignDispatcher, iso, utcnow
from campaigns.models import Campaign
from campaigns.rest import SupabaseRest
from campaigns.schedule import is_past_end, is_within_window

log = structlog.get_logger(__name__)

OPEN_LEAD_STATUSES = ("pending", "calling", "callback")
ACTIVE_CALL_STATUSES = ("queued", "ringing", "in_progress")


class CampaignOrchestrator:
    def __init__(
        self,
        rest: SupabaseRest,
        dispatcher: CampaignDispatcher,
        config: CampaignConfig,
    ) -> None:
        self.rest = rest
        self.dispatcher = dispatcher
        self.config = config
        self._running = True

    # ------------------------------------------------------------------
    # Loop
    # ------------------------------------------------------------------
    async def run(self) -> None:
        log.info(
            "campaign.worker_started",
            mode=self.config.dial_mode,
            org_concurrency=self.config.org_concurrency,
            poll_seconds=self.config.poll_seconds,
        )
        while self._running:
            try:
                await self.tick()
            except Exception as exc:  # keep the worker alive
                log.exception("campaign.tick_failed", error=str(exc))
            await asyncio.sleep(self.config.poll_seconds)

    def stop(self) -> None:
        self._running = False

    async def tick(self) -> None:
        await self._recover_stale_claims()
        await self._activate_scheduled()

        rows = await self.rest.select("campaigns", [("status", "eq.running")])
        for row in rows:
            campaign = Campaign.from_row(row)
            try:
                if is_past_end(campaign):
                    await self._complete(campaign, reason="end_at_reached")
                    continue
                if not is_within_window(campaign):
                    continue

                await self._reconcile_leads(campaign)
                await self.dispatcher.dispatch(campaign)
                await self._maybe_complete(campaign)
            except Exception as exc:
                log.exception(
                    "campaign.campaign_failed",
                    campaign_id=campaign.id,
                    error=str(exc),
                )

    # ------------------------------------------------------------------
    # Scheduled -> running
    # ------------------------------------------------------------------
    async def _activate_scheduled(self) -> None:
        now = iso(utcnow())
        rows = await self.rest.select(
            "campaigns",
            [
                ("status", "eq.scheduled"),
                ("start_at", f"lte.{now}"),
                ("or", f"(end_at.is.null,end_at.gt.{now})"),
            ],
        )
        for row in rows:
            campaign = Campaign.from_row(row)
            updated = await self.rest.update(
                "campaigns",
                [("id", f"eq.{campaign.id}"), ("status", "eq.scheduled")],
                {"status": "running", "started_at": now},
            )
            if updated:
                await self._event(campaign, "started", {"source": "schedule"})
                log.info("campaign.scheduled_started", campaign_id=campaign.id)

    # ------------------------------------------------------------------
    # Stale claims
    # ------------------------------------------------------------------
    async def _recover_stale_claims(self) -> None:
        cutoff = iso(utcnow() - timedelta(seconds=self.config.claim_timeout_seconds))
        rows = await self.rest.update(
            "campaign_leads",
            [
                ("status", "eq.calling"),
                ("last_attempt_at", f"lt.{cutoff}"),
            ],
            {"status": "pending", "last_attempt_at": None},
        )
        if rows:
            log.warning("campaign.stale_claims_recovered", count=len(rows))

    # ------------------------------------------------------------------
    # Reconcile finished calls (also covers agent-driven call.ended)
    # ------------------------------------------------------------------
    async def _reconcile_leads(self, campaign: Campaign) -> None:
        answered = await self.rest.select(
            "campaign_leads",
            [
                ("campaign_id", f"eq.{campaign.id}"),
                ("status", "eq.answered"),
                ("next_attempt_at", "is.null"),
                ("select", "campaign_id,lead_id,org_id,status,attempts,next_attempt_at,priority,variables"),
                ("limit", "100"),
            ],
        )
        for row in answered:
            lead_id = str(row["lead_id"])
            await self.rest.update(
                "campaign_leads",
                [("campaign_id", f"eq.{campaign.id}"), ("lead_id", f"eq.{lead_id}")],
                {"status": "done"},
            )

        retryable = await self.rest.select(
            "campaign_leads",
            [
                ("campaign_id", f"eq.{campaign.id}"),
                ("status", "in.(no_answer,busy,failed)"),
                ("next_attempt_at", "is.null"),
                ("attempts", f"lt.{campaign.max_attempts}"),
                ("select", "campaign_id,lead_id,org_id,status,attempts,next_attempt_at,priority,variables"),
                ("limit", "100"),
            ],
        )
        for row in retryable:
            await self.dispatcher.apply_retry_decision(
                campaign,
                str(row["lead_id"]),
                call_status=str(row.get("status") or "failed"),
                outcome=str(row.get("status") or "failed"),
                end_reason="reconcile",
            )

    # ------------------------------------------------------------------
    # Completion
    # ------------------------------------------------------------------
    async def _maybe_complete(self, campaign: Campaign) -> None:
        open_leads = await self.rest.count(
            "campaign_leads",
            [
                ("campaign_id", f"eq.{campaign.id}"),
                ("status", f"in.({','.join(OPEN_LEAD_STATUSES)})"),
            ],
        )
        if open_leads:
            return

        active_calls = await self.rest.count(
            "calls",
            [
                ("campaign_id", f"eq.{campaign.id}"),
                ("status", f"in.({','.join(ACTIVE_CALL_STATUSES)})"),
            ],
        )
        if active_calls:
            return

        await self._complete(campaign, reason="all_contacts_processed")

    async def _complete(self, campaign: Campaign, *, reason: str) -> None:
        updated = await self.rest.update(
            "campaigns",
            [("id", f"eq.{campaign.id}"), ("status", "eq.running")],
            {"status": "completed", "ended_at": iso(utcnow())},
        )
        if not updated:
            return
        await self._event(campaign, "completed", {"reason": reason})
        log.info("campaign.completed", campaign_id=campaign.id, reason=reason)

    # ------------------------------------------------------------------
    # Events
    # ------------------------------------------------------------------
    async def _event(self, campaign: Campaign, event_type: str, detail: dict) -> None:
        await self.rest.insert(
            "campaign_events",
            {
                "org_id": campaign.org_id,
                "campaign_id": campaign.id,
                "type": event_type,
                "detail": detail,
            },
        )
