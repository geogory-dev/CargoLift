import type { LiveAircraft, RawState } from './enrich';
import {
  LivePoller,
  nextDelaySec,
  type FetchStatesResult,
  type LiveDeps,
} from './poller';

class ManualClock {
  nowMs = 1_700_000_000_000;
  private items: {
    at: number;
    fn: () => void | Promise<void>;
    cancelled: boolean;
  }[] = [];

  now(): number {
    return this.nowMs;
  }

  schedule(delayMs: number, fn: () => void | Promise<void>): () => void {
    const item = { at: this.nowMs + delayMs, fn, cancelled: false };
    this.items.push(item);
    return () => {
      item.cancelled = true;
    };
  }

  async advance(ms: number): Promise<void> {
    const target = this.nowMs + ms;
    for (;;) {
      const next = this.items
        .filter((item) => !item.cancelled && item.at <= target)
        .sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      this.nowMs = next.at;
      next.cancelled = true;
      await next.fn();
    }
    this.nowMs = target;
  }
}

const aircraft: LiveAircraft = {
  icao24: 'aa0001',
  callsign: 'UPS123',
  origin_country: 'United States',
  latitude: 3.1,
  longitude: 101.9,
  baro_altitude_m: 10000,
  on_ground: false,
  velocity_ms: 240,
  true_track_deg: 45,
  time_position: 1_700_000_000,
  last_contact: 1_700_000_000,
  icao_type: 'B77L',
  model: '777F',
  operator: 'UPS',
  body_category: 'freighter',
  estimated_payload_kg: 107_000,
  quality_flags: [],
  hub: 'KUL',
};

function state(): RawState {
  return {
    icao24: 'aa0001',
    callsign: 'UPS123',
    originCountry: 'United States',
    timePosition: 1_700_000_000,
    lastContact: 1_700_000_000,
    longitude: 101.9,
    latitude: 3.1,
    baroAltitude: 10000,
    onGround: false,
    velocity: 240,
    trueTrack: 45,
    verticalRate: 0,
    category: 6,
  };
}

function setup(source: 'live' | 'replay' = 'live') {
  const clock = new ManualClock();
  const warnings: string[] = [];
  const fetchStates = jest.fn<Promise<FetchStatesResult>, []>();
  const deps: LiveDeps = {
    now: () => clock.now(),
    schedule: (delay, fn) => clock.schedule(delay, fn),
    fetchStates,
    enrich: (states) =>
      Promise.resolve(
        states.map(() => ({
          ...aircraft,
          last_contact: Math.floor(clock.now() / 1000),
        })),
      ),
    replay: () => [
      { ...aircraft, last_contact: Math.floor(clock.now() / 1000) },
    ],
    source,
    reason: source === 'replay' ? 'terms closed' : null,
    intervalSec: 300,
    ttlSec: 900,
    log: () => undefined,
    warn: (message) => warnings.push(message),
  };
  return { clock, fetchStates, warnings, poller: new LivePoller(deps) };
}

describe('nextDelaySec', () => {
  it('honours a rate-limit hint and otherwise backs off', () => {
    expect(
      nextDelaySec({
        ok: false,
        intervalSec: 300,
        consecutiveFailures: 1,
        retryAfterSec: 120,
      }),
    ).toBe(120);
    expect(
      nextDelaySec({
        ok: false,
        intervalSec: 300,
        consecutiveFailures: 1,
        retryAfterSec: null,
      }),
    ).toBe(600);
    expect(
      nextDelaySec({
        ok: false,
        intervalSec: 300,
        consecutiveFailures: 4,
        retryAfterSec: null,
      }),
    ).toBe(3600);
    expect(
      nextDelaySec({
        ok: true,
        intervalSec: 300,
        consecutiveFailures: 3,
        retryAfterSec: null,
      }),
    ).toBe(300);
  });
});

describe('LivePoller', () => {
  it('does not call OpenSky while nobody is listening', async () => {
    const { clock, fetchStates } = setup();
    await clock.advance(3_600_000);
    expect(fetchStates).not.toHaveBeenCalled();
  });

  it('polls immediately when the first client connects and the cache is stale', async () => {
    const { fetchStates, poller } = setup();
    fetchStates.mockResolvedValue({
      ok: true,
      time: 1_700_000_000,
      states: [state()],
    });
    const seen: number[] = [];
    poller.subscribe((snapshot) => seen.push(snapshot.aircraft.length));
    await Promise.resolve();
    await Promise.resolve();
    expect(fetchStates).toHaveBeenCalledTimes(1);
    expect(seen.at(-1)).toBe(1);
    expect(poller.current().source).toBe('live');
  });

  it('serves the cached snapshot when it is still inside the interval', async () => {
    const { clock, fetchStates, poller } = setup();
    fetchStates.mockResolvedValue({
      ok: true,
      time: 1_700_000_000,
      states: [state()],
    });
    const stop = poller.subscribe(() => undefined);
    await Promise.resolve();
    await Promise.resolve();
    stop();
    await clock.advance(10_000);
    poller.subscribe(() => undefined);
    await Promise.resolve();
    expect(fetchStates).toHaveBeenCalledTimes(1);
    expect(poller.current().aircraft).toHaveLength(1);
  });

  it('backs off after a 429 and keeps the last aircraft', async () => {
    const { clock, fetchStates, warnings, poller } = setup();
    fetchStates
      .mockResolvedValueOnce({
        ok: true,
        time: 1_700_000_000,
        states: [state()],
      })
      .mockResolvedValueOnce({
        ok: false,
        kind: 'rate_limit',
        retryAfterSec: 120,
        message: '429',
      });
    poller.subscribe(() => undefined);
    await Promise.resolve();
    await Promise.resolve();
    await clock.advance(300_000);
    expect(fetchStates).toHaveBeenCalledTimes(2);
    expect(poller.current().aircraft).toHaveLength(1);
    expect(poller.current().stale).toBe(true);
    expect(warnings[0]).toContain('429');
    await clock.advance(119_000);
    expect(fetchStates).toHaveBeenCalledTimes(2);
    await clock.advance(1_000);
    expect(fetchStates).toHaveBeenCalledTimes(3);
  });

  it('stops scheduling when the last client leaves', async () => {
    const { clock, fetchStates, poller } = setup();
    fetchStates.mockResolvedValue({
      ok: true,
      time: 1_700_000_000,
      states: [state()],
    });
    const stop = poller.subscribe(() => undefined);
    await Promise.resolve();
    await Promise.resolve();
    stop();
    await clock.advance(3_600_000);
    expect(fetchStates).toHaveBeenCalledTimes(1);
  });

  it('plays the fixture and does not call OpenSky in replay mode', async () => {
    const { fetchStates, poller } = setup('replay');
    poller.subscribe(() => undefined);
    await Promise.resolve();
    expect(fetchStates).not.toHaveBeenCalled();
    expect(poller.current()).toMatchObject({
      source: 'replay',
      reason: 'terms closed',
    });
    expect(poller.current().aircraft[0]?.callsign).toBe('UPS123');
  });
});
