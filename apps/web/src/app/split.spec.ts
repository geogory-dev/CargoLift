import { kgCompact, sumByCategory } from './split';

describe('kgCompact', () => {
  it('shortens large kilogram values for axes', () => {
    expect(kgCompact(1_234_567)).toBe('1.2M kg');
    expect(kgCompact(850_000)).toBe('850K kg');
    expect(kgCompact(0)).toBe('0 kg');
    expect(kgCompact(12_500, false)).toBe('12.5K');
  });
});

describe('sumByCategory', () => {
  it('keeps unknown separate from freighter and belly', () => {
    const totals = sumByCategory([
      {
        period_start: '2026-11-23',
        period_end: '2026-11-30',
        body_category: 'freighter',
        flight_count: 2,
        estimated_payload_kg_sum: 10,
        unknown_type_count: 0,
        payload_sourced_count: 2,
      },
      {
        period_start: '2026-11-23',
        period_end: '2026-11-30',
        body_category: 'unknown',
        flight_count: 1,
        estimated_payload_kg_sum: 0,
        unknown_type_count: 1,
        payload_sourced_count: 0,
      },
    ]);
    expect(totals.find((row) => row.body_category === 'unknown')?.flight_count).toBe(1);
    expect(totals.find((row) => row.body_category === 'freighter')?.flight_count).toBe(2);
    expect(totals.find((row) => row.body_category === 'belly')).toBeUndefined();
  });
});
