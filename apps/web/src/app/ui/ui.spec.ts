import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Badge } from './badge';
import { Card } from './card';
import { kgAxisLabel, liftChart } from './chart-theme';
import { DataTable, DataTableCell, TableColumn } from './data-table';
import { Disclaimer } from './disclaimer';
import { EmptyState } from './empty-state';
import { EstimatesPopover } from './estimates-popover';
import { InlineAlert } from './inline-alert';
import { KpiCard } from './kpi-card';
import { StatusDot } from './status-dot';
import { TabItem, Tabs } from './tabs';
import { UserMenu } from './user-menu';

describe('Disclaimer', () => {
  it('names the source it is given and does not invent OpenSky', () => {
    const fixture = TestBed.createComponent(Disclaimer);
    fixture.componentRef.setInput('source', 'fixture');
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent as string;
    expect(text.toLowerCase()).toContain('estimate');
    expect(text).toContain('synthetic fixture');
    expect(text).not.toContain('coverage is uneven');
  });

  it('renders the one-line footer note', () => {
    const fixture = TestBed.createComponent(Disclaimer);
    fixture.componentRef.setInput('variant', 'note');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent.trim()).toBe('Estimates based on sourced payload assumptions, not weighed cargo.');
  });
});

describe('EmptyState', () => {
  it('shows a message instead of a blank chart', () => {
    const fixture = TestBed.createComponent(EmptyState);
    fixture.componentInstance.message = 'No flights in this filter.';
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No flights');
  });
});

describe('KpiCard', () => {
  it('describes the delta in words, not colour only', () => {
    const fixture = TestBed.createComponent(KpiCard);
    fixture.componentRef.setInput('label', 'Departing lift');
    fixture.componentRef.setInput('value', '1.2M');
    fixture.componentRef.setInput('unit', 'kg');
    fixture.componentRef.setInput('delta', -3.14);
    fixture.componentRef.setInput('deltaLabel', 'vs previous week');
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('1.2M');
    expect(text).toContain('Down 3.1%');
    expect(text).toContain('vs previous week');
  });
});

interface Row { code: string; kg: number; }

@Component({
  imports: [DataTable, DataTableCell, Card, Badge, InlineAlert, Tabs],
  template: `
    <app-card heading="Lanes" description="Hub to hub">
      <app-data-table [columns]="columns" [rows]="rows()" [loading]="loading()" emptyMessage="No lanes." tableTestId="lanes">
        <ng-template appCell="code" let-row><app-badge tone="ok">{{ row.code }}</app-badge></ng-template>
      </app-data-table>
    </app-card>
    <app-inline-alert tone="error" heading="Failed">Run failed.</app-inline-alert>
    <app-tabs [items]="tabs" [(selected)]="view" variant="segmented" />
  `,
})
class TableHost {
  readonly columns: TableColumn<Row>[] = [
    { key: 'code', label: 'Code', sortable: true, mono: true },
    { key: 'kg', label: 'Estimated kg', align: 'right', sortable: true },
  ];
  readonly rows = signal<Row[]>([{ code: 'WMKK', kg: 5 }, { code: 'VHHH', kg: 20 }]);
  readonly loading = signal(false);
  readonly tabs: TabItem[] = [{ id: 'chart', label: 'Chart' }, { id: 'table', label: 'Table' }];
  view = 'chart';
}

describe('DataTable', () => {
  it('sorts on header click, renders custom cells and the empty state', () => {
    const fixture = TestBed.createComponent(TableHost);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('table[data-testid="lanes"]')).toBeTruthy();
    expect(el.querySelectorAll('tbody .badge-ok').length).toBe(2);

    const kgHeader = el.querySelectorAll<HTMLButtonElement>('th .th-sort')[1];
    kgHeader.click();
    fixture.detectChanges();
    kgHeader.click();
    fixture.detectChanges();
    expect(el.querySelector('tbody tr td')?.textContent).toContain('VHHH');
    expect(el.querySelectorAll('th')[1].getAttribute('aria-sort')).toBe('descending');

    fixture.componentInstance.rows.set([]);
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="result-or-empty"]')?.textContent).toContain('No lanes.');
  });

  it('switches tabs with the arrow keys', () => {
    const fixture = TestBed.createComponent(TableHost);
    fixture.detectChanges();
    const first = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[role="tab"]')!;
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    fixture.detectChanges();
    expect(fixture.componentInstance.view).toBe('table');
  });
});

describe('StatusDot', () => {
  it('labels the status for screen readers', () => {
    const fixture = TestBed.createComponent(StatusDot);
    fixture.componentRef.setInput('status', 'waking');
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[aria-label]')?.getAttribute('aria-label')).toBe('API waking up');
  });
});

describe('Menus', () => {
  it('user menu emits sign out', () => {
    const fixture = TestBed.createComponent(UserMenu);
    fixture.componentRef.setInput('email', 'viewer@example.com');
    let signedOut = false;
    fixture.componentInstance.signOut.subscribe(() => (signedOut = true));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('[aria-haspopup]')!.click();
    fixture.detectChanges();
    expect(el.querySelector('[role="menu"]')?.hasAttribute('hidden')).toBe(false);
    el.querySelector<HTMLButtonElement>('[role="menuitem"]')!.click();
    expect(signedOut).toBe(true);
  });

  it('estimates popover keeps the full disclosure', () => {
    const fixture = TestBed.createComponent(EstimatesPopover);
    fixture.detectChanges();
    fixture.componentRef.setInput('source', 'opensky');
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('OpenSky');
  });
});

describe('chart theme', () => {
  it('uses compact kg axis labels and category colours', () => {
    expect(kgAxisLabel(1_200_000)).toBe('1.2M kg');
    const option = liftChart({ categories: ['W1'], series: [{ name: 'belly', data: [1] }] });
    const series = option.series as Array<{ name: string; itemStyle: { color: string } }>;
    expect(series[0].name).toBe('Belly');
    expect(series[0].itemStyle.color).toBe('#6C8EBF');
  });
});
