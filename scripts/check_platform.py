#!/usr/bin/env python3
"""Check that the voice agent can load its configuration from the dashboard.

Run this on the machine that runs the agent (or anywhere) with the same
environment variables. It prints exactly what the agent would load:

    python scripts/check_platform.py
    python scripts/check_platform.py --send-test-event

Exit code 0 means the dashboard config loaded; 1 means the agent would fall
back to its built-in default greeting (and likely fail to save call details).

`--send-test-event` also posts a harmless test call.started + call.ended pair
(room name starts with `vaani-diag-`, is_test=true) so you can verify the whole
write path. Delete the row afterwards if you want.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time

import httpx
from dotenv import load_dotenv

load_dotenv()

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def _hint_for_status(status: int) -> str:
    if status == 401:
        return (
            "The agent secret was rejected. PLATFORM_AGENT_SECRET must match\n"
            "  agent_credentials.secret_hash in the dashboard's Supabase project."
        )
    if status == 403:
        return (
            "The request was blocked before reaching the app. On Cloud Run this\n"
            "  means the service requires IAM auth: allow unauthenticated\n"
            "  invocations, or send a Google ID token from the agent."
        )
    if status == 404:
        return (
            "The dashboard answered but has no such agent. Check that the\n"
            "  dashboard uses the same Supabase project as this agent."
        )
    if status == 502 or status == 503:
        return "The dashboard is up but its database is failing. Check /api/health."
    return "Check the dashboard logs for this request."


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default=os.environ.get("PLATFORM_BASE_URL", ""))
    parser.add_argument("--agent-id", default=os.environ.get("PLATFORM_AGENT_ID", ""))
    parser.add_argument("--secret", default=os.environ.get("PLATFORM_AGENT_SECRET", ""))
    parser.add_argument("--send-test-event", action="store_true")
    parser.add_argument("--json", action="store_true", help="Print the raw config JSON")
    args = parser.parse_args()

    base_url = args.base_url.strip().rstrip("/")
    agent_id = args.agent_id.strip()
    secret = args.secret.strip()
    enabled = os.environ.get("PLATFORM_ENABLED", "").strip().lower() in {
        "1", "true", "yes", "on"
    }

    print("PLATFORM_ENABLED     :", enabled)
    print("PLATFORM_BASE_URL    :", base_url or "(missing)")
    print("PLATFORM_AGENT_ID    :", agent_id or "(missing)")
    print(
        "PLATFORM_AGENT_SECRET:",
        f"{secret[:6]}…{secret[-4:]}" if len(secret) > 10 else "(missing)",
    )

    if not enabled:
        print("\nFAIL: PLATFORM_ENABLED is not true — the agent will use .env defaults.")
        return 1
    if not (base_url and agent_id and secret):
        print("\nFAIL: PLATFORM_BASE_URL / PLATFORM_AGENT_ID / PLATFORM_AGENT_SECRET missing.")
        return 1

    headers = {"Authorization": f"Bearer {secret}"}
    timeout = httpx.Timeout(15.0, connect=5.0)
    url = f"{base_url}/api/agent/v1/config"

    try:
        response = httpx.get(
            url, params={"agent_id": agent_id}, headers=headers, timeout=timeout
        )
    except Exception as exc:  # noqa: BLE001 - this is a diagnostic
        print(f"\nFAIL: could not reach {url}\n  {exc!r}")
        print(
            "  Hint: from the agent host, `curl -i` the same URL. If it hangs or\n"
            "  refuses, the URL is wrong or a firewall/VPC blocks it."
        )
        return 1

    print("\nGET", url, "->", response.status_code)
    if response.status_code >= 400:
        print("  body:", response.text[:500])
        print("\nFAIL:", _hint_for_status(response.status_code))
        return 1

    payload = response.json()
    if args.json:
        print(json.dumps(payload, ensure_ascii=False, indent=2))

    agent = payload.get("agent") or {}
    providers = payload.get("providers") or {}
    first_message = str(agent.get("first_message") or "")
    tts = agent.get("tts") or {}
    llm = agent.get("llm") or {}

    print("\nOK — the agent will use these dashboard values:")
    print("  name         :", agent.get("name"))
    print("  version      :", agent.get("version"))
    print(
        "  first message:",
        first_message[:80] or "(EMPTY — the built-in greeting will be used)",
    )
    print("  voice        :", tts.get("voice"))
    print("  model        :", llm.get("model"), "temp", llm.get("temperature"))
    print(
        "  keys         : groq",
        bool(providers.get("groq")),
        "| soniox",
        bool(providers.get("soniox")),
        "| cartesia",
        bool(providers.get("cartesia")),
    )

    ok = True
    if not first_message:
        print("\nWARN: first_message is empty in the dashboard for this agent.")
        ok = False

    if args.send_test_event:
        call_id = f"00000000-0000-4000-8000-{int(time.time()) % 10**12:012d}"
        room = f"vaani-diag-{int(time.time())}"
        started = {
            "event": "call.started",
            "call_id": call_id,
            "agent_id": agent_id,
            "room": room,
            "direction": "outbound",
            "is_test": True,
        }
        ended = {
            "event": "call.ended",
            "call_id": call_id,
            "agent_id": agent_id,
            "room": room,
            "status": "completed",
            "duration_seconds": 3,
            "outcome": "unknown",
            "summary": "platform diagnostic",
            "turns": [],
            "usage": {"seconds": 3, "tokens": 0, "characters": 0},
        }
        for label, body in (("call.started", started), ("call.ended", ended)):
            try:
                res = httpx.post(
                    f"{base_url}/api/agent/v1/events",
                    headers=headers,
                    json=body,
                    timeout=timeout,
                )
                print(f"\nPOST /events {label} -> {res.status_code} {res.text[:300]}")
                if res.status_code >= 400:
                    ok = False
            except Exception as exc:  # noqa: BLE001
                print(f"\nPOST /events {label} FAILED: {exc!r}")
                ok = False
        print(f"\nDiagnostic call_id: {call_id} (room {room})")

    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
