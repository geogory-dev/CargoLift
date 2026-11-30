import { Component, OnInit, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Api } from '../core/api';
import { kg } from '../split';
import { Badge } from '../ui/badge';
import { DataTable, DataTableCell, TableColumn } from '../ui/data-table';
import { InlineAlert } from '../ui/inline-alert';

interface FlightRow {
  id: string;
  callsign: string | null;
  icao24: string | null;
  dep_icao: string;
  arr_icao: string;
  icao_type: string | null;
  body_category: string;
  estimated_payload_kg: number | null;
  first_seen: string;
  quality_flags: string[];
}

const seenFormat = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
});

function formatSeen(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${seenFormat.format(date)} UTC`;
}

function bodyLabel(value: string | null | undefined): string {
  if (!value) return '—';
  return value.charAt(0).toUpperCase() + value.slice(1);
}

@Component({
  selector: 'app-flights',
  imports: [DataTable, DataTableCell, Badge, InlineAlert],
  template: `
    <header class="page-header">
      <div>
        <h1 class="page-title">Flights</h1>
        <p class="page-description">Flights behind the rollup. Estimated kilograms, not weighed cargo.</p>
      </div>
    </header>

    <form class="toolbar" (submit)="$event.preventDefault(); reload()">
      <label class="field">
        <span class="field-label">Origin</span>
        <input
          name="origin"
          [value]="origin()"
          (input)="onCode('origin', $event)"
          placeholder="Any"
          maxlength="4"
          autocapitalize="characters"
          autocomplete="off"
          spellcheck="false"
        />
      </label>
      <label class="field">
        <span class="field-label">Destination</span>
        <input
          name="dest"
          [value]="dest()"
          (input)="onCode('dest', $event)"
          placeholder="Any"
          maxlength="4"
          autocapitalize="characters"
          autocomplete="off"
          spellcheck="false"
        />
      </label>
      <label class="field">
        <span class="field-label">From</span>
        <input name="from" type="date" [value]="from()" (input)="onDate('from', $event)" />
      </label>
      <label class="field">
        <span class="field-label">To</span>
        <input name="to" type="date" [value]="to()" (input)="onDate('to', $event)" />
      </label>
      <button class="btn btn-primary" type="submit" [disabled]="loading()">Apply</button>
    </form>

    @if (error()) {
      <app-inline-alert tone="error">{{ error() }}</app-inline-alert>
    }

    <app-data-table
      [columns]="columns"
      [rows]="flights()"
      [rowKey]="flightId"
      [loading]="loading()"
      [emptyMessage]="error() ? 'Flights did not load.' : 'No flights for this filter.'"
      caption="Flights"
      tableTestId="flights"
    >
      <ng-template appCell="body_category" let-row>
        <app-badge>{{ bodyLabel(row.body_category) }}</app-badge>
      </ng-template>
    </app-data-table>

    @if (cursor() && !loading()) {
      <button class="btn btn-ghost" type="button" (click)="more()" [disabled]="loadingMore()">
        {{ loadingMore() ? 'Loading…' : 'Next page' }}
      </button>
    }
  `,
})
export class FlightsPage implements OnInit {
  readonly flights = signal<FlightRow[]>([]);
  readonly cursor = signal<string | null>(null);
  readonly origin = signal('');
  readonly dest = signal('');
  readonly from = signal('');
  readonly to = signal('');
  readonly loading = signal(true);
  readonly loadingMore = signal(false);
  readonly error = signal('');

  protected readonly columns: TableColumn<FlightRow>[] = [
    {
      key: 'first_seen',
      label: 'When',
      sortable: true,
      value: (row) => row.first_seen,
      format: (row) => formatSeen(row.first_seen),
    },
    { key: 'callsign', label: 'Callsign', sortable: true, mono: true, value: (row) => row.callsign },
    { key: 'dep_icao', label: 'Origin', sortable: true, mono: true },
    { key: 'arr_icao', label: 'Destination', sortable: true, mono: true },
    { key: 'icao_type', label: 'Type', sortable: true, mono: true, value: (row) => row.icao_type },
    { key: 'body_category', label: 'Body', sortable: true, value: (row) => row.body_category },
    {
      key: 'estimated_payload_kg',
      label: 'Estimated kg',
      align: 'right',
      sortable: true,
      value: (row) => row.estimated_payload_kg,
      format: (row) => (row.estimated_payload_kg === null ? '—' : kg(row.estimated_payload_kg)),
    },
    {
      key: 'quality_flags',
      label: 'Flags',
      sortable: true,
      value: (row) => row.quality_flags?.join(', ') ?? '',
      format: (row) => (row.quality_flags?.length ? row.quality_flags.join(', ') : '—'),
    },
  ];

  protected readonly flightId = (row: FlightRow) => row.id;
  protected readonly bodyLabel = bodyLabel;

  private generation = 0;
  private filterTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly api: Api,
    private readonly route: ActivatedRoute,
  ) {}

  ngOnInit() {
    const query = this.route.snapshot.queryParamMap;
    this.origin.set((query.get('origin') ?? '').trim().toUpperCase());
    this.dest.set((query.get('dest') ?? '').trim().toUpperCase());
    this.from.set(dayOrEmpty(query.get('from')));
    this.to.set(dayOrEmpty(query.get('to')));
    void this.reload();
  }

  onCode(field: 'origin' | 'dest', event: Event) {
    const value = (event.target as HTMLInputElement).value.toUpperCase();
    if (field === 'origin') this.origin.set(value);
    else this.dest.set(value);
    this.queueReload();
  }

  onDate(field: 'from' | 'to', event: Event) {
    const value = (event.target as HTMLInputElement).value;
    if (field === 'from') this.from.set(value);
    else this.to.set(value);
    this.queueReload();
  }

  async reload() {
    if (this.filterTimer) {
      clearTimeout(this.filterTimer);
      this.filterTimer = null;
    }
    const generation = ++this.generation;
    this.loading.set(true);
    this.loadingMore.set(false);
    this.error.set('');
    this.cursor.set(null);
    this.flights.set([]);
    await this.fetchPage(null, true, generation);
    if (generation === this.generation) this.loading.set(false);
  }

  async more() {
    const cursor = this.cursor();
    if (!cursor || this.loading() || this.loadingMore()) return;
    const generation = ++this.generation;
    this.loadingMore.set(true);
    this.error.set('');
    await this.fetchPage(cursor, false, generation);
    if (generation === this.generation) this.loadingMore.set(false);
  }

  private async fetchPage(cursor: string | null, replace: boolean, generation: number) {
    const params = new URLSearchParams();
    const origin = this.origin().trim().toUpperCase();
    const dest = this.dest().trim().toUpperCase();
    if (origin) params.set('origin', origin);
    if (dest) params.set('dest', dest);
    if (this.from()) params.set('from', this.from());
    if (this.to()) params.set('to', this.to());
    if (cursor) params.set('cursor', cursor);
    params.set('limit', '25');
    try {
      const page = await this.api.get<{ flights: FlightRow[]; next_cursor: string | null }>(
        `/flights?${params.toString()}`,
      );
      if (generation !== this.generation) return;
      this.flights.set(replace ? page.flights : [...this.flights(), ...page.flights]);
      this.cursor.set(page.next_cursor);
      this.error.set('');
    } catch (error) {
      if (generation !== this.generation) return;
      this.error.set((error as { message?: string }).message ?? 'Could not load flights.');
    }
  }

  private queueReload() {
    if (this.filterTimer) clearTimeout(this.filterTimer);
    this.filterTimer = setTimeout(() => void this.reload(), 300);
  }
}

function dayOrEmpty(value: string | null): string {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
}
