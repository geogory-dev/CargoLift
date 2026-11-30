import { deadReckon, nearestHub } from './geo';
import { FALLBACK_HUBS } from './hubs';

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

  it('leaves the fix alone when time or speed is missing', () => {
    expect(deadReckon(2.7, 101.7, 200, 90, 0, 300)).toEqual({
      latitude: 2.7,
      longitude: 101.7,
    });
    expect(deadReckon(2.7, 101.7, 0, 90, 100, 300)).toEqual({
      latitude: 2.7,
      longitude: 101.7,
    });
    expect(deadReckon(2.7, 101.7, 200, 90, -20, 300)).toEqual({
      latitude: 2.7,
      longitude: 101.7,
    });
  });
});

describe('nearestHub', () => {
  it('picks the nearest hub inside the radius', () => {
    expect(nearestHub(2.8, 101.8, FALLBACK_HUBS, 200)).toBe('KUL');
    expect(nearestHub(22.3, 113.9, FALLBACK_HUBS, 200)).toBe('HKG');
  });

  it('returns null when the aircraft is outside every hub', () => {
    expect(nearestHub(10, 108, FALLBACK_HUBS, 200)).toBeNull();
  });
});
