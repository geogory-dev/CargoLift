from __future__ import annotations

from datetime import datetime


def valid_times(first_seen: datetime | None, last_seen: datetime | None) -> bool:
    if first_seen is None or last_seen is None:
        return False
    return last_seen >= first_seen


def is_in_scope(dep: str | None, arr: str | None, scope: set[str]) -> bool:
    return (dep or "") in scope or (arr or "") in scope


def hour_bucket(moment: datetime) -> datetime:
    return moment.replace(minute=0, second=0, microsecond=0)


def dedupe_key(icao24: str | None, first_seen: datetime | None, dep: str | None, arr: str | None):
    """Identity: icao24, first_seen truncated to the UTC hour, origin, destination."""
    bucket = hour_bucket(first_seen) if first_seen is not None else None
    return ((icao24 or "").lower(), bucket, dep or "", arr or "")


def change_pct(previous: float, current: float) -> float | None:
    if previous == 0:
        return None
    return (current - previous) / previous * 100.0


def threshold_breached(previous: float, current: float, threshold_pct: float, direction: str) -> bool:
    pct = change_pct(previous, current)
    if pct is None:
        return False
    if direction == "up":
        return pct >= threshold_pct
    if direction == "down":
        return pct <= -threshold_pct
    if direction == "either":
        return abs(pct) >= threshold_pct
    return False
