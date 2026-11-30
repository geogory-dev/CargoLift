import { Component, computed, input } from '@angular/core';

export type ServiceStatus = 'checking' | 'up' | 'waking' | 'down';

const LABELS: Record<ServiceStatus, string> = {
  checking: 'Checking API status',
  up: 'API online',
  waking: 'API waking up',
  down: 'API unavailable',
};

/**
 * Coloured dot with a hover/focus tooltip and an accessible label.
 * Inputs: `status` (matches Api.online()), `label` to override the text, `showLabel` to print it beside the dot.
 */
@Component({
  selector: 'app-status-dot',
  host: { style: 'display:inline-flex' },
  template: `
    <span
      class="status-dot tooltip-anchor"
      [class.status-dot-ok]="status() === 'up'"
      [class.status-dot-warn]="status() === 'waking'"
      [class.status-dot-error]="status() === 'down'"
      role="status"
      tabindex="0"
      [attr.aria-label]="text()"
    >
      <span class="status-dot-mark" aria-hidden="true"></span>
      @if (showLabel()) { <span aria-hidden="true">{{ text() }}</span> }
      <span class="tooltip" aria-hidden="true">{{ text() }}</span>
    </span>
  `,
})
export class StatusDot {
  readonly status = input.required<ServiceStatus>();
  readonly label = input('');
  readonly showLabel = input(false);

  readonly text = computed(() => this.label() || LABELS[this.status()]);
}
