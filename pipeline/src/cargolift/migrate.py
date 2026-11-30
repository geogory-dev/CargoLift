from __future__ import annotations

import psycopg

from cargolift.config import MIGRATIONS_DIR, load_settings
from cargolift.db import connect


def apply_migrations(conn: psycopg.Connection) -> list[str]:
    conn.execute(
        "CREATE TABLE IF NOT EXISTS schema_migrations (version varchar(255) PRIMARY KEY)"
    )
    applied = []
    for path in sorted(MIGRATIONS_DIR.glob("*.sql")):
        version = path.name.split("_", 1)[0]
        if conn.execute(
            "SELECT 1 FROM schema_migrations WHERE version = %s", (version,)
        ).fetchone():
            continue
        script = path.read_text(encoding="utf-8")
        up = script.split("-- migrate:up", 1)[1].split("-- migrate:down", 1)[0]
        for statement in [part.strip() for part in up.split(";") if part.strip()]:
            conn.execute(statement)
        conn.execute("INSERT INTO schema_migrations (version) VALUES (%s)", (version,))
        applied.append(version)
    conn.commit()
    return applied


def migrate() -> int:
    settings = load_settings()
    with connect(settings) as conn:
        applied = apply_migrations(conn)
    if applied:
        print("Applied migrations: " + ", ".join(applied))
    else:
        print("Migrations already applied.")
    return 0
