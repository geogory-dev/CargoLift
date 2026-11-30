import { Component, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Auth } from '../core/auth';
import { InlineAlert } from '../ui/inline-alert';

@Component({
  selector: 'app-login',
  imports: [InlineAlert],
  template: `
    <header class="page-header">
      <div>
        <h1 class="page-title">Sign in</h1>
      </div>
    </header>
    <form class="card stack" style="max-width: 420px; width: 100%;" (submit)="$event.preventDefault(); submit()">
      <label class="field">
        <span class="field-label">Email</span>
        <input type="email" autocomplete="username" [value]="email()" (input)="email.set(text($event))" />
      </label>
      <label class="field">
        <span class="field-label">Password</span>
        <input type="password" autocomplete="current-password" [value]="password()" (input)="password.set(text($event))" />
      </label>
      <button class="btn btn-primary" type="submit">Sign in</button>
      @if (error()) {
        <app-inline-alert tone="error">{{ error() }}</app-inline-alert>
      }
      <p class="muted text-sm">Local demo accounts are in .env.example. Change them before any shared deploy.</p>
    </form>
  `,
})
export class LoginPage {
  readonly email = signal('viewer@cargolift.local');
  readonly password = signal('');
  readonly error = signal('');

  constructor(
    private readonly auth: Auth,
    private readonly router: Router,
  ) {}

  text(event: Event) {
    return (event.target as HTMLInputElement).value;
  }

  async submit() {
    this.error.set('');
    try {
      await this.auth.login(this.email(), this.password());
      await this.router.navigateByUrl('/');
    } catch (error) {
      this.error.set((error as { message?: string }).message ?? 'Sign-in failed.');
    }
  }
}
