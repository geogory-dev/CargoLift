# Methods

CargoLift turns public flight activity into an estimate of deployed air-cargo lift. The kilogram figures are planning characteristics, not weighed shipments.

## What a flight is

OpenSky `/flights/arrival` and `/flights/departure` records do not include an aircraft type. They carry `icao24`. The pipeline joins that address to `aircraft_registry`, filled from OpenSky aircraft metadata when a real ingest runs, or from the synthetic fixture file.

A flight is kept when its origin or destination is in the configured in-scope set. The default set is WMKK, WSSS, and VHHH. The list lives in `app_settings.in_scope_airports` and is written onto `airports.in_scope` at the start of each run.

## Identity and dedupe

Within a run, two records are the same flight when they share `icao24`, `first_seen` truncated to the UTC hour, origin, and destination. The second copy is rejected and counted as `duplicate`.

## Classification

Rules are in `data/classification_rules.yaml`, not buried in a one-off conditional. For a type that exists in `data/aircraft_types.csv`, the first match wins:

1. A freighter marker in the registry model string (`777F`, `A330-200F`, `Freighter`, `BCF`, `P2F`, `ERSF`, and the same family).
2. A passenger model string such as `777-300ER`.
3. A cargo-only callsign prefix together with a type that has a freighter variant. A callsign prefix is never used on its own. Passenger airlines that also fly freighters are not in the prefix list.
4. Otherwise the default category on the type row, which is `unknown` for shared designators such as `B77L` and `B744`.

A type code that is not in the table stays `unknown` even if the model string looks like a freighter. Unknown rows get a null payload.

## Payload

Kilograms come only from `data/payload_assumptions.csv`, and only after the flight has been classified into the matching body category.

| Type | When | kg | What the number is |
| --- | --- | --- | --- |
| B77L | freighter | 107000 | Boeing freighter family page, structural payload published as 107 tonnes. https://www.boeing.com/commercial/freighters |
| B77W | belly | 56925 | Sum of ANA Cargo compartment limits for the 777-300/300ER: forward 30617 + aft 22226 + bulk 4082. ANA says these are compartment limits, not the maximum for the aircraft. https://www.anacargo.jp/en/int/specification/b7_300.html |
| A332 | freighter | 70000 | Airbus A330 facts and figures, April 2026, A330-200F max payload 70 tonnes. The product page also lists 61 tonnes for a weight variant, so this row is the published maximum and overstates lighter variants. |

Anything else stays null and is flagged `unsourced_payload` or `unknown_type`. A missing airport also forces a null payload. Values outside 0–200000 kg are flagged `out_of_range` and dropped.

The next pipeline run upserts these files. An admin edit to a row that is also in git is overwritten on the following ingest. Git is the cited source.

## Rollups

Week periods start on Monday. Month periods start on the first. `period_end` is the next period, exclusive.

Route rows count a flight once, from origin to destination. Airport rows count the same flight as departing lift at the origin only. They are not an arrival total.

`estimated_payload_kg_sum` adds only sourced kilograms. `payload_sourced_count` says how many flights contributed. A zero kilogram total next to a positive flight count means the payload was not sourced, not that the lift was zero.

A failed run does not replace the previous successful rollup set. The API reads the latest run whose status is `success`.

## Alerts

After a successful rollup, each active rule compares the latest period with the previous week or month. The metric is the sum of estimated kilograms for that route or departing airport. If the previous value is zero, no percentage is invented and no alert is raised. A breach writes one `alert_events` row per rule and period.

## Analyst

The model has no SQL. The seven tools in `packages/analyst-tools` are the only data path, and the MCP server calls those same functions. A daily cap in `app_settings.ai_daily_cap` is checked, under a transaction lock, before the model is called. The starting value of 20 is a local safety cap, not a statement of Google's quota. Replace it after you read the current Gemini free-tier limit.

Numeric claims are checked against tool output afterwards. A mismatch is appended as a warning. It is not silently rewritten into a fake score.

Langfuse traces are written only when both Langfuse keys are set. Otherwise the product says tracing is not configured.

## What this is not

OpenSky coverage is uneven. These figures are not a weighed load, a yield, or a load factor. The fixture file is synthetic and is not an OpenSky extract.
