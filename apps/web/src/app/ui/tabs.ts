import { Component, ElementRef, input, model, viewChildren } from '@angular/core';

export interface TabItem {
  id: string;
  label: string;
  /** Optional count shown after the label, e.g. open alerts. */
  count?: number | null;
}

/**
 * Underline tabs or a segmented toggle (`variant="segmented"`, e.g. Chart / Table).
 * Two-way bind the selected id: `<app-tabs [items]="tabs" [(selected)]="view" ariaLabel="View" />`.
 * Arrow keys, Home and End move between tabs. Pages render the matching panel themselves.
 */
@Component({
  selector: 'app-tabs',
  host: { style: 'display:block' },
  template: `
    <div role="tablist" [attr.aria-label]="ariaLabel() || null" [class.tabs]="variant() === 'underline'" [class.segmented]="variant() === 'segmented'">
      @for (item of items(); track item.id; let i = $index) {
        <button
          #tab
          type="button"
          role="tab"
          class="tab"
          [attr.aria-selected]="item.id === selected()"
          [attr.tabindex]="item.id === selected() ? 0 : -1"
          (click)="selected.set(item.id)"
          (keydown)="onKey($event, i)"
        >
          {{ item.label }}
          @if (item.count !== undefined && item.count !== null) { <span class="badge">{{ item.count }}</span> }
        </button>
      }
    </div>
  `,
})
export class Tabs {
  readonly items = input.required<TabItem[]>();
  readonly selected = model<string>('');
  readonly variant = input<'underline' | 'segmented'>('underline');
  readonly ariaLabel = input('');

  private readonly buttons = viewChildren<ElementRef<HTMLButtonElement>>('tab');

  protected onKey(event: KeyboardEvent, index: number) {
    const count = this.items().length;
    const moves: Record<string, number> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: count - 1 };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const next = (moves[event.key] + count) % count;
    this.selected.set(this.items()[next].id);
    this.buttons()[next]?.nativeElement.focus();
  }
}
