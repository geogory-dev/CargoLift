import { Component, input } from '@angular/core';
import { Badge } from './badge';

@Component({
  selector: 'app-source-badge',
  imports: [Badge],
  template: `
    @if (!ready()) {
      <app-badge>Checking source</app-badge>
    } @else if (source() === 'opensky') {
      <app-badge tone="info">OpenSky</app-badge>
    } @else if (source() === 'fixture') {
      <app-badge tone="warn">Synthetic fixture</app-badge>
    } @else {
      <app-badge>Source unknown</app-badge>
    }
  `,
})
export class SourceBadge {
  readonly source = input<string | null>(null);
  readonly ready = input(false);
}
