export interface RollupRow {
  period_start: string;
  period_end: string;
  body_category: string;
  flight_count: number;
  estimated_payload_kg_sum: number;
  unknown_type_count: number;
  payload_sourced_count: number;
}

export interface CategoryTotal {
  body_category: string;
  flight_count: number;
  estimated_payload_kg_sum: number;
  unknown_type_count: number;
  payload_sourced_count: number;
}

export function sumByCategory(rows: RollupRow[]): CategoryTotal[] {
  const by = new Map<string, CategoryTotal>();
  for (const row of rows) {
    const current = by.get(row.body_category) ?? {
      body_category: row.body_category,
      flight_count: 0,
      estimated_payload_kg_sum: 0,
      unknown_type_count: 0,
      payload_sourced_count: 0,
    };
    current.flight_count += Number(row.flight_count);
    current.estimated_payload_kg_sum += Number(row.estimated_payload_kg_sum);
    current.unknown_type_count += Number(row.unknown_type_count);
    current.payload_sourced_count += Number(row.payload_sourced_count);
    by.set(row.body_category, current);
  }
  return ['freighter', 'belly', 'unknown'].map((key) => by.get(key)).filter((row): row is CategoryTotal => !!row);
}

export function kg(value: number): string {
  return new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 }).format(value);
}

const oneDecimal = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 });
const COMPACT_STEPS: Array<[number, string]> = [
  [1e9, 'B'],
  [1e6, 'M'],
  [1e3, 'K'],
];

/** Short kilogram label for axes and KPI tiles, e.g. 1234567 -> "1.2M kg". */
export function kgCompact(value: number, withUnit = true): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  const step = COMPACT_STEPS.find(([size]) => Math.abs(n) >= size);
  const text = step ? `${oneDecimal.format(n / step[0])}${step[1]}` : oneDecimal.format(Math.round(n));
  return withUnit ? `${text} kg` : text;
}
