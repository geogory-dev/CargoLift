from __future__ import annotations

import os
from dataclasses import dataclass
from datetime import date
from pathlib import Path

import yaml
from dotenv import load_dotenv


def _repo_root() -> Path:
    """Find the checkout by walking up from the working directory.

    A non-editable install puts this module in site-packages, so the data
    files cannot be found from ``__file__``.
    """
    start = Path.cwd().resolve()
    for directory in (start, *start.parents):
        if (
            (directory / "data" / "aircraft_types.csv").is_file()
            and (directory / "fixtures").is_dir()
            and (directory / "db" / "migrations").is_dir()
        ):
            return directory
    raise SystemExit(
        "CargoLift repo was not found from the working directory. "
        "Run from the repo, or set CARGOLIFT_DATA_DIR."
    )


def _data_dir(repo_root: Path) -> Path:
    override = os.environ.get("CARGOLIFT_DATA_DIR", "").strip()
    if not override:
        return repo_root / "data"
    path = Path(override).expanduser().resolve()
    if not (path / "aircraft_types.csv").is_file():
        raise SystemExit(f"CARGOLIFT_DATA_DIR has no aircraft_types.csv: {path}")
    return path


REPO_ROOT = _repo_root()
DATA_DIR = _data_dir(REPO_ROOT)
FIXTURES_DIR = REPO_ROOT / "fixtures"
MIGRATIONS_DIR = REPO_ROOT / "db" / "migrations"

MAX_PAYLOAD_KG = 200_000


@dataclass(frozen=True)
class Settings:
    database_url: str
    in_scope: tuple[str, ...]
    lookback_days: int
    min_request_interval_seconds: float
    direct_database_url: str = ""


def load_settings() -> Settings:
    load_dotenv(REPO_ROOT / ".env")
    database_url = os.environ.get("DATABASE_URL", "").strip()
    if not database_url:
        raise SystemExit("DATABASE_URL is not set")
    direct_database_url = os.environ.get("DATABASE_URL_UNPOOLED", "").strip()
    in_scope = tuple(
        code.strip().upper()
        for code in os.environ.get("IN_SCOPE_AIRPORTS", "WMKK,WSSS,VHHH").split(",")
        if code.strip()
    )
    lookback_days = int(os.environ.get("LOOKBACK_DAYS", "90"))
    interval = float(os.environ.get("OPENSKY_MIN_INTERVAL_SECONDS", "1.0"))
    return Settings(
        database_url=database_url,
        in_scope=in_scope,
        lookback_days=lookback_days,
        min_request_interval_seconds=interval,
        direct_database_url=direct_database_url,
    )


def load_rules() -> dict:
    with (DATA_DIR / "classification_rules.yaml").open(encoding="utf-8") as handle:
        rules = yaml.safe_load(handle)
    if not isinstance(rules, dict):
        raise SystemExit("classification_rules.yaml did not contain a mapping")
    return rules


def read_app_setting(conn, key: str, default: str) -> str:
    row = conn.execute("SELECT value FROM app_settings WHERE key = %s", (key,)).fetchone()
    if row is None or row[0] is None or str(row[0]).strip() == "":
        return default
    return str(row[0])


def scope_from_db(conn, fallback: tuple[str, ...]) -> tuple[str, ...]:
    raw = read_app_setting(conn, "in_scope_airports", ",".join(fallback))
    codes = tuple(part.strip().upper() for part in raw.split(",") if part.strip())
    return codes or fallback


def lookback_from_db(conn, fallback: int) -> int:
    raw = read_app_setting(conn, "lookback_days", str(fallback))
    try:
        value = int(raw)
    except ValueError:
        return fallback
    return value if value > 0 else fallback


def terms_allow(env: dict[str, str] | None = None, today: date | None = None) -> tuple[bool, str]:
    """OpenSky ingest is refused unless a recent manual terms check is recorded."""
    source = env if env is not None else os.environ
    today = today or date.today()
    if source.get("OPENSKY_TERMS_CONFIRMED", "").strip().lower() != "yes":
        return False, "OPENSKY_TERMS_CONFIRMED is not yes. Re-read the OpenSky terms before ingest."
    raw = source.get("OPENSKY_TERMS_CHECKED_ON", "").strip()
    try:
        checked = date.fromisoformat(raw)
    except ValueError:
        return False, "OPENSKY_TERMS_CHECKED_ON is missing or not an ISO date."
    age = (today - checked).days
    if age < 0 or age > 30:
        return (
            False,
            f"OpenSky terms were last checked on {checked.isoformat()}, outside the 30-day window.",
        )
    return True, f"OpenSky terms confirmed by the operator on {checked.isoformat()}."
