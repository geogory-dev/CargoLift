import { Component, Input } from '@angular/core';

/** Plain empty-state message. Extra content (e.g. a reset button) can be projected below the message. */
@Component({
  selector: 'app-empty',
  template: `
    <div class="empty" data-testid="result-or-empty">
      <p>{{ message }}</p>
      <ng-content />
    </div>
  `,
})
export class EmptyState {
  @Input() message = 'Nothing matches these filters.';
}
