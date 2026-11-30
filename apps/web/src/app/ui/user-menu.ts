import { Component, ElementRef, Injector, afterNextRender, inject, input, output, signal, viewChild, viewChildren } from '@angular/core';

/**
 * Signed-in user dropdown: trigger shows the email, menu holds "Sign out".
 * Inputs: `email` (required), `role` (shown in the menu header when set).
 * Output: `signOut`.
 * Keyboard: Enter/Space/ArrowDown open and focus the first item; Escape closes and returns focus.
 */
@Component({
  selector: 'app-user-menu',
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
      aria-haspopup="menu"
      [attr.aria-expanded]="open()"
      aria-controls="user-menu-list"
      (click)="toggle()"
      (keydown.arrowdown)="$event.preventDefault(); openAndFocus()"
    >
      <span class="user-menu-email">{{ email() }}</span>
      <span aria-hidden="true">▾</span>
    </button>
    <div class="popover menu" id="user-menu-list" role="menu" [attr.aria-label]="'Account ' + email()" [hidden]="!open()">
      <div class="menu-label">
        Signed in as {{ email() }}@if (role()) { ({{ role() }}) }
      </div>
      <button #item type="button" class="menu-item" role="menuitem" (click)="choose()" (focusout)="onFocusOut($event)">Sign out</button>
    </div>
  `,
  styles: `
    .user-menu-email { max-width: 220px; overflow: hidden; text-overflow: ellipsis; }
  `,
})
export class UserMenu {
  readonly email = input.required<string>();
  readonly role = input('');
  readonly signOut = output<void>();

  protected readonly open = signal(false);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly injector = inject(Injector);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly items = viewChildren<ElementRef<HTMLButtonElement>>('item');

  protected toggle() {
    if (this.open()) this.close(false);
    else this.openAndFocus();
  }

  protected openAndFocus() {
    this.open.set(true);
    afterNextRender(() => this.items()[0]?.nativeElement.focus(), { injector: this.injector });
  }

  protected choose() {
    this.close(true);
    this.signOut.emit();
  }

  protected close(returnFocus: boolean) {
    if (!this.open()) return;
    this.open.set(false);
    if (returnFocus) this.trigger().nativeElement.focus();
  }

  protected onDocumentClick(event: MouseEvent) {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.close(false);
  }

  protected onFocusOut(event: FocusEvent) {
    const next = event.relatedTarget as Node | null;
    if (next && !this.host.nativeElement.contains(next)) this.close(false);
  }
}
