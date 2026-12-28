/**
 * Runs are ordered and filtered by the instant they happened, not by the text
 * of their timestamp (#2139). `23:00-06:00` on the 10th is later than `01:00Z`
 * on the 11th, but sorts before it as text. A run with no readable time counts
 * as the oldest.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { historySection } from '../src/analysis/manhunter/history.js';
import { buildOrderPlan } from '../src/analysis/order/rank.js';
import { TTFF_WINDOW, ttffReport } from '../src/analysis/order/ttff-report.js';
import type { RunRecord } from '../src/history/record.js';
import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';

/** 2026-09-11T05:00Z: the later instant, but the smaller text. */
const LATER = '2026-09-10T23:00:00-06:00';
/** 2026-09-11T01:00Z: the earlier instant, but the larger text. */
const EARLIER = '2026-09-11T01:00:00Z';
const UNREADABLE = 'unknown';

/** Leaves the key out when there is no time, as a legacy row does. */
const at = (timestamp?: string) =>
  timestamp === undefined ? {} : { timestamp };

let tmp: string;
beforeEach(() => {
  tmp = mkTmp();
});
afterEach(() => {
  rmTmp(tmp);
});

function writeHistory(rel: string, runs: RunRecord[]): string {
  const path = join(tmp, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, runs.map((r) => JSON.stringify(r)).join('\n') + '\n');
  return path;
}

/** [label, older run's timestamp, newer run's timestamp] */
const PAIRS: [string, string | undefined, string][] = [
  ['mixed offsets', EARLIER, LATER],
  ['an unreadable time is the oldest', UNREADABLE, EARLIER],
  ['a missing time is the oldest', undefined, EARLIER],
  ['one UTC format', '2026-09-11T01:00:00Z', '2026-09-11T05:00:00Z'],
];

describe.each(PAIRS)('run order: %s', (_label, older, newer) => {
  it('canary order weights the newest failure most', () => {
    const failing = (id: string, file: string, timestamp?: string) => ({
      run_id: id,
      suite: 's',
      ...at(timestamp),
      tests: [{ test_name: 't', test_file: file, status: 'failed' }],
    });
    const quiet = [1, 2, 3].map((day) => ({
      run_id: `quiet-${day}`,
      suite: 's',
      timestamp: `2026-09-0${day}T00:00:00Z`,
      tests: [],
    }));
    const plan = buildOrderPlan({
      suite: 's',
      files: ['a-older.test.ts', 'b-newer.test.ts'],
      // Newest first in the file, so append order cannot give the answer.
      runs: [
        failing('newer', 'b-newer.test.ts', newer),
        failing('older', 'a-older.test.ts', older),
        ...quiet,
      ],
      changed: null,
      imports: null,
    });
    expect(plan.entries.map((e) => e.test_file)).toEqual([
      'b-newer.test.ts',
      'a-older.test.ts',
    ]);
  });

  it('the time-to-first-failure report keeps the first runs', () => {
    const measured = (id: string, ms: number, timestamp?: string) =>
      ({
        run_id: id,
        suite: 's',
        ...at(timestamp),
        order: { ttff_ordered_ms_estimate: ms, ttff_baseline_ms_estimate: 50 },
      }) as unknown as RunRecord;
    // One run over the window: 10 fast and 9 slow, so the run that takes the
    // last place decides the median.
    const settled = Array.from({ length: TTFF_WINDOW - 1 }, (_, i) =>
      measured(`r${i}`, i < 10 ? 1 : 100, '2026-09-01T00:00:00Z'),
    );
    const report = ttffReport(
      [measured('newer', 1, newer), measured('older', 100, older), ...settled],
      's',
    );
    expect(report.window).toBe(TTFF_WINDOW);
    expect(report.medianOrderedMs).toBe(50.5);
  });

  it('manhunter reports the latest run of the suite', () => {
    const base = { suite: 'api', schema_version: 3, total: 1, tests: [] };
    const path = writeHistory('history.jsonl', [
      { ...base, run_id: 'newer', ...at(newer), passed: 1, failed: 0 },
      { ...base, run_id: 'older', ...at(older), passed: 0, failed: 1 },
    ]);
    const section = historySection(path, 30);
    expect(section.facts[0]).toContain('latest run newer ');
    expect(section.eyes).toEqual([]);
  });
});

it('manhunter takes the later append when two runs share an instant', () => {
  const base = { suite: 'api', schema_version: 3, total: 1, tests: [] };
  const path = writeHistory('history.jsonl', [
    { ...base, run_id: 'first', timestamp: '2026-09-11T05:00:00Z' },
    { ...base, run_id: 'second', timestamp: LATER },
  ]);
  expect(historySection(path, 30).facts[0]).toContain('latest run second ');
});

describe.each(['spikes', 'common-failures'])(
  'analyze %s --since',
  (command) => {
    const since = '2026-09-11T00:00:00Z';

    async function keptSuites(cutoff: string): Promise<string[]> {
      const run = (suite: string, timestamp?: string): RunRecord => ({
        run_id: suite,
        suite,
        ...at(timestamp),
        total: 1,
        failed: 1,
        tests: [{ test_name: 't', status: 'failed', error_text: 'boom' }],
      });
      writeHistory(join('test-results', 'reports', 'history-v2.jsonl'), [
        run('after-by-offset', LATER),
        // 2026-09-10T22:30Z, although its text says the 11th.
        run('before-by-offset', '2026-09-11T00:30:00+02:00'),
        run('at-cutoff', '2026-09-11T00:00:00+00:00'),
        run('after-utc', EARLIER),
        run('before-utc', '2026-09-10T12:00:00Z'),
        run('unreadable', UNREADABLE),
        run('missing'),
      ]);
      const res = await invokeCanary(
        ['analyze', command, '--json', '--since', cutoff],
        { cwd: tmp },
      );
      expect(res.code).toBe(0);
      return (JSON.parse(res.stdout) as { suite: string }[]).map(
        (r) => r.suite,
      );
    }

    it('compares instants and drops runs with no readable time', async () => {
      expect(await keptSuites(since)).toEqual([
        'after-by-offset',
        'at-cutoff',
        'after-utc',
      ]);
    });

    it('refuses a cutoff it cannot read', async () => {
      const res = await invokeCanary(
        ['analyze', command, '--since', '7 days ago'],
        { cwd: tmp },
      );
      expect(res.code).toBe(2);
    });

    it('reads a bare date as midnight UTC', async () => {
      expect(await keptSuites('2026-09-11')).toEqual([
        'after-by-offset',
        'at-cutoff',
        'after-utc',
      ]);
    });
  },
);
