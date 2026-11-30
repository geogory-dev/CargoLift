import { readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { csvRecords } from './csv';
import type { RegistryHit } from './enrich';
import { DatabaseService } from '../database.service';
import { repoRoot } from './paths';

const HIT_TTL_MS = 12 * 60 * 60 * 1000;
const MISS_TTL_MS = 60 * 60 * 1000;
const DB_BYTE_CAP = 64 * 1024 * 1024;

interface CacheEntry {
  hit: RegistryHit | null;
  expires: number;
}

/**
 * icao24 to type. Memory only, with a TTL, then the aircraft_registry table,
 * then an optional OpenSky/OurAirports-style CSV. No position history.
 */
@Injectable()
export class LiveRegistry {
  private readonly logger = new Logger(LiveRegistry.name);
  private readonly cache = new Map<string, CacheEntry>();
  private aircraftDb = new Map<string, RegistryHit>();
  private dbReady = false;
  private loading: Promise<void> | null = null;

  constructor(private readonly database: DatabaseService) {}

  remember(icao24: string, hit: RegistryHit | null): void {
    this.cache.set(icao24.toLowerCase(), {
      hit,
      expires: Date.now() + (hit ? HIT_TTL_MS : MISS_TTL_MS),
    });
  }

  async lookup(icao24s: string[]): Promise<{
    found: Map<string, RegistryHit>;
    missing: string[];
  }> {
    await this.ensureAircraftDb();
    const found = new Map<string, RegistryHit>();
    const need: string[] = [];
    const now = Date.now();
    for (const raw of icao24s) {
      const id = raw.toLowerCase();
      const cached = this.cache.get(id);
      if (cached && cached.expires > now) {
        if (cached.hit) found.set(id, cached.hit);
        continue;
      }
      need.push(id);
    }
    const fromTable = await this.fromPostgres(need);
    const missing: string[] = [];
    for (const id of need) {
      const hit = fromTable.get(id) ?? this.aircraftDb.get(id) ?? null;
      if (hit) {
        this.remember(id, hit);
        found.set(id, hit);
      } else {
        missing.push(id);
      }
    }
    return { found, missing };
  }

  private async ensureAircraftDb(): Promise<void> {
    if (this.dbReady) return;
    if (!this.loading) this.loading = this.loadAircraftDb();
    await this.loading;
  }

  private async loadAircraftDb(): Promise<void> {
    const url = (process.env.OPENSKY_AIRCRAFT_DB_URL ?? '').trim();
    this.dbReady = true;
    if (!url) return;
    try {
      const csv = await readAircraftCsv(url);
      this.aircraftDb = indexAircraftCsv(csv);
      this.logger.log(
        `Aircraft registry CSV indexed ${this.aircraftDb.size} type codes.`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'error';
      this.logger.warn(`Aircraft registry CSV was not loaded. ${message}`);
    }
  }

  private async fromPostgres(
    icao24s: string[],
  ): Promise<Map<string, RegistryHit>> {
    const found = new Map<string, RegistryHit>();
    if (icao24s.length === 0) return found;
    try {
      const result = await this.database.query<{
        icao24: string;
        icao_type: string | null;
        model: string | null;
        operator: string | null;
      }>(
        `SELECT icao24, icao_type, model, operator
         FROM aircraft_registry
         WHERE icao24 = ANY($1::text[])`,
        [icao24s],
      );
      for (const row of result.rows) {
        const icaoType = row.icao_type?.trim().toUpperCase() || null;
        if (!icaoType) continue;
        found.set(row.icao24.toLowerCase(), {
          icaoType,
          model: row.model?.trim() || null,
          operator: row.operator?.trim() || null,
        });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'error';
      this.logger.warn(`aircraft_registry lookup failed. ${message}`);
    }
    return found;
  }
}

export function indexAircraftCsv(csv: string): Map<string, RegistryHit> {
  const rows = csvRecords(csv);
  const indexed = new Map<string, RegistryHit>();
  if (rows.length === 0) return indexed;
  const header = Object.keys(rows[0] ?? {}).map((key) => key.toLowerCase());
  const sample = rows[0] ?? {};
  const keys = Object.keys(sample);
  const find = (...names: string[]) =>
    keys.find((key) => names.includes(key.toLowerCase()));
  const icaoKey = find('icao24');
  const typeKey = find('typecode', 'icao_type', 'icaoaircrafttype');
  const modelKey = find('model');
  const operatorKey = find('operator');
  if (!icaoKey || !typeKey) {
    throw new Error(
      `Aircraft CSV needs icao24 and typecode columns. Found ${header.join(', ')}.`,
    );
  }
  for (const row of rows) {
    const icao24 = (row[icaoKey] ?? '').trim().toLowerCase();
    const icaoType = (row[typeKey] ?? '').trim().toUpperCase();
    if (!icao24 || !icaoType) continue;
    indexed.set(icao24, {
      icaoType,
      model: modelKey ? row[modelKey]?.trim() || null : null,
      operator: operatorKey ? row[operatorKey]?.trim() || null : null,
    });
  }
  return indexed;
}

async function readAircraftCsv(url: string): Promise<string> {
  if (/^https?:\/\//i.test(url)) {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Aircraft CSV request returned ${response.status}`);
    }
    const length = Number(response.headers.get('content-length') ?? '0');
    if (length > DB_BYTE_CAP) {
      throw new Error('Aircraft CSV is larger than 64MB and was skipped.');
    }
    const text = await response.text();
    if (text.length > DB_BYTE_CAP) {
      throw new Error('Aircraft CSV is larger than 64MB and was skipped.');
    }
    return text;
  }
  const path = isAbsolute(url) ? url : join(repoRoot(), url);
  return readFileSync(path, 'utf8');
}
