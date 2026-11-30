-- migrate:up

CREATE TABLE countries (
  iso_code text PRIMARY KEY,
  name text NOT NULL
);

CREATE TABLE airports (
  icao_code text PRIMARY KEY,
  iata_code text,
  name text,
  city text,
  country_iso text REFERENCES countries (iso_code),
  lat double precision,
  lon double precision,
  type text,
  in_scope boolean NOT NULL DEFAULT false
);

-- One row per ICAO type designator. Ambiguous types stay body_category
-- 'unknown' with a null payload. Sourced kilograms live in payload_assumptions,
-- keyed by type AND resolved body category, so a shared designator can carry
-- a freighter figure and a belly figure without inventing one blended number.
CREATE TABLE aircraft_types (
  icao_type text PRIMARY KEY,
  manufacturer text,
  model_name text,
  body_category text NOT NULL CHECK (body_category IN ('freighter', 'belly', 'unknown')),
  estimated_payload_kg numeric,
  payload_basis text,
  source_document text,
  source_url text,
  notes text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT aircraft_types_payload_sourced CHECK (
    estimated_payload_kg IS NULL
    OR (payload_basis IS NOT NULL AND source_document IS NOT NULL)
  ),
  CONSTRAINT aircraft_types_unknown_has_no_payload CHECK (
    body_category <> 'unknown' OR estimated_payload_kg IS NULL
  )
);

CREATE TABLE payload_assumptions (
  icao_type text NOT NULL REFERENCES aircraft_types (icao_type),
  body_category text NOT NULL CHECK (body_category IN ('freighter', 'belly')),
  estimated_payload_kg numeric NOT NULL CHECK (estimated_payload_kg >= 0),
  payload_basis text NOT NULL,
  source_document text NOT NULL,
  source_url text,
  notes text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (icao_type, body_category)
);

-- icao24 -> typecode, filled from OpenSky aircraft metadata or the fixture file.
-- OpenSky flight records do not include aircraft type.
CREATE TABLE aircraft_registry (
  icao24 text PRIMARY KEY,
  icao_type text,
  model text,
  operator text,
  source text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE pipeline_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL CHECK (status IN ('running', 'success', 'failed', 'skipped_terms')),
  source text NOT NULL,
  rows_in integer NOT NULL DEFAULT 0,
  loaded integer NOT NULL DEFAULT 0,
  rejected integer NOT NULL DEFAULT 0,
  flagged integer NOT NULL DEFAULT 0,
  notes text
);

CREATE TABLE flights_raw (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ingest_run_id uuid NOT NULL REFERENCES pipeline_runs (id),
  icao24 text,
  callsign text,
  icao_type text,
  first_seen timestamptz,
  last_seen timestamptz,
  dep_icao text,
  arr_icao text,
  raw_payload jsonb NOT NULL
);

CREATE TABLE flights_enriched (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  raw_id uuid REFERENCES flights_raw (id),
  run_id uuid NOT NULL REFERENCES pipeline_runs (id),
  icao24 text,
  callsign text,
  dep_icao text,
  arr_icao text,
  icao_type text,
  body_category text NOT NULL CHECK (body_category IN ('freighter', 'belly', 'unknown')),
  estimated_payload_kg numeric,
  first_seen timestamptz,
  last_seen timestamptz,
  quality_flags jsonb NOT NULL DEFAULT CAST('[]' AS jsonb)
);

-- Route rows: origin_icao and dest_icao set, airport_icao null.
-- Airport rows: airport_icao set (departing airport), origin and dest null.
-- payload_sourced_count is an honesty column: kilogram sums ignore unsourced flights.
CREATE TABLE capacity_rollups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES pipeline_runs (id),
  grain text NOT NULL CHECK (grain IN ('week', 'month')),
  period_start date NOT NULL,
  period_end date NOT NULL,
  origin_icao text,
  dest_icao text,
  airport_icao text,
  body_category text NOT NULL CHECK (body_category IN ('freighter', 'belly', 'unknown')),
  flight_count integer NOT NULL,
  estimated_payload_kg_sum numeric NOT NULL,
  unknown_type_count integer NOT NULL,
  payload_sourced_count integer NOT NULL DEFAULT 0,
  CONSTRAINT rollup_shape CHECK (
    (airport_icao IS NOT NULL AND origin_icao IS NULL AND dest_icao IS NULL)
    OR (airport_icao IS NULL AND origin_icao IS NOT NULL AND dest_icao IS NOT NULL)
  )
);

CREATE TABLE quality_issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES pipeline_runs (id),
  issue_code text NOT NULL,
  severity text NOT NULL,
  row_ref text,
  detail text,
  count integer NOT NULL DEFAULT 1
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('viewer', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE alert_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid REFERENCES users (id),
  name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  scope_type text NOT NULL CHECK (scope_type IN ('route', 'airport')),
  scope_key text NOT NULL,
  metric text NOT NULL DEFAULT 'estimated_lift',
  threshold_pct numeric NOT NULL CHECK (threshold_pct > 0),
  direction text NOT NULL CHECK (direction IN ('up', 'down', 'either')),
  comparison_period text NOT NULL CHECK (comparison_period IN ('week', 'month')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE alert_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id uuid NOT NULL REFERENCES alert_rules (id),
  period_start date NOT NULL,
  previous_value numeric NOT NULL,
  current_value numeric NOT NULL,
  change_pct numeric NOT NULL,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'ack', 'closed')),
  triggered_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rule_id, period_start)
);

CREATE TABLE ai_queries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users (id),
  session_id text,
  asked_at timestamptz NOT NULL DEFAULT now(),
  question text NOT NULL,
  answer text,
  tools_called jsonb,
  langfuse_trace_id text,
  within_daily_cap boolean NOT NULL,
  grounding_warning text
);

CREATE TABLE app_settings (
  "key" text PRIMARY KEY,
  value text NOT NULL
);

INSERT INTO app_settings ("key", value) VALUES
  ('ai_daily_cap', '20'),
  ('lookback_days', '90'),
  ('in_scope_airports', 'WMKK,WSSS,VHHH');

CREATE INDEX rollups_airport_idx ON capacity_rollups (airport_icao, grain, period_start);
CREATE INDEX rollups_route_idx ON capacity_rollups (origin_icao, dest_icao, grain, period_start);
CREATE INDEX rollups_run_idx ON capacity_rollups (run_id);
CREATE INDEX enriched_page_idx ON flights_enriched (run_id, first_seen, id);
CREATE INDEX enriched_od_idx ON flights_enriched (dep_icao, arr_icao, first_seen);
CREATE INDEX ai_queries_asked_idx ON ai_queries (asked_at);
CREATE INDEX flights_raw_run_idx ON flights_raw (ingest_run_id);

-- migrate:down

DROP TABLE IF EXISTS ai_queries;
DROP TABLE IF EXISTS alert_events;
DROP TABLE IF EXISTS alert_rules;
DROP TABLE IF EXISTS quality_issues;
DROP TABLE IF EXISTS capacity_rollups;
DROP TABLE IF EXISTS flights_enriched;
DROP TABLE IF EXISTS flights_raw;
DROP TABLE IF EXISTS pipeline_runs;
DROP TABLE IF EXISTS aircraft_registry;
DROP TABLE IF EXISTS payload_assumptions;
DROP TABLE IF EXISTS aircraft_types;
DROP TABLE IF EXISTS airports;
DROP TABLE IF EXISTS countries;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS app_settings;
