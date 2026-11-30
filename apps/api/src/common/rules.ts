import { BadRequestException } from '@nestjs/common';

export interface AlertRuleInput {
  name?: string;
  scope_type?: string;
  scope_key?: string;
  threshold_pct?: number;
  direction?: string;
  comparison_period?: string;
  is_active?: boolean;
}

export function assertAlertRule(input: AlertRuleInput) {
  const name = input.name?.trim() ?? '';
  if (name.length < 1 || name.length > 120) {
    throw new BadRequestException(
      'Rule name must be between 1 and 120 characters.',
    );
  }
  if (input.scope_type !== 'airport' && input.scope_type !== 'route') {
    throw new BadRequestException('Scope type must be airport or route.');
  }
  const scopeKey = (input.scope_key ?? '').trim().toUpperCase();
  if (input.scope_type === 'airport' && !/^[A-Z]{4}$/.test(scopeKey)) {
    throw new BadRequestException(
      'Airport scope key must be a 4-letter ICAO code.',
    );
  }
  if (input.scope_type === 'route' && !/^[A-Z]{4}-[A-Z]{4}$/.test(scopeKey)) {
    throw new BadRequestException('Route scope key must look like WMKK-VHHH.');
  }
  const threshold = Number(input.threshold_pct);
  if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 1000) {
    throw new BadRequestException(
      'Threshold percent must be greater than 0 and at most 1000.',
    );
  }
  if (
    input.direction !== 'up' &&
    input.direction !== 'down' &&
    input.direction !== 'either'
  ) {
    throw new BadRequestException('Direction must be up, down, or either.');
  }
  if (
    input.comparison_period !== 'week' &&
    input.comparison_period !== 'month'
  ) {
    throw new BadRequestException('Comparison period must be week or month.');
  }
  return {
    name,
    scope_type: input.scope_type,
    scope_key: scopeKey,
    threshold_pct: threshold,
    direction: input.direction,
    comparison_period: input.comparison_period,
    is_active: input.is_active !== false,
  };
}
