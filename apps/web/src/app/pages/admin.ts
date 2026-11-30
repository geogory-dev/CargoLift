import { Component, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api } from '../core/api';
import { Auth } from '../core/auth';
import { Badge, type BadgeTone } from '../ui/badge';
import { Card } from '../ui/card';
import { DataTable, DataTableCell, TableColumn } from '../ui/data-table';
import { InlineAlert } from '../ui/inline-alert';

interface AlertRule {
  id: string;
  name: string;
  scope_key: string;
  threshold_pct: number;
  direction: string;
  is_active: boolean;
}

interface AircraftType {
  icao_type: string;
  body_category: string;
  notes: string;
}

interface PayloadAssumption {
  icao_type: string;
  body_category: string;
  estimated_payload_kg: number;
  source_document: string;
  source_url: string;
}

interface PipelineRun {
  id: string;
  status: string;
  source: string;
  loaded: number;
  rejected: number;
  flagged: number;
  notes: string;
}

@Component({
  selector: 'app-admin',
  imports: [RouterLink, Card, Badge, InlineAlert, DataTable, DataTableCell],
  template: `
    <header class="page-header">
      <div>
        <h1 class="page-title">Admin</h1>
      </div>
    </header>
    @if (!auth.ready()) {
      <p class="muted">Checking session.</p>
    } @else if (auth.user()?.role !== 'admin') {
      <p>Admin role required. <a routerLink="/login">Sign in</a></p>
    } @else {
      @if (message()) {
        <app-inline-alert tone="ok">{{ message() }}</app-inline-alert>
      }
      @if (error()) {
        <app-inline-alert tone="error">{{ error() }}</app-inline-alert>
      }
      <app-card heading="New alert rule">
        <form class="toolbar" (submit)="$event.preventDefault(); saveRule()">
          <label class="field" style="flex: 1 1 180px;">
            <span class="field-label">Name</span>
            <input [value]="name()" (input)="name.set(text($event))" />
          </label>
          <label class="field">
            <span class="field-label">Scope</span>
            <select [value]="scopeType()" (change)="scopeType.set(text($event))">
              <option value="route">Route</option>
              <option value="airport">Airport</option>
            </select>
          </label>
          <label class="field" style="flex: 1 1 160px;">
            <span class="field-label">Key</span>
            <input class="mono" [value]="scopeKey()" (input)="scopeKey.set(text($event))" placeholder="WMKK-VHHH" />
          </label>
          <label class="field">
            <span class="field-label">Threshold %</span>
            <input [value]="threshold()" (input)="threshold.set(text($event))" />
          </label>
          <label class="field">
            <span class="field-label">Direction</span>
            <select [value]="direction()" (change)="direction.set(text($event))">
              <option value="up">Up</option>
              <option value="down">Down</option>
              <option value="either">Either</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">Period</span>
            <select [value]="period()" (change)="period.set(text($event))">
              <option value="week">Week</option>
              <option value="month">Month</option>
            </select>
          </label>
          <button class="btn btn-primary" type="submit">Save rule</button>
        </form>
      </app-card>
      <app-card heading="Alert rules" [flush]="true">
        <app-data-table
          [columns]="ruleColumns"
          [rows]="rules()"
          [rowKey]="ruleKey"
          [loading]="loading()"
          emptyMessage="No alert rules yet."
          caption="Alert rules"
        >
          <ng-template appCell="status" let-rule>
            <app-badge [tone]="rule.is_active ? 'ok' : 'neutral'">{{ rule.is_active ? 'Active' : 'Off' }}</app-badge>
          </ng-template>
          <ng-template appCell="action" let-rule>
            <button class="btn btn-ghost btn-sm" type="button" (click)="toggle(rule)">{{ rule.is_active ? 'Deactivate' : 'Activate' }}</button>
          </ng-template>
        </app-data-table>
      </app-card>
      <app-card heading="Aircraft types" [flush]="true">
        <app-data-table
          [columns]="typeColumns"
          [rows]="types()"
          [rowKey]="typeKey"
          [loading]="loading()"
          emptyMessage="No aircraft types loaded."
          caption="Aircraft types"
        />
      </app-card>
      <app-card heading="Payload assumptions" [flush]="true">
        <app-data-table
          [columns]="payloadColumns"
          [rows]="payloads()"
          [rowKey]="payloadKey"
          [loading]="loading()"
          emptyMessage="No payload assumptions loaded."
          caption="Payload assumptions"
        >
          <ng-template appCell="source" let-row>
            <a [href]="row.source_url" target="_blank" rel="noreferrer">{{ row.source_document }}</a>
          </ng-template>
        </app-data-table>
      </app-card>
      <app-card heading="Pipeline runs" [flush]="true">
        <app-data-table
          [columns]="runColumns"
          [rows]="runs()"
          [rowKey]="runKey"
          [loading]="loading()"
          emptyMessage="No pipeline runs yet."
          caption="Pipeline runs"
        >
          <ng-template appCell="status" let-run>
            <app-badge [tone]="runTone(run.status)">{{ run.status }}</app-badge>
          </ng-template>
        </app-data-table>
      </app-card>
      <app-card
        heading="Settings"
        description="The daily cap is a local safety limit. Set it from the current Gemini free-tier quota. This project does not claim Google's quota."
      >
        <form class="toolbar" (submit)="$event.preventDefault(); saveSetting()">
          <label class="field">
            <span class="field-label">Key</span>
            <select [value]="settingKey()" (change)="settingKey.set(text($event))">
              <option value="ai_daily_cap">ai_daily_cap</option>
              <option value="lookback_days">lookback_days</option>
              <option value="in_scope_airports">in_scope_airports</option>
            </select>
          </label>
          <label class="field" style="flex: 1 1 200px;">
            <span class="field-label">Value</span>
            <input [class.mono]="settingKey() === 'in_scope_airports'" [value]="settingValue()" (input)="settingValue.set(text($event))" />
          </label>
          <button class="btn btn-primary" type="submit">Save setting</button>
        </form>
      </app-card>
      <app-card heading="AI usage today">
        <p>
          <span class="tabular">{{ usage()?.used ?? 0 }}</span> used,
          <span class="tabular">{{ usage()?.remaining ?? 0 }}</span> remaining, cap
          <span class="tabular">{{ usage()?.cap ?? '—' }}</span>.
        </p>
      </app-card>
    }
  `,
})
export class AdminPage implements OnInit {
  readonly rules = signal<AlertRule[]>([]);
  readonly types = signal<AircraftType[]>([]);
  readonly payloads = signal<PayloadAssumption[]>([]);
  readonly runs = signal<PipelineRun[]>([]);
  readonly usage = signal<{ used: number; remaining: number; cap: number } | null>(null);
  readonly name = signal('Route lift move');
  readonly scopeType = signal('route');
  readonly scopeKey = signal('WMKK-WSSS');
  readonly threshold = signal('25');
  readonly direction = signal('either');
  readonly period = signal('week');
  readonly settingKey = signal('ai_daily_cap');
  readonly settingValue = signal('20');
  readonly message = signal('');
  readonly error = signal('');
  readonly loading = signal(true);

  readonly ruleColumns: TableColumn<AlertRule>[] = [
    { key: 'name', label: 'Name', sortable: true },
    { key: 'scope_key', label: 'Key', sortable: true, mono: true },
    { key: 'threshold_pct', label: 'Threshold', align: 'right', sortable: true, format: (row) => `${row.threshold_pct}%` },
    { key: 'direction', label: 'Direction', sortable: true },
    { key: 'status', label: 'Status', value: (row) => (row.is_active ? 'Active' : 'Off') },
    { key: 'action', label: 'Action', width: '140px' },
  ];
  readonly typeColumns: TableColumn<AircraftType>[] = [
    { key: 'icao_type', label: 'Type', sortable: true, mono: true },
    { key: 'body_category', label: 'Default', sortable: true },
    { key: 'notes', label: 'Notes' },
  ];
  readonly payloadColumns: TableColumn<PayloadAssumption>[] = [
    { key: 'icao_type', label: 'Type', sortable: true, mono: true },
    { key: 'body_category', label: 'Body', sortable: true },
    { key: 'estimated_payload_kg', label: 'kg', align: 'right', sortable: true },
    { key: 'source', label: 'Source', value: (row) => row.source_document },
  ];
  readonly runColumns: TableColumn<PipelineRun>[] = [
    { key: 'status', label: 'Status', sortable: true },
    { key: 'source', label: 'Source', sortable: true },
    { key: 'loaded', label: 'Loaded', align: 'right', sortable: true },
    { key: 'rejected', label: 'Rejected', align: 'right', sortable: true },
    { key: 'flagged', label: 'Flagged', align: 'right', sortable: true },
    { key: 'notes', label: 'Notes' },
  ];

  readonly ruleKey = (row: AlertRule) => row.id;
  readonly typeKey = (row: AircraftType) => row.icao_type;
  readonly payloadKey = (row: PayloadAssumption) => row.icao_type + row.body_category;
  readonly runKey = (row: PipelineRun) => row.id;

  constructor(
    readonly auth: Auth,
    private readonly api: Api,
  ) {}

  async ngOnInit() {
    if (!this.auth.ready()) await this.auth.refresh();
    try {
      if (this.auth.user()?.role === 'admin') await this.reload();
    } finally {
      this.loading.set(false);
    }
  }

  text(event: Event) {
    return (event.target as HTMLInputElement).value;
  }

  runTone(status: string): BadgeTone {
    if (status === 'success') return 'ok';
    if (status === 'failed') return 'error';
    if (status === 'running') return 'info';
    if (status === 'skipped_terms') return 'warn';
    return 'neutral';
  }

  async reload() {
    const rules = await this.api.get<{ rules: AlertRule[] }>('/admin/alert-rules');
    const types = await this.api.get<{
      aircraft_types: AircraftType[];
      payload_assumptions: PayloadAssumption[];
    }>('/admin/aircraft-types');
    const runs = await this.api.get<{ runs: PipelineRun[] }>('/admin/pipeline-runs');
    const usage = await this.api.get<{ used: number; remaining: number; cap: number }>('/admin/ai-usage');
    this.rules.set(rules.rules);
    this.types.set(types.aircraft_types);
    this.payloads.set(types.payload_assumptions);
    this.runs.set(runs.runs);
    this.usage.set(usage);
  }

  async saveRule() {
    this.error.set('');
    try {
      await this.api.send('/admin/alert-rules', 'POST', {
        name: this.name(),
        scope_type: this.scopeType(),
        scope_key: this.scopeKey(),
        threshold_pct: Number(this.threshold()),
        direction: this.direction(),
        comparison_period: this.period(),
      });
      this.message.set('Rule saved.');
      await this.reload();
    } catch (error) {
      this.error.set((error as { message?: string }).message ?? 'Rule was rejected.');
    }
  }

  async toggle(rule: { id: string; is_active: boolean }) {
    await this.api.send(`/admin/alert-rules/${rule.id}`, 'PATCH', { is_active: !rule.is_active });
    await this.reload();
  }

  async saveSetting() {
    this.error.set('');
    try {
      await this.api.send('/admin/settings', 'PATCH', { key: this.settingKey(), value: this.settingValue() });
      this.message.set('Setting saved. Lookback and scope apply on the next pipeline run.');
      await this.reload();
    } catch (error) {
      this.error.set((error as { message?: string }).message ?? 'Setting was rejected.');
    }
  }
}
