import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { Api } from './core/api';
import { Auth } from './core/auth';
import { RunSource } from './core/run-source';
import { Disclaimer } from './ui/disclaimer';
import { SourceBadge } from './ui/source-badge';
import { EstimatesPopover } from './ui/estimates-popover';
import { StatusDot } from './ui/status-dot';
import { UserMenu } from './ui/user-menu';

const STRIP_KEY = 'cargolift.estimatesStrip.dismissed';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Disclaimer, EstimatesPopover, SourceBadge, StatusDot, UserMenu],
  templateUrl: './app.html',
})
export class App {
  private readonly router = inject(Router);
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: null },
  );

  /** True on the public landing route ('/'); the landing page renders its own header and footer. */
  readonly isLanding = computed(() => (this.url() ?? '').split(/[?#]/)[0] === '/');
  readonly stripDismissed = signal(readFlag(STRIP_KEY));

  constructor(
    readonly api: Api,
    readonly auth: Auth,
    readonly runSource: RunSource,
  ) {}

  dismissStrip() {
    this.stripDismissed.set(true);
    try {
      localStorage.setItem(STRIP_KEY, '1');
    } catch {
      /* storage unavailable: dismissal lasts for this session only */
    }
  }

  async logout() {
    await this.auth.logout();
  }
}

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}
