import { BadRequestException } from '@nestjs/common';
import { assertAlertRule } from './rules';

describe('assertAlertRule', () => {
  it('rejects a route key that is not an origin-destination pair', () => {
    expect(() =>
      assertAlertRule({
        name: 'Spike',
        scope_type: 'route',
        scope_key: 'KUL',
        threshold_pct: 25,
        direction: 'up',
        comparison_period: 'week',
      }),
    ).toThrow(BadRequestException);
  });

  it('normalises a valid airport rule', () => {
    expect(
      assertAlertRule({
        name: 'KUL drop',
        scope_type: 'airport',
        scope_key: 'wmkk',
        threshold_pct: 20,
        direction: 'down',
        comparison_period: 'month',
      }).scope_key,
    ).toBe('WMKK');
  });
});
