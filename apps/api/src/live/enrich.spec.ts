import { enrichState, isDisplayable, parseStateRow } from './enrich';
import { loadClassifyTables } from './classify';
import { FALLBACK_HUBS } from './hubs';
import { repoRoot } from './paths';
import { loadReplaySeeds, projectReplay } from './replay';

const tables = loadClassifyTables(repoRoot());

const vector = [
  'AA0001',
  'UPS123  ',
  'United States',
  1_700_000_000,
  1_700_000_010,
  101.9,
  3.1,
  11278,
  false,
  240,
  45,
  0,
  null,
  11300,
  null,
  false,
  0,
  6,
];

describe('enrichState', () => {
  it('parses a state vector and attaches the sourced freighter payload', () => {
    const raw = parseStateRow(vector);
    expect(raw?.callsign).toBe('UPS123');
    expect(raw?.icao24).toBe('aa0001');
    const aircraft = enrichState(
      raw!,
      { icaoType: 'B77L', model: '777F', operator: 'UPS' },
      tables,
      FALLBACK_HUBS,
      200,
    );
    expect(aircraft).toMatchObject({
      body_category: 'freighter',
      estimated_payload_kg: 107_000,
      hub: 'KUL',
      true_track_deg: 45,
      origin_country: 'United States',
    });
  });

  it('leaves the payload null when the icao24 is not in the registry', () => {
    const raw = parseStateRow(vector);
    const aircraft = enrichState(raw!, null, tables, FALLBACK_HUBS, 200);
    expect(aircraft?.body_category).toBe('unknown');
    expect(aircraft?.estimated_payload_kg).toBeNull();
    expect(aircraft?.quality_flags).toContain('unknown_type');
  });

  it('drops surface vehicles and contacts older than the TTL', () => {
    const truck = parseStateRow([...vector.slice(0, 17), 17]);
    expect(truck && isDisplayable(truck, 1_700_000_010, 900)).toBe(false);
    const stale = parseStateRow(vector);
    expect(stale && isDisplayable(stale, stale.lastContact + 901, 900)).toBe(
      false,
    );
    const fresh = parseStateRow(vector);
    expect(fresh && isDisplayable(fresh, fresh.lastContact + 30, 900)).toBe(
      true,
    );
  });

  it('classifies the synthetic replay into freighter, belly, and unknown', () => {
    const aircraft = projectReplay(
      loadReplaySeeds(repoRoot()),
      1_700_000_000,
      1_700_000_000,
      tables,
      FALLBACK_HUBS,
      200,
    );
    const byCallsign = new Map(aircraft.map((item) => [item.callsign, item]));
    expect(byCallsign.get('UPS123')).toMatchObject({
      body_category: 'freighter',
      estimated_payload_kg: 107_000,
      hub: 'KUL',
    });
    expect(byCallsign.get('SIA201')).toMatchObject({
      body_category: 'belly',
      estimated_payload_kg: 56_925,
    });
    expect(byCallsign.get('SIA900')).toMatchObject({
      body_category: 'belly',
      estimated_payload_kg: null,
    });
    expect(byCallsign.get('MAS088')?.body_category).toBe('unknown');
    expect(byCallsign.get('CPA221')?.body_category).toBe('unknown');
    expect(byCallsign.get('CLX456')).toMatchObject({
      body_category: 'freighter',
      estimated_payload_kg: 70_000,
      hub: 'SIN',
    });
    expect(byCallsign.get('AHK12')?.hub).toBe('HKG');
  });
});
