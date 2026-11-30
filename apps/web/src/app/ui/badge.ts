import { Component, input } from '@angular/core';

export type BadgeTone = 'neutral' | 'info' | 'ok' | 'warn' | 'error';

/** Small rectangular label: `<app-badge tone="warn">Acknowledged</app-badge>`. */
@Component({
  selector: 'app-badge',
  host: {
    class: 'badge',
    '[class.badge-info]': "tone() === 'info'",
    '[class.badge-ok]': "tone() === 'ok'",
    '[class.badge-warn]': "tone() === 'warn'",
    '[class.badge-error]': "tone() === 'error'",
  },
  template: `<ng-content />`,
})
export class Badge {
  readonly tone = input<BadgeTone>('neutral');
}
