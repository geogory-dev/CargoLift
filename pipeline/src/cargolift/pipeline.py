from __future__ import annotations

import json
import logging
from collections import Counter
from datetime import datetime

import psycopg

from cargolift.alerts import ensure_fixture_rule, evaluate_alerts
from cargolift.classify import classify_flight, compile_rules, load_payloads, load_types
from cargolift.config import (
    FIXTURES_DIR,
    MAX_PAYLOAD_KG,
    load_rules,
    load_settings,
    lookback_from_db,
    scope_from_db,
    terms_allow,
)
from cargolift.db import close_run, connect, open_run
from cargolift.fixtures import read_flights_csv
from cargolift.quality import dedupe_key, is_in_scope, valid_times
from cargolift.reference import load_reference
from cargolift.rollups import build_rollups

log = logging.getLogger("cargolift")


def _parse_time(value: str | None) -> datetime | None:
    if not value:
        return None
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def _known_airports(conn: psycopg.Connection) -> set[str]:
    return {row[0] for row in conn.execute("SELECT icao_code FROM airports").fetchall()}


def run_pipeline(source: str) -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    settings = load_settings()
    conn = connect(settings)
    run_id = open_run(conn, source)
    try:
        if source == "opensky":
            allowed, reason = terms_allow()
            if not allowed:
                close_run(conn, run_id, "skipped_terms", notes=reason)
                log.warning(reason)
                return 0
        with conn.transaction():
            scope = scope_from_db(conn, settings.in_scope)
            lookback = lookback_from_db(conn, settings.lookback_days)
            load_reference(conn, source, scope)
            flights = _load_flights(source, scope, lookback, settings.min_request_interval_seconds)
            _store(conn, run_id, source, flights, set(scope))
            if source == "fixture":
                ensure_fixture_rule(conn)
            evaluate_alerts(conn, run_id)
        return 0
    except Exception as exc:
        log.exception("pipeline failed")
        conn.rollback()
        close_run(conn, run_id, "failed", notes=str(exc))
        return 1
    finally:
        conn.close()


def _load_flights(source: str, scope: tuple[str, ...], lookback: int, interval: float) -> list[dict]:
    if source == "fixture":
        path = FIXTURES_DIR / "flights.csv"
        if not path.exists():
            raise FileNotFoundError("fixtures/flights.csv is missing. Run: python -m cargolift write-fixtures")
        rows = read_flights_csv(path)
        for row in rows:
            row["raw_payload"] = {key: row.get(key) for key in row}
        return rows
    from cargolift.opensky import OpenSkyClient, credentials_from_env, fetch_flights, load_registry_from_api

    client_id, client_secret = credentials_from_env()
    client = OpenSkyClient(client_id, client_secret, interval)
    try:
        rows = fetch_flights(client, scope, lookback)
        registry = load_registry_from_api(client, sorted({row["icao24"] for row in rows if row.get("icao24")}))
    finally:
        client.close()
    by_icao = {item["icao24"]: item for item in registry}
    for row in rows:
        meta = by_icao.get((row.get("icao24") or "").lower())
        if not meta:
            continue
        row["icao_type"] = meta.get("icao_type")
        row["model"] = meta.get("model") or ""
        row["operator"] = meta.get("operator") or ""
        row["registry_source"] = meta.get("source")
    return rows


def _store(conn, run_id: str, source: str, flights: list[dict], scope: set[str]) -> None:
    types = load_types()
    payloads = load_payloads()
    rules = compile_rules(load_rules())
    rows_in = len(flights)
    rejected = Counter()
    kept = []
    seen = set()
    for row in flights:
        first = _parse_time(row.get("first_seen"))
        last = _parse_time(row.get("last_seen"))
        dep = (row.get("dep_icao") or "").upper() or None
        arr = (row.get("arr_icao") or "").upper() or None
        icao24 = (row.get("icao24") or "").lower() or None
        if not icao24 and not (row.get("callsign") or "").strip():
            rejected["empty_identity"] += 1
            continue
        if not valid_times(first, last):
            rejected["impossible_time"] += 1
            continue
        if not is_in_scope(dep, arr, scope):
            rejected["out_of_scope"] += 1
            continue
        key = dedupe_key(icao24, first, dep, arr)
        if key in seen:
            rejected["duplicate"] += 1
            continue
        seen.add(key)
        kept.append({**row, "first": first, "last": last, "dep": dep, "arr": arr, "icao24": icao24})

    for row in kept:
        conn.execute(
            """
            INSERT INTO aircraft_registry (icao24, icao_type, model, operator, source, updated_at)
            VALUES (%s, %s, %s, %s, %s, now())
            ON CONFLICT (icao24) DO UPDATE SET
              icao_type = COALESCE(EXCLUDED.icao_type, aircraft_registry.icao_type),
              model = COALESCE(NULLIF(EXCLUDED.model, ''), aircraft_registry.model),
              operator = COALESCE(NULLIF(EXCLUDED.operator, ''), aircraft_registry.operator),
              source = EXCLUDED.source,
              updated_at = now()
            """,
            (
                row["icao24"],
                (row.get("icao_type") or None),
                row.get("model") or "",
                row.get("operator") or "",
                "fixture" if source == "fixture" else row.get("registry_source") or "opensky",
            ),
        )

    known = _known_airports(conn)
    enriched = []
    flagged = 0
    for row in kept:
        raw = conn.execute(
            """
            INSERT INTO flights_raw
              (ingest_run_id, icao24, callsign, icao_type, first_seen, last_seen, dep_icao, arr_icao, raw_payload)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb)
            RETURNING id::text
            """,
            (
                run_id,
                row["icao24"],
                (row.get("callsign") or "").strip() or None,
                (row.get("icao_type") or None),
                row["first"],
                row["last"],
                row["dep"],
                row["arr"],
                json.dumps(row.get("raw_payload") or {}, default=str),
            ),
        ).fetchone()[0]
        category, payload, flags = classify_flight(
            icao_type=row.get("icao_type"),
            model=row.get("model"),
            callsign=row.get("callsign"),
            types=types,
            payloads=payloads,
            rules=rules,
            max_payload_kg=MAX_PAYLOAD_KG,
        )
        missing = (row["dep"] not in known) or (row["arr"] not in known)
        if missing:
            flags.append("missing_airport")
            payload = None
            flags = [flag for flag in flags if flag != "unsourced_payload"]
        if flags:
            flagged += 1
        enriched.append(
            {
                "raw_id": raw,
                "dep_icao": row["dep"],
                "arr_icao": row["arr"],
                "icao_type": (row.get("icao_type") or "").upper() or None,
                "body_category": category,
                "estimated_payload_kg": payload,
                "first_seen": row["first"].isoformat().replace("+00:00", "Z"),
                "flags": flags,
                "icao24": row["icao24"],
                "callsign": (row.get("callsign") or "").strip() or None,
                "last": row["last"],
                "first": row["first"],
            }
        )
        conn.execute(
            """
            INSERT INTO flights_enriched
              (raw_id, run_id, icao24, callsign, dep_icao, arr_icao, icao_type, body_category,
               estimated_payload_kg, first_seen, last_seen, quality_flags)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb)
            """,
            (
                raw,
                run_id,
                row["icao24"],
                (row.get("callsign") or "").strip() or None,
                row["dep"],
                row["arr"],
                (row.get("icao_type") or "").upper() or None,
                category,
                payload,
                row["first"],
                row["last"],
                json.dumps(flags),
            ),
        )

    for rollup in build_rollups(enriched):
        conn.execute(
            """
            INSERT INTO capacity_rollups
              (run_id, grain, period_start, period_end, origin_icao, dest_icao, airport_icao,
               body_category, flight_count, estimated_payload_kg_sum, unknown_type_count, payload_sourced_count)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                run_id,
                rollup["grain"],
                rollup["period_start"],
                rollup["period_end"],
                rollup["origin_icao"],
                rollup["dest_icao"],
                rollup["airport_icao"],
                rollup["body_category"],
                rollup["flight_count"],
                rollup["estimated_payload_kg_sum"],
                rollup["unknown_type_count"],
                rollup["payload_sourced_count"],
            ),
        )

    issue_counts = Counter(rejected)
    for row in enriched:
        for flag in row["flags"]:
            issue_counts[flag] += 1
    severity = {
        "duplicate": "info",
        "out_of_scope": "info",
        "impossible_time": "warning",
        "empty_identity": "warning",
        "unknown_type": "warning",
        "missing_airport": "warning",
        "unsourced_payload": "info",
        "out_of_range": "warning",
    }
    for code, count in sorted(issue_counts.items()):
        conn.execute(
            """
            INSERT INTO quality_issues (run_id, issue_code, severity, detail, count)
            VALUES (%s, %s, %s, %s, %s)
            """,
            (run_id, code, severity.get(code, "warning"), code.replace("_", " "), count),
        )
    rejected_total = sum(rejected.values())
    conn.execute(
        """
        UPDATE pipeline_runs
        SET finished_at = now(), status = 'success', rows_in = %s, loaded = %s,
            rejected = %s, flagged = %s, notes = %s
        WHERE id = %s
        """,
        (
            rows_in,
            len(enriched),
            rejected_total,
            flagged,
            "Fixture rows are synthetic." if source == "fixture" else "OpenSky flight records.",
            run_id,
        ),
    )
