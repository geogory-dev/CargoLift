import { Component, Directive, TemplateRef, computed, contentChild, contentChildren, input, output, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { EmptyState } from './empty-state';

export type SortDir = 'asc' | 'desc';

export interface TableColumn<T> {
  /** Unique column id; also the row property read when `value` is not given. */
  key: string;
  label: string;
  /** 'right' for numbers: right-aligned with tabular figures. */
  align?: 'left' | 'right';
  sortable?: boolean;
  /** Raw value used for sorting and as the default cell text. */
  value?: (row: T) => string | number | null | undefined;
  /** Display text; defaults to the raw value, with null shown as an em dash. */
  format?: (row: T) => string;
  /** Render the cell in IBM Plex Mono (ICAO codes, callsigns). */
  mono?: boolean;
  /** CSS width for the column, e.g. '120px'. */
  width?: string;
}

export interface TableSort {
  key: string;
  dir: SortDir;
}

/**
 * Custom cell renderer for one column:
 * `<ng-template appCell="status" let-row><app-badge>{{ row.status }}</app-badge></ng-template>`
 */
@Directive({ selector: 'ng-template[appCell]' })
export class DataTableCell<T = unknown> {
  readonly column = input.required<string>({ alias: 'appCell' });
  constructor(readonly template: TemplateRef<{ $implicit: T }>) {}
}

/** Custom empty state: `<ng-template appTableEmpty>...</ng-template>`. Falls back to `emptyMessage`. */
@Directive({ selector: 'ng-template[appTableEmpty]' })
export class DataTableEmpty {
  constructor(readonly template: TemplateRef<unknown>) {}
}

/**
 * Generic table with sortable headers, sticky header, skeleton rows and an empty state.
 * - `columns`, `rows`: required.
 * - `rowKey`: stable id for tracking; defaults to the row index.
 * - `sort`: initial sort; clicking a sortable header sorts client-side and emits `sortChange`.
 *   Set `clientSort` to false when the parent sorts (the table then only reflects `sort`).
 * - `loading` + `skeletonRows`: placeholder rows while data loads.
 * - `maxHeight`: scroll height that keeps the header sticky (CSS length, '' for none).
 * - `caption`: accessible table name (visually hidden).
 * - `tableTestId`: sets data-testid on the inner <table>; data-testid on the host also works.
 */
@Component({
  selector: 'app-data-table',
  imports: [NgTemplateOutlet, EmptyState],
  host: { style: 'display:block' },
  template: `
    <div class="table-wrap" [style.--table-max-height]="maxHeight() || null">
      <table [attr.data-testid]="tableTestId() || null" [attr.aria-busy]="loading() || null">
        @if (caption()) { <caption class="sr-only">{{ caption() }}</caption> }
        <thead>
          <tr>
            @for (col of columns(); track col.key) {
              <th
                scope="col"
                [class.num]="col.align === 'right'"
                [style.width]="col.width || null"
                [attr.aria-sort]="col.sortable ? ariaSort(col.key) : null"
              >
                @if (col.sortable) {
                  <button type="button" class="th-sort" (click)="toggleSort(col.key)">
                    {{ col.label }}
                    <span class="th-sort-indicator" aria-hidden="true">{{ indicator(col.key) }}</span>
                  </button>
                } @else {
                  {{ col.label }}
                }
              </th>
            }
          </tr>
        </thead>
        <tbody>
          @if (loading()) {
            @for (i of skeleton(); track i) {
              <tr aria-hidden="true">
                @for (col of columns(); track col.key) {
                  <td [class.num]="col.align === 'right'"><span class="skeleton" [style.width]="col.align === 'right' ? '48px' : '70%'" [style.margin-left]="col.align === 'right' ? 'auto' : null"></span></td>
                }
              </tr>
            }
          } @else if (!sortedRows().length) {
            <tr>
              <td [attr.colspan]="columns().length">
                @if (emptyTpl(); as tpl) {
                  <ng-container [ngTemplateOutlet]="tpl.template" />
                } @else {
                  <app-empty [message]="emptyMessage()" />
                }
              </td>
            </tr>
          } @else {
            @for (row of sortedRows(); track trackRow($index, row)) {
              <tr>
                @for (col of columns(); track col.key) {
                  <td [class.num]="col.align === 'right'" [class.mono]="col.mono">
                    @if (cellTemplates().get(col.key); as tpl) {
                      <ng-container [ngTemplateOutlet]="tpl" [ngTemplateOutletContext]="{ $implicit: row }" />
                    } @else {
                      {{ display(col, row) }}
                    }
                  </td>
                }
              </tr>
            }
          }
        </tbody>
      </table>
    </div>
  `,
})
export class DataTable<T> {
  readonly columns = input.required<TableColumn<T>[]>();
  readonly rows = input.required<T[]>();
  readonly rowKey = input<((row: T) => string | number) | null>(null);
  readonly sort = input<TableSort | null>(null);
  readonly clientSort = input(true);
  readonly loading = input(false);
  readonly skeletonRows = input(5);
  readonly emptyMessage = input('Nothing matches these filters.');
  readonly maxHeight = input('640px');
  readonly caption = input('');
  readonly tableTestId = input('');

  readonly sortChange = output<TableSort>();

  private readonly cells = contentChildren(DataTableCell);
  protected readonly emptyTpl = contentChild(DataTableEmpty);
  private readonly userSort = signal<TableSort | null>(null);

  protected readonly activeSort = computed(() => this.userSort() ?? this.sort());
  protected readonly skeleton = computed(() => Array.from({ length: this.skeletonRows() }, (_, i) => i));
  protected readonly cellTemplates = computed(() => {
    const map = new Map<string, TemplateRef<{ $implicit: T }>>();
    for (const cell of this.cells()) map.set(cell.column(), cell.template as TemplateRef<{ $implicit: T }>);
    return map;
  });

  protected readonly sortedRows = computed(() => {
    const rows = this.rows();
    const sort = this.activeSort();
    if (!sort || !this.clientSort()) return rows;
    const col = this.columns().find((c) => c.key === sort.key);
    if (!col) return rows;
    const factor = sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => factor * compare(this.raw(col, a), this.raw(col, b)));
  });

  protected toggleSort(key: string) {
    const current = this.activeSort();
    const next: TableSort = current?.key === key && current.dir === 'asc' ? { key, dir: 'desc' } : { key, dir: 'asc' };
    this.userSort.set(next);
    this.sortChange.emit(next);
  }

  protected ariaSort(key: string) {
    const sort = this.activeSort();
    if (sort?.key !== key) return 'none';
    return sort.dir === 'asc' ? 'ascending' : 'descending';
  }

  protected indicator(key: string) {
    const sort = this.activeSort();
    if (sort?.key !== key) return '';
    return sort.dir === 'asc' ? '↑' : '↓';
  }

  protected trackRow(index: number, row: T) {
    const key = this.rowKey();
    return key ? key(row) : index;
  }

  protected display(col: TableColumn<T>, row: T): string {
    if (col.format) return col.format(row);
    const value = this.raw(col, row);
    return value === null || value === undefined || value === '' ? '—' : String(value);
  }

  private raw(col: TableColumn<T>, row: T) {
    return col.value ? col.value(row) : (row as Record<string, unknown>)[col.key] as string | number | null | undefined;
  }
}

function compare(a: unknown, b: unknown): number {
  const aEmpty = a === null || a === undefined || a === '';
  const bEmpty = b === null || b === undefined || b === '';
  if (aEmpty || bEmpty) return aEmpty === bEmpty ? 0 : aEmpty ? 1 : -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'en-GB', { numeric: true });
}
