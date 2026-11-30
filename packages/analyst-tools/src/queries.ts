import { Pool, types } from 'pg';

let parsersReady = false;

export function createPool(connectionString: string): Pool {
  if (!parsersReady) {
    types.setTypeParser(1082, (value) => value);
    types.setTypeParser(1700, (value) => Number(value));
    parsersReady = true;
  }
  // Long-running NestJS and MCP processes keep a node-postgres pool.
  // The Neon serverless driver is for edge and one-shot HTTP calls.
  // Pass the pooled DATABASE_URL here. Migrations use DATABASE_URL_UNPOOLED.
  return new Pool({ connectionString: forNodePostgres(connectionString) });
}

function forNodePostgres(connectionString: string): string {
  const queryIndex = connectionString.indexOf('?');
  if (queryIndex === -1) return connectionString;
  const params = new URLSearchParams(connectionString.slice(queryIndex + 1));
  // pg treats sslmode=require as verify-full and warns on every connect.
  // Neon's certificate already satisfies that check.
  if (params.get('sslmode') === 'require') {
    params.set('sslmode', 'verify-full');
  }
  // node-postgres does not implement SCRAM channel binding. libpq still reads the raw URL.
  params.delete('channel_binding');
  const query = params.toString();
  const base = connectionString.slice(0, queryIndex);
  return query ? `${base}?${query}` : base;
}

export interface Db {
  query<T = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ): Promise<{ rows: T[] }>;
}

export const ESTIMATE_DISCLAIMER =
  'Figures are estimates from sourced aircraft payload assumptions, not weighed cargo. Kilogram totals exclude flights with no sourced payload.';

export function disclaimerFor(source: string | null | undefined): string {
  if (source === 'opensky') {
    return `${ESTIMATE_DISCLAIMER} OpenSky coverage is uneven and thinner than paid tracking feeds.`;
  }
  if (source === 'fixture') {
    return `${ESTIMATE_DISCLAIMER} The latest successful run is the synthetic fixture, not OpenSky flight tracking.`;
  }
  return ESTIMATE_DISCLAIMER;
}

export interface ToolDefinition {
  name: string;
  description: string;
  schema: import('zod').ZodTypeAny;
}

type LatestRun = {
  id: string;
  started_at: string;
  finished_at: string | null;
  status: string;
  source: string;
  rows_in: number;
  loaded: number;
  rejected: number;
  flagged: number;
  notes: string | null;
};

async function latestSuccess(db: Db): Promise<LatestRun | null> {
  const { rows } = await db.query<LatestRun>(
    `SELECT id::text, started_at, finished_at, status, source, rows_in, loaded, rejected, flagged, notes
     FROM pipeline_runs WHERE status = 'success'
     ORDER BY finished_at DESC NULLS LAST LIMIT 1`,
  );
  return rows[0] ?? null;
}

function num(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function getScopeMetadata(db: Db) {
  const airports = await db.query(
    `SELECT icao_code, iata_code, name, city FROM airports WHERE in_scope ORDER BY iata_code`,
  );
  const lookback = await db.query<{ value: string }>(
    `SELECT value FROM app_settings WHERE key = 'lookback_days'`,
  );
  const run = await latestSuccess(db);
  return {
    in_scope_airports: airports.rows.map((row) => ({
      icao: row.icao_code,
      iata: row.iata_code,
      name: row.name,
      city: row.city,
    })),
    lookback_days: Number(lookback.rows[0]?.value ?? 90),
    data_source: run?.source ?? null,
    last_successful_run: run,
    disclaimer: disclaimerFor(run?.source),
    cannot_answer: ['yield', 'weighed cargo', 'load factor', 'forecasts', 'airports outside the in-scope set'],
  };
}

async function airportInScope(db: Db, icao: string): Promise<boolean> {
  const { rows } = await db.query<{ in_scope: boolean }>(
    `SELECT in_scope FROM airports WHERE icao_code = $1`,
    [icao],
  );
  return rows[0]?.in_scope === true;
}

function totals(rows: Array<Record<string, unknown>>) {
  const by = new Map<string, { body_category: string; flight_count: number; estimated_payload_kg_sum: number; unknown_type_count: number; payload_sourced_count: number }>();
  for (const row of rows) {
    const key = String(row.body_category);
    const current = by.get(key) ?? {
      body_category: key,
      flight_count: 0,
      estimated_payload_kg_sum: 0,
      unknown_type_count: 0,
      payload_sourced_count: 0,
    };
    current.flight_count += num(row.flight_count);
    current.estimated_payload_kg_sum += num(row.estimated_payload_kg_sum);
    current.unknown_type_count += num(row.unknown_type_count);
    current.payload_sourced_count += num(row.payload_sourced_count);
    by.set(key, current);
  }
  const categories = [...by.values()];
  return {
    flight_count: categories.reduce((sum, row) => sum + row.flight_count, 0),
    estimated_payload_kg_sum: categories.reduce((sum, row) => sum + row.estimated_payload_kg_sum, 0),
    unknown_type_count: categories.reduce((sum, row) => sum + row.unknown_type_count, 0),
    payload_sourced_count: categories.reduce((sum, row) => sum + row.payload_sourced_count, 0),
    by_category: categories,
  };
}

export async function getCapacityByAirport(
  db: Db,
  args: { icao: string; period_start?: string; period_end?: string; body_category?: string; grain?: string },
) {
  const icao = args.icao.toUpperCase();
  if (!(await airportInScope(db, icao))) {
    return { in_scope: false, reason: 'not_in_scope', icao };
  }
  const run = await latestSuccess(db);
  if (!run) return { in_scope: true, icao, rows: [], totals: totals([]), note: 'No successful pipeline run yet.' };
  const grain = args.grain ?? 'week';
  const body = args.body_category && args.body_category !== 'all' ? args.body_category : null;
  const { rows } = await db.query(
    `SELECT period_start::text, period_end::text, body_category, flight_count,
            estimated_payload_kg_sum::float8 AS estimated_payload_kg_sum,
            unknown_type_count, payload_sourced_count
     FROM capacity_rollups
     WHERE run_id = $1 AND airport_icao = $2 AND grain = $3
       AND ($4::date IS NULL OR period_start >= $4::date)
       AND ($5::date IS NULL OR period_start < $5::date)
       AND ($6::text IS NULL OR body_category = $6)
     ORDER BY period_start, body_category`,
    [run.id, icao, grain, args.period_start ?? null, args.period_end ?? null, body],
  );
  return {
    in_scope: true,
    icao,
    grain,
    run_id: run.id,
    rows,
    data_source: run.source,
    totals: totals(rows),
    payload_note: disclaimerFor(run.source),
  };
}

export async function getCapacityByRoute(
  db: Db,
  args: { origin: string; dest: string; period_start?: string; period_end?: string; body_category?: string; grain?: string },
) {
  const origin = args.origin.toUpperCase();
  const dest = args.dest.toUpperCase();
  const scope = await db.query<{ icao_code: string; in_scope: boolean }>(
    `SELECT icao_code, in_scope FROM airports WHERE icao_code = ANY($1)`,
    [[origin, dest]],
  );
  if (!scope.rows.some((row) => row.in_scope)) {
    return { in_scope: false, reason: 'not_in_scope', origin, dest };
  }
  const run = await latestSuccess(db);
  if (!run) return { in_scope: true, origin, dest, rows: [], totals: totals([]) };
  const grain = args.grain ?? 'week';
  const body = args.body_category && args.body_category !== 'all' ? args.body_category : null;
  const { rows } = await db.query(
    `SELECT period_start::text, period_end::text, body_category, flight_count,
            estimated_payload_kg_sum::float8 AS estimated_payload_kg_sum,
            unknown_type_count, payload_sourced_count
     FROM capacity_rollups
     WHERE run_id = $1 AND origin_icao = $2 AND dest_icao = $3 AND grain = $4
       AND ($5::date IS NULL OR period_start >= $5::date)
       AND ($6::date IS NULL OR period_start < $6::date)
       AND ($7::text IS NULL OR body_category = $7)
     ORDER BY period_start, body_category`,
    [run.id, origin, dest, grain, args.period_start ?? null, args.period_end ?? null, body],
  );
  return {
    in_scope: true,
    origin,
    dest,
    grain,
    run_id: run.id,
    data_source: run.source,
    rows,
    totals: totals(rows),
    payload_note: disclaimerFor(run.source),
  };
}

export async function getCapacityTrend(
  db: Db,
  args: { scope_type: 'airport' | 'route'; scope_key: string; grain?: string; periods?: number; body_category?: string },
) {
  const grain = args.grain ?? 'week';
  const periods = Math.min(args.periods ?? 12, 24);
  if (args.scope_type === 'airport') {
    const result = await getCapacityByAirport(db, {
      icao: args.scope_key,
      grain,
      body_category: args.body_category,
    });
    if (!result.in_scope) return result;
    return trimPeriods(result, periods);
  }
  const [origin, dest] = args.scope_key.toUpperCase().split('-');
  if (!origin || !dest) return { in_scope: false, reason: 'invalid_scope_key', scope_key: args.scope_key };
  const result = await getCapacityByRoute(db, { origin, dest, grain, body_category: args.body_category });
  if (!result.in_scope || !('rows' in result)) return result;
  return trimPeriods(result, periods);
}

function trimPeriods<T extends { rows?: Array<Record<string, unknown>> }>(result: T, periods: number): T {
  const rows = result.rows ?? [];
  const starts: string[] = [];
  for (const row of rows) {
    const start = String(row.period_start);
    if (!starts.includes(start)) starts.push(start);
  }
  const keep = new Set(starts.slice(-periods));
  const trimmed = rows.filter((row) => keep.has(String(row.period_start)));
  return { ...result, rows: trimmed, totals: totals(trimmed) };
}

export async function listTopRoutes(
  db: Db,
  args: { airport?: string; period_start?: string; metric?: string; limit?: number; grain?: string },
) {
  const run = await latestSuccess(db);
  if (!run) return { routes: [] };
  const grain = args.grain ?? 'week';
  const limit = Math.min(args.limit ?? 5, 20);
  const metric = args.metric === 'flight_count' ? 'flight_count' : 'estimated_lift';
  const orderBy = metric === 'flight_count' ? 'SUM(flight_count)' : 'SUM(estimated_payload_kg_sum)';
  const { rows } = await db.query(
    `SELECT origin_icao, dest_icao,
            SUM(flight_count)::int AS flight_count,
            SUM(estimated_payload_kg_sum)::float8 AS estimated_payload_kg_sum
     FROM capacity_rollups
     WHERE run_id = $1 AND grain = $2 AND origin_icao IS NOT NULL
       AND ($3::text IS NULL OR origin_icao = $3 OR dest_icao = $3)
       AND ($4::date IS NULL OR period_start = $4::date)
     GROUP BY origin_icao, dest_icao
     ORDER BY ${orderBy} DESC
     LIMIT $5`,
    [run.id, grain, args.airport?.toUpperCase() ?? null, args.period_start ?? null, limit],
  );
  return { grain, metric, data_source: run.source, routes: rows, payload_note: disclaimerFor(run.source) };
}

export async function listTopCallsigns(db: Db, args: { limit?: number }) {
  const run = await latestSuccess(db);
  if (!run) return { callsigns: [] };
  const limit = Math.min(args.limit ?? 8, 20);
  const { rows } = await db.query(
    `SELECT left(upper(btrim(callsign)), 3) AS prefix, COUNT(*)::int AS flights
     FROM flights_enriched
     WHERE run_id = $1 AND callsign IS NOT NULL AND length(btrim(callsign)) >= 3
     GROUP BY 1
     ORDER BY flights DESC, prefix
     LIMIT $2`,
    [run.id, limit],
  );
  return { data_source: run.source, callsigns: rows };
}

export async function listRecentAlerts(db: Db, args: { scope?: string; limit?: number }) {
  const limit = Math.min(args.limit ?? 10, 50);
  const { rows } = await db.query(
    `SELECT e.id::text, e.period_start::text, e.previous_value::float8 AS previous_value,
            e.current_value::float8 AS current_value, e.change_pct::float8 AS change_pct,
            e.message, e.status, e.triggered_at, r.scope_type, r.scope_key, r.name
     FROM alert_events e
     JOIN alert_rules r ON r.id = e.rule_id
     WHERE ($1::text IS NULL OR r.scope_key = $1)
     ORDER BY e.triggered_at DESC
     LIMIT $2`,
    [args.scope ?? null, limit],
  );
  return { alerts: rows };
}

export async function getQualitySummary(db: Db, args: { run_id?: string }) {
  const run = args.run_id
    ? (
        await db.query<LatestRun>(
          `SELECT id::text, started_at, finished_at, status, source, rows_in, loaded, rejected, flagged, notes
           FROM pipeline_runs WHERE id = $1`,
          [args.run_id],
        )
      ).rows[0]
    : (
        await db.query<LatestRun>(
          `SELECT id::text, started_at, finished_at, status, source, rows_in, loaded, rejected, flagged, notes
           FROM pipeline_runs ORDER BY started_at DESC LIMIT 1`,
        )
      ).rows[0];
  if (!run) return { run: null, issues: [] };
  const issues = await db.query(
    `SELECT issue_code, severity, SUM(count)::int AS count
     FROM quality_issues WHERE run_id = $1
     GROUP BY issue_code, severity ORDER BY issue_code`,
    [run.id],
  );
  return { run, issues: issues.rows };
}

export async function listFlights(
  db: Db,
  args: {
    origin?: string;
    dest?: string;
    from?: string;
    to?: string;
    limit?: number;
    cursorSeen?: string | null;
    cursorId?: string | null;
  },
) {
  const run = await latestSuccess(db);
  if (!run) return { flights: [], next_cursor: null };
  const limit = Math.min(args.limit ?? 25, 100);
  const { rows } = await db.query(
    `SELECT id::text, icao24, callsign, dep_icao, arr_icao, icao_type, body_category,
            estimated_payload_kg::float8 AS estimated_payload_kg, first_seen, last_seen, quality_flags
     FROM flights_enriched
     WHERE run_id = $1
       AND ($2::text IS NULL OR dep_icao = $2)
       AND ($3::text IS NULL OR arr_icao = $3)
       AND ($4::timestamptz IS NULL OR first_seen >= $4::timestamptz)
       AND ($5::timestamptz IS NULL OR first_seen < $5::timestamptz)
       AND ($6::timestamptz IS NULL OR (first_seen, id) > ($6::timestamptz, $7::uuid))
     ORDER BY first_seen, id
     LIMIT $8`,
    [
      run.id,
      args.origin ?? null,
      args.dest ?? null,
      args.from ?? null,
      args.to ?? null,
      args.cursorSeen ?? null,
      args.cursorId ?? null,
      limit + 1,
    ],
  );
  const page = rows.slice(0, limit);
  const more = rows.length > limit;
  const last = page[page.length - 1];
  return {
    flights: page,
    next_cursor: more && last ? { first_seen: last.first_seen, id: last.id } : null,
  };
}
