import { afterEach, describe, expect, it, vi } from 'vitest';

import { byRunTime, instantMs, ranSince } from './order.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('instantMs', () => {
  const FIVE_AM = Date.UTC(2026, 8, 11, 5);

  it.each([
    '2026-09-11T05:00:00Z',
    '2026-09-11T05:00:00.000+00:00',
    '2026-09-10T23:00:00-06:00',
    '2026-09-11T07:00:00+0200',
    '2026-09-11 05:00:00+00:00',
  ])('reads %s as the same instant', (raw) => {
    expect(instantMs(raw)).toBe(FIVE_AM);
  });

  it('reads a time with no zone as UTC on any machine', () => {
    vi.stubEnv('TZ', 'America/Denver');
    // Proves the stub took effect: the bare parse is local time.
    expect(Date.parse('2026-09-11T05:00:00')).not.toBe(FIVE_AM);
    expect(instantMs('2026-09-11T05:00:00')).toBe(FIVE_AM);
    expect(instantMs('2026-09-11')).toBe(Date.UTC(2026, 8, 11));
  });

  it.each([undefined, null, '', 'unknown', '1', '2026-13-01', '7 days ago'])(
    'is null for %s',
    (raw) => {
      expect(instantMs(raw)).toBeNull();
    },
  );
});

describe('byRunTime', () => {
  it('sorts unreadable times oldest and keeps append order on ties', () => {
    const runs = [
      { id: 'new', timestamp: '2026-09-10T23:00:00-06:00' },
      { id: 'tie-a', timestamp: '2026-09-11T01:00:00Z' },
      { id: 'none-a' },
      { id: 'tie-b', timestamp: '2026-09-11T01:00:00+00:00' },
      { id: 'none-b', timestamp: 'unknown' },
    ];
    expect([...runs].sort(byRunTime).map((r) => r.id)).toEqual([
      'none-a',
      'none-b',
      'tie-a',
      'tie-b',
      'new',
    ]);
  });
});

describe('byRunTime on equal instants', () => {
  it.each([
    [
      { timestamp: '2026-09-11T01:00:00Z' },
      { timestamp: '2026-09-10T19:00:00-06:00' },
    ],
    [{}, { timestamp: 'unknown' }],
  ])('returns 0 both ways for %o and %o', (a, b) => {
    expect(byRunTime(a, b)).toBe(0);
    expect(byRunTime(b, a)).toBe(0);
  });
});

describe('ranSince', () => {
  it('includes the cutoff itself and drops unreadable times', () => {
    const cutoff = Date.UTC(2026, 8, 11);
    expect(ranSince({ timestamp: '2026-09-11T02:00:00+02:00' }, cutoff)).toBe(
      true,
    );
    expect(ranSince({ timestamp: '2026-09-11T01:59:59+02:00' }, cutoff)).toBe(
      false,
    );
    expect(ranSince({}, cutoff)).toBe(false);
  });
});
