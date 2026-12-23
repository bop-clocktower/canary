/**
 * `canary analyze` reports are Markdown that is written to disk with
 * `--output` and pasted into PRs and issues (#2000, #1960). Every test name,
 * suite, area, category and error text comes from the run history, so each
 * must arrive with no live mention, issue reference, link, HTML or table
 * break, and an error prefix is a code span no backtick in it can close.
 */
import { describe, expect, it } from 'vitest';

import { buildDigest } from '../src/analysis/reports.js';
import {
  HOSTILE,
  MD_PROBE,
  expectInert,
  expectInertMarkdown,
} from './hostile-text-testkit.js';

// MD_PROBE plus a table-cell break, which a report table must also hold.
const M = `${MD_PROBE} | cell |`;
const spike = (suite: string, i: number, failed: number) => ({
  suite,
  timestamp: `2026-07-0${i}T00:00:00Z`,
  total: 10,
  failed,
});

function digest(value: string): string {
  return buildDigest({
    flaky: [
      {
        test_name: value,
        suite: value,
        area: value,
        flake_rate_pct: 50,
        flake_count: 5,
        total_runs: 10,
      },
    ],
    spikes: [1, 2, 3, 4].map((i) => spike(value, i, i > 2 ? 9 : 0)),
    areaHealth: [
      { area: value, suite: value, week: '2026-W01', pass_rate: 90 },
      { area: value, suite: value, week: '2026-W02', pass_rate: 50 },
    ],
    commonFailures: ['a', 'b'].map((s) => ({
      test_name: value,
      suite: `${value}${s}`,
      error_text: `x\`\`y ${value}`,
      failure_category: value,
    })),
    regressionCandidates: [
      {
        test_name: value,
        suite: value,
        area: value,
        first_failure_commit: value,
      },
    ],
    windowRuns: 10,
    deltaPp: 10,
    weeks: 4,
    minSuites: 2,
  });
}

describe('analyze Markdown reports (#2000, #1960)', () => {
  it('every table and list leaves planted Markdown inert', () => {
    // expectInertMarkdown skips code spans (the error prefix), where Markdown
    // is already inert.
    expectInertMarkdown(digest(M));
  });

  it('flattens escapes and controls in every field', () => {
    expectInert(digest(HOSTILE));
  });

  it('fences an error prefix longer than any backtick run in it', () => {
    expect(digest('e')).toContain('### ```x``y e…```');
  });

  it('keeps every table row a single row', () => {
    const rows = digest(M)
      .split('\n')
      .filter((l) => l.startsWith('| '));
    expect(rows.length).toBe(8);
    // Five-column tables have 6 live pipes; the flaky table has 8.
    for (const row of rows) {
      expect([6, 8]).toContain(row.match(/(?<!\\)\|/g)?.length);
    }
  });
});
