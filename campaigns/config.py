"""Configuration for the Vaani campaign worker.

The campaign scheduling/dispatch logic is adapted from the Dograh project
(https://github.com/dograh-hq/dograh), BSD-2-Clause. See NOTICE.
"""

from __future__ import annotations

import os
from dataclasses import dataclass

from dotenv import load_dotenv

load_dotenv()

_TRUE = ("true", "1", "yes", "on")


def _int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, "").strip() or default)
    except ValueError:
        return default


def _float(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name, "").strip() or default)
    except ValueError:
        return default


@dataclass(frozen=True)
class CampaignConfig:
    supabase_url: str
    service_key: str
    dial_mode: str = "dry_run"
    dry_run_seconds: float = 5.0
    dry_run_outcome: str = "completed"
    org_concurrency: int = 5
    rate_limit_per_second: float = 1.0
    poll_seconds: float = 2.0
    claim_timeout_seconds: int = 120
    from_number: str = "+910000000000"
    enabled: bool = True

    @classmethod
    def from_env(cls) -> "CampaignConfig":
        supabase_url = os.environ.get("CAMPAIGN_SUPABASE_URL", "").strip()
        service_key = os.environ.get("CAMPAIGN_SUPABASE_SERVICE_KEY", "").strip()
        if not supabase_url or not service_key:
            raise RuntimeError(
                "CAMPAIGN_SUPABASE_URL and CAMPAIGN_SUPABASE_SERVICE_KEY are required. "
                "Copy them from dashboard/.env.local into the root .env."
            )
        mode = os.environ.get("CAMPAIGN_DIAL_MODE", "dry_run").strip().lower()
        if mode not in ("dry_run", "room", "sip"):
            raise RuntimeError(
                f"Unsupported CAMPAIGN_DIAL_MODE='{mode}'. Use dry_run, room or sip."
            )
        return cls(
            supabase_url=supabase_url.rstrip("/"),
            service_key=service_key,
            dial_mode=mode,
            dry_run_seconds=max(0.0, _float("CAMPAIGN_DRY_RUN_SECONDS", 5.0)),
            dry_run_outcome=os.environ.get("CAMPAIGN_DRY_RUN_OUTCOME", "completed")
            .strip()
            .lower(),
            org_concurrency=max(1, _int("CAMPAIGN_ORG_CONCURRENCY", 5)),
            rate_limit_per_second=max(
                0.1, _float("CAMPAIGN_RATE_LIMIT_PER_SECOND", 1.0)
            ),
            poll_seconds=max(0.5, _float("CAMPAIGN_POLL_SECONDS", 2.0)),
            claim_timeout_seconds=max(10, _int("CAMPAIGN_CLAIM_TIMEOUT_SECONDS", 900)),
            from_number=os.environ.get("CAMPAIGN_FROM_NUMBER", "+910000000000").strip(),
            enabled=os.environ.get("CAMPAIGN_WORKER_ENABLED", "true").strip().lower()
            in _TRUE,
        )

    @property
    def rest_url(self) -> str:
        return f"{self.supabase_url}/rest/v1"
