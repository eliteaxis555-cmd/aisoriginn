#!/usr/bin/env python3
"""Check that the voice agent can load its configuration from the dashboard.

Run this on the machine that runs the agent (or anywhere) with the same
environment variables. It prints exactly what the agent would load:

    python scripts/check_platform.py
    PLATFORM_BASE_URL=https://your-dashboard.example.com python scripts/check_platform.py

Exit code 0 means the dashboard config loaded; 1 means the agent would fall
back to its built-in default greeting.
"""

from __future__ import annotations

import os
import sys

import httpx
from dotenv import load_dotenv

load_dotenv()

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def main() -> int:
    base_url = os.environ.get("PLATFORM_BASE_URL", "").strip().rstrip("/")
    agent_id = os.environ.get("PLATFORM_AGENT_ID", "").strip()
    secret = os.environ.get("PLATFORM_AGENT_SECRET", "").strip()
    enabled = os.environ.get("PLATFORM_ENABLED", "").strip().lower() in {
        "1", "true", "yes", "on"
    }

    print("PLATFORM_ENABLED   :", enabled)
    print("PLATFORM_BASE_URL  :", base_url or "(missing)")
    print("PLATFORM_AGENT_ID  :", agent_id or "(missing)")
    print("PLATFORM_AGENT_SECRET:", f"{secret[:6]}…{secret[-4:]}" if len(secret) > 10 else "(missing)")

    if not enabled:
        print("\nFAIL: PLATFORM_ENABLED is not true — the agent will use .env defaults.")
        return 1
    if not (base_url and agent_id and secret):
        print("\nFAIL: PLATFORM_BASE_URL / PLATFORM_AGENT_ID / PLATFORM_AGENT_SECRET missing.")
        return 1

    url = f"{base_url}/api/agent/v1/config"
    try:
        response = httpx.get(
            url,
            params={"agent_id": agent_id},
            headers={"Authorization": f"Bearer {secret}"},
            timeout=httpx.Timeout(15.0, connect=5.0),
        )
    except Exception as exc:  # noqa: BLE001 - this is a diagnostic
        print(f"\nFAIL: could not reach {url}\n  {exc!r}")
        print(
            "  Hint: Cloud Run must allow unauthenticated invocations, or the\n"
            "  agent must send a Google identity token. The dashboard's own\n"
            "  login protects the UI; /api/agent/* uses the agent secret."
        )
        return 1

    print("\nHTTP", response.status_code)
    if response.status_code == 401:
        print("FAIL: the agent secret was rejected. It must match agent_credentials.secret_hash.")
        return 1
    if response.status_code == 404:
        print("FAIL: agent not found in this dashboard's organisation.")
        print("      Check that the dashboard uses the same Supabase project.")
        return 1
    if response.status_code >= 400:
        print("FAIL:", response.text[:500])
        return 1

    payload = response.json()
    agent = payload.get("agent") or {}
    providers = payload.get("providers") or {}
    first_message = str(agent.get("first_message") or "")
    tts = agent.get("tts") or {}
    llm = agent.get("llm") or {}

    print("\nOK — the agent will use these dashboard values:")
    print("  name         :", agent.get("name"))
    print("  version      :", agent.get("version"))
    print("  first message:", first_message[:80] or "(EMPTY — the built-in greeting will be used)")
    print("  voice        :", tts.get("voice"))
    print("  model        :", llm.get("model"), "temp", llm.get("temperature"))
    print("  keys         : groq", bool(providers.get("groq")),
          "| soniox", bool(providers.get("soniox")),
          "| cartesia", bool(providers.get("cartesia")))

    if not first_message:
        print("\nWARN: first_message is empty in the dashboard for this agent.")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
