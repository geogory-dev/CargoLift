import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgxEchartsDirective } from 'ngx-echarts';
import { kg } from '../split';
import { Badge, BadgeTone } from '../ui/badge';
import { Card } from '../ui/card';
import { chartProviders } from '../ui/charts';
import { DataTable, DataTableCell, TableColumn } from '../ui/data-table';
import { EmptyState } from '../ui/empty-state';
import { InlineAlert } from '../ui/inline-alert';
import { KpiCard } from '../ui/kpi-card';
import {
  type CoverageAirport,
  type LaneRow,
  type QualityIssue,
  changeText as formatChange,
  countText as formatCount,
  formatDay as formatOverviewDay,
  kgText as formatKg,
  num,
} from './overview-model';
import { OverviewStore, type CallsignRow, type TopRouteRow } from './overview-store';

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
  providers: [...chartProviders, OverviewStore],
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
        [label]="showingFlights() ? 'Departing flights, latest week' : 'Estimated departing lift, latest week'"
        [value]="liftValue()"
        [unit]="showingFlights() ? 'flights' : 'kg'"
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
      [heading]="showingFlights() ? 'Weekly departing flights by airport' : 'Weekly departing lift by airport'"
      [description]="showingFlights() ? 'One series per airport: HKG, KUL, and SIN. Kilograms were not sourced for this run, so the bars are flight counts.' : 'One series per airport: HKG, KUL, and SIN. Colours mark the airport. Each value sums departing kilograms across freighter, belly, and unknown.'"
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

    <div class="stack">
      @if (extrasError()) {
        <app-inline-alert tone="error">{{ extrasError() }}</app-inline-alert>
      }
      <div class="grid-2">
        <app-card
          heading="Busiest routes"
          description="Complete routes in the latest week, ranked by flights. Airports outside KUL, SIN, and HKG are included."
          [flush]="true"
        >
          <app-data-table
            [columns]="routeColumns"
            [rows]="topRoutes()"
            [loading]="extrasLoading()"
            [rowKey]="routeKey"
            [skeletonRows]="8"
            maxHeight=""
            emptyMessage="No complete routes in this run."
            caption="Busiest routes"
          />
        </app-card>
        <app-card
          heading="Callsign prefixes"
          description="The first three letters of each callsign, counted across the loaded flights."
          [flush]="true"
        >
          <app-data-table
            [columns]="callsignColumns"
            [rows]="callsigns()"
            [loading]="extrasLoading()"
            [rowKey]="callsignKey"
            [skeletonRows]="8"
            maxHeight=""
            emptyMessage="No callsigns in this run."
            caption="Callsign prefixes"
          />
        </app-card>
      </div>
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
  private readonly store = inject(OverviewStore);

  protected readonly coverage = this.store.coverage;
  protected readonly quality = this.store.quality;
  protected readonly coverageLoading = this.store.coverageLoading;
  protected readonly qualityLoading = this.store.qualityLoading;
  protected readonly trendsLoading = this.store.trendsLoading;
  protected readonly lanesLoading = this.store.lanesLoading;
  protected readonly alertsPhase = this.store.alertsPhase;
  protected readonly coverageError = this.store.coverageError;
  protected readonly qualityError = this.store.qualityError;
  protected readonly trendsError = this.store.trendsError;
  protected readonly lanesError = this.store.lanesError;
  protected readonly alertsError = this.store.alertsError;
  protected readonly stale = this.store.stale;
  protected readonly airports = this.store.airports;
  protected readonly issues = this.store.issues;
  protected readonly lanes = this.store.lanes;
  protected readonly topRoutes = this.store.topRoutes;
  protected readonly callsigns = this.store.callsigns;
  protected readonly extrasLoading = this.store.extrasLoading;
  protected readonly extrasError = this.store.extrasError;
  protected readonly recentAlerts = this.store.recentAlerts;
  protected readonly pageDescription = this.store.pageDescription;
  protected readonly caveat = this.store.caveat;
  protected readonly lastRunLabel = this.store.lastRunLabel;
  protected readonly runSource = this.store.runSource;
  protected readonly runFailed = this.store.runFailed;
  protected readonly failedNotes = this.store.failedNotes;
  protected readonly showingFlights = this.store.showingFlights;
  protected readonly liftValue = this.store.liftValue;
  protected readonly liftDelta = this.store.liftDelta;
  protected readonly liftHint = this.store.liftHint;
  protected readonly liftOptions = this.store.liftOptions;
  protected readonly alertsValue = this.store.alertsValue;
  protected readonly alertsHint = this.store.alertsHint;
  protected readonly recordsValue = this.store.recordsValue;
  protected readonly recordsHint = this.store.recordsHint;

  protected readonly airportColumns: TableColumn<CoverageAirport>[] = [
    { key: 'icao', label: 'Code', mono: true },
    { key: 'name', label: 'Name' },
    { key: 'city', label: 'City' },
  ];
  protected readonly routeColumns: TableColumn<TopRouteRow>[] = [
    {
      key: 'route',
      label: 'Route',
      mono: true,
      value: (row) => `${row.origin_icao}–${row.dest_icao}`,
    },
    {
      key: 'flights',
      label: 'Flights',
      align: 'right',
      value: (row) => row.flight_count,
      format: (row) => kg(row.flight_count),
    },
  ];
  protected readonly callsignColumns: TableColumn<CallsignRow>[] = [
    { key: 'prefix', label: 'Prefix', mono: true },
    {
      key: 'flights',
      label: 'Flights',
      align: 'right',
      value: (row) => row.flights,
      format: (row) => kg(row.flights),
    },
  ];
  protected readonly laneColumns: TableColumn<LaneRow>[] = [
    { key: 'lane', label: 'Lane', mono: true, sortable: true },
    { key: 'period', label: 'Week', sortable: true, value: (row) => row.period, format: (row) => formatOverviewDay(row.period) },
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
  protected readonly routeKey = (row: TopRouteRow) => `${row.origin_icao}-${row.dest_icao}`;
  protected readonly callsignKey = (row: CallsignRow) => row.prefix;
  protected readonly issueKey = (row: QualityIssue) => `${row.issue_code}:${row.severity}`;
  protected readonly formatDay = formatOverviewDay;
  protected readonly countText = formatCount;
  protected readonly kgText = formatKg;
  protected readonly changeText = formatChange;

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
}
