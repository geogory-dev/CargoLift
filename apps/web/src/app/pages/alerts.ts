import { Component, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api } from '../core/api';
import { Auth } from '../core/auth';
import { kg } from '../split';
import { Badge, BadgeTone } from '../ui/badge';
import { EmptyState } from '../ui/empty-state';
import { InlineAlert } from '../ui/inline-alert';

type AlertStatus = '' | 'open' | 'ack' | 'closed';
type RuleDirection = 'up' | 'down' | 'either';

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
  /** Rule direction. The list query does not select it today; the icon falls back to the sign of the change. */
  direction?: RuleDirection | null;
}

@Component({
  selector: 'app-alerts',
  imports: [RouterLink, Badge, EmptyState, InlineAlert],
  template: `
    <header class="page-header">
      <div>
        <h1 class="page-title">Alerts</h1>
        <p class="page-description">A rule fires when estimated lift crosses its threshold.</p>
      </div>
    </header>

    @if (!auth.ready()) {
      <p class="muted">Checking session…</p>
    } @else if (!auth.user()) {
      <div class="stack-sm">
        <p>Sign in to read alerts.</p>
        <p><a class="btn btn-primary" routerLink="/login">Sign in</a></p>
      </div>
    } @else {
      <div class="toolbar">
        <label class="field">
          <span class="field-label">Status</span>
          <select name="status" [value]="status()" (change)="onStatus($event)">
            <option value="">All</option>
            <option value="open">New</option>
            <option value="ack">Acknowledged</option>
            <option value="closed">Resolved</option>
          </select>
        </label>
      </div>

      @if (error()) {
        <app-inline-alert tone="error">{{ error() }}</app-inline-alert>
      }

      <div class="table-wrap">
        <table [attr.aria-busy]="loading() || null">
          <caption class="sr-only">Alerts</caption>
          <thead>
            <tr>
              <th scope="col"><span class="sr-only">Direction</span></th>
              <th scope="col">Alert</th>
              <th scope="col">Lane</th>
              <th scope="col">Week</th>
              <th scope="col">Change</th>
              <th scope="col">Status</th>
              <th scope="col"><span class="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            @if (loading()) {
              @for (row of skeleton; track row) {
                <tr aria-hidden="true">
                  <td colspan="7"><span class="skeleton skeleton-text"></span></td>
                </tr>
              }
              <tr class="sr-only"><td colspan="7">Loading alerts</td></tr>
            } @else if (!alerts().length) {
              <tr>
                <td colspan="7">
                  @if (error()) {
                    <app-empty message="Alerts did not load." />
                  } @else {
                    <app-empty [message]="emptyMessage()" />
                  }
                </td>
              </tr>
            } @else {
              @for (alert of alerts(); track alert.id) {
                <tr>
                  <td>
                    <span class="muted" [attr.title]="directionLabel(directionOf(alert))">
                      @if (directionOf(alert) === 'up') {
                        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="display:block">
                          <path d="M8 13V3M4 7l4-4 4 4" />
                        </svg>
                      } @else if (directionOf(alert) === 'down') {
                        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="display:block">
                          <path d="M8 3v10M4 9l4 4 4-4" />
                        </svg>
                      } @else {
                        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="display:block">
                          <path d="M8 3v10M5 6.5 8 3.5 11 6.5M5 9.5 8 12.5 11 9.5" />
                        </svg>
                      }
                      <span class="sr-only">{{ directionLabel(directionOf(alert)) }}</span>
                    </span>
                  </td>
                  <td><strong [attr.title]="alert.message">{{ alert.name }}</strong></td>
                  <td class="mono">{{ alert.scope_key }}</td>
                  <td class="tabular">{{ alert.period_start }}</td>
                  <td>
                    <span class="cluster">
                      <app-badge>{{ deltaText(alert) }}</app-badge>
                      <span class="muted text-sm tabular">{{ kg(alert.previous_value) }} to {{ kg(alert.current_value) }} kg</span>
                    </span>
                  </td>
                  <td><app-badge [tone]="statusTone(alert.status)">{{ statusLabel(alert.status) }}</app-badge></td>
                  <td>
                    @if (alert.status === 'open') {
                      <button
                        class="btn btn-ghost btn-sm"
                        type="button"
                        (click)="ack(alert.id)"
                        [disabled]="pendingId() !== null"
                      >
                        {{ pendingId() === alert.id ? 'Acknowledging…' : 'Acknowledge' }}
                      </button>
                    }
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
    }
  `,
})
export class AlertsPage implements OnInit {
  readonly alerts = signal<AlertEvent[]>([]);
  readonly status = signal<AlertStatus>('');
  readonly loading = signal(false);
  readonly error = signal('');
  readonly pendingId = signal<string | null>(null);
  protected readonly skeleton = [0, 1, 2, 3, 4];
  protected readonly kg = kg;

  private generation = 0;

  constructor(
    readonly auth: Auth,
    private readonly api: Api,
  ) {}

  async ngOnInit() {
    if (!this.auth.ready()) {
      await this.auth.refresh();
    }
    if (!this.auth.user()) return;
    this.loading.set(true);
    await this.load();
  }

  onStatus(event: Event) {
    this.status.set(asStatus((event.target as HTMLSelectElement).value));
    void this.load();
  }

  async load(quiet = false) {
    if (!this.auth.user()) return;
    const generation = ++this.generation;
    const status = this.status();
    if (!quiet) {
      this.loading.set(true);
      this.error.set('');
    }
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    const query = params.toString();
    try {
      const result = await this.api.get<{ alerts: AlertEvent[] }>(query ? `/alerts?${query}` : '/alerts');
      if (generation !== this.generation) return;
      this.alerts.set(result.alerts);
      this.error.set('');
    } catch (error) {
      if (generation !== this.generation) return;
      this.error.set((error as { message?: string }).message ?? 'Could not load alerts.');
      if (!quiet) this.alerts.set([]);
    } finally {
      if (generation === this.generation) this.loading.set(false);
    }
  }

  async ack(id: string) {
    if (this.pendingId()) return;
    this.pendingId.set(id);
    this.error.set('');
    try {
      await this.api.send(`/alerts/${id}/ack`, 'POST');
      await this.load(true);
    } catch (error) {
      this.error.set((error as { message?: string }).message ?? 'Could not acknowledge the alert.');
    } finally {
      this.pendingId.set(null);
    }
  }

  protected emptyMessage(): string {
    return this.status()
      ? 'No alerts match this status.'
      : 'No alerts. A rule fires only after a rollup crosses its threshold.';
  }

  /** Prefer the rule direction. The list payload omits it, so the sign of the change is the fallback. */
  protected directionOf(alert: AlertEvent): RuleDirection {
    if (alert.direction === 'up' || alert.direction === 'down' || alert.direction === 'either') {
      return alert.direction;
    }
    const change = Number(alert.change_pct);
    if (change > 0) return 'up';
    if (change < 0) return 'down';
    return 'either';
  }

  protected directionLabel(direction: RuleDirection): string {
    if (direction === 'up') return 'Up';
    if (direction === 'down') return 'Down';
    return 'Either';
  }

  protected deltaText(alert: AlertEvent): string {
    const change = Number(alert.change_pct);
    if (!Number.isFinite(change)) return '—';
    const rounded = Math.abs(change).toFixed(1);
    if (change > 0) return `+${rounded}%`;
    if (change < 0) return `−${rounded}%`;
    return `${rounded}%`;
  }

  protected statusLabel(status: string): string {
    if (status === 'open') return 'New';
    if (status === 'ack') return 'Acknowledged';
    if (status === 'closed') return 'Resolved';
    return status;
  }

  protected statusTone(status: string): BadgeTone {
    if (status === 'open') return 'warn';
    if (status === 'closed') return 'ok';
    return 'neutral';
  }
}

function asStatus(value: string): AlertStatus {
  if (value === 'open' || value === 'ack' || value === 'closed') return value;
  return '';
}
