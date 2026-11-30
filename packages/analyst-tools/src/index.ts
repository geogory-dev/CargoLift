import { z } from 'zod';
import type { Db } from './queries';
import {
  getCapacityByAirport,
  getCapacityByRoute,
  getCapacityTrend,
  getQualitySummary,
  getScopeMetadata,
  listRecentAlerts,
  listTopRoutes,
} from './queries';

export {
  ESTIMATE_DISCLAIMER,
  createPool,
  getCapacityByAirport,
  getCapacityByRoute,
  getCapacityTrend,
  getQualitySummary,
  getScopeMetadata,
  listFlights,
  listRecentAlerts,
  listTopCallsigns,
  listTopRoutes,
} from './queries';
export type { Db } from './queries';

const icao = z.string().regex(/^[A-Za-z]{4}$/);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const body = z.enum(['freighter', 'belly', 'unknown', 'all']);
const grain = z.enum(['week', 'month']);

export const toolCatalog = [
  {
    name: 'get_scope_metadata',
    description:
      'In-scope airports (ICAO and IATA), coverage window, last successful run, and the methods disclaimer. Call this before other tools so IATA names such as KUL resolve to ICAO codes. KUL is WMKK, SIN is WSSS, HKG is VHHH.',
    schema: z.object({}),
    run: (db: Db) => getScopeMetadata(db),
  },
  {
    name: 'get_capacity_by_airport',
    description:
      'Estimated departing lift for one in-scope airport from pre-computed rollups: flight counts, sourced payload kilograms, and the freighter, belly, and unknown split. Cite totals and by_category only. Do not invent kilograms.',
    schema: z.object({
      icao,
      period_start: day.optional(),
      period_end: day.optional(),
      body_category: body.optional(),
      grain: grain.optional(),
    }),
    run: (db: Db, args: { icao: string; period_start?: string; period_end?: string; body_category?: string; grain?: string }) =>
      getCapacityByAirport(db, args),
  },
  {
    name: 'get_capacity_by_route',
    description:
      'Estimated lift for one origin-destination pair from rollups, including the freighter versus belly split. Both airports must use ICAO codes.',
    schema: z.object({
      origin: icao,
      dest: icao,
      period_start: day.optional(),
      period_end: day.optional(),
      body_category: body.optional(),
      grain: grain.optional(),
    }),
    run: (
      db: Db,
      args: { origin: string; dest: string; period_start?: string; period_end?: string; body_category?: string; grain?: string },
    ) => getCapacityByRoute(db, args),
  },
  {
    name: 'get_capacity_trend',
    description:
      'Ordered weekly or monthly estimated-lift series for an airport (scope_key is an ICAO code) or a route (scope_key is ORIGIN-DEST, for example WMKK-VHHH).',
    schema: z.object({
      scope_type: z.enum(['airport', 'route']),
      scope_key: z.string().min(4).max(9),
      grain: grain.optional(),
      periods: z.number().int().min(1).max(24).optional(),
      body_category: body.optional(),
    }),
    run: (
      db: Db,
      args: { scope_type: 'airport' | 'route'; scope_key: string; grain?: 'week' | 'month'; periods?: number; body_category?: string },
    ) => getCapacityTrend(db, args),
  },
  {
    name: 'list_top_routes',
    description:
      'Routes ranked by estimated lift or flight count. Optional airport filter is an ICAO code. Limit is at most 20.',
    schema: z.object({
      airport: icao.optional(),
      period_start: day.optional(),
      metric: z.enum(['estimated_lift', 'flight_count']).optional(),
      limit: z.number().int().min(1).max(20).optional(),
      grain: grain.optional(),
    }),
    run: (
      db: Db,
      args: { airport?: string; period_start?: string; metric?: string; limit?: number; grain?: string },
    ) => listTopRoutes(db, args),
  },
  {
    name: 'list_recent_alerts',
    description: 'Recent capacity-change alerts with previous value, current value, change percentage, and the plain-language message.',
    schema: z.object({
      scope: z.string().max(9).optional(),
      limit: z.number().int().min(1).max(50).optional(),
    }),
    run: (db: Db, args: { scope?: string; limit?: number }) => listRecentAlerts(db, args),
  },
  {
    name: 'get_quality_summary',
    description:
      'Pipeline run counts and data-quality issue codes. Use this when the question is about coverage, rejected rows, unknown types, or whether a run failed.',
    schema: z.object({ run_id: z.string().uuid().optional() }),
    run: (db: Db, args: { run_id?: string }) => getQualitySummary(db, args),
  },
];

export async function runTool(db: Db, name: string, raw: unknown): Promise<unknown> {
  const tool = toolCatalog.find((item) => item.name === name);
  if (!tool) return { error: 'unknown_tool', name };
  const parsed = tool.schema.safeParse(raw ?? {});
  if (!parsed.success) {
    return { error: 'invalid_arguments', details: parsed.error.issues.map((issue) => issue.message) };
  }
  return tool.run(db, parsed.data as never);
}

export function listTools() {
  return toolCatalog.map((tool) => ({
    name: tool.name,
    description: tool.description,
    schema: tool.schema,
  }));
}
