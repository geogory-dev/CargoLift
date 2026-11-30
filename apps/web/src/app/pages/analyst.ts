import { Component, ElementRef, Injector, OnInit, afterNextRender, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api } from '../core/api';
import { Auth } from '../core/auth';
import { Badge } from '../ui/badge';
import { Card } from '../ui/card';
import { InlineAlert } from '../ui/inline-alert';

interface StreamEvent {
  type: 'text' | 'tool' | 'done' | 'error';
  delta?: string;
  name?: string;
  message?: string;
  groundingWarning?: string | null;
  traceId?: string | null;
}

interface Turn {
  id: number;
  question: string;
  answer: string;
  tools: string[];
  warning: string;
  trace: string;
  error: string;
}

const DAILY_CAP_MESSAGE = 'The daily question cap is reached.';
const UNAVAILABLE_MESSAGE = 'The analyst is unavailable because no model key is configured.';

@Component({
  selector: 'app-analyst',
  imports: [RouterLink, Card, Badge, InlineAlert],
  host: { class: 'analyst-page' },
  styles: `
    :host {
      display: flex !important;
      flex-direction: column;
      gap: var(--space-4) !important;
      align-content: stretch !important;
    }
    :host:has(.analyst-composer) {
      min-height: calc(100dvh - var(--header-height) - var(--space-6) - var(--space-10) - 100px);
    }
    @media (max-width: 900px) {
      :host:has(.analyst-composer) {
        min-height: calc(100dvh - var(--header-height) - 260px);
      }
    }
    .analyst-log {
      display: grid;
      gap: var(--space-4);
      align-content: start;
      min-width: 0;
    }
    .analyst-composer {
      position: sticky;
      bottom: 0;
      z-index: 2;
      display: grid;
      gap: var(--space-3);
      margin-top: auto;
      min-width: 0;
      padding-top: var(--space-4);
      border-top: 1px solid var(--color-border);
      background: var(--color-surface);
    }
    .answer-text {
      margin: 0;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      line-height: var(--leading-normal);
    }
  `,
  template: `
    <header class="page-header">
      <div>
        <h1 class="page-title">Analyst</h1>
        <p class="page-description">
          The analyst only answers questions about estimated cargo capacity at
          <span class="mono">WMKK</span>, <span class="mono">WSSS</span> and <span class="mono">VHHH</span>
          from the loaded data.
        </p>
      </div>
    </header>
    @if (!auth.ready()) {
      <p class="muted">Checking session.</p>
    } @else if (!auth.user()) {
      <p>Sign in before asking. <a routerLink="/login">Sign in</a></p>
    } @else {
      <div class="analyst-log" role="log">
        @if (!turns().length) {
          <p class="muted">Answers appear here.</p>
        }
        @for (turn of turns(); track turn.id) {
          <app-card [heading]="turn.question">
            <div class="stack-sm">
              @if (turn.tools.length) {
                <div class="cluster">
                  <span class="sr-only">Sources</span>
                  @for (name of turn.tools; track $index) {
                    <app-badge>{{ name }}</app-badge>
                  }
                </div>
              }
              @if (busy() && turn.id === liveId() && !turn.answer) {
                <p class="muted">Answering.</p>
              }
              @if (turn.answer) {
                <p class="answer-text">{{ turn.answer }}</p>
              }
              @if (turn.warning) {
                <app-inline-alert tone="warn">{{ turn.warning }}</app-inline-alert>
              }
              @if (turn.error) {
                <app-inline-alert tone="error">{{ turn.error }}</app-inline-alert>
              }
              @if (turn.trace) {
                <p class="muted text-sm">Langfuse trace {{ turn.trace }}</p>
              }
            </div>
          </app-card>
        }
      </div>
      <form #composer class="analyst-composer" (submit)="$event.preventDefault(); ask()">
        <div class="cluster" role="group" aria-label="Suggested questions">
          @for (suggestion of suggestions; track suggestion) {
            <button type="button" class="btn btn-secondary btn-sm" [disabled]="busy()" (click)="useSuggestion(suggestion)">
              @for (part of parts(suggestion); track $index) {<span [class.mono]="part.mono">{{ part.text }}</span>}
            </button>
          }
        </div>
        @if (error()) {
          <app-inline-alert tone="error">{{ error() }}</app-inline-alert>
        }
        <div class="toolbar">
          <label class="field" style="flex: 1 1 240px;">
            <span class="field-label">Question</span>
            <input
              [value]="question()"
              (input)="question.set(asValue($event))"
              placeholder="Which WMKK routes added freighter capacity?"
            />
          </label>
          <button class="btn btn-primary" type="submit" [disabled]="busy() || !question().trim()">Ask</button>
        </div>
      </form>
    }
  `,
})
export class AnalystPage implements OnInit {
  readonly suggestions = [
    'What is the estimated freighter versus belly split at WMKK?',
    'What is the estimated freighter versus belly split at WSSS?',
    'What is the estimated freighter versus belly split at VHHH?',
    'Which routes from WMKK have the most estimated freighter capacity?',
  ];
  readonly question = signal('What is the estimated freighter versus belly split at WMKK?');
  readonly turns = signal<Turn[]>([]);
  readonly liveId = signal<number | null>(null);
  readonly error = signal('');
  readonly busy = signal(false);

  private nextId = 0;
  private readonly injector = inject(Injector);
  private readonly composer = viewChild<ElementRef<HTMLElement>>('composer');

  constructor(
    readonly auth: Auth,
    private readonly api: Api,
  ) {}

  async ngOnInit() {
    if (!this.auth.ready()) await this.auth.refresh();
  }

  asValue(event: Event) {
    return (event.target as HTMLInputElement).value;
  }

  parts(text: string) {
    return text.split(/(\b(?:WMKK|WSSS|VHHH)\b)/g).filter(Boolean).map((part) => ({
      text: part,
      mono: part === 'WMKK' || part === 'WSSS' || part === 'VHHH',
    }));
  }

  useSuggestion(question: string) {
    this.question.set(question);
    void this.ask();
  }

  async ask() {
    if (this.busy()) return;
    const question = this.question();
    if (!question.trim()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const response = await fetch(`${this.api.base()}/ai/ask`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question }),
      });
      if (!response.ok) {
        if (response.status === 401) await this.auth.refresh();
        this.error.set(await this.httpError(response));
        return;
      }
      const reader = response.body?.getReader();
      if (!reader) {
        this.error.set('The analyst request failed.');
        return;
      }
      const id = ++this.nextId;
      this.liveId.set(id);
      this.turns.update((list) => [...list, { id, question, answer: '', tools: [], warning: '', trace: '', error: '' }]);
      this.scrollToComposer();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() ?? '';
        for (const part of parts) {
          const line = part.split('\n').find((item) => item.startsWith('data: '));
          if (!line) continue;
          const event = JSON.parse(line.slice(6)) as StreamEvent;
          if (event.type === 'text' && event.delta) {
            this.patch(id, (turn) => ({ ...turn, answer: turn.answer + event.delta }));
          }
          if (event.type === 'tool' && event.name) {
            const name = event.name;
            this.patch(id, (turn) => ({ ...turn, tools: [...turn.tools, name] }));
          }
          if (event.type === 'done') {
            this.patch(id, (turn) => ({
              ...turn,
              warning: event.groundingWarning ?? '',
              trace: event.traceId ?? '',
              error: turn.answer.trim() ? turn.error : 'The analyst looked up the data and stopped before writing an answer.',
            }));
          }
          if (event.type === 'error') {
            this.patch(id, (turn) => ({ ...turn, error: event.message ?? 'The analyst failed.' }));
          }
        }
        this.scrollToComposer();
      }
    } catch {
      this.error.set('The analyst request failed.');
    } finally {
      this.busy.set(false);
      this.liveId.set(null);
    }
  }

  private patch(id: number, change: (turn: Turn) => Turn) {
    this.turns.update((list) => list.map((turn) => (turn.id === id ? change(turn) : turn)));
  }

  private scrollToComposer() {
    afterNextRender(() => {
      this.composer()?.nativeElement.scrollIntoView({ block: 'end' });
    }, { injector: this.injector });
  }

  private async httpError(response: Response) {
    if (response.status === 429) return DAILY_CAP_MESSAGE;
    let message = '';
    try {
      const body = (await response.json()) as { message?: unknown };
      if (typeof body.message === 'string') message = body.message.trim();
    } catch {
      /* body was not JSON */
    }
    if (response.status === 503 && /GEMINI_API_KEY/.test(message)) return UNAVAILABLE_MESSAGE;
    if (message) return message;
    if (response.status === 503) return UNAVAILABLE_MESSAGE;
    return 'The analyst refused the question.';
  }
}
