import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgxEchartsDirective } from 'ngx-echarts';
import type { EChartsOption } from 'echarts';
import { Api } from '../core/api';
import { CategoryTotal, RollupRow, kg, sumByCategory } from '../split';
import { chartProviders } from '../ui/charts';
import { BODY_LABELS, type BodyCategory, liftChart } from '../ui/chart-theme';
import { Card } from '../ui/card';
import { DataTable, TableColumn } from '../ui/data-table';
import { EmptyState } from '../ui/empty-state';
import { InlineAlert } from '../ui/inline-alert';
import { TabItem, Tabs } from '../ui/tabs';

interface AirportOption { icao_code: string; iata_code: string; name: string; }
interface CapacityResponse { in_scope: boolean; rows?: RollupRow[]; reason?: string; }

const BODY_KEYS = ['freighter', 'belly', 'unknown'] as const;

@Component({
  selector: 'app-explore',
  imports: [NgxEchartsDirective, EmptyState, RouterLink, Card, DataTable, InlineAlert, Tabs],
  providers: chartProviders,
  template: `
    <header class="page-header">
      <div>
        <h1 class="page-title">Explore estimated lift</h1>
        <p class="page-description">Estimated lift by airport or route. Kilograms exclude unsourced payloads.</p>
      </div>
    </header>
    <form class="toolbar" (submit)="$event.preventDefault(); apply()">
      <label class="field">
        <span class="field-label">View</span>
        <select [value]="mode()" (change)="mode.set(asValue($event))">
          <option value="airport">Airport</option>
          <option value="route">Route</option>
        </select>
      </label>
      @if (mode() === 'airport') {
        <label class="field">
          <span class="field-label">Airport</span>
          <select (change)="airport.set(asValue($event))">
            @if (!airports().length) {
              <option value="" disabled [selected]="true">e.g. KUL / WMKK</option>
            }
            @for (item of airports(); track item.icao_code) {
              <option [value]="item.icao_code" [selected]="item.icao_code === airport()">{{ item.iata_code }} / {{ item.icao_code }}</option>
            }
          </select>
        </label>
      } @else {
        <label class="field">
          <span class="field-label">Origin</span>
          <select (change)="origin.set(asValue($event))">
            @if (!airports().length) {
              <option value="" disabled [selected]="true">e.g. KUL</option>
            }
            @for (item of airports(); track item.icao_code) {
              <option [value]="item.icao_code" [selected]="item.icao_code === origin()">{{ item.iata_code }}</option>
            }
          </select>
        </label>
        <label class="field">
          <span class="field-label">Destination</span>
          <select (change)="dest.set(asValue($event))">
            @if (!airports().length) {
              <option value="" disabled [selected]="true">e.g. HKG</option>
            }
            @for (item of airports(); track item.icao_code) {
              <option [value]="item.icao_code" [selected]="item.icao_code === dest()">{{ item.iata_code }}</option>
            }
          </select>
        </label>
      }
      <label class="field">
        <span class="field-label">Period</span>
        <select [value]="grain()" (change)="grain.set(asValue($event))">
          <option value="week">Week</option>
          <option value="month">Month</option>
        </select>
      </label>
      <label class="field">
        <span class="field-label">Body</span>
        <select [value]="body()" (change)="body.set(asValue($event))">
          <option value="all">All</option>
          <option value="freighter">Freighter</option>
          <option value="belly">Belly</option>
          <option value="unknown">Unknown</option>
        </select>
      </label>
      <button class="btn btn-primary" type="submit">Apply</button>
      <div class="toolbar-end">
        <button class="btn btn-secondary" type="button" (click)="exportCsv()" [disabled]="!rows().length">Export CSV</button>
      </div>
    </form>
    @if (error()) {
      <app-inline-alert tone="error">{{ error() }}</app-inline-alert>
    }
    @if (loading()) {
      <p class="muted" role="status">Loading rollups…</p>
    } @else if (!rows().length) {
      <app-empty message="No estimated lift for this filter. Try another hub, or seed the fixture data." />
    } @else {
      <app-tabs [items]="viewTabs" [(selected)]="view" variant="segmented" ariaLabel="Chart or table" />
      @if (view() === 'table') {
        <div data-testid="result-or-empty">
          <app-card heading="Loaded rows" description="Sorting stays inside the rows already loaded." [flush]="true">
            <app-data-table
              [columns]="columns"
              [rows]="rows()"
              [rowKey]="rowKey"
              caption="Estimated lift by period and body"
            />
          </app-card>
        </div>
      } @else {
        <div class="grid-2" data-testid="result-or-empty">
          <app-card heading="Freighter vs belly vs unknown" description="Sum of estimated kilograms in the loaded periods.">
            <div echarts [options]="splitChart()" class="chart"></div>
          </app-card>
          <app-card heading="Trend" [description]="trendDescription()">
            <div echarts [options]="trendChart()" class="chart"></div>
          </app-card>
        </div>
      }
      <p><a [routerLink]="['/flights']" [queryParams]="flightQuery()">Open the flights behind this filter</a></p>
    }
  `,
})
export class ExplorePage implements OnInit {
  private readonly api = inject(Api);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly airports = signal<AirportOption[]>([]);
  readonly mode = signal('airport');
  readonly airport = signal('WMKK');
  readonly origin = signal('WMKK');
  readonly dest = signal('VHHH');
  readonly grain = signal('week');
  readonly body = signal('all');
  readonly rows = signal<RollupRow[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly view = signal('chart');
  readonly viewTabs: TabItem[] = [
    { id: 'chart', label: 'Chart' },
    { id: 'table', label: 'Table' },
  ];
  readonly columns: TableColumn<RollupRow>[] = [
    { key: 'period_start', label: 'Period', sortable: true, mono: true },
    { key: 'body_category', label: 'Body', sortable: true, value: (row) => bodyLabel(row.body_category) },
    { key: 'flight_count', label: 'Flights', align: 'right', sortable: true, value: (row) => Number(row.flight_count) },
    {
      key: 'estimated_payload_kg_sum',
      label: 'Estimated kg',
      align: 'right',
      sortable: true,
      value: (row) => Number(row.estimated_payload_kg_sum),
      format: (row) => kg(Number(row.estimated_payload_kg_sum)),
    },
    { key: 'unknown_type_count', label: 'Unknown', align: 'right', sortable: true, value: (row) => Number(row.unknown_type_count) },
    { key: 'payload_sourced_count', label: 'Sourced', align: 'right', sortable: true, value: (row) => Number(row.payload_sourced_count) },
  ];
  readonly rowKey = (row: RollupRow) => `${row.period_start}:${row.body_category}`;
  readonly splitChart = computed(() => this.categoryChart(sumByCategory(this.rows())));
  readonly trendChart = computed(() => this.trend(this.rows()));
  readonly trendDescription = computed(() =>
    this.grain() === 'month'
      ? 'Estimated kilograms by month. Unknown types stay separate.'
      : 'Estimated kilograms by week. Unknown types stay separate.',
  );

  async ngOnInit() {
    try {
      const listed = await this.api.get<{ airports: AirportOption[] }>('/airports?in_scope=true');
      this.airports.set(listed.airports);
    } catch (error) {
      this.error.set(readError(error));
    }
    const queryAirport = this.route.snapshot.queryParamMap.get('airport');
    if (queryAirport) this.airport.set(queryAirport);
    await this.apply();
  }

  asValue(event: Event): string {
    return (event.target as HTMLSelectElement).value;
  }

  flightQuery() {
    if (this.mode() === 'airport') return { origin: this.airport() };
    return { origin: this.origin(), dest: this.dest() };
  }

  async apply() {
    this.loading.set(true);
    this.error.set('');
    this.rows.set([]);
    try {
      const body = this.body() === 'all' ? '' : `&body_category=${this.body()}`;
      const path =
        this.mode() === 'airport'
          ? `/capacity/trends?scope_type=airport&scope_key=${this.airport()}&grain=${this.grain()}${body}`
          : `/capacity/trends?scope_type=route&scope_key=${this.origin()}-${this.dest()}&grain=${this.grain()}${body}`;
      const result = await this.api.get<CapacityResponse>(path);
      if (!result.in_scope) {
        this.rows.set([]);
        this.error.set('That airport or route is outside the configured scope.');
      } else {
        this.rows.set(result.rows ?? []);
      }
      await this.router.navigate([], {
        relativeTo: this.route,
        queryParams: this.mode() === 'airport' ? { airport: this.airport() } : { origin: this.origin(), dest: this.dest() },
        replaceUrl: true,
      });
    } catch (error) {
      this.error.set(readError(error));
      this.rows.set([]);
    } finally {
      this.loading.set(false);
    }
  }

  exportCsv() {
    const loaded = this.rows();
    if (!loaded.length) return;
    const header = ['period_start', 'period_end', 'body_category', 'flight_count', 'estimated_payload_kg_sum', 'unknown_type_count', 'payload_sourced_count'];
    const lines = [
      header.join(','),
      ...loaded.map((row) => header.map((key) => csvCell(row[key as keyof RollupRow])).join(',')),
    ];
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const scope = this.mode() === 'airport' ? this.airport() : `${this.origin()}-${this.dest()}`;
    link.download = `cargolift-explore-${scope}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  private categoryChart(rows: CategoryTotal[]): EChartsOption {
    const option = liftChart({
      categories: rows.map((row) => bodyLabel(row.body_category)),
      series: rows.map((row, index) => ({
        name: row.body_category,
        data: rows.map((_, dataIndex) => (dataIndex === index ? row.estimated_payload_kg_sum : null)),
      })),
      xAxisName: 'Body category',
      yAxisName: 'Estimated payload (kg)',
    });
    for (const series of (option.series ?? []) as Array<{ barGap?: string }>) series.barGap = '-100%';
    return option;
  }

  private trend(rows: RollupRow[]): EChartsOption {
    const periods = [...new Set(rows.map((row) => row.period_start))];
    return liftChart({
      categories: periods,
      series: BODY_KEYS.map((category) => ({
        name: category,
        stack: 'lift',
        data: periods.map(
          (period) => rows.find((row) => row.period_start === period && row.body_category === category)?.estimated_payload_kg_sum ?? 0,
        ),
      })),
      xAxisName: this.grain() === 'month' ? 'Period (month)' : 'Period (week)',
      yAxisName: 'Estimated payload (kg)',
    });
  }
}

function bodyLabel(category: string): string {
  return BODY_LABELS[category as BodyCategory] ?? category;
}

function readError(error: unknown): string {
  const message = (error as { message?: unknown }).message;
  if (typeof message === 'string' && message.trim()) return message;
  if (Array.isArray(message)) {
    const text = message.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).join(' ');
    if (text) return text;
  }
  return 'Could not load rollups.';
}

function csvCell(value: string | number): string {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
