import { Component, input, output } from '@angular/core';

export type AlertTone = 'info' | 'ok' | 'warn' | 'error';

/**
 * Inline message placed next to the data it concerns (not a full-width banner).
 * Inputs: `tone` (default 'info'), `heading` (optional bold first line), `dismissible`.
 * Output: `dismissed` when the Dismiss button is pressed; the parent decides whether to hide it.
 * Error alerts use role="alert"; others use role="status".
 */
@Component({
  selector: 'app-inline-alert',
  host: { style: 'display:block' },
  template: `
    <div
      class="alert"
      [class.alert-info]="tone() === 'info'"
      [class.alert-ok]="tone() === 'ok'"
      [class.alert-warn]="tone() === 'warn'"
      [class.alert-error]="tone() === 'error'"
      [attr.role]="tone() === 'error' ? 'alert' : 'status'"
    >
      <div class="alert-body">
        @if (heading()) { <span class="alert-title">{{ heading() }}</span> }
        <div><ng-content /></div>
      </div>
      @if (dismissible()) {
        <button type="button" class="btn btn-ghost btn-sm" (click)="dismissed.emit()">Dismiss</button>
      }
    </div>
  `,
})
export class InlineAlert {
  readonly tone = input<AlertTone>('info');
  readonly heading = input('');
  readonly dismissible = input(false);
  readonly dismissed = output<void>();
}
