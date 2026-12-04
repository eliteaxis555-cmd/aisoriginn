"""Dialing strategies for campaign calls.

``dry_run`` is the default until a telephony trunk is connected. It creates a
real call row and simulates the outcome so the queue, concurrency, retry and
completion logic can be exercised end to end without spending money.

``room`` creates a LiveKit room and lets the auto-dispatched Telugu agent join
it. It is useful for plumbing tests but nobody is on the other side.

``sip`` is the future live path (LiveKit SIP outbound) and is not implemented
yet.
"""

from __future__ import annotations

import json
from typing import Protocol

import structlog

from campaigns.config import CampaignConfig
from campaigns.models import Campaign, Lead

log = structlog.get_logger(__name__)


class Dialer(Protocol):
    async def dial(
        self,
        campaign: Campaign,
        lead: Lead,
        call_id: str,
        room: str | None,
    ) -> None: ...


class DryRunDialer:
    async def dial(
        self,
        campaign: Campaign,
        lead: Lead,
        call_id: str,
        room: str | None,
    ) -> None:
        log.info(
            "campaign.dry_run_dial",
            campaign_id=campaign.id,
            lead_id=lead.id,
            phone=lead.phone,
            call_id=call_id,
        )


class RoomDialer:
    """Create a LiveKit room; the auto-dispatched agent joins it."""

    def __init__(self) -> None:
        import os

        url = os.environ.get("LIVEKIT_URL", "").strip()
        self.api_url = url.replace("wss://", "https://").replace("ws://", "http://")
        self.api_key = os.environ.get("LIVEKIT_API_KEY", "").strip()
        self.api_secret = os.environ.get("LIVEKIT_API_SECRET", "").strip()
        if not (self.api_url and self.api_key and self.api_secret):
            raise RuntimeError("LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET are required for room mode.")

    async def dial(
        self,
        campaign: Campaign,
        lead: Lead,
        call_id: str,
        room: str | None,
    ) -> None:
        from livekit import api

        if not room:
            raise ValueError("room name is required")
        metadata = json.dumps(
            {
                "call_id": call_id,
                "lead_id": lead.id,
                "campaign_id": campaign.id,
                "agent_id": campaign.agent_id,
                "is_test": False,
            }
        )
        async with api.LiveKitAPI(self.api_url, self.api_key, self.api_secret) as lk:
            await lk.room.create_room(
                api.CreateRoomRequest(name=room, metadata=metadata, empty_timeout=600)
            )
        log.info(
            "campaign.room_dial",
            campaign_id=campaign.id,
            lead_id=lead.id,
            room=room,
        )


class SipDialer:
    async def dial(
        self,
        campaign: Campaign,
        lead: Lead,
        call_id: str,
        room: str | None,
    ) -> None:
        raise NotImplementedError(
            "LiveKit SIP outbound is not connected yet. Add a SIP trunk and set "
            "CAMPAIGN_DIAL_MODE=sip after the trunk is configured."
        )


def build_dialer(config: CampaignConfig) -> Dialer:
    if config.dial_mode == "room":
        return RoomDialer()
    if config.dial_mode == "sip":
        return SipDialer()
    return DryRunDialer()
