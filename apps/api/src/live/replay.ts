import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { classifyFlight, type ClassifyTables } from './classify';
import { deadReckon, nearestHub, type Hub } from './geo';
import type { LiveAircraft } from './enrich';

/** Out and back. Keeps the synthetic tracks near the hub they started at. */
export const REPLAY_LEG_SEC = 600;

export interface ReplaySeed {
  icao24: string;
  callsign: string | null;
  originCountry: string;
  latitude: number;
  longitude: number;
  baroAltitudeM: number | null;
  velocityMs: number;
  trueTrackDeg: number;
  icaoType: string | null;
  model: string | null;
  operator: string | null;
}

export function replayOffset(
  elapsedSec: number,
  legSec = REPLAY_LEG_SEC,
): { alongSec: number; outbound: boolean } {
  const leg = legSec > 0 ? legSec : REPLAY_LEG_SEC;
  const cycle = leg * 2;
  const t = ((elapsedSec % cycle) + cycle) % cycle;
  if (t <= leg) return { alongSec: t, outbound: true };
  return { alongSec: cycle - t, outbound: false };
}

function isSeedFile(value: unknown): value is { aircraft: unknown } {
  return !!value && typeof value === 'object' && 'aircraft' in value;
}

export function loadReplaySeeds(root: string): ReplaySeed[] {
  const raw: unknown = JSON.parse(
    readFileSync(join(root, 'fixtures', 'live_positions.json'), 'utf8'),
  );
  if (!isSeedFile(raw)) {
    throw new Error('fixtures/live_positions.json has no aircraft list');
  }
  const aircraft = raw.aircraft;
  if (!Array.isArray(aircraft)) {
    throw new Error('fixtures/live_positions.json aircraft is not a list');
  }
  return aircraft.map(readSeed);
}

function text(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed || null;
}

function readSeed(value: unknown): ReplaySeed {
  if (!value || typeof value !== 'object') {
    throw new Error('A replay aircraft was not an object');
  }
  const row = value as Record<string, unknown>;
  const icao24 = text(row.icao24)?.toLowerCase();
  const latitude = row.latitude;
  const longitude = row.longitude;
  const velocity = row.velocity_ms;
  const track = row.true_track_deg;
  if (
    !icao24 ||
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    typeof velocity !== 'number' ||
    typeof track !== 'number'
  ) {
    throw new Error(
      `Replay aircraft ${icao24 ?? '(missing icao24)'} is incomplete`,
    );
  }
  return {
    icao24,
    callsign: text(row.callsign),
    originCountry: text(row.origin_country) ?? '',
    latitude,
    longitude,
    baroAltitudeM:
      typeof row.baro_altitude_m === 'number' ? row.baro_altitude_m : null,
    velocityMs: velocity,
    trueTrackDeg: track,
    icaoType: text(row.icao_type)?.toUpperCase() ?? null,
    model: text(row.model),
    operator: text(row.operator),
  };
}

export function projectReplay(
  seeds: readonly ReplaySeed[],
  nowSec: number,
  epochSec: number,
  tables: ClassifyTables,
  hubs: readonly Hub[],
  radiusKm: number,
): LiveAircraft[] {
  const elapsed = Math.max(0, nowSec - epochSec);
  return seeds.map((seed) => {
    const motion = replayOffset(elapsed);
    const position = deadReckon(
      seed.latitude,
      seed.longitude,
      seed.velocityMs,
      seed.trueTrackDeg,
      motion.alongSec,
      motion.alongSec,
    );
    const track = motion.outbound
      ? seed.trueTrackDeg
      : (seed.trueTrackDeg + 180) % 360;
    const classified = classifyFlight({
      icaoType: seed.icaoType,
      model: seed.model,
      callsign: seed.callsign,
      tables,
    });
    return {
      icao24: seed.icao24,
      callsign: seed.callsign,
      origin_country: seed.originCountry,
      latitude: position.latitude,
      longitude: position.longitude,
      baro_altitude_m: seed.baroAltitudeM,
      on_ground: false,
      velocity_ms: seed.velocityMs,
      true_track_deg: track,
      time_position: nowSec,
      last_contact: nowSec,
      icao_type: seed.icaoType,
      model: seed.model,
      operator: seed.operator,
      body_category: classified.bodyCategory,
      estimated_payload_kg: classified.estimatedPayloadKg,
      quality_flags: classified.flags,
      hub: nearestHub(position.latitude, position.longitude, hubs, radiusKm),
    };
  });
}
