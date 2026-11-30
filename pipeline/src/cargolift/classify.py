from __future__ import annotations

import csv
import re
from dataclasses import dataclass
from pathlib import Path

from cargolift.config import DATA_DIR


@dataclass(frozen=True)
class TypeInfo:
    icao_type: str
    body_category: str


@dataclass(frozen=True)
class PayloadInfo:
    estimated_payload_kg: float
    payload_basis: str
    source_document: str


@dataclass(frozen=True)
class Rules:
    freighter_model: re.Pattern[str]
    passenger_model: re.Pattern[str]
    freighter_capable: frozenset[str]
    cargo_prefixes: frozenset[str]


def load_types(path: Path | None = None) -> dict[str, TypeInfo]:
    path = path or DATA_DIR / "aircraft_types.csv"
    types: dict[str, TypeInfo] = {}
    with path.open(encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            code = row["icao_type"].strip().upper()
            types[code] = TypeInfo(icao_type=code, body_category=row["body_category"].strip())
    return types


def load_payloads(path: Path | None = None) -> dict[tuple[str, str], PayloadInfo]:
    path = path or DATA_DIR / "payload_assumptions.csv"
    payloads: dict[tuple[str, str], PayloadInfo] = {}
    with path.open(encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            code = row["icao_type"].strip().upper()
            category = row["body_category"].strip()
            payloads[(code, category)] = PayloadInfo(
                estimated_payload_kg=float(row["estimated_payload_kg"]),
                payload_basis=row["payload_basis"],
                source_document=row["source_document"],
            )
    return payloads


def compile_rules(raw: dict) -> Rules:
    return Rules(
        freighter_model=re.compile(raw["freighter_model_regex"]),
        passenger_model=re.compile(raw["passenger_model_regex"]),
        freighter_capable=frozenset(code.upper() for code in raw["freighter_capable_types"]),
        cargo_prefixes=frozenset(item["prefix"].upper() for item in raw["cargo_operators"]),
    )


def callsign_prefix(callsign: str | None) -> str | None:
    if not callsign:
        return None
    cleaned = callsign.strip().upper()
    if len(cleaned) < 3:
        return None
    return cleaned[:3]


def classify_flight(
    *,
    icao_type: str | None,
    model: str | None,
    callsign: str | None,
    types: dict[str, TypeInfo],
    payloads: dict[tuple[str, str], PayloadInfo],
    rules: Rules,
    max_payload_kg: float,
) -> tuple[str, float | None, list[str]]:
    """Return body category, payload kilograms, and quality flags.

    Unknown types and unsourced categories get a null payload. Nothing here
    invents a number that is not in the payload table.
    """
    code = (icao_type or "").strip().upper()
    if code not in types:
        return "unknown", None, ["unknown_type"]

    model_text = model or ""
    if model_text and rules.freighter_model.search(model_text):
        category = "freighter"
    elif model_text and rules.passenger_model.search(model_text):
        category = "belly"
    else:
        prefix = callsign_prefix(callsign)
        if prefix in rules.cargo_prefixes and code in rules.freighter_capable:
            category = "freighter"
        else:
            category = types[code].body_category

    flags: list[str] = []
    if category == "unknown":
        flags.append("unknown_type")
        return category, None, flags

    assumption = payloads.get((code, category))
    if assumption is None:
        flags.append("unsourced_payload")
        return category, None, flags
    if assumption.estimated_payload_kg < 0 or assumption.estimated_payload_kg > max_payload_kg:
        flags.append("out_of_range")
        return category, None, flags
    return category, assumption.estimated_payload_kg, flags
