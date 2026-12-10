#!/usr/bin/env python3
"""Per-minute unit economics for the voice agent, from real call records.

Reads `calls.usage` from Supabase (the same JSONB the agent writes) and prints:

  * minutes, turns and tokens per minute
  * prompt-cache hit rate (Groq prefix caching)
  * Cartesia characters per minute
  * Soniox audio minutes
  * cost per minute and per call

Usage:
    python scripts/cost_report.py
    python scripts/cost_report.py --days 7 --agent Priya
    python scripts/cost_report.py --include-tests --json
    python scripts/cost_report.py --csv cost_report.csv

Pricing is a default table, overridable with environment variables so the
report matches your actual invoice:

    PRICE_LLM_INPUT_PER_M=0.29
    PRICE_LLM_CACHED_INPUT_PER_M=0.145
    PRICE_LLM_OUTPUT_PER_M=0.59
    PRICE_TTS_PER_1K_CHARS=0.03
    PRICE_STT_PER_MINUTE=0.002
    PRICE_LIVEKIT_PER_PARTICIPANT_MIN=0.0005
    PRICE_TELEPHONY_PER_MIN=0.0

Defaults are Groq Qwen3-32B list prices, Cartesia Sonic, Soniox real-time and
LiveKit Cloud audio. They are estimates, not a quote — confirm on your bills.
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import sys
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx
from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

load_dotenv(ROOT_DIR / ".env")
# The dashboard keeps the Supabase service key in its own env file locally.
load_dotenv(ROOT_DIR / "dashboard" / ".env.local", override=False)

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def _env_float(name: str, default: float) -> float:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return default
    try:
        return float(raw)
    except ValueError:
        return default


@dataclass
class Prices:
    # Groq Qwen3-32B: $0.29/M input, $0.59/M output. Groq does NOT cache Qwen
    # prompts (caching is gpt-oss only), so cached input is billed at full rate.
    llm_input_per_m: float = 0.29
    llm_cached_input_per_m: float = 0.29
    llm_output_per_m: float = 0.59
    # Cartesia: 1 credit per character. Effective $0.037–$0.05 / 1k chars
    # depending on plan; $0.045 is a safe middle for a paid plan.
    tts_per_1k_chars: float = 0.045
    # Soniox real-time: $0.12/hour.
    stt_per_minute: float = 0.002
    livekit_per_participant_min: float = 0.0005
    telephony_per_minute: float = 0.0
    livekit_participants: int = 2

    @classmethod
    def from_env(cls) -> "Prices":
        return cls(
            llm_input_per_m=_env_float("PRICE_LLM_INPUT_PER_M", cls.llm_input_per_m),
            llm_cached_input_per_m=_env_float(
                "PRICE_LLM_CACHED_INPUT_PER_M", cls.llm_cached_input_per_m
            ),
            llm_output_per_m=_env_float("PRICE_LLM_OUTPUT_PER_M", cls.llm_output_per_m),
            tts_per_1k_chars=_env_float("PRICE_TTS_PER_1K_CHARS", cls.tts_per_1k_chars),
            stt_per_minute=_env_float("PRICE_STT_PER_MINUTE", cls.stt_per_minute),
            livekit_per_participant_min=_env_float(
                "PRICE_LIVEKIT_PER_PARTICIPANT_MIN", cls.livekit_per_participant_min
            ),
            telephony_per_minute=_env_float(
                "PRICE_TELEPHONY_PER_MIN", cls.telephony_per_minute
            ),
            livekit_participants=int(_env_float("PRICE_LIVEKIT_PARTICIPANTS", 2)) or 2,
        )


def supabase_config() -> tuple[str, str]:
    url = (
        os.environ.get("SUPABASE_URL")
        or os.environ.get("NEXT_PUBLIC_SUPABASE_URL")
        or os.environ.get("CAMPAIGN_SUPABASE_URL")
        or ""
    ).strip()
    key = (
        os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
        or os.environ.get("SUPABASE_SERVICE_KEY")
        or os.environ.get("CAMPAIGN_SUPABASE_SERVICE_KEY")
        or ""
    ).strip()
    if not (url and key):
        raise SystemExit(
            "Supabase URL / service key missing. Set SUPABASE_URL and "
            "SUPABASE_SERVICE_ROLE_KEY, or run from the repo root with "
            "dashboard/.env.local present."
        )
    return url.rstrip("/"), key


def fetch_rows(url: str, key: str, path: str) -> list[dict[str, Any]]:
    """Fetches every row, following Supabase's 1000-row pages."""
    headers = {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Prefer": "count=exact",
    }
    rows: list[dict[str, Any]] = []
    offset = 0
    page = 1000
    with httpx.Client(timeout=httpx.Timeout(30.0, connect=10.0)) as client:
        while True:
            response = client.get(
                f"{url}/rest/v1/{path}",
                headers={**headers, "Range": f"{offset}-{offset + page - 1}"},
            )
            if response.status_code >= 400:
                raise SystemExit(f"Supabase {response.status_code}: {response.text[:400]}")
            batch = response.json()
            rows.extend(batch)
            if len(batch) < page:
                break
            offset += page
    return rows


def has_usage(call: dict[str, Any]) -> bool:
    """True when the row has real LLM token data (not just empty latency)."""
    usage = usage_of(call)
    return bool(_int(usage.get("prompt_tokens")) or _int(usage.get("completion_tokens")))


def _int(value: Any) -> int:
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return 0


def _float(value: Any) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def usage_of(call: dict[str, Any]) -> dict[str, Any]:
    usage = call.get("usage")
    return usage if isinstance(usage, dict) else {}


@dataclass
class Totals:
    calls: int = 0
    seconds: float = 0.0
    turns: int = 0
    prompt: int = 0
    cached: int = 0
    completion: int = 0
    reasoning: int = 0
    characters: int = 0

    @property
    def minutes(self) -> float:
        return self.seconds / 60.0

    @property
    def input_billable(self) -> int:
        return max(0, self.prompt - self.cached)

    def add(self, call: dict[str, Any]) -> None:
        usage = usage_of(call)
        self.calls += 1
        self.seconds += _float(call.get("duration_seconds") or usage.get("seconds"))
        self.turns += _int(usage.get("turns"))
        self.prompt += _int(usage.get("prompt_tokens"))
        self.cached += _int(usage.get("cached_tokens"))
        self.completion += _int(usage.get("completion_tokens"))
        self.reasoning += _int(usage.get("reasoning_tokens"))
        self.characters += _int(usage.get("characters"))


def cost_of(totals: Totals, prices: Prices) -> dict[str, float]:
    minutes = totals.minutes
    llm = (
        totals.input_billable / 1_000_000 * prices.llm_input_per_m
        + totals.cached / 1_000_000 * prices.llm_cached_input_per_m
        + totals.completion / 1_000_000 * prices.llm_output_per_m
    )
    tts = totals.characters / 1_000 * prices.tts_per_1k_chars
    stt = minutes * prices.stt_per_minute
    livekit = minutes * prices.livekit_participants * prices.livekit_per_participant_min
    telephony = minutes * prices.telephony_per_minute
    total = llm + tts + stt + livekit + telephony
    return {
        "llm": llm,
        "tts": tts,
        "stt": stt,
        "livekit": livekit,
        "telephony": telephony,
        "total": total,
        "per_minute": total / minutes if minutes else 0.0,
    }


def fmt_money(value: float) -> str:
    if value == 0:
        return "$0.00"
    if abs(value) < 0.01:
        return f"${value:.5f}"
    return f"${value:,.4f}"


def print_report(
    totals: Totals,
    tracked: Totals,
    prices: Prices,
    per_agent: dict[str, Totals],
    agent_names: dict[str, str],
    calls: list[dict[str, Any]],
    show_calls: int,
) -> None:
    # Tokens/characters only exist on calls recorded after usage tracking, so
    # rates and cost come from those. Talk time still covers every call.
    metrics = tracked if tracked.calls else totals
    minutes = metrics.minutes
    per_min = (lambda n: n / minutes if minutes else 0.0)
    cost = cost_of(metrics, prices)
    cache_rate = (metrics.cached / metrics.prompt * 100) if metrics.prompt else 0.0

    print()
    print("=" * 72)
    print("  UNIT ECONOMICS — last period")
    print("=" * 72)
    print(f"  Calls                 : {totals.calls}")
    print(f"  Talk time             : {totals.minutes:,.1f} min  ({totals.seconds:,.0f} s)")
    print(f"  Avg call              : {totals.minutes / totals.calls:,.2f} min" if totals.calls else "  Avg call              : 0")
    print(f"  Usage-tracked calls   : {metrics.calls}  ({metrics.minutes:,.1f} min)")
    print(f"  Turns                 : {metrics.turns:,}  ({per_min(metrics.turns):.1f}/min)")
    print()
    print("  Per minute")
    print(f"    LLM input tokens    : {per_min(metrics.input_billable):,.0f}   (uncached, billed)")
    print(f"    LLM cached tokens   : {per_min(metrics.cached):,.0f}   ({cache_rate:.0f}% of prompt)")
    print(f"    LLM output tokens   : {per_min(metrics.completion):,.0f}")
    print(f"    TTS characters      : {per_min(metrics.characters):,.0f}")
    print(f"    STT audio minutes   : 1.00   (streamed for the whole call)")
    print()
    print("  Cost (usage-tracked calls)")
    print(f"    LLM (Qwen/Groq)     : {fmt_money(cost['llm'])}  ({fmt_money(cost['llm'] / minutes) if minutes else '$0'}/min)")
    print(f"    TTS (Cartesia)      : {fmt_money(cost['tts'])}  ({fmt_money(cost['tts'] / minutes) if minutes else '$0'}/min)")
    print(f"    STT (Soniox)        : {fmt_money(cost['stt'])}  ({fmt_money(cost['stt'] / minutes) if minutes else '$0'}/min)")
    print(f"    LiveKit audio       : {fmt_money(cost['livekit'])}  ({fmt_money(cost['livekit'] / minutes) if minutes else '$0'}/min)")
    if cost["telephony"]:
        print(f"    Telephony           : {fmt_money(cost['telephony'])}  ({fmt_money(cost['telephony'] / minutes) if minutes else '$0'}/min)")
    print("    " + "-" * 46)
    print(f"    TOTAL               : {fmt_money(cost['total'])}")
    print(f"    COST PER MINUTE     : {fmt_money(cost['per_minute'])}")
    print(f"    Cost per call       : {fmt_money(cost['total'] / metrics.calls) if metrics.calls else '$0'}")
    print()

    if metrics.prompt and cache_rate == 0:
        model = os.environ.get("GROQ_MODEL", "").strip().lower()
        print("  ! cached_tokens is 0 on every call.")
        if model.startswith("qwen"):
            print("    Groq does not offer prompt caching for Qwen models.")
            print("    Cached input will stay 0; budget the full $/M input rate.")
            print("    openai/gpt-oss-120b does cache (50% off cached input).")
        else:
            print("    Check the prefix is >=1024 identical tokens and placed first.")
            print(f"    Run: python scripts/test_groq_prompt_cache.py --runs 3 --model {model or 'openai/gpt-oss-120b'}")
        print()

    if per_agent:
        print("  By agent")
        for agent_id, agent_totals in sorted(
            per_agent.items(), key=lambda item: item[1].seconds, reverse=True
        ):
            agent_cost = cost_of(agent_totals, prices)
            name = agent_names.get(agent_id, agent_id[:8])
            print(
                f"    {name[:28]:<28} {agent_totals.calls:>3} calls  "
                f"{agent_totals.minutes:>7,.1f} min  "
                f"{fmt_money(agent_cost['per_minute'])}/min  "
                f"{fmt_money(agent_cost['total'])}"
            )
        print()

    if show_calls:
        print(f"  Recent calls (up to {show_calls})")
        print(
            f"    {'when':<17} {'agent':<14} {'min':>5} {'in':>6} {'cached':>7} "
            f"{'out':>5} {'chars':>6} {'cost':>9} {'/min':>9}"
        )
        for call in calls[:show_calls]:
            usage = usage_of(call)
            seconds = _float(call.get("duration_seconds") or usage.get("seconds"))
            minutes_call = seconds / 60.0
            one = Totals()
            one.add(call)
            one_cost = cost_of(one, prices)
            created = str(call.get("created_at") or "")[:16].replace("T", " ")
            name = agent_names.get(str(call.get("agent_id")), "—")[:14]
            print(
                f"    {created:<17} {name:<14} {minutes_call:>5.2f} "
                f"{_int(usage.get('prompt_tokens')):>6} "
                f"{_int(usage.get('cached_tokens')):>7} "
                f"{_int(usage.get('completion_tokens')):>5} "
                f"{_int(usage.get('characters')):>6} "
                f"{fmt_money(one_cost['total']):>9} "
                f"{fmt_money(one_cost['per_minute']):>9}"
            )
        print()

    print("  Assumptions")
    model = os.environ.get("GROQ_MODEL", "qwen/qwen3-32b")
    print(f"    LLM model   {model}")
    print(f"    Qwen input  ${prices.llm_input_per_m}/M   cached ${prices.llm_cached_input_per_m}/M   output ${prices.llm_output_per_m}/M")
    print(f"    Cartesia    ${prices.tts_per_1k_chars}/1k characters")
    print(f"    Soniox      ${prices.stt_per_minute}/minute")
    print(f"    LiveKit     ${prices.livekit_per_participant_min}/participant-min x {prices.livekit_participants}")
    print("    Override any of these with PRICE_* environment variables.")
    print("=" * 72)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--days", type=int, default=30, help="Look-back window (default 30)")
    parser.add_argument("--agent", default="", help="Filter by agent name (contains)")
    parser.add_argument("--include-tests", action="store_true", help="Include test calls")
    parser.add_argument(
        "--max-minutes",
        type=float,
        default=30.0,
        help="Ignore calls longer than this (stale rows that never ended)",
    )
    parser.add_argument("--limit", type=int, default=10, help="Recent calls to print")
    parser.add_argument("--json", action="store_true", help="Machine-readable output")
    parser.add_argument("--csv", default="", help="Write per-call rows to this CSV path")
    args = parser.parse_args()

    url, key = supabase_config()
    # Supabase parses the query string before the app sees it, so an unescaped
    # "+00:00" becomes a space. Use the Z form.
    since = (datetime.now(timezone.utc) - timedelta(days=args.days)).strftime(
        "%Y-%m-%dT%H:%M:%SZ"
    )

    query = (
        "calls?select=id,agent_id,created_at,duration_seconds,status,is_test,usage"
        f"&created_at=gte.{since}&order=created_at.desc"
    )
    if not args.include_tests:
        query += "&is_test=eq.false"

    calls = fetch_rows(url, key, query)
    agents = fetch_rows(url, key, "agents?select=id,name")
    agent_names = {str(row["id"]): str(row.get("name") or "—") for row in agents}

    if args.agent:
        needle = args.agent.lower()
        calls = [
            call
            for call in calls
            if needle in agent_names.get(str(call.get("agent_id")), "").lower()
        ]

    if not calls:
        print("No calls matched. Try --days 90 or --include-tests.")
        return 0

    prices = Prices.from_env()

    # Stale rows can carry a duration measured from a call that never closed
    # (we have seen 119-hour "calls"). They are not billable and would dominate
    # the averages, so drop them and say so.
    usable: list[dict[str, Any]] = []
    skipped_long = 0
    skipped_failed = 0
    for call in calls:
        seconds = _float(call.get("duration_seconds") or usage_of(call).get("seconds"))
        if str(call.get("status")) == "failed":
            skipped_failed += 1
            continue
        if seconds > args.max_minutes * 60:
            skipped_long += 1
            continue
        usable.append(call)
    calls = usable
    if not calls:
        print("No usable calls after filtering stale/failed rows.")
        return 0
    if skipped_long or skipped_failed:
        print(
            f"Skipped {skipped_long} call(s) longer than {args.max_minutes:g} min "
            f"and {skipped_failed} failed call(s)."
        )

    no_usage = sum(1 for call in calls if not has_usage(call))
    if no_usage:
        print(f"{no_usage} call(s) predate usage tracking (minutes count, tokens do not).")

    totals = Totals()
    tracked = Totals()
    per_agent: dict[str, Totals] = {}
    implausible = 0
    for call in calls:
        totals.add(call)
        agent_id = str(call.get("agent_id") or "unknown")
        if has_usage(call):
            seconds = _float(call.get("duration_seconds") or usage_of(call).get("seconds"))
            chars = _int(usage_of(call).get("characters"))
            # Human speech tops out near 900 chars/min; anything far above it
            # is double-counted TTS (preemptive attempts) and would inflate cost.
            if seconds > 0 and chars / (seconds / 60) > 1200:
                implausible += 1
                continue
            tracked.add(call)
            per_agent.setdefault(agent_id, Totals()).add(call)

    if implausible:
        print(
            f"{implausible} call(s) report implausible TTS characters "
            f"(>1200/min) and were left out of the cost rates."
        )

    cost = cost_of(tracked if tracked.calls else totals, prices)

    if args.csv:
        with open(args.csv, "w", newline="", encoding="utf-8") as handle:
            writer = csv.writer(handle)
            writer.writerow(
                [
                    "call_id",
                    "created_at",
                    "agent",
                    "minutes",
                    "prompt_tokens",
                    "cached_tokens",
                    "completion_tokens",
                    "characters",
                    "cost_usd",
                    "cost_per_minute",
                ]
            )
            for call in calls:
                usage = usage_of(call)
                one = Totals()
                one.add(call)
                one_cost = cost_of(one, prices)
                writer.writerow(
                    [
                        call.get("id"),
                        call.get("created_at"),
                        agent_names.get(str(call.get("agent_id")), ""),
                        round(one.minutes, 3),
                        _int(usage.get("prompt_tokens")),
                        _int(usage.get("cached_tokens")),
                        _int(usage.get("completion_tokens")),
                        _int(usage.get("characters")),
                        round(one_cost["total"], 6),
                        round(one_cost["per_minute"], 6),
                    ]
                )
        print(f"Wrote {len(calls)} rows to {args.csv}")

    if args.json:
        base = tracked if tracked.calls else totals
        print(
            json.dumps(
                {
                    "calls": totals.calls,
                    "minutes": round(totals.minutes, 2),
                    "usage_tracked_calls": tracked.calls,
                    "usage_tracked_minutes": round(tracked.minutes, 2),
                    "per_minute": {
                        "input_tokens": round(base.input_billable / base.minutes, 1)
                        if base.minutes
                        else 0,
                        "cached_tokens": round(base.cached / base.minutes, 1)
                        if base.minutes
                        else 0,
                        "output_tokens": round(base.completion / base.minutes, 1)
                        if base.minutes
                        else 0,
                        "characters": round(base.characters / base.minutes, 1)
                        if base.minutes
                        else 0,
                    },
                    "cache_hit_rate_percent": round(
                        base.cached / base.prompt * 100, 1
                    )
                    if base.prompt
                    else 0,
                    "cost": {name: round(value, 6) for name, value in cost.items()},
                    "prices": prices.__dict__,
                },
                indent=2,
            )
        )
    else:
        print_report(totals, tracked, prices, per_agent, agent_names, calls, args.limit)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
