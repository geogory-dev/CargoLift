import {
  liveMode,
  parseBbox,
  pollIntervalSec,
  termsAllow,
} from './live-config';

const today = new Date('2026-11-30T12:00:00Z');

describe('termsAllow', () => {
  it('refuses a missing or stale confirmation', () => {
    expect(termsAllow({}, today).ok).toBe(false);
    expect(
      termsAllow(
        {
          OPENSKY_TERMS_CONFIRMED: 'yes',
          OPENSKY_TERMS_CHECKED_ON: '2026-10-01',
        },
        today,
      ).ok,
    ).toBe(false);
  });

  it('accepts a check inside the 30-day window', () => {
    expect(
      termsAllow(
        {
          OPENSKY_TERMS_CONFIRMED: 'yes',
          OPENSKY_TERMS_CHECKED_ON: '2026-11-29',
        },
        today,
      ).ok,
    ).toBe(true);
  });
});

describe('liveMode', () => {
  const open = {
    OPENSKY_TERMS_CONFIRMED: 'yes',
    OPENSKY_TERMS_CHECKED_ON: '2026-11-29',
    OPENSKY_CLIENT_ID: 'client',
    OPENSKY_CLIENT_SECRET: 'secret',
  };

  it('stays on replay when the terms gate is closed', () => {
    expect(
      liveMode({ ...open, OPENSKY_TERMS_CONFIRMED: 'no' }, today).source,
    ).toBe('replay');
  });

  it('stays on replay when credentials are missing', () => {
    expect(
      liveMode({ ...open, OPENSKY_CLIENT_SECRET: '  ' }, today).source,
    ).toBe('replay');
  });

  it('goes live only when the gate and credentials are both present', () => {
    expect(liveMode(open, today).source).toBe('live');
  });
});

describe('poll interval and bbox', () => {
  it('accepts 600 and rejects any other custom interval', () => {
    expect(pollIntervalSec(undefined)).toBe(300);
    expect(pollIntervalSec('600')).toBe(600);
    const warnings: string[] = [];
    expect(pollIntervalSec('60', (message) => warnings.push(message))).toBe(
      300,
    );
    expect(warnings[0]).toContain('300');
  });

  it('falls back when the bounding box is not four coordinates', () => {
    expect(parseBbox('1,2,3')).toEqual(parseBbox(undefined));
    expect(parseBbox('0.5,100.5,23.2,115')).toEqual({
      lamin: 0.5,
      lomin: 100.5,
      lamax: 23.2,
      lomax: 115,
    });
  });
});
