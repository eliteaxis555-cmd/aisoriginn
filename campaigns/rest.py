"""Minimal Supabase PostgREST client used by the campaign worker.

The worker talks to Postgres through Supabase's REST API with the service-role
key, so no direct database password is needed. Atomic claims are done with
conditional updates (``PATCH ... WHERE status = 'pending'``) and the returned
representation tells us whether this worker won the row.
"""

from __future__ import annotations

import asyncio
from typing import Any, Iterable, Optional

import httpx

RETRYABLE_STATUS = (429, 502, 503, 504)
MAX_ATTEMPTS = 3


class RestError(RuntimeError):
    def __init__(self, status: int, body: str) -> None:
        super().__init__(f"Supabase REST {status}: {body[:500]}")
        self.status = status
        self.body = body


class SupabaseRest:
    def __init__(self, base_url: str, api_key: str, timeout: float = 20.0) -> None:
        self._client = httpx.AsyncClient(
            base_url=base_url,
            timeout=httpx.Timeout(timeout, connect=5.0),
            headers={
                "apikey": api_key,
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
        )

    async def aclose(self) -> None:
        await self._client.aclose()

    # ------------------------------------------------------------------
    # Low level
    # ------------------------------------------------------------------
    async def _request(
        self,
        method: str,
        table: str,
        *,
        params: Optional[Iterable[tuple[str, str]]] = None,
        json: Any = None,
        prefer: Optional[str] = None,
        headers: Optional[dict[str, str]] = None,
    ) -> httpx.Response:
        request_headers = dict(headers or {})
        if prefer:
            request_headers["Prefer"] = prefer

        last_error: Exception | None = None
        for attempt in range(MAX_ATTEMPTS):
            try:
                response = await self._client.request(
                    method,
                    f"/{table}",
                    params=list(params or []),
                    json=json,
                    headers=request_headers,
                )
            except httpx.TransportError as exc:
                # Supabase closes idle keep-alive connections; a retry is safe
                # because every write the worker makes is idempotent/conditional.
                last_error = exc
                if attempt == MAX_ATTEMPTS - 1:
                    raise
                await asyncio.sleep(0.5 * (attempt + 1))
                continue

            if response.status_code in RETRYABLE_STATUS and attempt < MAX_ATTEMPTS - 1:
                await asyncio.sleep(0.5 * (attempt + 1))
                continue

            if response.status_code >= 400:
                raise RestError(response.status_code, response.text)
            return response

        raise last_error or RuntimeError("request failed")

    # ------------------------------------------------------------------
    # Table helpers
    # ------------------------------------------------------------------
    async def select(
        self,
        table: str,
        params: Optional[Iterable[tuple[str, str]]] = None,
    ) -> list[dict[str, Any]]:
        response = await self._request("GET", table, params=params)
        return response.json()

    async def select_one(
        self,
        table: str,
        params: Optional[Iterable[tuple[str, str]]] = None,
    ) -> Optional[dict[str, Any]]:
        rows = await self.select(table, [*(params or []), ("limit", "1")])
        return rows[0] if rows else None

    async def insert(
        self,
        table: str,
        payload: dict[str, Any] | list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        response = await self._request(
            "POST",
            table,
            json=payload,
            prefer="return=representation",
        )
        data = response.json()
        return data if isinstance(data, list) else [data]

    async def update(
        self,
        table: str,
        params: Iterable[tuple[str, str]],
        patch: dict[str, Any],
    ) -> list[dict[str, Any]]:
        """Conditional update. Returns the rows that actually matched."""
        response = await self._request(
            "PATCH",
            table,
            params=params,
            json=patch,
            prefer="return=representation",
        )
        data = response.json()
        return data if isinstance(data, list) else [data]

    async def delete(
        self,
        table: str,
        params: Iterable[tuple[str, str]],
    ) -> None:
        await self._request("DELETE", table, params=params)

    async def count(
        self,
        table: str,
        params: Optional[Iterable[tuple[str, str]]] = None,
    ) -> int:
        response = await self._request(
            "GET",
            table,
            params=[*(params or []), ("select", "*")],
            headers={"Prefer": "count=exact", "Range-Unit": "items", "Range": "0-0"},
        )
        content_range = response.headers.get("content-range", "")
        if "/" in content_range:
            total = content_range.rsplit("/", 1)[-1]
            if total.isdigit():
                return int(total)
        return len(response.json())
