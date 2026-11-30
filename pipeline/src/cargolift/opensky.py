from __future__ import annotations

import logging
import os
import time
from datetime import UTC, datetime, timedelta

import httpx

log = logging.getLogger("cargolift.opensky")


class AircraftMetadataGone(RuntimeError):
    """The aircraft metadata route has been removed."""

TOKEN_URL = (
    "https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token"
)
API_ROOT = "https://opensky-network.org/api"


class OpenSkyClient:
    """Rate-limited OpenSky client. It backs off on HTTP 429 and does not retry in a tight loop."""

    def __init__(self, client_id: str, client_secret: str, min_interval: float) -> None:
        self.client_id = client_id
        self.client_secret = client_secret
        self.min_interval = min_interval
        self._token: str | None = None
        self._last = 0.0
        self._http = httpx.Client(timeout=60)

    def close(self) -> None:
        self._http.close()

    def _pause(self) -> None:
        wait = self.min_interval - (time.monotonic() - self._last)
        if wait > 0:
            time.sleep(wait)

    def _headers(self) -> dict[str, str]:
        if self._token is None:
            self._pause()
            response = self._http.post(
                TOKEN_URL,
                data={
                    "grant_type": "client_credentials",
                    "client_id": self.client_id,
                    "client_secret": self.client_secret,
                },
            )
            self._last = time.monotonic()
            response.raise_for_status()
            self._token = response.json()["access_token"]
        return {"Authorization": f"Bearer {self._token}"}

    def _request(self, method: str, url: str, **kwargs) -> httpx.Response:
        for attempt in range(6):
            self._pause()
            headers = dict(kwargs.pop("headers", {}))
            headers.update(self._headers())
            response = self._http.request(method, url, headers=headers, **kwargs)
            self._last = time.monotonic()
            if response.status_code == 429:
                retry_after = response.headers.get("Retry-After")
                delay = float(retry_after) if retry_after else min(60.0, 2.0**attempt)
                log.warning("OpenSky returned 429. Sleeping %.1f seconds.", delay)
                time.sleep(delay)
                continue
            if response.status_code == 401 and attempt == 0:
                self._token = None
                continue
            # Airport flight queries return 404 when that day has no flights.
            # Aircraft metadata returns 410 now that OpenSky has removed that route.
            if response.status_code in (404, 410):
                return response
            response.raise_for_status()
            return response
        raise RuntimeError("OpenSky kept returning 429. The run stopped instead of hammering the API.")

    def flights(self, kind: str, airport: str, begin: int, end: int) -> list[dict]:
        response = self._request(
            "GET",
            f"{API_ROOT}/flights/{kind}",
            params={"airport": airport, "begin": begin, "end": end},
        )
        if response.status_code == 404:
            return []
        payload = response.json()
        if not payload:
            return []
        return payload

    def aircraft(self, icao24: str) -> dict | None:
        response = self._request("GET", f"{API_ROOT}/metadata/aircraft/icao/{icao24.lower()}")
        if response.status_code == 410:
            raise AircraftMetadataGone(icao24)
        if response.status_code == 404:
            return None
        payload = response.json()
        return payload if isinstance(payload, dict) else None


def fetch_flights(client: OpenSkyClient, airports: tuple[str, ...], lookback_days: int) -> list[dict]:
    end = datetime.now(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    start = end - timedelta(days=lookback_days)
    seen: set[tuple] = set()
    rows: list[dict] = []
    day = start
    while day < end:
        nxt = min(day + timedelta(days=1), end)
        begin = int(day.timestamp())
        # Airport queries may span at most one UTC date boundary. Ending one
        # second before the next midnight keeps the window on a single UTC day.
        finish = int(nxt.timestamp()) - 1
        if finish <= begin:
            finish = begin + 1
        for airport in airports:
            for kind in ("arrival", "departure"):
                for item in client.flights(kind, airport, begin, finish):
                    key = (
                        item.get("icao24"),
                        item.get("firstSeen"),
                        item.get("estDepartureAirport"),
                        item.get("estArrivalAirport"),
                    )
                    if key in seen:
                        continue
                    seen.add(key)
                    first = item.get("firstSeen")
                    last = item.get("lastSeen")
                    rows.append(
                        {
                            "icao24": item.get("icao24"),
                            "callsign": (item.get("callsign") or "").strip(),
                            "icao_type": None,
                            "model": "",
                            "operator": "",
                            "first_seen": (
                                datetime.fromtimestamp(first, UTC).isoformat().replace("+00:00", "Z")
                                if first
                                else None
                            ),
                            "last_seen": (
                                datetime.fromtimestamp(last, UTC).isoformat().replace("+00:00", "Z")
                                if last
                                else None
                            ),
                            "dep_icao": item.get("estDepartureAirport"),
                            "arr_icao": item.get("estArrivalAirport"),
                            "raw_payload": item,
                        }
                    )
        day = nxt
    return rows


def load_registry_from_api(client: OpenSkyClient, icao24s: list[str], limit: int = 500) -> list[dict]:
    """Per-aircraft metadata. Capped so a wide lookback cannot turn into an unbounded crawl."""
    found = []
    for icao24 in icao24s[:limit]:
        try:
            meta = client.aircraft(icao24)
        except AircraftMetadataGone:
            log.warning("OpenSky aircraft metadata is gone. Flights will load without those types.")
            break
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code == 404:
                continue
            raise
        if not meta:
            continue
        found.append(
            {
                "icao24": icao24.lower(),
                "icao_type": meta.get("typecode") or meta.get("icaoAircraftType"),
                "model": meta.get("model") or "",
                "operator": meta.get("operator") or "",
                "source": "opensky-metadata",
            }
        )
    return found


def credentials_from_env() -> tuple[str, str]:
    client_id = os.environ.get("OPENSKY_CLIENT_ID", "").strip()
    client_secret = os.environ.get("OPENSKY_CLIENT_SECRET", "").strip()
    if not client_id or not client_secret:
        raise RuntimeError("OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET are required for OpenSky ingest.")
    return client_id, client_secret
