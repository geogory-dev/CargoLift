import { BadRequestException } from '@nestjs/common';
import {
  getCapacityByAirport,
  getCapacityTrend,
  runTool,
  type Db,
} from '@cargolift/analyst-tools';
import { ReadController } from './read.controller';

const RUN_ID = '11111111-1111-4111-8111-111111111111';

const successRun = {
  id: RUN_ID,
  started_at: '2026-11-01T00:00:00.000Z',
  finished_at: '2026-11-01T00:05:00.000Z',
  status: 'success',
  source: 'fixture',
  rows_in: 20,
  loaded: 18,
  rejected: 1,
  flagged: 1,
  notes: null,
};

function db(handler: (sql: string, params?: unknown[]) => unknown[]): Db {
  return {
    query: (sql, params) =>
      Promise.resolve({ rows: handler(sql, params) as never[] }),
  };
}

function capacityDb(rows: Array<Record<string, unknown>>): Db {
  return db((sql) => {
    if (sql.includes('FROM airports')) return [{ in_scope: true }];
    if (sql.includes("status = 'success'")) return [successRun];
    if (sql.includes('FROM capacity_rollups')) return rows;
    throw new Error(`unexpected query: ${sql}`);
  });
}

describe('capacity rollups', () => {
  const rows = [
    {
      period_start: '2026-10-19',
      period_end: '2026-10-26',
      body_category: 'freighter',
      flight_count: 4,
      estimated_payload_kg_sum: 40000,
      unknown_type_count: 0,
      payload_sourced_count: 4,
    },
    {
      period_start: '2026-10-19',
      period_end: '2026-10-26',
      body_category: 'belly',
      flight_count: 6,
      estimated_payload_kg_sum: 15000,
      unknown_type_count: 1,
      payload_sourced_count: 5,
    },
    {
      period_start: '2026-10-26',
      period_end: '2026-11-02',
      body_category: 'freighter',
      flight_count: 2,
      estimated_payload_kg_sum: 20000,
      unknown_type_count: 0,
      payload_sourced_count: 2,
    },
  ];

  it('sums freighter and belly rows for one airport', async () => {
    const result = await getCapacityByAirport(capacityDb(rows), {
      icao: 'wmkk',
    });
    expect(result).toMatchObject({
      in_scope: true,
      icao: 'WMKK',
      grain: 'week',
      run_id: RUN_ID,
      data_source: 'fixture',
    });
    if (!('totals' in result)) throw new Error('expected totals');
    expect(result.totals.flight_count).toBe(12);
    expect(result.totals.estimated_payload_kg_sum).toBe(75000);
    expect(result.totals.by_category).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          body_category: 'freighter',
          estimated_payload_kg_sum: 60000,
        }),
        expect.objectContaining({ body_category: 'belly', flight_count: 6 }),
      ]),
    );
  });

  it('keeps only the latest periods on a trend', async () => {
    const result = await getCapacityTrend(capacityDb(rows), {
      scope_type: 'airport',
      scope_key: 'WMKK',
      periods: 1,
    });
    if (!('rows' in result) || !result.rows) throw new Error('expected rows');
    expect(result.rows.map((row) => row.period_start)).toEqual(['2026-10-26']);
    expect(result.totals.estimated_payload_kg_sum).toBe(20000);
  });

  it('stops before the rollup query when the airport is out of scope', async () => {
    const queries: string[] = [];
    const store = db((sql) => {
      queries.push(sql);
      if (sql.includes('FROM airports')) return [{ in_scope: false }];
      return [];
    });
    await expect(
      getCapacityByAirport(store, { icao: 'KJFK' }),
    ).resolves.toEqual({
      in_scope: false,
      reason: 'not_in_scope',
      icao: 'KJFK',
    });
    expect(queries.some((sql) => sql.includes('capacity_rollups'))).toBe(false);
  });
});

describe('analyst tools', () => {
  it('rejects an airport code the schema does not allow', async () => {
    const result = await runTool(capacityDb([]), 'get_capacity_by_airport', {
      icao: 'KUL',
    });
    expect(result).toMatchObject({ error: 'invalid_arguments' });
  });

  it('runs the airport tool and reports the fixture source', async () => {
    const result = await runTool(capacityDb([]), 'get_capacity_by_airport', {
      icao: 'WMKK',
    });
    expect(result).toMatchObject({
      in_scope: true,
      icao: 'WMKK',
      data_source: 'fixture',
      rows: [],
    });
  });

  it('names an unknown tool instead of calling the database', async () => {
    const result = await runTool(
      db(() => {
        throw new Error('db should not be used');
      }),
      'forecast_yield',
      {},
    );
    expect(result).toEqual({ error: 'unknown_tool', name: 'forecast_yield' });
  });
});

describe('ReadController capacity query checks', () => {
  const controller = new ReadController({
    query: () => Promise.resolve({ rows: [] }),
  } as never);

  it('rejects a route that is missing an endpoint', () => {
    expect(() => controller.routes('WMKK', undefined)).toThrow(
      BadRequestException,
    );
  });

  it('rejects a trend grain the rollups do not store', () => {
    expect(() => controller.trends('airport', 'WMKK', 'day')).toThrow(
      BadRequestException,
    );
  });

  it('rejects a route ranking limit outside 1 to 20', () => {
    expect(() => controller.topRoutes('0')).toThrow(BadRequestException);
    expect(() => controller.callsigns('21')).toThrow(BadRequestException);
  });
});
