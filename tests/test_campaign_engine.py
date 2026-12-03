from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from campaigns.models import Campaign
from campaigns.retry import decide_retry
from campaigns.schedule import is_within_window


def campaign(**overrides):
    values = dict(
        id="c1",
        org_id="o1",
        name="Test",
        status="running",
        agent_id="a1",
        phone_number_id=None,
        timezone="Asia/Kolkata",
        window_start="10:00:00",
        window_end="19:00:00",
        days_of_week=[1, 2, 3, 4, 5, 6],
        start_at=None,
        end_at=None,
        concurrency=2,
        max_attempts=3,
        retry_gap_minutes=120,
        total_leads=10,
        dialed=0,
    )
    values.update(overrides)
    return Campaign(**values)


IST = ZoneInfo("Asia/Kolkata")


def test_window_inside():
    # Monday 11:00 IST
    assert is_within_window(campaign(), datetime(2026, 12, 7, 11, 0, tzinfo=IST)) is True


def test_window_before_start():
    assert is_within_window(campaign(), datetime(2026, 12, 7, 9, 0, tzinfo=IST)) is False


def test_window_after_end():
    assert is_within_window(campaign(), datetime(2026, 12, 7, 20, 0, tzinfo=IST)) is False


def test_window_wrong_day():
    # Sunday is not in the Mon-Sat list
    assert is_within_window(campaign(), datetime(2026, 12, 6, 11, 0, tzinfo=IST)) is False


def test_window_bad_timezone_fails_open():
    c = campaign(timezone="Not/AZone")
    assert is_within_window(c, datetime(2026, 12, 6, 3, 0, tzinfo=timezone.utc)) is True


def test_retry_no_answer_under_limit():
    decision = decide_retry(
        attempts=1,
        max_attempts=3,
        call_status="no_answer",
        retry_gap_minutes=120,
        now=datetime(2026, 12, 7, 10, 0, tzinfo=timezone.utc),
    )
    assert decision.should_retry is True
    assert decision.reason == "no_answer"
    assert decision.lead_status == "callback"
    assert decision.next_attempt_at.hour == 12


def test_retry_stops_at_limit():
    decision = decide_retry(
        attempts=3,
        max_attempts=3,
        call_status="no_answer",
    )
    assert decision.should_retry is False
    assert decision.lead_status == "no_answer"


def test_retry_not_for_answered_call():
    decision = decide_retry(
        attempts=1,
        max_attempts=3,
        call_status="completed",
        outcome="interested",
    )
    assert decision.should_retry is False
    assert decision.lead_status == "done"


def test_retry_voicemail_detected_from_end_reason():
    decision = decide_retry(
        attempts=1,
        max_attempts=2,
        call_status="completed",
        end_reason="carrier: voicemail detected",
        retry_gap_minutes=10,
    )
    assert decision.should_retry is True
    assert decision.reason == "voicemail"
