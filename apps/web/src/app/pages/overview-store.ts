import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { Api } from '../core/api';
import { Auth } from '../core/auth';
import { kg, kgCompact } from '../split';
import { CHART_COLORS, liftChart } from '../ui/chart-theme';
import {
  FALLBACK_CAVEAT,
  HUBS,
  LANES,
  RECENT_ALERTS,
  STALE_MS,
  type AlertEvent,
  type Coverage,
  type HubTrend,
  type Quality,
  type RoutePayload,
  type RouteResponse,
  type TrendResponse,
  asRows,
  buildLanes,
  errorMessage,
  formatDay,
  formatTimestamp,
  num,
  showFlightCounts,
  summarizeLift,
  uniquePeriods,
} from './overview-model';

@Injectable()
export class OverviewStore {
  private readonly api = inject(Api);
  private readonly auth = inject(Auth);
  private started = false;
  private alertRequest = 0;

  readonly coverage = signal<Coverage | null>(null);
  readonly quality = signal<Quality | null>(null);
  readonly hubs = signal<HubTrend[]>([]);
  private readonly routeResults = signal<RoutePayload[]>([]);
  readonly alerts = signal<AlertEvent[]>([]);

  readonly coverageLoading = signal(true);
  readonly qualityLoading = signal(true);
  readonly trendsLoading = signal(true);
  readonly lanesLoading = signal(true);
  readonly alertsPhase = signal<'pending' | 'signed-out' | 'ready' | 'error'>('pending');

  readonly coverageError = signal('');
  readonly qualityError = signal('');
  readonly trendsError = signal('');
  readonly lanesError = signal('');
  readonly alertsError = signal('');
  readonly stale = signal(false);
  readonly topRoutes = signal<TopRouteRow[]>([]);
  readonly callsigns = signal<CallsignRow[]>([]);
  readonly extrasLoading = signal(true);
  readonly extrasError = signal('');

  readonly airports = computed(() => this.coverage()?.in_scope_airports ?? []);
  readonly issues = computed(() => this.quality()?.issues ?? []);
  readonly lanes = computed(() => buildLanes(this.routeResults()));
  readonly recentAlerts = computed(() => this.alerts().slice(0, RECENT_ALERTS));
  readonly showingFlights = computed(() => showFlightCounts(this.hubs()));
  private readonly liftSummary = computed(() => summarizeLift(this.hubs()));
  private readonly flightSummary = computed(() => summarizeLift(this.hubs(), 'flight_count'));

  readonly pageDescription = computed(() => {
    const base = 'Estimated departing air-cargo lift for Hong Kong, Kuala Lumpur, and Singapore.';
    if (this.coverageLoading() || this.coverageError()) return base;
    const when = this.coverage()?.last_successful_run?.finished_at;
    if (!when) return `${base} No successful run yet.`;
    return `${base} Last updated ${formatTimestamp(when)}.`;
  });

  readonly caveat = computed(() => this.coverage()?.disclaimer?.trim() || FALLBACK_CAVEAT);
  readonly lastRunLabel = computed(() => formatTimestamp(this.coverage()?.last_successful_run?.finished_at));
  readonly runSource = computed(() => this.coverage()?.last_successful_run?.source ?? '');
  readonly runFailed = computed(() => this.quality()?.run?.status === 'failed');
  readonly failedNotes = computed(() => this.quality()?.run?.notes?.trim() || 'The latest pipeline run failed.');

  readonly liftValue = computed(() => {
    const summary = this.activeSummary();
    if (summary.latestKg === null) return null;
    return this.showingFlights() ? kg(summary.latestKg) : kgCompact(summary.latestKg, false);
  });
  readonly liftDelta = computed(() => this.activeSummary().delta);
  readonly liftHint = computed(() => {
    const summary = this.activeSummary();
    if (summary.latestKg === null) return 'HKG, KUL, and SIN, departing only';
    const parts = [`Week of ${formatDay(summary.week ?? '')}`, 'HKG, KUL, and SIN'];
    if (this.showingFlights()) parts.push('Payload was not sourced');
    else if (summary.previousKg === 0) parts.push('Previous week was 0 kg');
    return parts.join(' · ');
  });

  readonly liftOptions = computed(() => {
    const hubs = this.hubs();
    const periods = uniquePeriods(hubs.map((hub) => hub.rows));
    if (!periods.length) return null;
    const flights = this.showingFlights();
    return liftChart({
      categories: periods.map((period) => formatDay(period)),
      xAxisName: 'Week',
      yAxisName: flights ? 'Departing flights' : 'Departing lift (kg)',
      measure: flights ? 'count' : 'kg',
      series: hubs.map((hub) => ({
        name: hub.iata,
        color: hub.color,
        data: periods.map((period) => {
          const rows = hub.rows.filter((row) => row.period_start === period);
          if (!rows.length) return null;
          const field = flights ? 'flight_count' : 'estimated_payload_kg_sum';
          return rows.reduce((sum, row) => sum + row[field], 0);
        }),
      })),
    });
  });

  readonly alertsValue = computed(() => {
    const phase = this.alertsPhase();
    if (phase === 'signed-out') return 'Sign in';
    if (phase === 'ready') return kg(this.alerts().filter((alert) => alert.status === 'open').length);
    return null;
  });
  readonly alertsHint = computed(() => {
    const phase = this.alertsPhase();
    if (phase === 'signed-out') return 'Sign in to view alerts';
    if (phase === 'ready') return 'Open alerts';
    if (phase === 'error') return 'Could not load alerts';
    return '';
  });

  readonly recordsValue = computed(() => {
    const loaded = this.quality()?.run?.loaded;
    if (loaded === undefined || loaded === null) return null;
    return kg(num(loaded));
  });
  readonly recordsHint = computed(() => {
    if (this.qualityLoading() || this.qualityError()) return '';
    const run = this.quality()?.run;
    if (!run) return 'No pipeline run yet';
    if (run.status === 'failed') return 'Latest run failed';
    return '';
  });

  constructor() {
    effect(() => {
      if (!this.api.ready()) return;
      untracked(() => {
        if (this.started) return;
        this.started = true;
        void this.loadPublic();
      });
    });

    effect(() => {
      if (!this.auth.ready()) return;
      const signedIn = this.auth.user() !== null;
      untracked(() => {
        if (!signedIn) {
          this.alertRequest += 1;
          this.alerts.set([]);
          this.alertsError.set('');
          this.alertsPhase.set('signed-out');
          return;
        }
        void this.loadAlerts();
      });
    });
  }

  private activeSummary() {
    return this.showingFlights() ? this.flightSummary() : this.liftSummary();
  }

  private async loadPublic() {
    await Promise.all([this.loadCoverage(), this.loadQuality(), this.loadTrends(), this.loadLanes(), this.loadExtras()]);
  }

  private async loadCoverage() {
    this.coverageLoading.set(true);
    this.coverageError.set('');
    try {
      const coverage = await this.api.get<Coverage>('/meta/coverage');
      this.coverage.set(coverage);
      const finished = coverage.last_successful_run?.finished_at;
      if (finished) {
        const age = Date.now() - new Date(finished).getTime();
        this.stale.set(age > STALE_MS);
      } else {
        this.stale.set(false);
      }
    } catch (error) {
      this.coverageError.set(errorMessage(error, 'Could not load coverage.'));
      this.stale.set(false);
    } finally {
      this.coverageLoading.set(false);
    }
  }

  private async loadQuality() {
    this.qualityLoading.set(true);
    this.qualityError.set('');
    try {
      this.quality.set(await this.api.get<Quality>('/quality/latest'));
    } catch (error) {
      this.qualityError.set(errorMessage(error, 'Could not load run quality.'));
    } finally {
      this.qualityLoading.set(false);
    }
  }

  private async loadTrends() {
    this.trendsLoading.set(true);
    this.trendsError.set('');
    try {
      const settled = await Promise.allSettled(
        HUBS.map((hub) =>
          this.api
            .get<TrendResponse>(`/capacity/trends?scope_type=airport&scope_key=${hub.icao}&grain=week`)
            .then((body) => ({ hub, body })),
        ),
      );
      let failed = 0;
      const hubs: HubTrend[] = settled.map((result, index) => {
        const hub = HUBS[index];
        if (result.status === 'rejected' || !hub) {
          failed += result.status === 'rejected' ? 1 : 0;
          return { icao: hub?.icao ?? '', iata: hub?.iata ?? '', color: hub?.color ?? CHART_COLORS.freighter, rows: [] };
        }
        const body = result.value.body;
        const rows = body.in_scope === false ? [] : asRows(body.rows);
        return { icao: hub.icao, iata: hub.iata, color: hub.color, rows };
      });
      this.hubs.set(hubs);
      if (failed) {
        this.trendsError.set(failed === HUBS.length ? 'Could not load airport trends.' : 'Some airport trends could not be loaded.');
      }
    } catch (error) {
      this.hubs.set(HUBS.map((hub) => ({ icao: hub.icao, iata: hub.iata, color: hub.color, rows: [] })));
      this.trendsError.set(errorMessage(error, 'Could not load airport trends.'));
    } finally {
      this.trendsLoading.set(false);
    }
  }

  private async loadLanes() {
    this.lanesLoading.set(true);
    this.lanesError.set('');
    try {
      const settled = await Promise.allSettled(
        LANES.map(([origin, dest]) =>
          this.api
            .get<RouteResponse>(`/capacity/routes?origin=${origin}&dest=${dest}&grain=week`)
            .then((body) => ({ origin, dest, body })),
        ),
      );
      let failed = 0;
      const routes: RoutePayload[] = [];
      for (const result of settled) {
        if (result.status === 'rejected') {
          failed += 1;
          continue;
        }
        const { origin, dest, body } = result.value;
        routes.push({ origin, dest, rows: body.in_scope === false ? [] : asRows(body.rows) });
      }
      this.routeResults.set(routes);
      if (failed) {
        this.lanesError.set(failed === LANES.length ? 'Could not load lanes.' : 'Some lanes could not be loaded.');
      }
    } catch (error) {
      this.routeResults.set([]);
      this.lanesError.set(errorMessage(error, 'Could not load lanes.'));
    } finally {
      this.lanesLoading.set(false);
    }
  }

  private async loadExtras() {
    this.extrasLoading.set(true);
    this.extrasError.set('');
    try {
      const [routes, callsigns] = await Promise.all([
        this.api.get<{ routes: TopRouteRow[] }>('/capacity/top-routes?metric=flight_count&limit=8'),
        this.api.get<{ callsigns: CallsignRow[] }>('/flights/callsigns?limit=8'),
      ]);
      this.topRoutes.set(routes.routes ?? []);
      this.callsigns.set(callsigns.callsigns ?? []);
    } catch (error) {
      this.extrasError.set(errorMessage(error, 'Could not load route and callsign counts.'));
    } finally {
      this.extrasLoading.set(false);
    }
  }

  private async loadAlerts() {
    const request = ++this.alertRequest;
    this.alertsPhase.set('pending');
    this.alertsError.set('');
    try {
      const result = await this.api.get<{ alerts: AlertEvent[] }>('/alerts');
      if (request !== this.alertRequest || !this.auth.user()) return;
      this.alerts.set(result.alerts ?? []);
      this.alertsPhase.set('ready');
    } catch (error) {
      if (request !== this.alertRequest || !this.auth.user()) return;
      this.alerts.set([]);
      this.alertsError.set(errorMessage(error, 'Could not load alerts.'));
      this.alertsPhase.set('error');
    }
  }
}

export interface TopRouteRow {
  origin_icao: string;
  dest_icao: string;
  flight_count: number;
  estimated_payload_kg_sum: number;
}

export interface CallsignRow {
  prefix: string;
  flights: number;
}
