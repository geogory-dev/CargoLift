import os

import pytest

from cargolift.fixtures import build_fixture_flights, read_flights_csv
from cargolift.rollups import build_rollups


def test_checked_in_csv_matches_the_generator():
    built = build_fixture_flights()
    stored = read_flights_csv()
    assert len(stored) == len(built)
    assert stored[0]["dep_icao"] == "WMKK"
    assert stored[-1]["callsign"] == "UPS777"


def test_spike_week_route_is_larger_than_the_week_before():
    rows = []
    for flight in build_fixture_flights():
        if flight["callsign"] == "BADTIME":
            continue
        if flight["dep_icao"] == "EGLL":
            continue
        category = "freighter" if "F" in (flight["model"] or "") or flight["callsign"].startswith("UPS") else "belly"
        if flight["icao_type"] in {"NOPE", "B744"}:
            category = "unknown"
            payload = None
        elif flight["arr_icao"] == "XXXX":
            payload = None
            category = "belly"
        elif category == "freighter" and flight["icao_type"] == "B77L":
            payload = 107000
        elif category == "freighter" and flight["icao_type"] == "A332":
            payload = 70000
        elif category == "belly" and flight["icao_type"] == "B77W":
            payload = 56925
        else:
            payload = None
        rows.append(
            {
                "first_seen": flight["first_seen"],
                "dep_icao": flight["dep_icao"],
                "arr_icao": flight["arr_icao"],
                "body_category": category,
                "estimated_payload_kg": payload,
            }
        )
    rollups = [
        row
        for row in build_rollups(rows)
        if row["grain"] == "week"
        and row["origin_icao"] == "WMKK"
        and row["dest_icao"] == "VHHH"
    ]
    previous = sum(row["estimated_payload_kg_sum"] for row in rollups if row["period_start"] == "2026-11-16")
    current = sum(row["estimated_payload_kg_sum"] for row in rollups if row["period_start"] == "2026-11-23")
    assert previous > 0
    assert (current - previous) / previous >= 0.25
    unknown = [row for row in rollups if row["body_category"] == "unknown"]
    assert unknown == [] or all(row["estimated_payload_kg_sum"] == 0 for row in unknown)


@pytest.mark.skipif(not os.environ.get("DATABASE_URL"), reason="DATABASE_URL is not set")
def test_fixture_pipeline_round_trip():
    from cargolift.migrate import migrate
    from cargolift.pipeline import run_pipeline

    assert migrate() == 0
    assert run_pipeline("fixture") == 0
