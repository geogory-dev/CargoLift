import { Injectable, effect, signal } from '@angular/core';
import { Api } from './api';

export interface SessionUser {
  id: string;
  email: string;
  role: 'viewer' | 'admin';
}

@Injectable({ providedIn: 'root' })
export class Auth {
  readonly user = signal<SessionUser | null>(null);
  readonly ready = signal(false);

  constructor(private readonly api: Api) {
    effect(() => {
      if (this.api.ready()) void this.refresh();
    });
  }

  async refresh() {
    try {
      this.user.set(await this.api.get<SessionUser>('/auth/me'));
    } catch {
      this.user.set(null);
    } finally {
      this.ready.set(true);
    }
  }

  async login(email: string, password: string) {
    await this.api.send('/auth/login', 'POST', { email, password });
    await this.refresh();
  }

  async logout() {
    await this.api.send('/auth/logout', 'POST');
    this.user.set(null);
  }
}
