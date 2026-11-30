import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { loadClassifyTables } from './classify';
import { enrichState, isDisplayable, type LiveSnapshot } from './enrich';
import { loadHubs } from './hubs';
import {
  hubRadiusKm,
  liveMode,
  parseBbox,
  pollIntervalSec,
  positionTtlSec,
} from './live-config';
import { OpenSkyStates } from './opensky';
import { repoRoot } from './paths';
import { LivePoller } from './poller';
import { LiveRegistry } from './registry';
import { loadReplaySeeds, projectReplay } from './replay';

const METADATA_LOOKUPS_PER_POLL = 8;

@Injectable()
export class LiveService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LiveService.name);
  private poller!: LivePoller;
  private readonly abort = new AbortController();

  constructor(private readonly registry: LiveRegistry) {}

  onModuleInit() {
    const env = process.env;
    const mode = liveMode(env);
    const root = repoRoot();
    const tables = loadClassifyTables(root);
    const hubs = loadHubs(root);
    const seeds = loadReplaySeeds(root);
    const bbox = parseBbox(env.LIVE_BBOX);
    const intervalSec = pollIntervalSec(env.LIVE_POLL_INTERVAL_SEC, (message) =>
      this.logger.warn(message),
    );
    const ttlSec = positionTtlSec(env.LIVE_POSITION_TTL_SEC);
    const radiusKm = hubRadiusKm(env.LIVE_HUB_RADIUS_KM);
    const clientId = (env.OPENSKY_CLIENT_ID ?? '').trim();
    const clientSecret = (env.OPENSKY_CLIENT_SECRET ?? '').trim();
    const opensky =
      mode.source === 'live' ? new OpenSkyStates(clientId, clientSecret) : null;
    this.logger.log(
      mode.source === 'live'
        ? 'Live map will poll OpenSky while a browser is connected.'
        : `Live map is in replay. ${mode.reason}`,
    );
    this.poller = new LivePoller({
      now: () => Date.now(),
      schedule: (delay, fn) => {
        const timer = setTimeout(() => {
          void Promise.resolve()
            .then(fn)
            .catch((error: unknown) => {
              const message = error instanceof Error ? error.message : 'error';
              this.logger.warn(`Live poll timer failed. ${message}`);
            });
        }, delay);
        return () => clearTimeout(timer);
      },
      fetchStates: () => {
        if (!opensky) {
          return Promise.resolve({
            ok: false as const,
            kind: 'error' as const,
            retryAfterSec: null,
            message: 'OpenSky is not configured.',
          });
        }
        return opensky.fetchStates(bbox, this.abort.signal);
      },
      enrich: async (states) => {
        const nowSec = Date.now() / 1000;
        const visible = states.filter((state) =>
          isDisplayable(state, nowSec, ttlSec),
        );
        const { found, missing } = await this.registry.lookup(
          visible.map((state) => state.icao24),
        );
        if (opensky) {
          for (const id of missing.slice(0, METADATA_LOOKUPS_PER_POLL)) {
            const hit = await opensky.metadata(id, this.abort.signal);
            if (hit === 'rate_limited') break;
            this.registry.remember(id, hit);
            if (hit) found.set(id, hit);
          }
        }
        return visible.flatMap((state) => {
          const aircraft = enrichState(
            state,
            found.get(state.icao24) ?? null,
            tables,
            hubs,
            radiusKm,
          );
          return aircraft ? [aircraft] : [];
        });
      },
      replay: (nowSec) =>
        projectReplay(seeds, nowSec, 0, tables, hubs, radiusKm),
      source: mode.source,
      reason: mode.reason,
      intervalSec,
      ttlSec,
      log: (message) => this.logger.log(message),
      warn: (message) => this.logger.warn(message),
    });
  }

  onModuleDestroy() {
    this.abort.abort();
    this.poller?.stop();
  }

  current(): LiveSnapshot {
    return this.poller.current();
  }

  subscribe(listener: (snapshot: LiveSnapshot) => void): () => void {
    return this.poller.subscribe(listener);
  }
}
