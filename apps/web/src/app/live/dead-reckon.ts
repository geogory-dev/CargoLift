const EARTH_RADIUS_M = 6_371_000;

export interface LatLon {
  latitude: number;
  longitude: number;
}

/**
 * Move a fix along a great circle.
 * `trueTrackDeg` is degrees clockwise from true north.
 * Elapsed time is clamped to `capSec`, which the live page sets to the poll interval.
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
    Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing),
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
