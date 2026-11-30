import { RollupRow, kg } from '../split';
import { CHART_COLORS } from '../ui/chart-theme';

export const STALE_MS = 8 * 24 * 60 * 60 * 1000;
export const RECENT_ALERTS = 5;

export const FALLBACK_CAVEAT =
  'Figures are estimates from sourced aircraft payload assumptions, not weighed cargo. Kilogram totals exclude flights with no sourced payload.';

/** HKG, KUL, SIN. Colours are the chart theme, one per airport. */
export const HUBS = [
  { icao: 'VHHH', iata: 'HKG', color: CHART_COLORS.freighter },
  { icao: 'WMKK', iata: 'KUL', color: CHART_COLORS.belly },
  { icao: 'WSSS', iata: 'SIN', color: CHART_COLORS.unknown },
] as const;

/** Directed hub-to-hub lanes. Order is the pair list, not a ranking. */
export const LANES: ReadonlyArray<readonly [string, string]> = [
  ['WMKK', 'WSSS'],
  ['WMKK', 'VHHH'],
  ['WSSS', 'WMKK'],
  ['WSSS', 'VHHH'],
  ['VHHH', 'WMKK'],
  ['VHHH', 'WSSS'],
];

export interface CoverageAirport {
  icao: string;
  iata: string;
  name: string;
  city: string;
}

export interface CoverageRun {
  finished_at: string | null;
  status: string;
  source: string;
}

export interface Coverage {
  in_scope_airports: CoverageAirport[];
  lookback_days: number;
  last_successful_run: CoverageRun | null;
  disclaimer?: string;
}

export interface QualityRun {
  status: string;
  started_at: string;
  finished_at: string | null;
  rows_in: number;
  loaded: number;
  rejected: number;
  flagged: number;
  notes: string | null;
  source: string;
}

export interface QualityIssue {
  issue_code: string;
  severity: string;
  count: number;
}

export interface Quality {
  run: QualityRun | null;
  issues: QualityIssue[];
}

export interface TrendResponse {
  in_scope?: boolean;
  rows?: RollupRow[];
}

export interface RouteResponse {
  in_scope?: boolean;
  rows?: RollupRow[];
}

export interface HubTrend {
  icao: string;
  iata: string;
  color: string;
  rows: RollupRow[];
}

export interface RoutePayload {
  origin: string;
  dest: string;
  rows: RollupRow[];
}

export interface LaneRow {
  id: string;
  lane: string;
  period: string;
  flights: number;
  kg: number;
}

export interface AlertEvent {
  id: string;
  name: string;
  scope_key: string;
  period_start: string;
  previous_value: number;
  current_value: number;
  change_pct: number;
  message: string;
  status: string;
}

export interface LiftSummary {
  latestKg: number | null;
  previousKg: number | null;
  delta: number | null;
  week: string | null;
}

export function asRows(rows: RollupRow[] | undefined): RollupRow[] {
  return (rows ?? []).map((row) => ({
    period_start: String(row.period_start),
    period_end: String(row.period_end),
    body_category: String(row.body_category),
    flight_count: num(row.flight_count),
    estimated_payload_kg_sum: num(row.estimated_payload_kg_sum),
    unknown_type_count: num(row.unknown_type_count),
    payload_sourced_count: num(row.payload_sourced_count),
  }));
}

export function uniquePeriods(groups: RollupRow[][]): string[] {
  const periods = new Set<string>();
  for (const rows of groups) {
    for (const row of rows) periods.add(row.period_start);
  }
  return [...periods].sort();
}

function sumPeriod(rows: RollupRow[], period: string, field: 'estimated_payload_kg_sum' | 'flight_count'): number {
  return rows.reduce((sum, row) => (row.period_start === period ? sum + row[field] : sum), 0);
}

/** Flight counts are the chart when every kilogram in the run is unsourced. */
export function showFlightCounts(hubs: HubTrend[]): boolean {
  let flights = 0;
  let kilograms = 0;
  for (const hub of hubs) {
    for (const row of hub.rows) {
      flights += row.flight_count;
      kilograms += row.estimated_payload_kg_sum;
    }
  }
  return flights > 0 && kilograms === 0;
}

export function summarizeLift(hubs: HubTrend[], field: 'estimated_payload_kg_sum' | 'flight_count' = 'estimated_payload_kg_sum'): LiftSummary {
  const periods = uniquePeriods(hubs.map((hub) => hub.rows));
  if (!periods.length) return { latestKg: null, previousKg: null, delta: null, week: null };
  const week = periods[periods.length - 1];
  const previous = periods.length > 1 ? periods[periods.length - 2] : null;
  const latestKg = hubs.reduce((sum, hub) => sum + sumPeriod(hub.rows, week, field), 0);
  const previousKg = previous === null ? null : hubs.reduce((sum, hub) => sum + sumPeriod(hub.rows, previous, field), 0);
  let delta: number | null = null;
  if (previousKg !== null && previousKg !== 0) {
    delta = ((latestKg - previousKg) / previousKg) * 100;
  } else if (previousKg === 0 && latestKg === 0) {
    delta = 0;
  }
  return { latestKg, previousKg, delta, week };
}

export function buildLanes(routes: RoutePayload[]): LaneRow[] {
  const lanes: LaneRow[] = [];
  for (const route of routes) {
    const periods = uniquePeriods([route.rows]);
    if (!periods.length) continue;
    const period = periods[periods.length - 1];
    const slice = route.rows.filter((row) => row.period_start === period);
    lanes.push({
      id: `${route.origin}-${route.dest}`,
      lane: `${route.origin}–${route.dest}`,
      period,
      flights: slice.reduce((sum, row) => sum + row.flight_count, 0),
      kg: slice.reduce((sum, row) => sum + row.estimated_payload_kg_sum, 0),
    });
  }
  return lanes;
}

export function formatTimestamp(value: string | null | undefined): string {
  if (!value) return 'none';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const formatted = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
    hourCycle: 'h23',
  }).format(date);
  return `${formatted} UTC`;
}

export function formatDay(value: string): string {
  const day = value.slice(0, 10);
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date);
}

export function num(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function errorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' && error.message) {
    return error.message;
  }
  return fallback;
}

export function countText(value: number | null | undefined): string {
  if (value === undefined || value === null) return '—';
  return kg(num(value));
}

export function kgText(value: number): string {
  return kg(num(value));
}

export function changeText(value: number): string {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return '—';
  const abs = Math.abs(parsed).toFixed(1);
  if (parsed > 0) return `+${abs}%`;
  if (parsed < 0) return `-${abs}%`;
  return `${abs}%`;
}
