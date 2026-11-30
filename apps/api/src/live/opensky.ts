import type { BBox } from './live-config';
import { parseStateRow, retryAfterSec, type RawState } from './enrich';
import type { FetchStatesResult } from './poller';
import type { RegistryHit } from './enrich';

const TOKEN_URL =
  'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token';
const API_ROOT = 'https://opensky-network.org/api';
const TOKEN_MARGIN_SEC = 30;

export class OpenSkyStates {
  private token: string | null = null;
  private expiresAtMs = 0;
  metadataCooldownUntil = 0;

  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
  ) {}

  async fetchStates(
    bbox: BBox,
    signal?: AbortSignal,
  ): Promise<FetchStatesResult> {
    try {
      const first = await this.authorized(bbox, signal, false);
      if (first !== 'unauthorized') return first;
      const second = await this.authorized(bbox, signal, true);
      if (second === 'unauthorized') {
        return {
          ok: false,
          kind: 'error',
          retryAfterSec: null,
          message: 'OpenSky rejected the access token',
        };
      }
      return second;
    } catch (error) {
      return {
        ok: false,
        kind: 'error',
        retryAfterSec: null,
        message:
          error instanceof Error ? error.message : 'OpenSky request failed',
      };
    }
  }

  async metadata(
    icao24: string,
    signal?: AbortSignal,
  ): Promise<RegistryHit | null | 'rate_limited'> {
    if (Date.now() < this.metadataCooldownUntil) return 'rate_limited';
    try {
      const token = await this.bearer(signal);
      const response = await fetch(
        `${API_ROOT}/metadata/aircraft/icao/${encodeURIComponent(icao24.toLowerCase())}`,
        { headers: { Authorization: `Bearer ${token}` }, signal },
      );
      if (response.status === 429) {
        const wait = retryAfterSec(response.headers) ?? 600;
        this.metadataCooldownUntil = Date.now() + wait * 1000;
        return 'rate_limited';
      }
      if (response.status === 404) return null;
      if (!response.ok) return null;
      const body: unknown = await response.json();
      if (!body || typeof body !== 'object') return null;
      const record = body as Record<string, unknown>;
      const icaoType = text(record.typecode) ?? text(record.icaoAircraftType);
      return {
        icaoType: icaoType?.toUpperCase() ?? null,
        model: text(record.model),
        operator: text(record.operator),
      };
    } catch {
      return null;
    }
  }

  private async authorized(
    bbox: BBox,
    signal: AbortSignal | undefined,
    forceToken: boolean,
  ): Promise<FetchStatesResult | 'unauthorized'> {
    if (forceToken) this.token = null;
    const token = await this.bearer(signal);
    const url = new URL(`${API_ROOT}/states/all`);
    url.searchParams.set('lamin', String(bbox.lamin));
    url.searchParams.set('lomin', String(bbox.lomin));
    url.searchParams.set('lamax', String(bbox.lamax));
    url.searchParams.set('lomax', String(bbox.lomax));
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'User-Agent': 'CargoLift/0.1',
      },
      signal,
    });
    if (response.status === 401 && !forceToken) return 'unauthorized';
    return readStates(response);
  }

  private async bearer(signal?: AbortSignal): Promise<string> {
    if (this.token && Date.now() < this.expiresAtMs) return this.token;
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: this.clientId,
      client_secret: this.clientSecret,
    });
    const response = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal,
    });
    if (!response.ok) {
      throw new Error(`OpenSky token request returned ${response.status}`);
    }
    const payload: unknown = await response.json();
    if (
      !payload ||
      typeof payload !== 'object' ||
      typeof (payload as { access_token?: unknown }).access_token !== 'string'
    ) {
      throw new Error('OpenSky token response had no access_token');
    }
    const token = (payload as { access_token: string }).access_token;
    const expiresIn =
      typeof (payload as { expires_in?: unknown }).expires_in === 'number'
        ? (payload as { expires_in: number }).expires_in
        : 1800;
    this.token = token;
    this.expiresAtMs =
      Date.now() + Math.max(60, expiresIn - TOKEN_MARGIN_SEC) * 1000;
    return token;
  }
}

async function readStates(response: Response): Promise<FetchStatesResult> {
  if (response.status === 429) {
    return {
      ok: false,
      kind: 'rate_limit',
      retryAfterSec: retryAfterSec(response.headers),
      message: 'OpenSky returned 429',
    };
  }
  if (!response.ok) {
    return {
      ok: false,
      kind: 'error',
      retryAfterSec: null,
      message: `OpenSky returned ${response.status}`,
    };
  }
  const payload: unknown = await response.json();
  const time =
    payload &&
    typeof payload === 'object' &&
    typeof (payload as { time?: unknown }).time === 'number'
      ? (payload as { time: number }).time
      : Math.floor(Date.now() / 1000);
  const rows =
    payload && typeof payload === 'object'
      ? (payload as { states?: unknown }).states
      : null;
  const states: RawState[] = [];
  if (Array.isArray(rows)) {
    for (const row of rows) {
      const parsed = parseStateRow(row);
      if (parsed) states.push(parsed);
    }
  }
  return { ok: true, time, states };
}

function text(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed || null;
}
