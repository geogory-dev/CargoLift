import { Injectable, effect, inject, signal } from '@angular/core';
import { Api } from './api';

interface CoverageResponse {
  data_source?: string | null;
  last_successful_run?: { source?: string | null } | null;
}

@Injectable({ providedIn: 'root' })
export class RunSource {
  private readonly api = inject(Api);
  readonly source = signal<string | null>(null);
  readonly ready = signal(false);
  private started = false;

  constructor() {
    effect(() => {
      if (!this.api.ready() || this.started) return;
      this.started = true;
      void this.load();
    });
  }

  private async load() {
    try {
      const coverage = await this.api.get<CoverageResponse>('/meta/coverage');
      this.source.set(coverage.data_source ?? coverage.last_successful_run?.source ?? null);
    } catch {
      this.source.set(null);
    } finally {
      this.ready.set(true);
    }
  }
}
