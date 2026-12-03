"""Calling-window checks, ported from Dograh's ``_is_within_schedule``.

Dograh stores slots as ``{day_of_week, start_time, end_time}`` in
``orchestrator_metadata.schedule_config``. Vaani already stores the same idea
as ``timezone`` + ``days_of_week`` + ``window_start`` + ``window_end`` on the
campaign row, so this module only translates the shape.
"""

from __future__ import annotations

from datetime import datetime, time
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from campaigns.models import Campaign


def _parse_time(value: str) -> time | None:
    text = (value or "").strip()
    if not text:
        return None
    try:
        return time.fromisoformat(text)
    except ValueError:
        return None


def resolve_zone(name: str) -> ZoneInfo | None:
    try:
        return ZoneInfo(name or "Asia/Kolkata")
    except (ZoneInfoNotFoundError, ValueError):
        return None


def is_within_window(campaign: Campaign, now: datetime | None = None) -> bool:
    """True when the campaign is allowed to dial right now.

    Fails open (returns True) when the window is missing or malformed, matching
    Dograh's behaviour so a bad timezone can never silently stop a campaign.
    """
    zone = resolve_zone(campaign.timezone)
    if zone is None:
        return True

    current = now.astimezone(zone) if now else datetime.now(zone)

    days = campaign.days_of_week
    if days and current.isoweekday() not in days:
        return False

    start = _parse_time(campaign.window_start)
    end = _parse_time(campaign.window_end)
    if start is None or end is None:
        return True
    if start >= end:
        # Overnight windows are not supported by the schema check today.
        return True
    return start <= current.time() < end


def is_past_end(campaign: Campaign, now: datetime | None = None) -> bool:
    if not campaign.end_at:
        return False
    current = now or datetime.now(campaign.end_at.tzinfo)
    return current >= campaign.end_at


def is_due_to_start(campaign: Campaign, now: datetime | None = None) -> bool:
    if not campaign.start_at:
        return True
    current = now or datetime.now(campaign.start_at.tzinfo)
    return current >= campaign.start_at
