import { liveStats, updatedLabel, visibleAircraft, type LiveAircraft } from './model';

function aircraft(patch: Partial<LiveAircraft>): LiveAircraft {
  return {
    icao24: 'aa0001',
    callsign: 'UPS123',
    origin_country: 'United States',
    latitude: 3.1,
    longitude: 101.9,
    baro_altitude_m: 10000,
    on_ground: false,
    velocity_ms: 240,
    true_track_deg: 45,
    time_position: 1_700_000_000,
    last_contact: 1_700_000_000,
    icao_type: 'B77L',
    model: '777F',
    operator: null,
    body_category: 'freighter',
    estimated_payload_kg: 107_000,
    quality_flags: [],
    hub: 'KUL',
    ...patch,
  };
}

describe('visibleAircraft', () => {
  const rows = [
    aircraft({ icao24: '1', hub: 'KUL', body_category: 'freighter' }),
    aircraft({
      icao24: '2',
      hub: 'SIN',
      body_category: 'belly',
      estimated_payload_kg: 56_925,
      latitude: 1.2,
      longitude: 104,
    }),
    aircraft({
      icao24: '3',
      hub: 'HKG',
      body_category: 'unknown',
      estimated_payload_kg: null,
      on_ground: true,
      latitude: 22.3,
      longitude: 114,
    }),
  ];

  it('filters by hub and freighters', () => {
    expect(visibleAircraft(rows, 'SIN', false, null).map((item) => item.icao24)).toEqual(['2']);
    expect(visibleAircraft(rows, 'all', true, null).map((item) => item.icao24)).toEqual(['1']);
  });

  it('keeps only aircraft inside the map bounds', () => {
    const bounds = { west: 100, south: 2, east: 103, north: 4 };
    expect(visibleAircraft(rows, 'all', false, bounds).map((item) => item.icao24)).toEqual(['1']);
  });
});

describe('liveStats', () => {
  it('sums sourced airborne payloads and counts freighters in view', () => {
    const stats = liveStats([
      aircraft({ estimated_payload_kg: 107_000 }),
      aircraft({
        icao24: '2',
        body_category: 'belly',
        estimated_payload_kg: 56_925,
      }),
      aircraft({
        icao24: '3',
        body_category: 'freighter',
        estimated_payload_kg: 70_000,
        on_ground: true,
      }),
      aircraft({ icao24: '4', body_category: 'unknown', estimated_payload_kg: null }),
    ]);
    expect(stats.count).toBe(4);
    expect(stats.freighters).toBe(2);
    expect(stats.tonnes).toBeCloseTo(163.925, 3);
  });
});

describe('updatedLabel', () => {
  it('says how many minutes since the snapshot', () => {
    const generated = 1_700_000_000;
    expect(updatedLabel(0, generated * 1000)).toBe('Not updated yet');
    expect(updatedLabel(generated, generated * 1000 + 20_000)).toBe('Updated just now');
    expect(updatedLabel(generated, generated * 1000 + 60_000)).toBe('Updated 1 min ago');
    expect(updatedLabel(generated, generated * 1000 + 5 * 60_000)).toBe('Updated 5 min ago');
  });
});
