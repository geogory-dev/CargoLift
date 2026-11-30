from __future__ import annotations

import psycopg

from cargolift.config import Settings


def connect(settings: Settings) -> psycopg.Connection:
    return psycopg.connect(settings.database_url, autocommit=False)


def executemany(conn: psycopg.Connection, query: str, params) -> None:
    with conn.cursor() as cur:
        cur.executemany(query, list(params))


def open_run(conn: psycopg.Connection, source: str) -> str:
    row = conn.execute(
        """
        INSERT INTO pipeline_runs (status, source)
        VALUES ('running', %s)
        RETURNING id::text
        """,
        (source,),
    ).fetchone()
    conn.commit()
    return row[0]


def close_run(
    conn: psycopg.Connection,
    run_id: str,
    status: str,
    *,
    rows_in: int = 0,
    loaded: int = 0,
    rejected: int = 0,
    flagged: int = 0,
    notes: str | None = None,
) -> None:
    conn.execute(
        """
        UPDATE pipeline_runs
        SET finished_at = now(),
            status = %s,
            rows_in = %s,
            loaded = %s,
            rejected = %s,
            flagged = %s,
            notes = %s
        WHERE id = %s
        """,
        (status, rows_in, loaded, rejected, flagged, notes, run_id),
    )
    conn.commit()
