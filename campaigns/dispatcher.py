"""Campaign batch dispatcher, adapted from Dograh's
``campaign_call_dispatcher.py``.

Dograh claims ``queued_runs`` with ``SELECT ... FOR UPDATE SKIP LOCKED``. The
worker talks to PostgREST, so the claim is a conditional update: the row only
moves to ``calling`` if it is still ``pending``/``callback`` and due. The
returned representation tells us whether this worker won the row, which gives
the same single-winner guarantee without a direct database connection.
"""

from __future__ import annotations

import asyncio
import time
import uuid
from datetime import datetime, timedelta, timezone

import structlog

from campaigns.config import CampaignConfig
from campaigns.dialer import Dialer
from campaigns.models import Campaign, CampaignLead
from campaigns.rest import SupabaseRest
from campaigns.retry import decide_retry, lead_status_for

log = structlog.get_logger(__name__)

ACTIVE_CALL_STATUSES = ("queued", "ringing", "in_progress")
OPEN_LEAD_STATUSES = ("pending", "calling", "callback")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def iso(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat()


class CampaignDispatcher:
    def __init__(
        self,
        rest: SupabaseRest,
        config: CampaignConfig,
        dialer: Dialer,
    ) -> None:
        self.rest = rest
        self.config = config
        self.dialer = dialer
        self._last_dial: dict[str, float] = {}
        self._from_numbers: dict[str, str] = {}

    # ------------------------------------------------------------------
    # Capacity
    # ------------------------------------------------------------------
    async def org_active_calls(self, org_id: str) -> int:
        return await self.rest.count(
            "calls",
            [
                ("org_id", f"eq.{org_id}"),
                ("status", f"in.({','.join(ACTIVE_CALL_STATUSES)})"),
            ],
        )

    async def campaign_active_calls(self, campaign_id: str) -> int:
        return await self.rest.count(
            "calls",
            [
                ("campaign_id", f"eq.{campaign_id}"),
                ("status", f"in.({','.join(ACTIVE_CALL_STATUSES)})"),
            ],
        )

    async def free_slots(self, campaign: Campaign) -> int:
        org_active = await self.org_active_calls(campaign.org_id)
        if org_active >= self.config.org_concurrency:
            return 0
        campaign_active = await self.campaign_active_calls(campaign.id)
        org_free = self.config.org_concurrency - org_active
        campaign_free = campaign.concurrency - campaign_active
        return max(0, min(org_free, campaign_free))

    # ------------------------------------------------------------------
    # Claim
    # ------------------------------------------------------------------
    async def _claimable(self, campaign: Campaign, limit: int) -> list[dict]:
        now = iso(utcnow())
        return await self.rest.select(
            "campaign_leads",
            [
                ("campaign_id", f"eq.{campaign.id}"),
                ("status", "in.(pending,callback)"),
                ("or", f"(next_attempt_at.is.null,next_attempt_at.lte.{now})"),
                ("select", "*,lead:leads(id,name,phone,do_not_call,deleted_at)"),
                ("order", "priority.desc,next_attempt_at.asc.nullsfirst,created_at.asc"),
                ("limit", str(limit)),
            ],
        )

    async def _claim(self, lead: CampaignLead) -> dict | None:
        rows = await self.rest.update(
            "campaign_leads",
            [
                ("campaign_id", f"eq.{lead.campaign_id}"),
                ("lead_id", f"eq.{lead.lead_id}"),
                ("status", "in.(pending,callback)"),
            ],
            {"status": "calling", "last_attempt_at": iso(utcnow())},
        )
        if not rows:
            return None
        row = rows[0]
        # The DNC trigger can force the status to do_not_call mid-update.
        if row.get("status") != "calling":
            return None
        return row

    async def _skip(self, lead: CampaignLead, reason: str) -> None:
        await self.rest.update(
            "campaign_leads",
            [
                ("campaign_id", f"eq.{lead.campaign_id}"),
                ("lead_id", f"eq.{lead.lead_id}"),
                ("status", "in.(pending,callback)"),
            ],
            {
                "status": "skipped" if reason != "do_not_call" else "do_not_call",
                "variables": {**lead.variables, "_skip_reason": reason},
            },
        )
        log.info("campaign.lead_skipped", campaign_id=lead.campaign_id, lead_id=lead.lead_id, reason=reason)

    # ------------------------------------------------------------------
    # Dial
    # ------------------------------------------------------------------
    async def _from_number(self, campaign: Campaign) -> str:
        if campaign.id in self._from_numbers:
            return self._from_numbers[campaign.id]

        number = None
        if campaign.phone_number_id:
            row = await self.rest.select_one(
                "phone_numbers",
                [
                    ("id", f"eq.{campaign.phone_number_id}"),
                    ("select", "e164"),
                ],
            )
            number = (row or {}).get("e164")
        if not number:
            row = await self.rest.select_one(
                "phone_numbers",
                [
                    ("org_id", f"eq.{campaign.org_id}"),
                    ("status", "eq.active"),
                    ("direction", "in.(outbound,both)"),
                    ("select", "e164"),
                ],
            )
            number = (row or {}).get("e164")
        value = str(number or self.config.from_number)
        self._from_numbers[campaign.id] = value
        return value

    async def _rate_limit(self, campaign_id: str) -> None:
        interval = 1.0 / max(0.1, self.config.rate_limit_per_second)
        last = self._last_dial.get(campaign_id, 0.0)
        wait = interval - (time.monotonic() - last)
        if wait > 0:
            await asyncio.sleep(wait)
        self._last_dial[campaign_id] = time.monotonic()

    def _room_name(self, campaign: Campaign, call_id: str) -> str | None:
        if self.config.dial_mode != "room":
            return None
        return f"campaign-{campaign.id[:8]}-{call_id[:8]}"

    async def dispatch(self, campaign: Campaign) -> int:
        free = await self.free_slots(campaign)
        if free <= 0:
            return 0

        rows = await self._claimable(campaign, free)
        if not rows:
            return 0

        dispatched = 0
        for row in rows:
            lead = CampaignLead.from_row(row)
            if not lead.lead or not lead.lead.phone:
                await self._skip(lead, "no_phone")
                continue
            if lead.lead.deleted:
                await self._skip(lead, "deleted_lead")
                continue
            if lead.lead.do_not_call:
                await self._skip(lead, "do_not_call")
                continue

            claimed = await self._claim(lead)
            if claimed is None:
                continue

            call_id = str(uuid.uuid4())
            room = self._room_name(campaign, call_id)
            attempt = int(claimed.get("attempts") or 0) + 1
            now = iso(utcnow())
            from_number = await self._from_number(campaign)

            await self.rest.insert(
                "calls",
                {
                    "id": call_id,
                    "org_id": campaign.org_id,
                    "campaign_id": campaign.id,
                    "lead_id": lead.lead_id,
                    "agent_id": campaign.agent_id,
                    "phone_number_id": campaign.phone_number_id,
                    "direction": "outbound",
                    "from_number": from_number,
                    "to_number": lead.lead.phone,
                    "is_test": False,
                    "status": "in_progress",
                    "outcome": "unknown",
                    "attempt_number": attempt,
                    "queued_at": now,
                    "ringing_at": now,
                    "answered_at": now,
                    "livekit_room": room,
                    "transcript_status": "none",
                    "recording_status": "none",
                },
            )
            await self.rest.update(
                "campaign_leads",
                [
                    ("campaign_id", f"eq.{campaign.id}"),
                    ("lead_id", f"eq.{lead.lead_id}"),
                ],
                {"last_call_id": call_id},
            )

            await self._rate_limit(campaign.id)
            try:
                await self.dialer.dial(campaign, lead.lead, call_id, room)
            except Exception as exc:  # dial failure must not stop the batch
                log.warning(
                    "campaign.dial_failed",
                    campaign_id=campaign.id,
                    lead_id=lead.lead_id,
                    error=str(exc),
                )
                await self._finish_call(
                    call_id,
                    campaign,
                    lead,
                    status="failed",
                    outcome="failed",
                    end_reason=f"dial_failed: {exc}",
                )
                continue

            dispatched += 1
            if self.config.dial_mode == "dry_run":
                asyncio.create_task(self._finish_dry_run(campaign, lead, call_id))

        if dispatched:
            log.info(
                "campaign.batch_dispatched",
                campaign_id=campaign.id,
                dispatched=dispatched,
                mode=self.config.dial_mode,
            )
        return dispatched

    # ------------------------------------------------------------------
    # Call completion
    # ------------------------------------------------------------------
    async def _finish_dry_run(
        self, campaign: Campaign, lead: CampaignLead, call_id: str
    ) -> None:
        await asyncio.sleep(self.config.dry_run_seconds)
        outcome = self.config.dry_run_outcome
        status_map = {
            "completed": ("completed", "unknown"),
            "no_answer": ("no_answer", "no_answer"),
            "busy": ("busy", "unknown"),
            "failed": ("failed", "failed"),
            "voicemail": ("completed", "voicemail"),
        }
        call_status, call_outcome = status_map.get(outcome, ("completed", "unknown"))
        await self._finish_call(
            call_id,
            campaign,
            lead,
            status=call_status,
            outcome=call_outcome,
            end_reason=f"dry_run:{outcome}",
            duration=int(self.config.dry_run_seconds),
        )

    async def _finish_call(
        self,
        call_id: str,
        campaign: Campaign,
        lead: CampaignLead,
        *,
        status: str,
        outcome: str,
        end_reason: str,
        duration: int = 0,
    ) -> None:
        ended_at = iso(utcnow())
        await self.rest.update(
            "calls",
            [
                ("id", f"eq.{call_id}"),
                ("status", f"in.({','.join(ACTIVE_CALL_STATUSES)})"),
            ],
            {
                "status": status,
                "outcome": outcome,
                "end_reason": end_reason,
                "ended_at": ended_at,
                "duration_seconds": max(0, duration),
            },
        )
        # The worker owns the campaign_leads row. We intentionally do not set
        # calls.campaign_lead_id, because the calls_finished trigger's lead
        # branch assigns a text CASE to an enum column (pre-existing schema bug)
        # and would fail the whole call update.
        await self._record_lead_outcome(
            campaign,
            lead.lead_id,
            call_status=status,
            outcome=outcome,
            end_reason=end_reason,
        )

    async def _record_lead_outcome(
        self,
        campaign: Campaign,
        lead_id: str,
        *,
        call_status: str,
        outcome: str,
        end_reason: str,
    ) -> None:
        row = await self.rest.select_one(
            "campaign_leads",
            [
                ("campaign_id", f"eq.{campaign.id}"),
                ("lead_id", f"eq.{lead_id}"),
                ("select", "campaign_id,lead_id,org_id,status,attempts,next_attempt_at,priority,variables"),
            ],
        )
        if not row:
            return
        current = CampaignLead.from_row(row)
        attempts = current.attempts + 1
        base_status = lead_status_for(call_status, outcome, end_reason)
        decision = decide_retry(
            attempts=attempts,
            max_attempts=campaign.max_attempts,
            call_status=call_status,
            outcome=outcome,
            end_reason=end_reason,
            retry_gap_minutes=campaign.retry_gap_minutes,
        )

        patch: dict = {
            "attempts": attempts,
            "last_attempt_at": iso(utcnow()),
            "last_outcome": outcome if outcome else None,
            "status": base_status,
        }
        if decision.should_retry and decision.next_attempt_at:
            patch["status"] = "callback"
            patch["next_attempt_at"] = iso(decision.next_attempt_at)
        elif base_status == "answered":
            patch["status"] = "done"

        await self.rest.update(
            "campaign_leads",
            [
                ("campaign_id", f"eq.{campaign.id}"),
                ("lead_id", f"eq.{lead_id}"),
            ],
            patch,
        )

        if decision.should_retry and decision.next_attempt_at:
            await self._event_retry(campaign, lead_id, decision.reason, attempts, patch["next_attempt_at"])

    async def apply_retry_decision(
        self,
        campaign: Campaign,
        lead_id: str,
        *,
        call_status: str,
        outcome: str,
        end_reason: str,
        attempts: int | None = None,
        current_status: str | None = None,
    ) -> None:
        if attempts is None or current_status is None:
            row = await self.rest.select_one(
                "campaign_leads",
                [
                    ("campaign_id", f"eq.{campaign.id}"),
                    ("lead_id", f"eq.{lead_id}"),
                    ("select", "campaign_id,lead_id,org_id,status,attempts,next_attempt_at,priority,variables"),
                ],
            )
            if not row:
                return
            current = CampaignLead.from_row(row)
            attempts = current.attempts if attempts is None else attempts
            current_status = current.status if current_status is None else current_status

        decision = decide_retry(
            attempts=attempts,
            max_attempts=campaign.max_attempts,
            call_status=call_status,
            outcome=outcome,
            end_reason=end_reason,
            retry_gap_minutes=campaign.retry_gap_minutes,
        )
        patch: dict = {}
        if decision.should_retry and decision.next_attempt_at:
            patch = {
                "status": "callback",
                "next_attempt_at": iso(decision.next_attempt_at),
            }
        elif current_status == "answered":
            patch = {"status": "done"}

        if patch:
            await self.rest.update(
                "campaign_leads",
                [
                    ("campaign_id", f"eq.{campaign.id}"),
                    ("lead_id", f"eq.{lead_id}"),
                ],
                patch,
            )
            if decision.should_retry and decision.next_attempt_at:
                await self._event_retry(
                    campaign, lead_id, decision.reason, attempts, patch["next_attempt_at"]
                )

    async def _event_retry(
        self,
        campaign: Campaign,
        lead_id: str,
        reason: str,
        attempts: int,
        next_attempt_at: str,
    ) -> None:
        await self.rest.insert(
            "campaign_events",
            {
                "org_id": campaign.org_id,
                "campaign_id": campaign.id,
                "type": "retry_scheduled",
                "detail": {
                    "lead_id": lead_id,
                    "reason": reason,
                    "attempt": attempts,
                    "next_attempt_at": next_attempt_at,
                },
            },
        )
        log.info(
            "campaign.retry_scheduled",
            campaign_id=campaign.id,
            lead_id=lead_id,
            reason=reason,
            attempt=attempts,
        )
