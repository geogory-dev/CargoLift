import type { LiveAircraft, LiveSnapshot, RawState } from './enrich';
import type { LiveSource } from './live-config';

export interface FetchOk {
  ok: true;
  time: number;
  states: RawState[];
}

export interface FetchErr {
  ok: false;
  kind: 'rate_limit' | 'error';
  retryAfterSec: number | null;
  message: string;
}

export type FetchStatesResult = FetchOk | FetchErr;

export interface LiveDeps {
  now(): number;
  schedule(delayMs: number, fn: () => void | Promise<void>): () => void;
  fetchStates(): Promise<FetchStatesResult>;
  enrich(states: RawState[], openskyTime: number): Promise<LiveAircraft[]>;
  replay(nowSec: number): LiveAircraft[];
  source: LiveSource;
  reason: string | null;
  intervalSec: number;
  ttlSec: number;
  log(message: string): void;
  warn(message: string): void;
}

/**
 * Wait out a 429, otherwise double the interval on each consecutive failure.
 * Never tighter than 30 seconds, and never longer than an hour.
 */
export function nextDelaySec(input: {
  ok: boolean;
  intervalSec: number;
  consecutiveFailures: number;
  retryAfterSec: number | null;
}): number {
  if (input.ok) return input.intervalSec;
  if (input.retryAfterSec !== null) {
    return Math.min(3600, Math.max(30, input.retryAfterSec));
  }
  const scaled =
    input.intervalSec *
    2 ** Math.min(Math.max(input.consecutiveFailures, 1), 4);
  return Math.min(3600, Math.max(input.intervalSec, scaled));
}

export function snapshotAgeMs(
  generatedAtMs: number | null,
  nowMs: number,
): number {
  if (generatedAtMs === null) return Number.POSITIVE_INFINITY;
  return Math.max(0, nowMs - generatedAtMs);
}

export class LivePoller {
  private clients = 0;
  private cancel: (() => void) | null = null;
  private generation = 0;
  private running = false;
  private failures = 0;
  private closed = false;
  private snapshot: LiveSnapshot | null = null;
  private generatedAtMs: number | null = null;
  private readonly listeners = new Set<(snapshot: LiveSnapshot) => void>();

  constructor(private readonly deps: LiveDeps) {}

  current(): LiveSnapshot {
    if (!this.snapshot && this.deps.source === 'replay') {
      this.store(this.deps.replay(this.deps.now() / 1000), false);
    }
    return this.publicSnapshot();
  }

  subscribe(listener: (snapshot: LiveSnapshot) => void): () => void {
    this.listeners.add(listener);
    this.clients += 1;
    if (this.snapshot) listener(this.publicSnapshot());
    if (this.clients === 1) void this.onFirstClient();
    return () => {
      this.listeners.delete(listener);
      this.clients = Math.max(0, this.clients - 1);
      if (this.clients === 0) this.stopTimer();
    };
  }

  stop(): void {
    this.closed = true;
    this.stopTimer();
  }

  private async onFirstClient(): Promise<void> {
    const age = snapshotAgeMs(this.generatedAtMs, this.deps.now());
    const intervalMs = this.deps.intervalSec * 1000;
    if (age >= intervalMs) {
      await this.poll();
      return;
    }
    this.arm(intervalMs - age);
  }

  private stopTimer(): void {
    this.generation += 1;
    this.cancel?.();
    this.cancel = null;
  }

  private arm(delayMs: number): void {
    if (this.closed || this.clients === 0) return;
    this.cancel?.();
    const generation = this.generation;
    this.cancel = this.deps.schedule(delayMs, () => {
      if (generation !== this.generation || this.clients === 0 || this.closed) {
        return;
      }
      return this.poll();
    });
  }

  private async poll(): Promise<void> {
    if (this.running || this.closed || this.clients === 0) return;
    this.running = true;
    try {
      if (this.deps.source === 'replay') {
        this.failures = 0;
        this.store(this.deps.replay(this.deps.now() / 1000), false);
        this.publish();
        this.arm(this.deps.intervalSec * 1000);
        return;
      }
      const result = await this.deps.fetchStates();
      if (this.closed) return;
      if (!result.ok) {
        this.failures += 1;
        if (this.snapshot) this.snapshot = { ...this.snapshot, stale: true };
        const delay = nextDelaySec({
          ok: false,
          intervalSec: this.deps.intervalSec,
          consecutiveFailures: this.failures,
          retryAfterSec: result.retryAfterSec,
        });
        this.deps.warn(
          `OpenSky poll failed (${result.kind}). ${result.message} Next try in ${delay}s. Keeping the last snapshot.`,
        );
        this.publish();
        this.arm(delay * 1000);
        return;
      }
      const aircraft = await this.deps.enrich(result.states, result.time);
      if (this.closed) return;
      this.failures = 0;
      this.store(aircraft, false);
      this.deps.log(`OpenSky snapshot stored (${aircraft.length} aircraft).`);
      this.publish();
      this.arm(this.deps.intervalSec * 1000);
    } catch (error) {
      if (this.closed) return;
      this.failures += 1;
      const delay = nextDelaySec({
        ok: false,
        intervalSec: this.deps.intervalSec,
        consecutiveFailures: this.failures,
        retryAfterSec: null,
      });
      const message = error instanceof Error ? error.message : 'error';
      this.deps.warn(
        `OpenSky poll failed (error). ${message} Next try in ${delay}s. Keeping the last snapshot.`,
      );
      if (this.snapshot) this.snapshot = { ...this.snapshot, stale: true };
      this.publish();
      this.arm(delay * 1000);
    } finally {
      this.running = false;
    }
  }

  private store(aircraft: LiveAircraft[], stale: boolean): void {
    const now = this.deps.now();
    this.generatedAtMs = now;
    this.snapshot = {
      source: this.deps.source,
      reason: this.deps.reason,
      generated_at: Math.floor(now / 1000),
      poll_interval_sec: this.deps.intervalSec,
      stale,
      aircraft: aircraft.filter(
        (item) => now / 1000 - item.last_contact <= this.deps.ttlSec,
      ),
    };
  }

  private publicSnapshot(): LiveSnapshot {
    if (!this.snapshot) {
      return {
        source: this.deps.source,
        reason:
          this.deps.reason ??
          'No snapshot yet. Polling starts when a client connects.',
        generated_at: 0,
        poll_interval_sec: this.deps.intervalSec,
        stale: false,
        aircraft: [],
      };
    }
    const nowSec = this.deps.now() / 1000;
    return {
      ...this.snapshot,
      aircraft: this.snapshot.aircraft.filter(
        (item) => nowSec - item.last_contact <= this.deps.ttlSec,
      ),
    };
  }

  private publish(): void {
    if (!this.snapshot) return;
    const snapshot = this.publicSnapshot();
    for (const listener of this.listeners) listener(snapshot);
  }
}
