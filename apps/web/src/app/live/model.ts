import { deadReckon, type LatLon } from './dead-reckon';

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

export type HubFilter = 'all' | 'KUL' | 'SIN' | 'HKG';

export interface MapBounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

export const BODY_LABEL = {
  freighter: 'Freighter',
  belly: 'Belly',
  unknown: 'Unknown',
} as const;

export function projectAircraft(aircraft: LiveAircraft, nowSec: number, capSec: number): LatLon {
  if (
    aircraft.on_ground ||
    aircraft.velocity_ms === null ||
    aircraft.true_track_deg === null ||
    aircraft.time_position === null
  ) {
    return { latitude: aircraft.latitude, longitude: aircraft.longitude };
  }
  return deadReckon(
    aircraft.latitude,
    aircraft.longitude,
    aircraft.velocity_ms,
    aircraft.true_track_deg,
    nowSec - aircraft.time_position,
    capSec,
  );
}

export function visibleAircraft(
  aircraft: readonly LiveAircraft[],
  hub: HubFilter,
  freightersOnly: boolean,
  bounds: MapBounds | null,
): LiveAircraft[] {
  return aircraft.filter((item) => {
    if (hub !== 'all' && item.hub !== hub) return false;
    if (freightersOnly && item.body_category !== 'freighter') return false;
    if (!bounds) return true;
    return (
      item.latitude >= bounds.south &&
      item.latitude <= bounds.north &&
      item.longitude >= bounds.west &&
      item.longitude <= bounds.east
    );
  });
}

export function liveStats(aircraft: readonly LiveAircraft[]): {
  count: number;
  freighters: number;
  tonnes: number;
} {
  let freighters = 0;
  let kilograms = 0;
  for (const item of aircraft) {
    if (item.body_category === 'freighter') freighters += 1;
    if (!item.on_ground && item.estimated_payload_kg !== null) {
      kilograms += item.estimated_payload_kg;
    }
  }
  return { count: aircraft.length, freighters, tonnes: kilograms / 1000 };
}

export function updatedLabel(generatedAtSec: number, nowMs: number): string {
  if (!generatedAtSec) return 'Not updated yet';
  const minutes = Math.floor((nowMs / 1000 - generatedAtSec) / 60);
  if (minutes <= 0) return 'Updated just now';
  if (minutes === 1) return 'Updated 1 min ago';
  return `Updated ${minutes} min ago`;
}

export function tonnesLabel(kilograms: number | null): string {
  if (kilograms === null) return 'Not sourced';
  const tonnes = kilograms / 1000;
  return Number.isInteger(tonnes) ? `${tonnes} t` : `${tonnes.toFixed(1)} t`;
}

export function speedLabel(velocityMs: number | null): string {
  if (velocityMs === null) return 'Unknown';
  return `${Math.round(velocityMs * 1.943844)} kt`;
}

export function altitudeLabel(metres: number | null): string {
  if (metres === null) return 'Unknown';
  return `${Math.round(metres).toLocaleString('en-GB')} m`;
}

export function lastSeenLabel(unixSec: number, nowMs: number): string {
  const clock = new Date(unixSec * 1000).toISOString().slice(11, 16);
  const minutes = Math.floor((nowMs / 1000 - unixSec) / 60);
  if (minutes <= 0) return `${clock} UTC, just now`;
  if (minutes === 1) return `${clock} UTC, 1 min ago`;
  return `${clock} UTC, ${minutes} min ago`;
}

export function typeLabel(aircraft: LiveAircraft): string {
  if (!aircraft.icao_type && !aircraft.model) return 'Unknown';
  if (aircraft.icao_type && aircraft.model) return `${aircraft.icao_type} · ${aircraft.model}`;
  return aircraft.icao_type ?? aircraft.model ?? 'Unknown';
}
