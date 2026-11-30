export interface BBox {
  lamin: number;
  lomin: number;
  lamax: number;
  lomax: number;
}

/** Covers WMKK, WSSS, and VHHH with a margin. About 329 sq°, 3 OpenSky credits. */
export const DEFAULT_BBOX: BBox = {
  lamin: 0.5,
  lomin: 100.5,
  lamax: 23.2,
  lomax: 115,
};

export interface TermsDecision {
  ok: boolean;
  reason: string;
}

export function termsAllow(
  env: Record<string, string | undefined>,
  today: Date,
): TermsDecision {
  if ((env.OPENSKY_TERMS_CONFIRMED ?? '').trim().toLowerCase() !== 'yes') {
    return {
      ok: false,
      reason:
        'OPENSKY_TERMS_CONFIRMED is not yes. Re-read the OpenSky terms before a live poll.',
    };
  }
  const raw = (env.OPENSKY_TERMS_CHECKED_ON ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return {
      ok: false,
      reason: 'OPENSKY_TERMS_CHECKED_ON is missing or not an ISO date.',
    };
  }
  const checked = new Date(`${raw}T00:00:00Z`);
  const todayUtc = Date.UTC(
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate(),
  );
  const ageDays = Math.round((todayUtc - checked.getTime()) / 86_400_000);
  if (ageDays < 0 || ageDays > 30) {
    return {
      ok: false,
      reason: `OpenSky terms were last checked on ${raw}, outside the 30-day window.`,
    };
  }
  return {
    ok: true,
    reason: `OpenSky terms confirmed by the operator on ${raw}.`,
  };
}

export type LiveSource = 'live' | 'replay';

export function liveMode(
  env: Record<string, string | undefined>,
  today = new Date(),
): { source: LiveSource; reason: string | null } {
  const terms = termsAllow(env, today);
  if (!terms.ok) return { source: 'replay', reason: terms.reason };
  const id = (env.OPENSKY_CLIENT_ID ?? '').trim();
  const secret = (env.OPENSKY_CLIENT_SECRET ?? '').trim();
  if (!id || !secret) {
    return {
      source: 'replay',
      reason: 'OpenSky client credentials are not set.',
    };
  }
  return { source: 'live', reason: null };
}

/** Default 300. 600 is the only other accepted interval. */
export function pollIntervalSec(
  raw: string | undefined,
  warn?: (message: string) => void,
): 300 | 600 {
  const text = raw?.trim() ?? '';
  if (text === '' || text === '300') return 300;
  if (text === '600') return 600;
  warn?.(
    `LIVE_POLL_INTERVAL_SEC=${text} is not 300 or 600. Using 300 seconds.`,
  );
  return 300;
}

export function parseBbox(raw: string | undefined): BBox {
  const text = raw?.trim() ?? '';
  if (!text) return DEFAULT_BBOX;
  const parts = text.split(',').map((item) => Number(item.trim()));
  if (parts.length !== 4 || parts.some((value) => !Number.isFinite(value))) {
    return DEFAULT_BBOX;
  }
  const [lamin, lomin, lamax, lomax] = parts;
  if (
    lamin === undefined ||
    lomin === undefined ||
    lamax === undefined ||
    lomax === undefined ||
    lamin >= lamax ||
    lomin >= lomax ||
    lamin < -90 ||
    lamax > 90 ||
    lomin < -180 ||
    lomax > 180
  ) {
    return DEFAULT_BBOX;
  }
  return { lamin, lomin, lamax, lomax };
}

export function positionTtlSec(raw: string | undefined): number {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return 900;
  return Math.min(3600, Math.max(60, Math.round(value)));
}

export function hubRadiusKm(raw: string | undefined): number {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return 200;
  return Math.min(800, Math.max(20, value));
}
