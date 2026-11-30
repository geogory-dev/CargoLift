import { Injectable, signal } from '@angular/core';

export interface ApiError {
  message?: string;
  statusCode?: number;
}

@Injectable({ providedIn: 'root' })
export class Api {
  readonly base = signal(`${window.location.protocol}//${window.location.hostname}:3000/api/v1`);
  readonly online = signal<'checking' | 'up' | 'waking'>('checking');
  readonly ready = signal(false);

  constructor() {
    void this.boot();
  }

  private async boot() {
    try {
      const response = await fetch('/config.json');
      const cfg = (await response.json()) as { apiUrl?: string };
      if (cfg.apiUrl) {
        const url = new URL(cfg.apiUrl);
        if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
          url.hostname = window.location.hostname;
        }
        this.base.set(url.toString().replace(/\/$/, ''));
      }
    } catch {
      /* keep the local default */
    }
    this.ready.set(true);
    this.ping();
    setInterval(() => this.ping(), 5000);
  }

  private ping() {
    fetch(`${this.base()}/health`)
      .then((response) => this.online.set(response.ok ? 'up' : 'waking'))
      .catch(() => this.online.set('waking'));
  }

  async get<T>(path: string): Promise<T> {
    const response = await fetch(`${this.base()}${path}`, { credentials: 'include' });
    const data = (await response.json()) as T & ApiError;
    if (!response.ok) throw data;
    return data;
  }

  async send<T>(path: string, method: string, body?: unknown): Promise<T> {
    const response = await fetch(`${this.base()}${path}`, {
      method,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = (await response.json()) as T & ApiError;
    if (!response.ok) throw data;
    return data;
  }
}
