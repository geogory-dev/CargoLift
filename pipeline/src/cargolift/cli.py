from __future__ import annotations

import argparse

from cargolift.fixtures import write_flights_csv
from cargolift.migrate import migrate
from cargolift.pipeline import run_pipeline


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="cargolift")
    sub = parser.add_subparsers(dest="command", required=True)
    run = sub.add_parser("run", help="Ingest, enrich, roll up, and evaluate alerts")
    run.add_argument("--source", choices=["fixture", "opensky"], required=True)
    sub.add_parser("migrate", help="Apply SQL migrations")
    sub.add_parser("write-fixtures", help="Rewrite fixtures/flights.csv from the synthetic generator")
    args = parser.parse_args(argv)
    if args.command == "write-fixtures":
        path = write_flights_csv()
        print(path)
        return 0
    if args.command == "migrate":
        return migrate()
    return run_pipeline(args.source)
