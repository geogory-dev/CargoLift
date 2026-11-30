import { capDecision } from './cap';

describe('capDecision', () => {
  it('allows a question under the cap and refuses at the cap', () => {
    expect(capDecision(19, 20)).toEqual({ allowed: true, remaining: 1 });
    expect(capDecision(20, 20)).toEqual({ allowed: false, remaining: 0 });
  });

  it('refuses a broken cap instead of calling the model', () => {
    expect(capDecision(0, Number.NaN).allowed).toBe(false);
    expect(capDecision(0, -1).allowed).toBe(false);
  });
});
