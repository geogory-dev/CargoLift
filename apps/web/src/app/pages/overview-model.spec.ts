import { buildLanes, showFlightCounts, summarizeLift, type HubTrend } from './overview-model';

const row = (period: string, kg: number, flights = 1) => ({
  period_start: period,
  period_end: period,
  body_category: 'freighter',
  flight_count: flights,
  estimated_payload_kg_sum: kg,
  unknown_type_count: 0,
  payload_sourced_count: flights,
});

describe('overview lift helpers', () => {
  const hubs: HubTrend[] = [
    { icao: 'WMKK', iata: 'KUL', color: '#000', rows: [row('2026-10-19', 1000), row('2026-10-26', 1500)] },
    { icao: 'VHHH', iata: 'HKG', color: '#111', rows: [row('2026-10-26', 500, 2)] },
  ];

  it('compares the latest shared week with the one before it', () => {
    expect(summarizeLift(hubs)).toEqual({
      latestKg: 2000,
      previousKg: 1000,
      delta: 100,
      week: '2026-10-26',
    });
  });

  it('uses flight counts when every kilogram is unsourced', () => {
    const unsourced = hubs.map((hub) => ({
      ...hub,
      rows: hub.rows.map((item) => ({ ...item, estimated_payload_kg_sum: 0 })),
    }));
    expect(showFlightCounts(unsourced)).toBe(true);
    expect(showFlightCounts(hubs)).toBe(false);
    expect(summarizeLift(unsourced, 'flight_count').latestKg).toBe(3);
  });

  it('uses the latest week of each lane', () => {
    expect(
      buildLanes([
        {
          origin: 'VHHH',
          dest: 'WMKK',
          rows: [row('2026-10-19', 10, 1), row('2026-10-26', 40, 3)],
        },
      ]),
    ).toEqual([
      { id: 'VHHH-WMKK', lane: 'VHHH–WMKK', period: '2026-10-26', flights: 3, kg: 40 },
    ]);
  });
});
