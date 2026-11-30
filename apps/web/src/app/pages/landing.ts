import { AfterViewInit, Component, effect, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { EChartsOption } from 'echarts';
import { NgxEchartsDirective } from 'ngx-echarts';
import { Api } from '../core/api';
import { Auth } from '../core/auth';
import { RunSource } from '../core/run-source';
import { SourceBadge } from '../ui/source-badge';
import { kgCompact, RollupRow } from '../split';
import { chartProviders } from '../ui/charts';
import { liftChart } from '../ui/chart-theme';

/**
 * Airport scope is departing lift at the origin.
 * Same public trends endpoint Explore already calls.
 * WMKK is the sample hub: the current fixture has weekly rows there.
 */
const SAMPLE_TRENDS = '/capacity/trends?scope_type=airport&scope_key=WMKK&grain=week&periods=8';

interface TrendResponse {
  in_scope: boolean;
  rows?: RollupRow[];
  reason?: string;
}

@Component({
  selector: 'app-landing',
  imports: [RouterLink, NgxEchartsDirective, SourceBadge],
  providers: chartProviders,
  template: `
    <div class="landing">
      <header class="landing-header">
        <div class="container landing-bar">
          <a class="wordmark" routerLink="/">CargoLift</a>
          <nav class="landing-nav" aria-label="Landing">
            <a href="#methodology">Methodology</a>
            @if (auth.ready()) {
              @if (auth.user()) {
                <a class="btn btn-secondary btn-sm" routerLink="/overview">View dashboard</a>
              } @else {
                <a class="btn btn-secondary btn-sm" routerLink="/login">Sign in</a>
              }
            }
          </nav>
        </div>
      </header>

      <section class="landing-hero">
        <h1>See how much cargo capacity leaves Hong Kong, Kuala Lumpur and Singapore each week.</h1>
        <p class="landing-lead">
          Weekly estimates of freighter and belly cargo capacity at Hong Kong, Kuala Lumpur and
          Singapore, from cited aircraft payload data.
        </p>
        <div class="cluster">
          <a class="btn btn-primary" routerLink="/overview">View dashboard</a>
          <a class="btn btn-secondary" routerLink="/live">Live map</a>
          <a class="btn btn-secondary" routerLink="/login">Sign in</a>
        </div>
      </section>

      <section
        class="card"
        aria-labelledby="sample-heading"
        [attr.aria-busy]="loading() ? 'true' : 'false'"
      >
        <div class="card-header">
          <div>
            <h2 class="section-title" id="sample-heading">Sample of estimated departing lift</h2>
            <p class="section-description">
              Weekly estimated departing lift at Kuala Lumpur (WMKK). This is a sample of sourced
              payload assumptions, not weighed cargo. Unknown types are excluded from the kilogram
              totals.
            </p>
          </div>
        </div>
        @if (loading()) {
          <div class="skeleton skeleton-block sample-loading" role="status">
            <span class="sr-only">Loading the sample chart.</span>
          </div>
        } @else if (error()) {
          <div class="alert alert-error" role="alert">
            <div class="alert-body">
              <p class="alert-title">Sample unavailable</p>
              <p>{{ error() }}</p>
            </div>
          </div>
        } @else if (chart(); as options) {
          <div
            echarts
            [options]="options"
            class="chart"
            aria-label="Stacked bars of estimated departing lift at Kuala Lumpur by week, split into freighter and belly."
          ></div>
          @if (sampleNote()) {
            <p class="muted sample-note">{{ sampleNote() }}</p>
          }
        } @else {
          <p class="empty">No estimated departing lift is available for this sample yet.</p>
        }
      </section>

      <section class="landing-section" aria-labelledby="get-heading">
        <h2 class="section-title" id="get-heading">What you get</h2>
        <div class="cols-3">
          <article class="card info-card">
            <h3>Weekly departing lift</h3>
            <p class="muted">
              Freighter and belly kilograms for each week at Hong Kong, Kuala Lumpur and Singapore,
              summed from cited payload assumptions.
            </p>
          </article>
          <article class="card info-card">
            <h3>The flights behind a total</h3>
            <p class="muted">
              A rollup opens onto the flights that produced it. Unknown types stay listed and are
              not merged into freighter or belly.
            </p>
          </article>
          <article class="card info-card">
            <h3>A change against the previous period</h3>
            <p class="muted">
              Signed-in alert rules compare the latest week or month with the one before. No
              percentage is invented when the previous value is zero.
            </p>
          </article>
        </div>
      </section>

      <section class="landing-section" aria-labelledby="how-heading">
        <h2 class="section-title" id="how-heading">How it works</h2>
        <ol class="cols-3">
          <li class="card info-card">
            <p class="muted">Step 1</p>
            <h3>Read public flights</h3>
            <p class="muted">
              OpenSky departure and arrival records are kept when the origin or destination is Hong
              Kong, Kuala Lumpur or Singapore.
            </p>
          </li>
          <li class="card info-card">
            <p class="muted">Step 2</p>
            <h3>Classify, then cite a payload</h3>
            <p class="muted">
              Each kept flight becomes freighter, belly or unknown. Kilograms are attached only from
              the published payload sheet for that type and category.
            </p>
          </li>
          <li class="card info-card">
            <p class="muted">Step 3</p>
            <h3>Roll up the departing week</h3>
            <p class="muted">
              Weeks start on Monday. An airport total counts the flight once, as departing lift at
              the origin, and adds only sourced kilograms.
            </p>
          </li>
        </ol>
      </section>

      <section class="landing-section" aria-labelledby="coverage-heading">
        <h2 class="section-title" id="coverage-heading">
          Coverage of HKG (VHHH), KUL (WMKK), SIN (WSSS)
        </h2>
        <div class="cols-3">
          <article class="card info-card">
            <h3>Hong Kong</h3>
            <p class="mono">HKG · VHHH</p>
            <p class="muted">Hong Kong International Airport</p>
          </article>
          <article class="card info-card">
            <h3>Kuala Lumpur</h3>
            <p class="mono">KUL · WMKK</p>
            <p class="muted">Kuala Lumpur International Airport</p>
          </article>
          <article class="card info-card">
            <h3>Singapore</h3>
            <p class="mono">SIN · WSSS</p>
            <p class="muted">Singapore Changi Airport</p>
          </article>
        </div>
        <p class="muted limit-note">
          Public flight tracking and cited payload sheets only. Figures are estimates only. Unknown
          aircraft types are excluded from kilogram totals.
        </p>
      </section>

      <section class="landing-section" id="methodology" aria-labelledby="method-heading">
        <h2 class="section-title" id="method-heading">Methodology</h2>
        <div class="disclaimer">
          <p>Figures are estimates from sourced aircraft payload assumptions, not weighed cargo.</p>
          <p><app-source-badge [source]="runSource.source()" [ready]="runSource.ready()" /></p>
          @if (runSource.source() === 'opensky') {
            <p>OpenSky coverage is uneven and thinner than paid tracking feeds.</p>
          } @else if (runSource.source() === 'fixture') {
            <p>The sample above is the synthetic fixture, not OpenSky flight tracking.</p>
          }
          <p>
            Unknown types stay visible and are not folded into freighter or belly. Kilogram totals
            exclude flights with no sourced payload.
          </p>
          <p>
            An airport total is departing lift at the origin. It is not an arrival total, a weighed
            shipment or a yield.
          </p>
        </div>
      </section>

      <footer class="landing-footer">
        <div class="container landing-footer-inner">
          <p>Estimates based on sourced payload assumptions, not weighed cargo.</p>
        </div>
      </footer>
    </div>
  `,
  styles: `
    .landing {
      display: grid;
      gap: var(--space-8);
      margin-top: calc(-1 * var(--space-6));
      margin-bottom: calc(-1 * var(--space-10));
    }
    .landing-header,
    .landing-footer {
      margin-left: calc(-1 * var(--container-pad));
      margin-right: calc(-1 * var(--container-pad));
      background: var(--color-bg);
    }
    .landing-header {
      border-bottom: 1px solid var(--color-border);
    }
    .landing-footer {
      border-top: 1px solid var(--color-border);
      font-size: var(--text-sm);
      color: var(--color-text-muted);
    }
    .landing-bar {
      display: flex;
      align-items: center;
      gap: var(--space-6);
      min-height: var(--header-height);
    }
    .landing-nav {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-4);
      margin-left: auto;
    }
    .landing-nav a:not(.btn) {
      color: var(--color-text);
      font-weight: var(--weight-medium);
      text-decoration: none;
    }
    .landing-nav a:not(.btn):hover {
      text-decoration: underline;
      text-underline-offset: 2px;
    }
    .landing-footer-inner {
      padding-top: var(--space-4);
      padding-bottom: var(--space-4);
    }
    .landing-hero {
      display: grid;
      gap: var(--space-4);
      padding-top: var(--space-4);
    }
    .landing-hero h1 {
      max-width: 18em;
      font-size: 32px;
      line-height: 1.2;
    }
    .landing-lead {
      max-width: 42em;
      font-size: var(--text-lg);
      color: var(--color-text-muted);
    }
    .landing-section {
      display: grid;
      gap: var(--space-4);
    }
    .cols-3 {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: var(--space-4);
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .info-card {
      display: grid;
      gap: var(--space-2);
      align-content: start;
    }
    .sample-loading {
      height: 300px;
    }
    .sample-note {
      margin-top: var(--space-3);
    }
    .limit-note,
    #methodology .disclaimer {
      max-width: 70ch;
    }
    #methodology {
      scroll-margin-top: var(--space-4);
    }
    @media (max-width: 900px) {
      .cols-3 {
        grid-template-columns: 1fr;
      }
      .landing-hero h1 {
        font-size: 28px;
      }
    }
  `,
})
export class LandingPage implements AfterViewInit {
  private readonly api = inject(Api);
  readonly auth = inject(Auth);
  readonly runSource = inject(RunSource);
  private readonly router = inject(Router);

  readonly loading = signal(true);
  readonly error = signal('');
  readonly chart = signal<EChartsOption | null>(null);
  readonly sampleNote = signal('');

  private redirected = false;
  private sampleStarted = false;

  constructor() {
    effect(() => {
      if (!this.auth.ready() || !this.auth.user() || this.redirected) return;
      this.redirected = true;
      void this.router.navigateByUrl('/overview', { replaceUrl: true });
    });

    effect(() => {
      if (!this.api.ready() || this.sampleStarted) return;
      this.sampleStarted = true;
      void this.loadSample();
    });
  }

  ngAfterViewInit() {
    if (window.location.hash !== '#methodology') return;
    document.getElementById('methodology')?.scrollIntoView({ behavior: 'auto', block: 'start' });
  }

  private async loadSample() {
    this.loading.set(true);
    this.error.set('');
    try {
      const result = await this.api.get<TrendResponse>(SAMPLE_TRENDS);
      if (!result.in_scope) {
        this.chart.set(null);
        this.sampleNote.set('');
        this.error.set('This sample airport is outside the configured scope.');
        return;
      }
      const rows = result.rows ?? [];
      if (!rows.length) {
        this.chart.set(null);
        this.sampleNote.set('');
        return;
      }
      const built = toChart(rows);
      this.chart.set(built.option);
      this.sampleNote.set(built.note);
    } catch (error) {
      this.chart.set(null);
      this.sampleNote.set('');
      this.error.set((error as { message?: string }).message ?? 'Could not load the sample.');
    } finally {
      this.loading.set(false);
    }
  }
}

function toChart(rows: RollupRow[]): { option: EChartsOption; note: string } {
  const periods: string[] = [];
  for (const row of rows) {
    const start = String(row.period_start).slice(0, 10);
    if (!periods.includes(start)) periods.push(start);
  }
  const series = (category: string) =>
    periods.map((period) => {
      const match = rows.find(
        (row) => String(row.period_start).slice(0, 10) === period && row.body_category === category,
      );
      return match ? Number(match.estimated_payload_kg_sum) : 0;
    });
  const freighter = series('freighter');
  const belly = series('belly');
  const last = periods.length - 1;
  const latest = freighter[last] + belly[last];
  return {
    option: liftChart({
      categories: periods.map(weekLabel),
      series: [
        { name: 'freighter', stack: 'lift', data: freighter },
        { name: 'belly', stack: 'lift', data: belly },
      ],
      type: 'bar',
      xAxisName: 'Week starting',
      yAxisName: '',
    }),
    note: `Latest week starting ${weekLabel(periods[last])}: ${kgCompact(latest)} estimated departing lift at KUL, freighter and belly only. Not weighed cargo.`,
  };
}

function weekLabel(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return iso;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}
