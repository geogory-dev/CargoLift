from __future__ import annotations

import csv
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from cargolift.config import FIXTURES_DIR

WEEKS = [
    date(2026, 10, 5),
    date(2026, 10, 12),
    date(2026, 10, 19),
    date(2026, 10, 26),
    date(2026, 11, 2),
    date(2026, 11, 9),
    date(2026, 11, 16),
    date(2026, 11, 23),
]
SPIKE_WEEK = date(2026, 11, 23)

COLUMNS = [
    "icao24",
    "callsign",
    "icao_type",
    "model",
    "operator",
    "first_seen",
    "last_seen",
    "dep_icao",
    "arr_icao",
]


def _stamp(week: date, minute: int) -> tuple[str, str]:
    start = datetime(week.year, week.month, week.day, 1, 0, tzinfo=UTC) + timedelta(
        days=2, minutes=minute
    )
    end = start + timedelta(hours=3)
    return start.isoformat().replace("+00:00", "Z"), end.isoformat().replace("+00:00", "Z")


def _add(rows: list[dict], minute: int, **fields) -> int:
    first_seen, last_seen = _stamp(fields.pop("week"), minute)
    rows.append(
        {
            "icao24": f"{minute:06x}",
            "first_seen": first_seen,
            "last_seen": last_seen,
            **fields,
        }
    )
    return minute + 1


def _lane(rows: list[dict], minute: int, week: date, count: int, prefix: str, **fields) -> int:
    for _ in range(count):
        minute = _add(rows, minute, week=week, callsign=f"{prefix}{minute:03d}", **fields)
    return minute


def build_fixture_flights() -> list[dict]:
    """Synthetic flights. These are not an OpenSky extract and must not be treated as one.

    Each hub has freighter and belly departures. Volumes are invented so KUL, SIN,
    and HKG are in the same range. The last week adds extra KUL-HKG freighters so
    the fixture alert has a jump to find.
    """
    rows: list[dict] = []
    minute = 1
    for week in WEEKS:
        freighters_on_kul_hkg = 6 if week == SPIKE_WEEK else 2
        for _ in range(4):
            minute = _add(
                rows,
                minute,
                week=week,
                callsign=f"MAS{minute:03d}",
                icao_type="B77W",
                model="777-300ER",
                operator="Malaysia Airlines",
                dep_icao="WMKK",
                arr_icao="WSSS",
            )
        for _ in range(2):
            minute = _add(
                rows,
                minute,
                week=week,
                callsign=f"FDX{minute:03d}",
                icao_type="B77L",
                model="777F",
                operator="FedEx Express",
                dep_icao="WMKK",
                arr_icao="WSSS",
            )
        for _ in range(2):
            minute = _add(
                rows,
                minute,
                week=week,
                callsign=f"SIA{minute:03d}",
                icao_type="B77W",
                model="777-300ER",
                operator="Singapore Airlines",
                dep_icao="WMKK",
                arr_icao="VHHH",
            )
        for _ in range(freighters_on_kul_hkg):
            minute = _add(
                rows,
                minute,
                week=week,
                callsign=f"FDX{minute:03d}",
                icao_type="B77L",
                model="777F",
                operator="FedEx Express",
                dep_icao="WMKK",
                arr_icao="VHHH",
            )
        for _ in range(2):
            minute = _add(
                rows,
                minute,
                week=week,
                callsign=f"CPA{minute:03d}",
                icao_type="B77W",
                model="777-300ER",
                operator="Cathay Pacific",
                dep_icao="WSSS",
                arr_icao="VHHH",
            )
        minute = _add(
            rows,
            minute,
            week=week,
            callsign=f"CLX{minute:03d}",
            icao_type="A332",
            model="A330-200F",
            operator="Cargolux",
            dep_icao="WSSS",
            arr_icao="VHHH",
        )
        minute = _lane(
            rows, minute, week, 4, "SIA",
            icao_type="B77W", model="777-300ER", operator="Singapore Airlines",
            dep_icao="WSSS", arr_icao="WMKK",
        )
        minute = _lane(
            rows, minute, week, 2, "FDX",
            icao_type="B77L", model="777F", operator="FedEx Express",
            dep_icao="WSSS", arr_icao="WMKK",
        )
        minute = _lane(
            rows, minute, week, 3, "CPA",
            icao_type="B77W", model="777-300ER", operator="Cathay Pacific",
            dep_icao="VHHH", arr_icao="WMKK",
        )
        minute = _lane(
            rows, minute, week, 2, "AHK",
            icao_type="A332", model="A330-200F", operator="Air Hong Kong",
            dep_icao="VHHH", arr_icao="WMKK",
        )
        minute = _lane(
            rows, minute, week, 3, "CPA",
            icao_type="B77W", model="777-300ER", operator="Cathay Pacific",
            dep_icao="VHHH", arr_icao="WSSS",
        )
        minute = _lane(
            rows, minute, week, 2, "AHK",
            icao_type="A332", model="A330-200F", operator="Air Hong Kong",
            dep_icao="VHHH", arr_icao="WSSS",
        )

    rows.append(dict(rows[0]))
    rows.append(
        {
            "icao24": "00cccc",
            "callsign": "MAS999",
            "icao_type": "NOPE",
            "model": "",
            "operator": "Malaysia Airlines",
            "first_seen": "2026-10-07T08:00:00Z",
            "last_seen": "2026-10-07T11:00:00Z",
            "dep_icao": "WMKK",
            "arr_icao": "WSSS",
        }
    )
    rows.append(
        {
            "icao24": "00dddd",
            "callsign": "MAS998",
            "icao_type": "B77W",
            "model": "777-300ER",
            "operator": "Malaysia Airlines",
            "first_seen": "2026-10-07T09:00:00Z",
            "last_seen": "2026-10-07T12:00:00Z",
            "dep_icao": "WMKK",
            "arr_icao": "XXXX",
        }
    )
    rows.append(
        {
            "icao24": "00eeee",
            "callsign": "BAW100",
            "icao_type": "B77W",
            "model": "777-300ER",
            "operator": "British Airways",
            "first_seen": "2026-10-07T10:00:00Z",
            "last_seen": "2026-10-07T12:00:00Z",
            "dep_icao": "EGLL",
            "arr_icao": "LFPG",
        }
    )
    rows.append(
        {
            "icao24": "00ffff",
            "callsign": "BADTIME",
            "icao_type": "B77W",
            "model": "777-300ER",
            "operator": "Example",
            "first_seen": "2026-10-07T12:00:00Z",
            "last_seen": "2026-10-07T11:00:00Z",
            "dep_icao": "WMKK",
            "arr_icao": "WSSS",
        }
    )
    rows.append(
        {
            "icao24": "00bbbb",
            "callsign": "SIA044",
            "icao_type": "B744",
            "model": "",
            "operator": "Singapore Airlines",
            "first_seen": "2026-10-07T13:00:00Z",
            "last_seen": "2026-10-07T17:00:00Z",
            "dep_icao": "WMKK",
            "arr_icao": "WSSS",
        }
    )
    rows.append(
        {
            "icao24": "00aaaa",
            "callsign": "UPS777",
            "icao_type": "B77L",
            "model": "",
            "operator": "United Parcel Service",
            "first_seen": "2026-11-25T01:00:00Z",
            "last_seen": "2026-11-25T05:00:00Z",
            "dep_icao": "WMKK",
            "arr_icao": "VHHH",
        }
    )
    return rows


def write_flights_csv(path: Path | None = None) -> Path:
    path = path or FIXTURES_DIR / "flights.csv"
    rows = build_fixture_flights()
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=COLUMNS)
        writer.writeheader()
        writer.writerows(rows)
    return path


def read_flights_csv(path: Path | None = None) -> list[dict]:
    path = path or FIXTURES_DIR / "flights.csv"
    with path.open(encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))
