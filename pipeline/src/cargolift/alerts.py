from __future__ import annotations

import json
from datetime import date, timedelta

import psycopg

from cargolift.config import FIXTURES_DIR
from cargolift.quality import change_pct, threshold_breached


def ensure_fixture_rule(conn: psycopg.Connection) -> None:
    payload = json.loads((FIXTURES_DIR / "alert_rule.json").read_text(encoding="utf-8"))
    exists = conn.execute("SELECT 1 FROM alert_rules WHERE name = %s", (payload["name"],)).fetchone()
    if exists:
        return
    conn.execute(
        """
        INSERT INTO alert_rules
          (name, is_active, scope_type, scope_key, metric, threshold_pct, direction, comparison_period)
        VALUES (%s, true, %s, %s, 'estimated_lift', %s, %s, %s)
        """,
        (
            payload["name"],
            payload["scope_type"],
            payload["scope_key"],
            payload["threshold_pct"],
            payload["direction"],
            payload["comparison_period"],
        ),
    )


def _sum_for(conn, run_id: str, rule: dict, period_start: date) -> float:
    if rule["scope_type"] == "airport":
        row = conn.execute(
            """
            SELECT COALESCE(SUM(estimated_payload_kg_sum), 0)
            FROM capacity_rollups
            WHERE run_id = %s AND grain = %s AND period_start = %s AND airport_icao = %s
            """,
            (run_id, rule["comparison_period"], period_start, rule["scope_key"]),
        ).fetchone()
    else:
        origin, dest = rule["scope_key"].split("-", 1)
        row = conn.execute(
            """
            SELECT COALESCE(SUM(estimated_payload_kg_sum), 0)
            FROM capacity_rollups
            WHERE run_id = %s AND grain = %s AND period_start = %s
              AND origin_icao = %s AND dest_icao = %s
            """,
            (run_id, rule["comparison_period"], period_start, origin, dest),
        ).fetchone()
    return float(row[0])


def evaluate_alerts(conn: psycopg.Connection, run_id: str) -> int:
    rules = conn.execute(
        """
        SELECT id::text, name, scope_type, scope_key, threshold_pct, direction, comparison_period
        FROM alert_rules
        WHERE is_active
        """
    ).fetchall()
    created = 0
    for rule_id, name, scope_type, scope_key, threshold, direction, grain in rules:
        rule = {
            "scope_type": scope_type,
            "scope_key": scope_key,
            "comparison_period": grain,
        }
        latest = conn.execute(
            """
            SELECT MAX(period_start) FROM capacity_rollups
            WHERE run_id = %s AND grain = %s
            """,
            (run_id, grain),
        ).fetchone()[0]
        if latest is None:
            continue
        step = timedelta(days=7) if grain == "week" else None
        if grain == "week":
            previous_start = latest - step
        else:
            previous_start = latest.replace(day=1)
            previous_start = (previous_start - timedelta(days=1)).replace(day=1)
        current = _sum_for(conn, run_id, rule, latest)
        previous = _sum_for(conn, run_id, rule, previous_start)
        if not threshold_breached(previous, current, float(threshold), direction):
            continue
        pct = change_pct(previous, current)
        message = (
            f"{name}: estimated lift on {scope_key} changed {pct:.1f}% "
            f"from {previous:,.0f} kg to {current:,.0f} kg for the {grain} of {latest.isoformat()}. "
            "This is an estimate from sourced payload assumptions, not a weighed load."
        )
        inserted = conn.execute(
            """
            INSERT INTO alert_events
              (rule_id, period_start, previous_value, current_value, change_pct, message, status)
            VALUES (%s, %s, %s, %s, %s, %s, 'open')
            ON CONFLICT (rule_id, period_start) DO NOTHING
            RETURNING id
            """,
            (rule_id, latest, previous, current, pct, message),
        ).fetchone()
        if inserted:
            created += 1
    return created
