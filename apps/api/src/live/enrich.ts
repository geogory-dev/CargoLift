import { classifyFlight, type ClassifyTables } from './classify';
import { nearestHub, type Hub } from './geo';

export interface RegistryHit {
  icaoType: string | null;
  model: string | null;
  operator: string | null;
}

export interface RawState {
  icao24: string;
  callsign: string | null;
  originCountry: string;
  timePosition: number | null;
  lastContact: number;
  longitude: number | null;
  latitude: number | null;
  baroAltitude: number | null;
  onGround: boolean;
  velocity: number | null;
  trueTrack: number | null;
  verticalRate: number | null;
  category: number | null;
}

export interface LiveAircraft {
  icao24: string;
  callsign: string | null;
  origin_country: string;
  latitude: number;
  longitude: number;
  baro_altitude_m: number | null;
  on_ground: boolean;
  velocity_ms: number | null;
  true_track_deg: number | null;
  time_position: number | null;
  last_contact: number;
  icao_type: string | null;
  model: string | null;
  operator: string | null;
  body_category: 'freighter' | 'belly' | 'unknown';
  estimated_payload_kg: number | null;
  quality_flags: string[];
  hub: 'KUL' | 'SIN' | 'HKG' | null;
}

export interface LiveSnapshot {
  source: 'live' | 'replay';
  reason: string | null;
  generated_at: number;
  poll_interval_sec: number;
  stale: boolean;
  aircraft: LiveAircraft[];
}

function numberOrNull(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return value;
}

/** OpenSky state-vector row. Returns null when the row has no coordinates. */
export function parseStateRow(row: unknown): RawState | null {
  if (!Array.isArray(row) || typeof row[0] !== 'string' || !row[0].trim()) {
    return null;
  }
  const callsign = typeof row[1] === 'string' ? row[1].trim() : '';
  return {
    icao24: row[0].trim().toLowerCase(),
    callsign: callsign || null,
    originCountry: typeof row[2] === 'string' ? row[2] : '',
    timePosition: numberOrNull(row[3]),
    lastContact: numberOrNull(row[4]) ?? 0,
    longitude: numberOrNull(row[5]),
    latitude: numberOrNull(row[6]),
    baroAltitude: numberOrNull(row[7]),
    onGround: row[8] === true,
    velocity: numberOrNull(row[9]),
    trueTrack: numberOrNull(row[10]),
    verticalRate: numberOrNull(row[11]),
    category: numberOrNull(row[17]),
  };
}

export function isDisplayable(
  state: RawState,
  nowSec: number,
  ttlSec: number,
): boolean {
  if (state.latitude === null || state.longitude === null) return false;
  if (state.category !== null && state.category >= 16) return false;
  if (state.lastContact <= 0) return false;
  return nowSec - state.lastContact <= ttlSec;
}

export function enrichState(
  state: RawState,
  hit: RegistryHit | null,
  tables: ClassifyTables,
  hubs: readonly Hub[],
  radiusKm: number,
): LiveAircraft | null {
  if (state.latitude === null || state.longitude === null) return null;
  const classified = classifyFlight({
    icaoType: hit?.icaoType ?? null,
    model: hit?.model ?? null,
    callsign: state.callsign,
    tables,
  });
  return {
    icao24: state.icao24,
    callsign: state.callsign,
    origin_country: state.originCountry,
    latitude: state.latitude,
    longitude: state.longitude,
    baro_altitude_m: state.baroAltitude,
    on_ground: state.onGround,
    velocity_ms: state.velocity,
    true_track_deg: state.trueTrack,
    time_position: state.timePosition,
    last_contact: state.lastContact,
    icao_type: hit?.icaoType ?? null,
    model: hit?.model ?? null,
    operator: hit?.operator ?? null,
    body_category: classified.bodyCategory,
    estimated_payload_kg: classified.estimatedPayloadKg,
    quality_flags: classified.flags,
    hub: nearestHub(state.latitude, state.longitude, hubs, radiusKm),
  };
}

export function retryAfterSec(headers: {
  get(name: string): string | null;
}): number | null {
  const raw =
    headers.get('x-rate-limit-retry-after-seconds') ??
    headers.get('retry-after');
  if (!raw) return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return null;
  return value;
}
