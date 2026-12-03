"""Retry policy, ported from Dograh's ``campaign_retry.py``.

Dograh creates a new queued row per attempt. Vaani keeps one
``campaign_leads`` row per contact and moves it back to ``callback`` with a
``next_attempt_at`` timestamp, while every attempt still gets its own
``calls`` row.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

RETRYABLE = ("no_answer", "busy", "failed")
VOICEMAIL_HINTS = ("voicemail", "machine", "not_available")


@dataclass(frozen=True)
class RetryDecision:
    should_retry: bool
    reason: str
    next_attempt_at: datetime | None
    lead_status: str


def classify_failure(
    call_status: str | None,
    outcome: str | None = None,
    end_reason: str | None = None,
) -> str | None:
    status = (call_status or "").strip().lower()
    if status in RETRYABLE:
        return status
    reason = (end_reason or "").lower()
    if any(hint in reason for hint in VOICEMAIL_HINTS):
        return "voicemail"
    return None


def lead_status_for(
    call_status: str | None,
    outcome: str | None = None,
    end_reason: str | None = None,
) -> str:
    """Map a finished call to the campaign_leads.status it should hold."""
    reason = classify_failure(call_status, outcome, end_reason)
    if reason == "voicemail":
        return "no_answer"
    if reason:
        return reason
    if (call_status or "").lower() == "completed":
        return "answered"
    if (call_status or "").lower() == "cancelled":
        return "failed"
    return "answered"


def decide_retry(    *,
    attempts: int,
    max_attempts: int,
    call_status: str | None,
    outcome: str | None = None,
    end_reason: str | None = None,
    retry_gap_minutes: int = 0,
    now: datetime | None = None,
) -> RetryDecision:
    reason = classify_failure(call_status, outcome, end_reason)
    if reason is None:
        return RetryDecision(False, "none", None, "done")

    terminal_status = "no_answer" if reason == "voicemail" else reason
    if attempts >= max(1, max_attempts):
        return RetryDecision(False, reason, None, terminal_status)

    current = now or datetime.now(timezone.utc)
    next_at = current + timedelta(minutes=max(0, retry_gap_minutes))
    return RetryDecision(True, reason, next_at, "callback")
