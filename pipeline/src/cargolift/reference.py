from __future__ import annotations

import csv
from pathlib import Path

import httpx
import polars as pl
import psycopg

from cargolift.config import DATA_DIR, FIXTURES_DIR
from cargolift.db import executemany

AIRPORTS_URL = "https://davidmegginson.github.io/ourairports-data/airports.csv"
COUNTRIES_URL = "https://davidmegginson.github.io/ourairports-data/countries.csv"


def _chunks(rows: list[tuple], size: int = 1000):
    for index in range(0, len(rows), size):
        yield rows[index : index + size]


def _blank(value: str | None) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _load_simple_countries(path: Path) -> list[tuple]:
    with path.open(encoding="utf-8", newline="") as handle:
        return [(row["iso_code"], row["name"]) for row in csv.DictReader(handle)]


def _load_simple_airports(path: Path) -> list[tuple]:
    rows = []
    with path.open(encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            rows.append(
                (
                    row["icao_code"].upper(),
                    row["iata_code"] or None,
                    row["name"],
                    row["city"],
                    row["country_iso"],
                    float(row["lat"]) if row["lat"] else None,
                    float(row["lon"]) if row["lon"] else None,
                    row["type"],
                )
            )
    return rows


def _download_reference() -> tuple[list[tuple], list[tuple]]:
    with httpx.Client(timeout=120, follow_redirects=True) as client:
        countries_csv = client.get(COUNTRIES_URL)
        countries_csv.raise_for_status()
        airports_csv = client.get(AIRPORTS_URL)
        airports_csv.raise_for_status()
    countries_frame = pl.read_csv(countries_csv.content, infer_schema_length=0)
    airports_frame = pl.read_csv(airports_csv.content, infer_schema_length=0)
    countries = [
        (row["code"], row["name"])
        for row in countries_frame.iter_rows(named=True)
        if row.get("code")
    ]
    known = {code for code, _name in countries}
    airports = []
    for row in airports_frame.iter_rows(named=True):
        if row.get("type") not in {"large_airport", "medium_airport"}:
            continue
        ident = (row.get("icao_code") or row.get("ident") or "").upper()
        if len(ident) != 4 or not ident.isalpha():
            continue
        country = row.get("iso_country") or ""
        if country not in known:
            continue
        iata = row.get("iata_code") or None
        if iata is not None and len(iata) != 3:
            iata = None
        lat = float(row["latitude_deg"]) if row.get("latitude_deg") else None
        lon = float(row["longitude_deg"]) if row.get("longitude_deg") else None
        airports.append(
            (
                ident,
                iata,
                row.get("name"),
                row.get("municipality"),
                country,
                lat,
                lon,
                row.get("type"),
            )
        )
    return countries, airports


def load_reference(conn: psycopg.Connection, source: str, scope: tuple[str, ...]) -> None:
    if source == "fixture":
        countries = _load_simple_countries(FIXTURES_DIR / "countries.csv")
        airports = _load_simple_airports(FIXTURES_DIR / "airports.csv")
    else:
        countries, airports = _download_reference()

    for batch in _chunks(countries):
        executemany(conn,
            """
            INSERT INTO countries (iso_code, name) VALUES (%s, %s)
            ON CONFLICT (iso_code) DO UPDATE SET name = EXCLUDED.name
            """,
            batch,
        )
    for batch in _chunks(airports):
        executemany(conn,
            """
            INSERT INTO airports
              (icao_code, iata_code, name, city, country_iso, lat, lon, type, in_scope)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, false)
            ON CONFLICT (icao_code) DO UPDATE SET
              iata_code = EXCLUDED.iata_code,
              name = EXCLUDED.name,
              city = EXCLUDED.city,
              country_iso = EXCLUDED.country_iso,
              lat = EXCLUDED.lat,
              lon = EXCLUDED.lon,
              type = EXCLUDED.type
            """,
            batch,
        )
    conn.execute("UPDATE airports SET in_scope = icao_code = ANY(%s)", (list(scope),))
    _load_mapping(conn)


def _load_mapping(conn: psycopg.Connection) -> None:
    with (DATA_DIR / "aircraft_types.csv").open(encoding="utf-8", newline="") as handle:
        types = list(csv.DictReader(handle))
    executemany(conn,
        """
        INSERT INTO aircraft_types
          (icao_type, manufacturer, model_name, body_category, estimated_payload_kg,
           payload_basis, source_document, source_url, notes, updated_at)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, now())
        ON CONFLICT (icao_type) DO UPDATE SET
          manufacturer = EXCLUDED.manufacturer,
          model_name = EXCLUDED.model_name,
          body_category = EXCLUDED.body_category,
          estimated_payload_kg = EXCLUDED.estimated_payload_kg,
          payload_basis = EXCLUDED.payload_basis,
          source_document = EXCLUDED.source_document,
          source_url = EXCLUDED.source_url,
          notes = EXCLUDED.notes,
          updated_at = now()
        """,
        [
            (
                row["icao_type"].upper(),
                _blank(row["manufacturer"]),
                _blank(row["model_name"]),
                row["body_category"],
                _blank(row["estimated_payload_kg"]),
                _blank(row["payload_basis"]),
                _blank(row["source_document"]),
                _blank(row["source_url"]),
                _blank(row["notes"]),
            )
            for row in types
        ],
    )
    with (DATA_DIR / "payload_assumptions.csv").open(encoding="utf-8", newline="") as handle:
        payloads = list(csv.DictReader(handle))
    executemany(conn,
        """
        INSERT INTO payload_assumptions
          (icao_type, body_category, estimated_payload_kg, payload_basis,
           source_document, source_url, notes, updated_at)
        VALUES (%s, %s, %s, %s, %s, %s, %s, now())
        ON CONFLICT (icao_type, body_category) DO UPDATE SET
          estimated_payload_kg = EXCLUDED.estimated_payload_kg,
          payload_basis = EXCLUDED.payload_basis,
          source_document = EXCLUDED.source_document,
          source_url = EXCLUDED.source_url,
          notes = EXCLUDED.notes,
          updated_at = now()
        """,
        [
            (
                row["icao_type"].upper(),
                row["body_category"],
                row["estimated_payload_kg"],
                row["payload_basis"],
                row["source_document"],
                _blank(row["source_url"]),
                _blank(row["notes"]),
            )
            for row in payloads
        ],
    )
