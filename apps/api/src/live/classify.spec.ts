import { classifyFlight, loadClassifyTables } from './classify';
import { repoRoot } from './paths';

const tables = loadClassifyTables(repoRoot());

function classify(
  icaoType: string | null,
  model: string | null,
  callsign: string | null,
) {
  return classifyFlight({ icaoType, model, callsign, tables });
}

describe('classifyFlight', () => {
  it('uses the sourced freighter payload when the model says freighter', () => {
    const result = classify('B77L', '777F', 'SIA100');
    expect(result.bodyCategory).toBe('freighter');
    expect(result.estimatedPayloadKg).toBe(107_000);
    expect(result.flags).toEqual([]);
  });

  it('uses the compartment sum for a passenger 777-300ER', () => {
    const result = classify('B77W', '777-300ER', 'MAS100');
    expect(result.bodyCategory).toBe('belly');
    expect(result.estimatedPayloadKg).toBe(56_925);
    expect(result.flags).toEqual([]);
  });

  it('resolves an ambiguous type from a cargo callsign', () => {
    const result = classify('B77L', '', 'UPS777');
    expect(result.bodyCategory).toBe('freighter');
    expect(result.estimatedPayloadKg).toBe(107_000);
  });

  it('does not guess from a passenger callsign', () => {
    const result = classify('B77L', '', 'SIA100');
    expect(result.bodyCategory).toBe('unknown');
    expect(result.estimatedPayloadKg).toBeNull();
    expect(result.flags).toContain('unknown_type');
  });

  it('gives an unknown type code a null payload', () => {
    const result = classify('NOPE', '777F', 'FDX1');
    expect(result).toEqual({
      bodyCategory: 'unknown',
      estimatedPayloadKg: null,
      flags: ['unknown_type'],
    });
  });

  it('classifies the A330-200F from the model marker', () => {
    const result = classify('A332', 'A330-200F', 'CLX1');
    expect(result.bodyCategory).toBe('freighter');
    expect(result.estimatedPayloadKg).toBe(70_000);
  });

  it('flags a belly default that has no cited kilogram', () => {
    const result = classify('A359', '', 'SIA9');
    expect(result.bodyCategory).toBe('belly');
    expect(result.estimatedPayloadKg).toBeNull();
    expect(result.flags).toContain('unsourced_payload');
  });
});
