import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgxEchartsDirective } from 'ngx-echarts';
import { chartProviders } from '../ui/charts';
import { Api } from '../core/api';
import { Auth } from '../core/auth';
import { RollupRow, kg, kgCompact } from '../split';
import { Badge, BadgeTone } from '../ui/badge';
import { Card } from '../ui/card';
import { CHART_COLORS, liftChart } from '../ui/chart-theme';
import { DataTable, DataTableCell, TableColumn } from '../ui/data-table';
import { EmptyState } from '../ui/empty-state';
import { InlineAlert } from '../ui/inline-alert';
import { KpiCard } from '../ui/kpi-card';

const STALE_MS = 8 * 24 * 60 * 60 * 1000;
const RECENT_ALERTS = 5;

const FALLBACK_CAVEAT =
  'Figures are estimates from sourced aircraft payload assumptions, not weighed cargo. Kilogram totals exclude flights with no sourced payload.';

/** HKG, KUL, SIN. Colours are the chart theme, one per airport. */
const HUBS = [
  { icao: 'VHHH', iata: 'HKG', color: CHART_COLORS.freighter },
  { icao: 'WMKK', iata: 'KUL', color: CHART_COLORS.belly },
  { icao: 'WSSS', iata: 'SIN', color: CHART_COLORS.unknown },
] as const;

/** Directed hub-to-hub lanes. Order is the pair list, not a ranking. */
const LANES: ReadonlyArray<readonly [string, string]> = [
  ['WMKK', 'WSSS'],
  ['WMKK', 'VHHH'],
  ['WSSS', 'WMKK'],
  ['WSSS', 'VHHH'],
  ['VHHH', 'WMKK'],
  ['VHHH', 'WSSS'],
];

interface CoverageAirport {
  icao: string;
  iata: string;
  name: string;
  city: string;
}

interface CoverageRun {
  finished_at: string | null;
  status: string;
  source: string;
}

interface Coverage {
  in_scope_airports: CoverageAirport[];
  lookback_days: number;
  last_successful_run: CoverageRun | null;
  disclaimer?: string;
}

interface QualityRun {
  status: string;
  started_at: string;
  finished_at: string | null;
  rows_in: number;
  loaded: number;
  rejected: number;
  flagged: number;
  notes: string | null;
  source: string;
}

interface QualityIssue {
  issue_code: string;
  severity: string;
  count: number;
}

interface Quality {
  run: QualityRun | null;
  issues: QualityIssue[];
}

interface TrendResponse {
  in_scope?: boolean;
  rows?: RollupRow[];
}

interface RouteResponse {
  in_scope?: boolean;
  rows?: RollupRow[];
}

interface HubTrend {
  icao: string;
  iata: string;
  color: string;
  rows: RollupRow[];
}

interface RoutePayload {
  origin: string;
  dest: string;
  rows: RollupRow[];
}

interface LaneRow {
  id: string;
  lane: string;
  period: string;
  flights: number;
  kg: number;
}

interface AlertEvent {
  id: string;
  name: string;
  scope_key: string;
  period_start: string;
  previous_value: number;
  current_value: number;
  change_pct: number;
  message: string;
  status: string;
}

interface LiftSummary {
  latestKg: number | null;
  previousKg: number | null;
  delta: number | null;
  week: string | null;
}

@Component({
  selector: 'app-overview',
  imports: [
    RouterLink,
    NgxEchartsDirective,
    KpiCard,
    Card,
    DataTable,
    DataTableCell,
    Badge,
    InlineAlert,
    EmptyState,
  ],
  providers: chartProviders,
  template: `
    <header class="page-header">
      <div>
        <h1 class="page-title">Overview</h1>
        <p class="page-description">{{ pageDescription() }}</p>
        @if (stale()) {
          <p class="page-description">The last successful run is more than 8 days old.</p>
        }
      </div>
    </header>

    <div class="grid-kpi">
      <app-kpi-card
        label="Estimated departing lift, latest week"
        [value]="liftValue()"
        unit="kg"
        [delta]="liftDelta()"
        deltaLabel="vs previous week"
        [hint]="liftHint()"
        [loading]="trendsLoading()"
      />
      <app-kpi-card
        label="Active alerts"
        [value]="alertsValue()"
        [hint]="alertsHint()"
        [loading]="alertsPhase() === 'pending'"
      />
      <app-kpi-card
        label="Records loaded"
        [value]="recordsValue()"
        [hint]="recordsHint()"
        [loading]="qualityLoading()"
      />
    </div>

    <app-card
      heading="Weekly departing lift by airport"
      description="One series per airport: HKG, KUL, and SIN. Colours mark the airport. Each value sums departing kilograms across freighter, belly, and unknown."
    >
      <div class="stack">
        @if (trendsError()) {
          <app-inline-alert tone="error">{{ trendsError() }}</app-inline-alert>
        }
        @if (trendsLoading()) {
          <div class="skeleton chart-skeleton" aria-hidden="true"></div>
          <span class="sr-only">Loading</span>
        } @else if (liftOptions(); as options) {
          <div echarts [options]="options" class="chart"></div>
        } @else {
          <app-empty message="No weekly departing lift for these airports yet." />
        }
      </div>
    </app-card>

    <div class="stack">
      @if (lanesError()) {
        <app-inline-alert tone="error">{{ lanesError() }}</app-inline-alert>
      }
      <app-card
        heading="Lanes between in-scope hubs"
        description="Hub-to-hub lanes among KUL, SIN, and HKG. Each row is that lane’s latest week, summed across body categories."
        [flush]="true"
      >
        <app-data-table
          [columns]="laneColumns"
          [rows]="lanes()"
          [loading]="lanesLoading()"
          [rowKey]="laneKey"
          [skeletonRows]="6"
          maxHeight=""
          emptyMessage="No estimated lift on the lanes between these hubs."
          caption="Lanes between in-scope hubs"
        />
      </app-card>
    </div>

    <app-card heading="Recent alerts" description="The percentage is how much estimated kilograms changed.">
      @if (alertsPhase() === 'signed-out') {
        <p><a routerLink="/login">Sign in to view alerts</a></p>
      } @else if (alertsPhase() === 'pending') {
        <div class="stack-sm" aria-hidden="true">
          <span class="skeleton skeleton-text"></span>
          <span class="skeleton skeleton-text"></span>
        </div>
        <span class="sr-only">Loading</span>
      } @else if (alertsError()) {
        <app-inline-alert tone="error">{{ alertsError() }}</app-inline-alert>
      } @else if (!recentAlerts().length) {
        <app-empty message="No alerts. A rule fires only after a rollup crosses its threshold." />
      } @else {
        <ul class="alert-list">
          @for (alert of recentAlerts(); track alert.id) {
            <li>
              <div class="cluster">
                <strong>{{ alert.name }}</strong>
                <app-badge [tone]="statusTone(alert.status)">{{ statusLabel(alert.status) }}</app-badge>
                <span class="spacer"></span>
                <span class="tabular">{{ changeText(alert.change_pct) }}</span>
              </div>
              <p>{{ alert.message }}</p>
              <p class="muted text-sm">
                <span class="mono">{{ alert.scope_key }}</span>
                · <span class="tabular">{{ formatDay(alert.period_start) }}</span>
                · <span class="tabular">{{ kgText(alert.previous_value) }} kg</span>
                to
                <span class="tabular">{{ kgText(alert.current_value) }} kg</span>
              </p>
            </li>
          }
        </ul>
      }
      @if (alertsPhase() === 'ready' || alertsPhase() === 'error') {
        <p class="section-link text-sm"><a routerLink="/alerts">All alerts</a></p>
      }
    </app-card>

    <section class="stack">
      <div>
        <h2 class="section-title">Data coverage</h2>
        <p class="section-description">{{ caveat() }}</p>
      </div>

      @if (coverageError()) {
        <app-inline-alert tone="error">{{ coverageError() }}</app-inline-alert>
      } @else {
        <p>
          Last successful run:
          @if (coverageLoading()) {
            <span class="muted">Loading…</span>
          } @else {
            <span class="tabular">{{ lastRunLabel() }}</span>
            @if (runSource()) {
              <span class="muted"> · {{ runSource() }}</span>
            }
          }
        </p>
        @if (coverage(); as coverage) {
          <p class="muted">Lookback <span class="tabular">{{ coverage.lookback_days }}</span> days.</p>
        }
        <app-card heading="In-scope airports" [flush]="true">
          <app-data-table
            [columns]="airportColumns"
            [rows]="airports()"
            [loading]="coverageLoading()"
            [rowKey]="airportKey"
            [skeletonRows]="3"
            maxHeight=""
            emptyMessage="No in-scope airports yet."
            caption="In-scope airports"
          >
            <ng-template appCell="icao" let-row>
              <a [routerLink]="['/explore']" [queryParams]="{ airport: airportIcao(row) }">{{ airportIcao(row) }}</a>
            </ng-template>
          </app-data-table>
        </app-card>
      }

      @if (qualityLoading()) {
        <p class="muted">Loading run quality…</p>
      } @else if (qualityError()) {
        <app-inline-alert tone="error">{{ qualityError() }}</app-inline-alert>
      } @else {
        @if (runFailed()) {
          <app-inline-alert tone="error" heading="Latest run failed">{{ failedNotes() }}</app-inline-alert>
        }
        <dl class="quality-counts">
          <div>
            <dt>Loaded</dt>
            <dd class="tabular">{{ countText(quality()?.run?.loaded) }}</dd>
          </div>
          <div>
            <dt>Rejected</dt>
            <dd class="tabular">{{ countText(quality()?.run?.rejected) }}</dd>
          </div>
          <div>
            <dt>Flagged</dt>
            <dd class="tabular">{{ countText(quality()?.run?.flagged) }}</dd>
          </div>
        </dl>
        <app-card heading="Quality issues" [flush]="true">
          <app-data-table
            [columns]="issueColumns"
            [rows]="issues()"
            [rowKey]="issueKey"
            [skeletonRows]="3"
            maxHeight=""
            emptyMessage="No quality issues recorded."
            caption="Quality issues"
          />
        </app-card>
      }
    </section>
  `,
  styles: `
    .chart-skeleton { height: 300px; width: 100%; border-radius: var(--radius-md); }
    .alert-list { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--space-3); }
    .alert-list > li {
      display: grid;
      gap: var(--space-1);
      padding-bottom: var(--space-3);
      border-bottom: 1px solid var(--color-border);
    }
    .alert-list > li:last-child { padding-bottom: 0; border-bottom: 0; }
    .section-link { margin-top: var(--space-4); }
    .quality-counts { display: flex; flex-wrap: wrap; gap: var(--space-6); margin: 0; }
    .quality-counts div { display: grid; gap: var(--space-1); }
    .quality-counts dt {
      font-size: var(--text-sm);
      font-weight: var(--weight-medium);
      color: var(--color-text-muted);
    }
    .quality-counts dd {
      margin: 0;
      font-weight: var(--weight-semibold);
      font-variant-numeric: tabular-nums;
    }
  `,
})
export class OverviewPage {
  private readonly api = inject(Api);
  private readonly auth = inject(Auth);
  private started = false;
  private alertRequest = 0;

  protected readonly coverage = signal<Coverage | null>(null);
  protected readonly quality = signal<Quality | null>(null);
  protected readonly hubs = signal<HubTrend[]>([]);
  private readonly routeResults = signal<RoutePayload[]>([]);
  protected readonly alerts = signal<AlertEvent[]>([]);

  protected readonly coverageLoading = signal(true);
  protected readonly qualityLoading = signal(true);
  protected readonly trendsLoading = signal(true);
  protected readonly lanesLoading = signal(true);
  protected readonly alertsPhase = signal<'pending' | 'signed-out' | 'ready' | 'error'>('pending');

  protected readonly coverageError = signal('');
  protected readonly qualityError = signal('');
  protected readonly trendsError = signal('');
  protected readonly lanesError = signal('');
  protected readonly alertsError = signal('');
  protected readonly stale = signal(false);

  protected readonly airports = computed(() => this.coverage()?.in_scope_airports ?? []);
  protected readonly issues = computed(() => this.quality()?.issues ?? []);
  protected readonly lanes = computed(() => buildLanes(this.routeResults()));
  protected readonly recentAlerts = computed(() => this.alerts().slice(0, RECENT_ALERTS));
  private readonly liftSummary = computed(() => summarizeLift(this.hubs()));

  protected readonly pageDescription = computed(() => {
    const base = 'Estimated departing air-cargo lift for Hong Kong, Kuala Lumpur, and Singapore.';
    if (this.coverageLoading() || this.coverageError()) return base;
    const when = this.coverage()?.last_successful_run?.finished_at;
    if (!when) return `${base} No successful run yet.`;
    return `${base} Last updated ${formatTimestamp(when)}.`;
  });

  protected readonly caveat = computed(() => this.coverage()?.disclaimer?.trim() || FALLBACK_CAVEAT);
  protected readonly lastRunLabel = computed(() => formatTimestamp(this.coverage()?.last_successful_run?.finished_at));
  protected readonly runSource = computed(() => this.coverage()?.last_successful_run?.source ?? '');
  protected readonly runFailed = computed(() => this.quality()?.run?.status === 'failed');
  protected readonly failedNotes = computed(() => this.quality()?.run?.notes?.trim() || 'The latest pipeline run failed.');

  protected readonly liftValue = computed(() => {
    const latest = this.liftSummary().latestKg;
    return latest === null ? null : kgCompact(latest, false);
  });
  protected readonly liftDelta = computed(() => this.liftSummary().delta);
  protected readonly liftHint = computed(() => {
    const summary = this.liftSummary();
    if (summary.latestKg === null) return 'HKG, KUL, and SIN, departing only';
    const parts = [`Week of ${formatDay(summary.week ?? '')}`, 'HKG, KUL, and SIN'];
    if (summary.previousKg === 0) parts.push('Previous week was 0 kg');
    return parts.join(' · ');
  });

  protected readonly liftOptions = computed(() => {
    const hubs = this.hubs();
    const periods = uniquePeriods(hubs.map((hub) => hub.rows));
    if (!periods.length) return null;
    return liftChart({
      categories: periods.map((period) => formatDay(period)),
      xAxisName: 'Week',
      yAxisName: 'Departing lift (kg)',
      series: hubs.map((hub) => ({
        name: hub.iata,
        color: hub.color,
        data: periods.map((period) => {
          const rows = hub.rows.filter((row) => row.period_start === period);
          if (!rows.length) return null;
          return rows.reduce((sum, row) => sum + row.estimated_payload_kg_sum, 0);
        }),
      })),
    });
  });

  protected readonly alertsValue = computed(() => {
    const phase = this.alertsPhase();
    if (phase === 'signed-out') return 'Sign in';
    if (phase === 'ready') return kg(this.alerts().filter((alert) => alert.status === 'open').length);
    return null;
  });
  protected readonly alertsHint = computed(() => {
    const phase = this.alertsPhase();
    if (phase === 'signed-out') return 'Sign in to view alerts';
    if (phase === 'ready') return 'Open alerts';
    if (phase === 'error') return 'Could not load alerts';
    return '';
  });

  protected readonly recordsValue = computed(() => {
    const loaded = this.quality()?.run?.loaded;
    if (loaded === undefined || loaded === null) return null;
    return kg(num(loaded));
  });
  protected readonly recordsHint = computed(() => {
    if (this.qualityLoading() || this.qualityError()) return '';
    const run = this.quality()?.run;
    if (!run) return 'No pipeline run yet';
    if (run.status === 'failed') return 'Latest run failed';
    return '';
  });

  protected readonly airportColumns: TableColumn<CoverageAirport>[] = [
    { key: 'icao', label: 'Code', mono: true },
    { key: 'name', label: 'Name' },
    { key: 'city', label: 'City' },
  ];
  protected readonly laneColumns: TableColumn<LaneRow>[] = [
    { key: 'lane', label: 'Lane', mono: true, sortable: true },
    { key: 'period', label: 'Week', sortable: true, value: (row) => row.period, format: (row) => formatDay(row.period) },
    { key: 'flights', label: 'Flights', align: 'right', sortable: true, value: (row) => row.flights, format: (row) => kg(row.flights) },
    { key: 'kg', label: 'Estimated kg', align: 'right', sortable: true, value: (row) => row.kg, format: (row) => kg(row.kg) },
  ];
  protected readonly issueColumns: TableColumn<QualityIssue>[] = [
    { key: 'issue_code', label: 'Issue', sortable: true },
    { key: 'severity', label: 'Severity', sortable: true },
    { key: 'count', label: 'Count', align: 'right', sortable: true, value: (row) => num(row.count), format: (row) => kg(num(row.count)) },
  ];

  protected readonly airportKey = (row: CoverageAirport) => row.icao;

  protected airportIcao(row: unknown): string {
    if (row && typeof row === 'object' && 'icao' in row && typeof row.icao === 'string') return row.icao;
    return '';
  }
  protected readonly laneKey = (row: LaneRow) => row.id;
  protected readonly issueKey = (row: QualityIssue) => `${row.issue_code}:${row.severity}`;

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

  protected formatDay(value: string): string {
    return formatDay(value);
  }

  protected countText(value: number | null | undefined): string {
    if (value === undefined || value === null) return '—';
    return kg(num(value));
  }

  protected kgText(value: number): string {
    return kg(num(value));
  }

  protected changeText(value: number): string {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return '—';
    const abs = Math.abs(parsed).toFixed(1);
    if (parsed > 0) return `+${abs}%`;
    if (parsed < 0) return `-${abs}%`;
    return `${abs}%`;
  }

  protected statusLabel(status: string): string {
    if (status === 'open') return 'New';
    if (status === 'ack') return 'Acknowledged';
    if (status === 'closed') return 'Resolved';
    return status;
  }

  protected statusTone(status: string): BadgeTone {
    if (status === 'open') return 'info';
    if (status === 'closed') return 'ok';
    return 'neutral';
  }

  private async loadPublic() {
    await Promise.all([this.loadCoverage(), this.loadQuality(), this.loadTrends(), this.loadLanes()]);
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

function asRows(rows: RollupRow[] | undefined): RollupRow[] {
  return (rows ?? []).map((row) => ({
    period_start: String(row.period_start),
    period_end: String(row.period_end),
    body_category: String(row.body_category),
    flight_count: num(row.flight_count),
    estimated_payload_kg_sum: num(row.estimated_payload_kg_sum),
    unknown_type_count: num(row.unknown_type_count),
    payload_sourced_count: num(row.payload_sourced_count),
  }));
}

function uniquePeriods(groups: RollupRow[][]): string[] {
  const periods = new Set<string>();
  for (const rows of groups) {
    for (const row of rows) periods.add(row.period_start);
  }
  return [...periods].sort();
}

function sumPeriod(rows: RollupRow[], period: string): number {
  return rows.reduce((sum, row) => (row.period_start === period ? sum + row.estimated_payload_kg_sum : sum), 0);
}

function summarizeLift(hubs: HubTrend[]): LiftSummary {
  const periods = uniquePeriods(hubs.map((hub) => hub.rows));
  if (!periods.length) return { latestKg: null, previousKg: null, delta: null, week: null };
  const week = periods[periods.length - 1];
  const previous = periods.length > 1 ? periods[periods.length - 2] : null;
  const latestKg = hubs.reduce((sum, hub) => sum + sumPeriod(hub.rows, week), 0);
  const previousKg = previous === null ? null : hubs.reduce((sum, hub) => sum + sumPeriod(hub.rows, previous), 0);
  let delta: number | null = null;
  if (previousKg !== null && previousKg !== 0) {
    delta = ((latestKg - previousKg) / previousKg) * 100;
  } else if (previousKg === 0 && latestKg === 0) {
    delta = 0;
  }
  return { latestKg, previousKg, delta, week };
}

function buildLanes(routes: RoutePayload[]): LaneRow[] {
  const lanes: LaneRow[] = [];
  for (const route of routes) {
    const periods = uniquePeriods([route.rows]);
    if (!periods.length) continue;
    const period = periods[periods.length - 1];
    const slice = route.rows.filter((row) => row.period_start === period);
    lanes.push({
      id: `${route.origin}-${route.dest}`,
      lane: `${route.origin}–${route.dest}`,
      period,
      flights: slice.reduce((sum, row) => sum + row.flight_count, 0),
      kg: slice.reduce((sum, row) => sum + row.estimated_payload_kg_sum, 0),
    });
  }
  return lanes;
}

function formatTimestamp(value: string | null | undefined): string {
  if (!value) return 'none';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const formatted = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
    hourCycle: 'h23',
  }).format(date);
  return `${formatted} UTC`;
}

function formatDay(value: string): string {
  const day = value.slice(0, 10);
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date);
}

function num(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' && error.message) {
    return error.message;
  }
  return fallback;
}
