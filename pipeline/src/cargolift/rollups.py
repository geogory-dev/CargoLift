from __future__ import annotations

import csv
from datetime import date, timedelta

import polars as pl


def period_bounds(moment_date: date) -> dict[str, tuple[date, date]]:
    week_start = moment_date - timedelta(days=moment_date.weekday())
    month_start = moment_date.replace(day=1)
    if month_start.month == 12:
        month_end = date(month_start.year + 1, 1, 1)
    else:
        month_end = date(month_start.year, month_start.month + 1, 1)
    return {
        "week": (week_start, week_start + timedelta(days=7)),
        "month": (month_start, month_end),
    }


def build_rollups(enriched: list[dict]) -> list[dict]:
    """Aggregate with Polars. Airport rows are departing lift only."""
    if not enriched:
        return []
    frame = pl.DataFrame(enriched).with_columns(
        [
            pl.col("first_seen").str.to_datetime(time_zone="UTC"),
            pl.col("estimated_payload_kg").cast(pl.Float64),
        ]
    )
    dated = []
    for row in frame.iter_rows(named=True):
        bounds = period_bounds(row["first_seen"].date())
        for grain, (start, end) in bounds.items():
            dated.append(
                {
                    "grain": grain,
                    "period_start": start.isoformat(),
                    "period_end": end.isoformat(),
                    "dep_icao": row["dep_icao"],
                    "arr_icao": row["arr_icao"],
                    "body_category": row["body_category"],
                    "estimated_payload_kg": row["estimated_payload_kg"],
                }
            )
    grouped = (
        pl.DataFrame(dated)
        .group_by(["grain", "period_start", "period_end", "dep_icao", "arr_icao", "body_category"])
        .agg(
            [
                pl.len().alias("flight_count"),
                pl.col("estimated_payload_kg").sum().alias("estimated_payload_kg_sum"),
                (pl.col("body_category") == "unknown").sum().alias("unknown_type_count"),
                pl.col("estimated_payload_kg").is_not_null().sum().alias("payload_sourced_count"),
            ]
        )
    )
    rollups: list[dict] = []
    for row in grouped.iter_rows(named=True):
        if not row["dep_icao"] or not row["arr_icao"]:
            continue
        payload_sum = row["estimated_payload_kg_sum"]
        base = {
            "grain": row["grain"],
            "period_start": row["period_start"],
            "period_end": row["period_end"],
            "body_category": row["body_category"],
            "flight_count": int(row["flight_count"]),
            "estimated_payload_kg_sum": 0.0 if payload_sum is None else float(payload_sum),
            "unknown_type_count": int(row["unknown_type_count"]),
            "payload_sourced_count": int(row["payload_sourced_count"]),
        }
        rollups.append(
            {
                **base,
                "origin_icao": row["dep_icao"],
                "dest_icao": row["arr_icao"],
                "airport_icao": None,
            }
        )
    airports = (
        pl.DataFrame(dated)
        .group_by(["grain", "period_start", "period_end", "dep_icao", "body_category"])
        .agg(
            [
                pl.len().alias("flight_count"),
                pl.col("estimated_payload_kg").sum().alias("estimated_payload_kg_sum"),
                (pl.col("body_category") == "unknown").sum().alias("unknown_type_count"),
                pl.col("estimated_payload_kg").is_not_null().sum().alias("payload_sourced_count"),
            ]
        )
    )
    for row in airports.iter_rows(named=True):
        if not row["dep_icao"]:
            continue
        payload_sum = row["estimated_payload_kg_sum"]
        rollups.append(
            {
                "grain": row["grain"],
                "period_start": row["period_start"],
                "period_end": row["period_end"],
                "origin_icao": None,
                "dest_icao": None,
                "airport_icao": row["dep_icao"],
                "body_category": row["body_category"],
                "flight_count": int(row["flight_count"]),
                "estimated_payload_kg_sum": 0.0 if payload_sum is None else float(payload_sum),
                "unknown_type_count": int(row["unknown_type_count"]),
                "payload_sourced_count": int(row["payload_sourced_count"]),
            }
        )
    return rollups


def read_csv_dicts(path) -> list[dict]:
    with open(path, encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))
