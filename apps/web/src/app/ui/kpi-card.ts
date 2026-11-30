import { Component, computed, input } from '@angular/core';

/**
 * KPI tile: small label, large number.
 * - `value`: preformatted string or number; null shows an em dash.
 * - `unit`: optional suffix shown smaller, e.g. "kg".
 * - `delta`: percent change; rendered as "Up 4.2%" / "Down 3.1%" / "No change" (text, not colour only).
 * - `deltaLabel`: context after the delta, e.g. "vs previous week".
 * - `hint`: extra muted caption, e.g. "Departing lift only".
 * - `loading`: shows skeleton placeholders.
 */
@Component({
  selector: 'app-kpi-card',
  host: { class: 'card kpi' },
  template: `
    <span class="kpi-label">{{ label() }}</span>
    @if (loading()) {
      <span class="skeleton skeleton-title" aria-hidden="true"></span>
      <span class="skeleton skeleton-text" aria-hidden="true"></span>
      <span class="sr-only">Loading</span>
    } @else {
      <span class="kpi-value">{{ value() ?? '—' }}@if (unit() && value() !== null) {<span class="kpi-unit">{{ unit() }}</span>}</span>
      @if (deltaText() || hint()) {
        <span class="kpi-meta">
          @if (deltaText()) {
            <span><span class="kpi-delta">{{ deltaText() }}</span>@if (deltaLabel()) { {{ deltaLabel() }}}</span>
          }
          @if (hint()) { <span>{{ hint() }}</span> }
        </span>
      }
    }
  `,
})
export class KpiCard {
  readonly label = input.required<string>();
  readonly value = input<string | number | null>(null);
  readonly unit = input('');
  readonly delta = input<number | null>(null);
  readonly deltaLabel = input('');
  readonly hint = input('');
  readonly loading = input(false);

  readonly deltaText = computed(() => {
    const delta = this.delta();
    if (delta === null || !Number.isFinite(delta)) return '';
    const rounded = Math.abs(delta).toFixed(1);
    if (rounded === '0.0') return 'No change';
    return `${delta > 0 ? 'Up' : 'Down'} ${rounded}%`;
  });
}
