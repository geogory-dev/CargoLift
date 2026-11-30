import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Query,
} from '@nestjs/common';
import {
  getCapacityByAirport,
  getCapacityByRoute,
  getCapacityTrend,
  getQualitySummary,
  getScopeMetadata,
  listFlights,
  listTopCallsigns,
  listTopRoutes,
} from '@cargolift/analyst-tools';
import { decodeCursor, encodeCursor } from './common/cursor';
import { DatabaseService } from './database.service';

function optionalIcao(
  value: string | undefined,
  label: string,
): string | undefined {
  if (!value) return undefined;
  if (!/^[A-Za-z]{4}$/.test(value)) {
    throw new BadRequestException(`${label} must be a 4-letter ICAO code.`);
  }
  return value.toUpperCase();
}

function optionalDay(
  value: string | undefined,
  label: string,
): string | undefined {
  if (!value) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BadRequestException(`${label} must be YYYY-MM-DD.`);
  }
  return value;
}

function optionalGrain(
  value: string | undefined,
): 'week' | 'month' | undefined {
  if (!value) return undefined;
  if (value !== 'week' && value !== 'month') {
    throw new BadRequestException('Grain must be week or month.');
  }
  return value;
}

function optionalBody(value: string | undefined): string | undefined {
  if (!value || value === 'all') return undefined;
  if (!['freighter', 'belly', 'unknown'].includes(value)) {
    throw new BadRequestException(
      'Body category must be freighter, belly, unknown, or all.',
    );
  }
  return value;
}

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

@Controller()
export class ReadController {
  constructor(private readonly db: DatabaseService) {}

  @Get('meta/coverage')
  coverage() {
    return getScopeMetadata(this.db);
  }

  @Get('airports')
  async airports(@Query('in_scope') inScope?: string) {
    const only = inScope === undefined || inScope === 'true';
    const { rows } = await this.db.query(
      `SELECT icao_code, iata_code, name, city, in_scope
       FROM airports
       WHERE ($1::boolean = false OR in_scope = true)
       ORDER BY iata_code NULLS LAST, icao_code
       LIMIT 500`,
      [only],
    );
    return { airports: rows };
  }

  @Get('capacity/airports/:icao')
  airport(
    @Param('icao') icao: string,
    @Query('grain') grain?: string,
    @Query('period_start') periodStart?: string,
    @Query('period_end') periodEnd?: string,
    @Query('body_category') body?: string,
  ) {
    if (!/^[A-Za-z]{4}$/.test(icao))
      throw new BadRequestException('Airport must be a 4-letter ICAO code.');
    return getCapacityByAirport(this.db, {
      icao,
      grain: optionalGrain(grain),
      period_start: optionalDay(periodStart, 'period_start'),
      period_end: optionalDay(periodEnd, 'period_end'),
      body_category: optionalBody(body),
    });
  }

  @Get('capacity/routes')
  routes(
    @Query('origin') origin?: string,
    @Query('dest') dest?: string,
    @Query('grain') grain?: string,
    @Query('period_start') periodStart?: string,
    @Query('period_end') periodEnd?: string,
    @Query('body_category') body?: string,
  ) {
    const from = optionalIcao(origin, 'origin');
    const to = optionalIcao(dest, 'dest');
    if (!from || !to)
      throw new BadRequestException('origin and dest are required ICAO codes.');
    return getCapacityByRoute(this.db, {
      origin: from,
      dest: to,
      grain: optionalGrain(grain),
      period_start: optionalDay(periodStart, 'period_start'),
      period_end: optionalDay(periodEnd, 'period_end'),
      body_category: optionalBody(body),
    });
  }

  @Get('capacity/trends')
  trends(
    @Query('scope_type') scopeType?: string,
    @Query('scope_key') scopeKey?: string,
    @Query('grain') grain?: string,
    @Query('periods') periods?: string,
    @Query('body_category') body?: string,
  ) {
    if (scopeType !== 'airport' && scopeType !== 'route') {
      throw new BadRequestException('scope_type must be airport or route.');
    }
    if (!scopeKey) throw new BadRequestException('scope_key is required.');
    const count = periods ? Number(periods) : undefined;
    if (
      count !== undefined &&
      (!Number.isInteger(count) || count < 1 || count > 24)
    ) {
      throw new BadRequestException('periods must be an integer from 1 to 24.');
    }
    return getCapacityTrend(this.db, {
      scope_type: scopeType,
      scope_key: scopeKey,
      grain: optionalGrain(grain),
      periods: count,
      body_category: optionalBody(body),
    });
  }

  @Get('capacity/top-routes')
  topRoutes(@Query('limit') limit?: string, @Query('metric') metric?: string) {
    const count = limit ? Number(limit) : 8;
    if (!Number.isInteger(count) || count < 1 || count > 20) {
      throw new BadRequestException('limit must be an integer from 1 to 20.');
    }
    if (metric && metric !== 'flight_count' && metric !== 'estimated_lift') {
      throw new BadRequestException('metric must be flight_count or estimated_lift.');
    }
    return listTopRoutes(this.db, {
      metric: metric === 'estimated_lift' ? 'estimated_lift' : 'flight_count',
      limit: count,
      grain: 'week',
    });
  }

  @Get('flights/callsigns')
  callsigns(@Query('limit') limit?: string) {
    const count = limit ? Number(limit) : 8;
    if (!Number.isInteger(count) || count < 1 || count > 20) {
      throw new BadRequestException('limit must be an integer from 1 to 20.');
    }
    return listTopCallsigns(this.db, { limit: count });
  }

  @Get('flights')
  async flights(
    @Query('origin') origin?: string,
    @Query('dest') dest?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    const pageSize = limit ? Number(limit) : 25;
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      throw new BadRequestException('limit must be an integer from 1 to 100.');
    }
    let cursorSeen: string | null = null;
    let cursorId: string | null = null;
    if (cursor) {
      const decoded = decodeCursor(cursor);
      if (!decoded) throw new BadRequestException('cursor is not valid.');
      cursorSeen = decoded.firstSeen;
      cursorId = decoded.id;
    }
    const page = await listFlights(this.db, {
      origin: optionalIcao(origin, 'origin'),
      dest: optionalIcao(dest, 'dest'),
      from: optionalDay(from, 'from'),
      to: optionalDay(to, 'to'),
      limit: pageSize,
      cursorSeen,
      cursorId,
    });
    return {
      flights: page.flights.map((row) => ({
        ...row,
        first_seen: iso(row.first_seen),
        last_seen: iso(row.last_seen),
      })),
      next_cursor: page.next_cursor
        ? encodeCursor(
            iso(page.next_cursor.first_seen),
            String(page.next_cursor.id),
          )
        : null,
    };
  }

  @Get('quality/latest')
  quality() {
    return getQualitySummary(this.db, {});
  }
}
