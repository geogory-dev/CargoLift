import { deadReckon } from './dead-reckon';
import { projectAircraft, type LiveAircraft } from './model';

describe('deadReckon', () => {
  it('moves due north by the distance flown', () => {
    const next = deadReckon(0, 0, 100, 0, 1000, 1000);
    expect(next.latitude).toBeCloseTo(0.8993216059187306, 6);
    expect(next.longitude).toBeCloseTo(0, 6);
  });

  it('moves due east from Kuala Lumpur', () => {
    const next = deadReckon(2.7456, 101.7099, 200, 90, 300, 300);
    expect(next.latitude).toBeCloseTo(2.7454781504495456, 6);
    expect(next.longitude).toBeCloseTo(102.25011305471845, 6);
  });

  it('caps extrapolation at the poll interval', () => {
    const capped = deadReckon(2.7456, 101.7099, 200, 90, 900, 300);
    const atCap = deadReckon(2.7456, 101.7099, 200, 90, 300, 300);
    expect(capped).toEqual(atCap);
  });

  it('leaves the fix alone when the aircraft is not moving', () => {
    expect(deadReckon(2.7, 101.7, 200, 90, 0, 300)).toEqual({
      latitude: 2.7,
      longitude: 101.7,
    });
    expect(deadReckon(2.7, 101.7, 200, 90, -20, 300)).toEqual({
      latitude: 2.7,
      longitude: 101.7,
    });
  });
});

describe('projectAircraft', () => {
  const aircraft: LiveAircraft = {
    icao24: 'aa0001',
    callsign: 'UPS123',
    origin_country: 'United States',
    latitude: 0,
    longitude: 0,
    baro_altitude_m: 10000,
    on_ground: false,
    velocity_ms: 100,
    true_track_deg: 0,
    time_position: 1_000,
    last_contact: 1_000,
    icao_type: 'B77L',
    model: '777F',
    operator: null,
    body_category: 'freighter',
    estimated_payload_kg: 107_000,
    quality_flags: [],
    hub: 'KUL',
  };

  it('projects from the last fix and stops at the poll interval', () => {
    const atCap = projectAircraft(aircraft, 2_000, 1_000);
    const pastCap = projectAircraft(aircraft, 9_000, 1_000);
    expect(pastCap).toEqual(atCap);
    expect(atCap.latitude).toBeGreaterThan(aircraft.latitude);
  });

  it('does not move an aircraft that is on the ground', () => {
    const parked = projectAircraft({ ...aircraft, on_ground: true }, 2_000, 300);
    expect(parked).toEqual({ latitude: 0, longitude: 0 });
  });
});
