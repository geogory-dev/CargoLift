import { Component, input } from '@angular/core';

/**
 * Bordered surface. Never nest cards.
 * Inputs: `heading` (section title), `description` (muted line under it),
 * `flush` (no body padding, for tables that run edge to edge).
 * Slots: default content; `[card-actions]` renders right of the heading (only when `heading` is set).
 */
@Component({
  selector: 'app-card',
  host: { class: 'card', '[class.card-flush]': 'flush()' },
  template: `
    @if (heading()) {
      <header class="card-header">
        <div>
          <h2 class="section-title">{{ heading() }}</h2>
          @if (description()) {
            <p class="section-description">{{ description() }}</p>
          }
        </div>
        <div class="card-actions"><ng-content select="[card-actions]" /></div>
      </header>
    }
    <ng-content />
  `,
})
export class Card {
  readonly heading = input('');
  readonly description = input('');
  readonly flush = input(false);
}
