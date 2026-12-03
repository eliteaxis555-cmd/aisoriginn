"""Typed views over the Supabase rows the campaign worker uses."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Optional


def parse_dt(value: Any) -> Optional[datetime]:
    if not value:
        return None
    if isinstance(value, datetime):
        return value
    text = str(value).strip().replace("Z", "+00:00")
    try:
        return datetime.fromisoformat(text)
    except ValueError:
        return None


@dataclass
class Campaign:
    id: str
    org_id: str
    name: str
    status: str
    agent_id: str
    phone_number_id: Optional[str]
    timezone: str
    window_start: str
    window_end: str
    days_of_week: list[int]
    start_at: Optional[datetime]
    end_at: Optional[datetime]
    concurrency: int
    max_attempts: int
    retry_gap_minutes: int
    total_leads: int
    dialed: int

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "Campaign":
        return cls(
            id=str(row["id"]),
            org_id=str(row["org_id"]),
            name=str(row.get("name") or "Campaign"),
            status=str(row.get("status") or "draft"),
            agent_id=str(row["agent_id"]),
            phone_number_id=(
                str(row["phone_number_id"]) if row.get("phone_number_id") else None
            ),
            timezone=str(row.get("timezone") or "Asia/Kolkata"),
            window_start=str(row.get("window_start") or "00:00"),
            window_end=str(row.get("window_end") or "23:59"),
            days_of_week=[int(day) for day in (row.get("days_of_week") or [])],
            start_at=parse_dt(row.get("start_at")),
            end_at=parse_dt(row.get("end_at")),
            concurrency=max(1, int(row.get("concurrency") or 1)),
            max_attempts=max(1, int(row.get("max_attempts") or 1)),
            retry_gap_minutes=max(0, int(row.get("retry_gap_minutes") or 0)),
            total_leads=max(0, int(row.get("total_leads") or 0)),
            dialed=max(0, int(row.get("dialed") or 0)),
        )


@dataclass
class Lead:
    id: str
    name: Optional[str]
    phone: Optional[str]
    do_not_call: bool
    deleted: bool


@dataclass
class CampaignLead:
    campaign_id: str
    lead_id: str
    org_id: str
    status: str
    attempts: int
    next_attempt_at: Optional[datetime]
    priority: int
    variables: dict[str, Any] = field(default_factory=dict)
    lead: Optional[Lead] = None

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "CampaignLead":
        raw_lead = row.get("lead")
        lead = None
        if isinstance(raw_lead, dict):
            lead = Lead(
                id=str(raw_lead.get("id") or row["lead_id"]),
                name=raw_lead.get("name"),
                phone=raw_lead.get("phone"),
                do_not_call=bool(raw_lead.get("do_not_call")),
                deleted=bool(raw_lead.get("deleted_at")),
            )
        return cls(
            campaign_id=str(row["campaign_id"]),
            lead_id=str(row["lead_id"]),
            org_id=str(row["org_id"]),
            status=str(row.get("status") or "pending"),
            attempts=max(0, int(row.get("attempts") or 0)),
            next_attempt_at=parse_dt(row.get("next_attempt_at")),
            priority=int(row.get("priority") or 0),
            variables=dict(row.get("variables") or {}),
            lead=lead,
        )
