"""Entry point for the Vaani campaign worker.

Run it next to the voice agent:

    .venv\\Scripts\\python.exe -m campaigns.worker
"""

from __future__ import annotations

import asyncio
import os
import signal

import structlog

from campaigns.config import CampaignConfig
from campaigns.dialer import build_dialer
from campaigns.dispatcher import CampaignDispatcher
from campaigns.orchestrator import CampaignOrchestrator
from campaigns.rest import SupabaseRest

log = structlog.get_logger(__name__)


def _configure_logging() -> None:
    import logging
    import sys

    # Windows consoles default to cp1252; campaign logs can contain non-ASCII
    # text from Supabase/httpx errors. Never let logging kill the worker.
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s - %(levelname)s - %(name)s - %(message)s",
    )
    logging.getLogger("httpx").setLevel(logging.WARNING)


async def _start_health_server(port: int) -> asyncio.AbstractServer:
    """Minimal HTTP 200 health server when deployed as a Web Service with PORT set."""

    async def _handle(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        try:
            await reader.read(1024)
            writer.write(b"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 2\r\nConnection: close\r\n\r\nOK")
            await writer.drain()
        except Exception:
            pass
        finally:
            writer.close()

    server = await asyncio.start_server(_handle, "0.0.0.0", port)
    log.info("campaign.health_server_listening", port=port)
    return server


async def main() -> None:
    _configure_logging()
    config = CampaignConfig.from_env()
    if not config.enabled:
        log.info("campaign.worker_disabled")
        return

    health_server: asyncio.AbstractServer | None = None
    port_str = os.environ.get("PORT", "").strip()
    if port_str:
        health_server = await _start_health_server(int(port_str))

    rest = SupabaseRest(config.rest_url, config.service_key)
    dialer = build_dialer(config)
    dispatcher = CampaignDispatcher(rest, config, dialer)
    orchestrator = CampaignOrchestrator(rest, dispatcher, config)

    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, orchestrator.stop)
        except NotImplementedError:
            # Windows: fall back to KeyboardInterrupt handling below.
            pass

    try:
        await orchestrator.run()
    finally:
        if health_server is not None:
            health_server.close()
            await health_server.wait_closed()
        await rest.aclose()
        log.info("campaign.worker_stopped")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
