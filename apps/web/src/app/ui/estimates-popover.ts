import { Component, ElementRef, Injector, afterNextRender, inject, input, signal, viewChild } from '@angular/core';
import { Disclaimer } from './disclaimer';

/**
 * "About these estimates" trigger plus a popover with the full disclosure.
 * Input: `label` to change the trigger text.
 * The panel stays in the DOM (hidden) so the disclosure text is always present in the shell.
 */
@Component({
  selector: 'app-estimates-popover',
  imports: [Disclaimer],
  host: {
    class: 'popover-anchor',
    '(document:click)': 'onDocumentClick($event)',
    '(keydown.escape)': 'close(true)',
  },
  template: `
    <button
      #trigger
      type="button"
      class="btn btn-ghost btn-sm"
      aria-haspopup="dialog"
      [attr.aria-expanded]="open()"
      aria-controls="estimates-popover"
      (click)="toggle()"
    >
      {{ label() }}
    </button>
    <div
      #panel
      class="popover"
      id="estimates-popover"
      role="dialog"
      aria-labelledby="estimates-popover-title"
      tabindex="-1"
      [hidden]="!open()"
    >
      <div class="stack-sm">
        <h2 class="section-title" id="estimates-popover-title">About these estimates</h2>
        <app-disclaimer [source]="source()" />
      </div>
    </div>
  `,
  styles: `
    .popover { width: 340px; }
  `,
})
export class EstimatesPopover {
  readonly label = input('About these estimates');
  readonly source = input<string | null>(null);

  protected readonly open = signal(false);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly injector = inject(Injector);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');

  protected toggle() {
    if (this.open()) {
      this.close(false);
      return;
    }
    this.open.set(true);
    afterNextRender(() => this.panel().nativeElement.focus(), { injector: this.injector });
  }

  protected close(returnFocus: boolean) {
    if (!this.open()) return;
    this.open.set(false);
    if (returnFocus) this.trigger().nativeElement.focus();
  }

  protected onDocumentClick(event: MouseEvent) {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.close(false);
  }
}
