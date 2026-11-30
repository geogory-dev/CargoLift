const EARTH_RADIUS_M = 6_371_000;

export interface LatLon {
  latitude: number;
  longitude: number;
}

/**
 * Move a fix along a great circle.
 * `trueTrackDeg` is degrees clockwise from true north.
 * Elapsed time is clamped to `capSec` so a late poll cannot fling the aircraft.
 */
export function deadReckon(
  latitude: number,
  longitude: number,
  velocityMs: number,
  trueTrackDeg: number,
  elapsedSec: number,
  capSec: number,
): LatLon {
  const elapsed = Math.min(Math.max(elapsedSec, 0), Math.max(capSec, 0));
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(velocityMs) ||
    velocityMs <= 0 ||
    !Number.isFinite(trueTrackDeg) ||
    elapsed === 0
  ) {
    return { latitude, longitude };
  }
  const distance = velocityMs * elapsed;
  const bearing = (trueTrackDeg * Math.PI) / 180;
  const lat1 = (latitude * Math.PI) / 180;
  const lon1 = (longitude * Math.PI) / 180;
  const angular = distance / EARTH_RADIUS_M;
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angular) +
      Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing),
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1),
      Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2),
    );
  return {
    latitude: (lat2 * 180) / Math.PI,
    longitude: (lon2 * 180) / Math.PI,
  };
}

export function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δφ = ((lat2 - lat1) * Math.PI) / 180;
  const Δλ = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
  return (
    (2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))) / 1000
  );
}

export interface Hub {
  id: 'KUL' | 'SIN' | 'HKG';
  icao: string;
  latitude: number;
  longitude: number;
}

/** Nearest hub inside the radius. Overlapping circles do not double-count. */
export function nearestHub(
  latitude: number,
  longitude: number,
  hubs: readonly Hub[],
  radiusKm: number,
): Hub['id'] | null {
  let best: { id: Hub['id']; distance: number } | null = null;
  for (const hub of hubs) {
    const distance = haversineKm(
      latitude,
      longitude,
      hub.latitude,
      hub.longitude,
    );
    if (distance > radiusKm) continue;
    if (!best || distance < best.distance) {
      best = { id: hub.id, distance };
    }
  }
  return best?.id ?? null;
}
