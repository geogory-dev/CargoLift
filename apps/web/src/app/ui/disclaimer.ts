import { Component, input } from '@angular/core';

export const ESTIMATES_NOTE = 'Estimates based on sourced payload assumptions, not weighed cargo.';

/**
 * Estimate disclosure text.
 * - `variant="full"` (default): the complete disclosure, used in the "About these estimates" popover.
 * - `variant="note"`: the one-line footer note.
 */
@Component({
  selector: 'app-disclaimer',
  template: `
    @if (variant() === 'note') {
      <p>{{ note }}</p>
    } @else {
      <div class="disclaimer">
        <p>Figures are estimates from sourced aircraft payload assumptions, not weighed cargo.</p>
        @if (source() === 'opensky') {
          <p>OpenSky coverage is uneven and thinner than paid tracking feeds.</p>
        } @else if (source() === 'fixture') {
          <p>The latest successful run is the synthetic fixture, not OpenSky flight tracking.</p>
        }
        <p>Unknown types stay visible and are not folded into freighter or belly.</p>
      </div>
    }
  `,
})
export class Disclaimer {
  readonly variant = input<'full' | 'note'>('full');
  readonly source = input<string | null>(null);
  protected readonly note = ESTIMATES_NOTE;
}
