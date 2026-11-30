import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { csvRecords } from './csv';
import type { Hub } from './geo';

/** OurAirports coordinates shipped in fixtures/airports.csv. */
export const FALLBACK_HUBS: readonly Hub[] = [
  { id: 'KUL', icao: 'WMKK', latitude: 2.7456, longitude: 101.7099 },
  { id: 'SIN', icao: 'WSSS', latitude: 1.35019, longitude: 103.994433 },
  { id: 'HKG', icao: 'VHHH', latitude: 22.308919, longitude: 113.914603 },
];

const IATA: Record<string, Hub['id']> = {
  WMKK: 'KUL',
  WSSS: 'SIN',
  VHHH: 'HKG',
};

export function hubsFromAirportsCsv(csv: string): Hub[] {
  const found = new Map<Hub['id'], Hub>();
  for (const row of csvRecords(csv)) {
    const icao = (row.icao_code ?? '').trim().toUpperCase();
    const id = IATA[icao];
    const latitude = Number(row.lat);
    const longitude = Number(row.lon);
    if (!id || !Number.isFinite(latitude) || !Number.isFinite(longitude))
      continue;
    found.set(id, { id, icao, latitude, longitude });
  }
  return FALLBACK_HUBS.map((hub) => found.get(hub.id) ?? { ...hub });
}

export function loadHubs(root: string): Hub[] {
  try {
    return hubsFromAirportsCsv(
      readFileSync(join(root, 'fixtures', 'airports.csv'), 'utf8'),
    );
  } catch {
    return FALLBACK_HUBS.map((hub) => ({ ...hub }));
  }
}
