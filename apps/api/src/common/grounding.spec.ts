import { ungroundedNumbers } from './grounding';

describe('ungroundedNumbers', () => {
  it('accepts a figure that came back from a tool', () => {
    const warnings = ungroundedNumbers(
      'WMKK departing lift for 2026-11-23 was 107000 kg.',
      'What flew from WMKK?',
      [{ totals: { estimated_payload_kg_sum: 107000 } }],
    );
    expect(warnings).toEqual([]);
  });

  it('flags a number the tools did not return', () => {
    const warnings = ungroundedNumbers(
      'Yield is 4.5 dollars per kilo.',
      'What is the yield?',
      [],
    );
    expect(warnings).toContain('4.5');
  });
});
