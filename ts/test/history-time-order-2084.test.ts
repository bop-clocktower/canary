/**
 * #2084: "latest" is an instant, not text. A store holds `Z`, `+00:00`,
 * offsets and fractions side by side, and those do not sort as text, so a
 * window, a summary or a spike could be built from the wrong runs.
 */

import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  buildAreaHealthReport,
  buildFailureSpikesReport,
} from '../src/analysis/reports.js';
import { describeFlakyWindow } from '../src/history/flake/window.js';
import { NdjsonHistoryStore } from '../src/history/ndjson-store.js';
import { sortedByTime } from '../src/util/order.js';
import { mkTmp } from './canary-cli-testkit.js';

/** Really 14:00Z, 13:00Z and 12:00Z: newest first by time, last by text. */
const NEWEST = '2026-06-01T09:00:00-05:00';
const MIDDLE = '2026-06-01T13:00:00Z';
const OLDEST = '2026-06-01T21:00:00+09:00';

describe('sortedByTime', () => {
  const order = (...times: unknown[]) =>
    sortedByTime(times.map((timestamp) => ({ timestamp }))).map(
      (r) => r.timestamp,
    );

  afterEach(() => vi.unstubAllEnvs());

  it('orders offsets by instant', () => {
    expect(order(NEWEST, OLDEST, MIDDLE)).toEqual([OLDEST, MIDDLE, NEWEST]);
  });

  it('reads a time with no zone as UTC, not as local', () => {
    vi.stubEnv('TZ', 'Asia/Tokyo');
    const zoneless = '2026-06-01T13:30:00';
    expect(order(zoneless, MIDDLE)).toEqual([MIDDLE, zoneless]);
  });

  it('keeps the given order on a tie, however the instant is written', () => {
    const same = ['2026-06-01T13:00:00+00:00', MIDDLE];
    expect(order(...same)).toEqual(same);
    expect(order(...[...same].reverse())).toEqual([...same].reverse());
  });

  it('puts rows with no readable time first, in the given order', () => {
    expect(order(MIDDLE, 'soon', '', null, undefined, 7)).toEqual([
      'soon',
      '',
      null,
      undefined,
      7,
      MIDDLE,
    ]);
  });

  it('leaves its input alone', () => {
    const rows = [{ timestamp: NEWEST }, { timestamp: OLDEST }];
    sortedByTime(rows);
    expect(rows.map((r) => r.timestamp)).toEqual([NEWEST, OLDEST]);
  });
});

describe('the store reads runs in time order', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkTmp();
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  /** Appended in text order, so text sorting leaves the file order alone. */
  const store = (): NdjsonHistoryStore => {
    const run = (
      id: string,
      timestamp: string,
      status: string,
      format: string,
    ) => ({
      schema_version: 2,
      run_id: id,
      suite: 'api',
      timestamp,
      reporter_format: format,
      total: 1,
      passed: status === 'passed' ? 1 : 0,
      failed: status === 'failed' ? 1 : 0,
      flaky: status === 'flaky' ? 1 : 0,
      tests: [{ test_name: 't', status }],
    });
    const lines = [
      run('newest', NEWEST, 'flaky', 'playwright'),
      run('middle', MIDDLE, 'passed', 'playwright'),
      run('oldest', OLDEST, 'passed', 'vitest'),
    ];
    const path = join(dir, 'history-v2.jsonl');
    writeFileSync(path, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
    return new NdjsonHistoryStore(path);
  };

  it('queryFlaky: the newest run is in the window', () => {
    const [row] = store().queryFlaky(1, null, 1);
    expect(row).toMatchObject({ test_name: 't', flake_rate_pct: 100 });
  });

  it('queryTimeline: oldest to newest', () => {
    expect(
      store()
        .queryTimeline('t')
        .map((e) => e.run_id),
    ).toEqual(['oldest', 'middle', 'newest']);
  });

  it('querySummary: the newest runs, oldest first', () => {
    const { runs } = store().querySummary('api', 2) as {
      runs: { run_id: string }[];
    };
    expect(runs.map((r) => r.run_id)).toEqual(['middle', 'newest']);
  });

  it('describeFlakyWindow describes the same run queryFlaky read', async () => {
    const s = store();
    const source = { readAll: async () => s.readAll() };
    expect(await describeFlakyWindow(source, 1, null)).toEqual({
      runs_read: 1,
      flaky_measurable: 'yes',
    });
  });
});

describe('the analysis reports read rows in time order', () => {
  it('finds a spike whose runs carry different offsets', () => {
    const row = (timestamp: string, failed: number) => ({
      suite: 'api',
      timestamp,
      total: 10,
      failed,
    });
    const report = buildFailureSpikesReport(
      [
        row('2026-06-01T09:00:00-05:00', 9), // 14:00Z
        row('2026-06-01T10:00:00-05:00', 9), // 15:00Z
        row('2026-06-01T12:00:00Z', 0),
        row('2026-06-01T13:00:00Z', 0),
      ],
      20,
    );
    expect(report).toContain('| api | 0.0% | 90.0% | +90.0pp |');
  });

  const area = (key: object, pass_rate: number) => ({
    area: 'members',
    suite: 'api',
    pass_rate,
    ...key,
  });

  it('reads an area trend by instant when rows carry times', () => {
    const report = buildAreaHealthReport(
      [area({ timestamp: NEWEST }, 0.5), area({ timestamp: OLDEST }, 0.9)],
      4,
    );
    expect(report).toMatch(/90\.0%.*50\.0%/);
  });

  it('keeps week labels in label order: they are not times', () => {
    const report = buildAreaHealthReport(
      [area({ week: '2026-W10' }, 0.5), area({ week: '2026-W09' }, 0.9)],
      4,
    );
    expect(report).toMatch(/90\.0%.*50\.0%/);
  });

  it('keeps label order when only some rows carry a week', () => {
    const report = buildAreaHealthReport(
      [area({ week: '2026-W10' }, 0.5), area({ timestamp: OLDEST }, 0.9)],
      4,
    );
    expect(report).toMatch(/90\.0%.*50\.0%/);
  });
});
