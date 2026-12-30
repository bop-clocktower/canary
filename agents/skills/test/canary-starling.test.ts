import fs, {
  existsSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  historyToRun,
  RUNS_PER_SUITE,
  selectRuns,
} from '../claude-code/starling/scripts/runs.mjs';
import { flakyTests } from '../claude-code/starling/scripts/flaky.mjs';
import { registerRows } from '../claude-code/starling/scripts/register.mjs';
import {
  ciReadyAssessments,
  CI_READY_METRICS,
  latestPerKey,
  withAbstentions,
} from '../claude-code/starling/scripts/assess.mjs';
import { parseConfig } from '../claude-code/starling/scripts/config.mjs';
import { composeFeed } from '../claude-code/starling/scripts/feed.mjs';
import { main as starlingMain } from '../claude-code/starling/scripts/cli.mjs';
import { validateDocument } from '../lib/contracts/validate.mjs';

const SCOPE = { id: 'canary', env: 'ci' };

const historyRow = (over: Record<string, unknown> = {}) => ({
  run_id: 'r1',
  suite: 'ts-engine',
  branch: 'main',
  commit_sha: 'abc1234',
  timestamp: '2026-10-06T10:00:00Z',
  duration_ms: 60000,
  total: 2,
  passed: 1,
  failed: 1,
  flaky: 0,
  skipped: 0,
  schema_version: 3,
  tests: [
    { test_name: 'a', test_file: 'test/a.test.ts', status: 'passed' },
    {
      test_name: 'b',
      test_file: 'test/b.test.ts',
      status: 'failed',
      error_text: 'boom',
    },
  ],
  ...over,
});

// historyToRun returns {run: null} for a left-out row; narrow for the tests
// that expect a record, so a null fails loudly instead of as a TypeError.
const runOf = (row: ReturnType<typeof historyRow>) => {
  const { run, skipped } = historyToRun(row, SCOPE);
  if (run === null) throw new Error(`expected a run record: ${skipped}`);
  return run;
};

describe('historyToRun (assumption C)', () => {
  it('derives started_at from timestamp minus duration and validates', () => {
    const run = runOf(historyRow());
    expect(run.run.finished_at).toBe('2026-10-06T10:00:00Z');
    expect(run.run.started_at).toBe('2026-10-06T09:59:00.000Z');
    expect(run.run.status).toBe('failed');
    expect(run.results.map((r: { status: string }) => r.status)).toEqual([
      'passed',
      'failed',
    ]);
    expect(validateDocument(run, { layer: 'run' }).errors).toEqual([]);
  });

  it('carries what the run and each test ran against, and adds nothing', () => {
    const tests = [
      { test_name: 'a', test_file: 'a.ts', status: 'passed' },
      {
        test_name: 'b',
        test_file: 'a.ts',
        status: 'passed',
        ran_against: null,
      },
    ];
    const run = runOf(historyRow({ ran_against: 'live', tests }));
    expect(run.run.ran_against).toBe('live');
    expect('ran_against' in run.results[0]).toBe(false);
    expect(run.results[1].ran_against).toBeNull();
    expect('ran_against' in runOf(historyRow()).run).toBe(false);
    expect(validateDocument(run, { layer: 'run' }).errors).toEqual([]);
  });

  // The contract refuses an empty label, which would cost the whole feed.
  it('reads a label that is not text as not valid', () => {
    const run = runOf(historyRow({ ran_against: '' }));
    expect(run.run.ran_against).toBeNull();
  });

  it.each([
    ['no timestamp', { timestamp: undefined }],
    ['no duration', { duration_ms: null }],
    [
      'an unknown test status',
      { tests: [{ test_name: 'a', test_file: 'a.ts', status: 'todo' }] },
    ],
    [
      'an absolute test path',
      { tests: [{ test_name: 'a', test_file: '/abs/a.ts', status: 'passed' }] },
    ],
  ])('leaves out a row with %s, naming why', (_why, over) => {
    const out = historyToRun(historyRow(over), SCOPE);
    expect(out.run).toBeNull();
    expect(out.skipped).toMatch(/r1/);
  });

  // #1151: a suite whose setup throws fails in 0 ms. Leaving it out would show
  // the last good run as the latest.
  it('keeps a failed run that took no time', () => {
    const { run } = historyToRun(
      historyRow({
        duration_ms: 0,
        tests: [{ test_name: 'a', test_file: 'a.ts', status: 'failed' }],
        ...{ total: 1, passed: 0, failed: 1, flaky: 0, skipped: 0 },
      }),
      SCOPE,
    );
    expect(run!.run.status).toBe('failed');
    expect(validateDocument(run, { layer: 'run' }).errors).toEqual([]);
  });

  it.each(['2026-13-40T00:00:00Z', '2026-10-06T25:00:00Z'])(
    'leaves out a row whose ISO-shaped timestamp %s is no instant',
    (timestamp) => {
      const out = historyToRun(historyRow({ timestamp }), SCOPE);
      expect(out.run).toBeNull();
      expect(out.skipped).toMatch(/r1: unparseable timestamp/);
    },
  );

  it('leaves out a row with neither tests nor any count — never a 0-test pass', () => {
    const out = historyToRun(
      historyRow({
        tests: undefined,
        passed: undefined,
        failed: undefined,
        flaky: undefined,
        skipped: undefined,
      }),
      SCOPE,
    );
    expect(out.run).toBeNull();
    expect(out.skipped).toMatch(/r1: neither tests nor any count/);
  });

  it.each([
    ['a fractional count', { passed: 1.5 }],
    ['a negative count', { failed: -1 }],
    ['a string count', { flaky: '2' }],
  ])('leaves out a row with %s rather than zeroing it', (_why, over) => {
    for (const tests of [undefined, historyRow().tests]) {
      const out = historyToRun(historyRow({ ...over, tests }), SCOPE);
      expect(out.run).toBeNull();
      expect(out.skipped).toMatch(/r1: \w+ is .+, not a count/);
    }
  });

  it('carries results null, totals from the counts, for a count-only row', () => {
    const run = runOf(historyRow({ tests: undefined }));
    expect(run.results).toBeNull();
    expect(run.totals).toEqual({
      passed: 1,
      failed: 1,
      flaky: 0,
      skipped: 0,
      timed_out: 0,
      interrupted: 0,
      total: 2,
    });
    expect(validateDocument(run, { layer: 'run' }).errors).toEqual([]);
  });
});

describe('selectRuns (D15)', () => {
  const runAt = (i: number, suite = 'ts-engine') =>
    historyToRun(
      historyRow({
        run_id: `r${i}`,
        suite,
        timestamp: new Date(Date.UTC(2026, 9, 1, 0, i)).toISOString(),
      }),
      SCOPE,
    ).run;

  it('keeps the newest 30 per suite, results only on the newest', () => {
    const all = [...Array(35).keys()]
      .map((i) => runAt(i))
      .concat(runAt(0, 'api'));
    const { feed, window } = selectRuns(all);
    const engine = feed.filter((r: any) => r.run.suite === 'ts-engine');
    expect(RUNS_PER_SUITE).toBe(30);
    expect(engine).toHaveLength(30);
    expect(engine[0].run.id).toBe('r34');
    expect(engine.filter((r: any) => r.results !== null)).toHaveLength(1);
    expect(
      feed.filter((r: any) => r.run.suite === 'api')[0].results,
    ).not.toBeNull();
    // The window keeps every kept run's results, for flaky[] (Task 12).
    expect(window.every((r: any) => r.results !== null)).toBe(true);
    for (const r of feed)
      expect(validateDocument(r, { layer: 'run' }).errors).toEqual([]);
  });

  // An older run loses its test list, and with it the labels that lowered it.
  it.each([
    ['a weaker test', 'live', 'mocked', 'mocked'],
    ['a test whose label was not valid', 'live', null, null],
    ['nothing weaker', 'mocked', 'live', 'mocked'],
    ['no label at all', undefined, undefined, undefined],
  ])('an older run keeps its weakest label: %s', (_why, run, own, kept) => {
    const [older, newest] = [runAt(1)!, runAt(2)!];
    if (run) older.run.ran_against = run;
    if (own !== undefined) older.results![0].ran_against = own;
    const { feed } = selectRuns([older, newest]);
    const out = feed.find((r: any) => r.run.id === 'r1')!;
    expect(out.results).toBeNull();
    expect(out.run.ran_against).toBe(kept);
    expect(older.run.ran_against).toBe(run);
  });

  it('windows by logical run: every shard of the newest run keeps results', () => {
    // r40 ran as two shards that finished a minute apart; the logical run's
    // time is its last shard's. 30 older runs: 29 survive beside r40.
    const sharded = [1, 2].map((s) => shardOf(runAt(40 + s), 'r40', s));
    const older = [...Array(30).keys()].map((i) => runAt(i));
    const { feed, window } = selectRuns([...older, ...sharded]);
    expect(feed).toHaveLength(31);
    const withResults = feed.filter((r: any) => r.results !== null);
    expect(withResults.map((r: any) => r.run.id).sort()).toEqual([
      'r40-s1of2',
      'r40-s2of2',
    ]);
    expect(window.map((r: any) => r.run.id)).not.toContain('r0');
    for (const r of feed)
      expect(validateDocument(r, { layer: 'run' }).errors).toEqual([]);
  });

  describe('a logical run missing shards (#1200)', () => {
    // r9 is an older, complete three-shard run; r10 is "re-run failed jobs":
    // only its second shard reported, and it is the newest.
    const complete = [1, 2, 3].map((s) => shardOf(runAt(s), 'r9', s, 3));
    const ids = (rs: any[]) => rs.map((r: any) => r.run.id).sort();

    it('leaves out a run with 1 of 3 shards and names it in notes', () => {
      const partial = shardOf(runAt(20), 'r10', 2, 3);
      const notes: string[] = [];
      const { feed, window } = selectRuns([...complete, partial], notes);
      expect(ids(feed)).toEqual(['r9-s1of3', 'r9-s2of3', 'r9-s3of3']);
      expect(ids(window)).toEqual(ids(feed));
      // The complete run, not the partial one, now carries the results.
      expect(feed.every((r: any) => r.results !== null)).toBe(true);
      expect(notes).toEqual([
        'left out run r10 (suite ts-engine): 1 of 3 shards reported',
      ]);
    });

    it('does not count a duplicate shard index as a distinct shard', () => {
      const dupes = [1, 1, 2].map((s) => shardOf(runAt(20 + s), 'r10', s, 3));
      const notes: string[] = [];
      const { feed } = selectRuns([...complete, ...dupes], notes);
      expect(feed.map((r: any) => r.run.id)).not.toContain('r10-s1of3');
      expect(notes).toEqual([
        'left out run r10 (suite ts-engine): 2 of 3 shards reported',
      ]);
    });

    it('does not count an index past shard.total as one of its shards', () => {
      const odd = [1, 2, 4].map((s) => shardOf(runAt(20 + s), 'r10', s, 3));
      const notes: string[] = [];
      selectRuns([...complete, ...odd], notes);
      expect(notes).toEqual([
        'left out run r10 (suite ts-engine): 2 of 3 shards reported',
      ]);
    });

    it('keeps a run that has every shard, with no note', () => {
      const notes: string[] = [];
      const { feed } = selectRuns(complete, notes);
      expect(ids(feed)).toEqual(['r9-s1of3', 'r9-s2of3', 'r9-s3of3']);
      expect(notes).toEqual([]);
    });

    it('leaves a non-sharded run alone', () => {
      const notes: string[] = [];
      const { feed } = selectRuns([runAt(1), runAt(2)], notes);
      expect(ids(feed)).toEqual(['r1', 'r2']);
      expect(notes).toEqual([]);
    });
  });
});

/** `run` as shard `s` of `n` of the logical run `id` (the reporter's id shape). */
function shardOf(run: any, id: string, s: number, n = 2) {
  return {
    ...run,
    run: { ...run.run, id: `${id}-s${s}of${n}`, shard: { index: s, total: n } },
  };
}

describe('flakyTests (D13)', () => {
  it('counts a test once, with flaky runs over runs that carry results', () => {
    const mk = (i: number, status: string) =>
      historyToRun(
        historyRow({
          run_id: `r${i}`,
          timestamp: new Date(Date.UTC(2026, 9, 1, 0, i)).toISOString(),
          passed: status === 'passed' ? 1 : 0,
          flaky: status === 'flaky' ? 1 : 0,
          failed: 0,
          total: 1,
          tests: [{ test_name: 'a', test_file: 'test/a.test.ts', status }],
        }),
        SCOPE,
      ).run;
    const counted = historyToRun(
      historyRow({ run_id: 'c', tests: undefined }),
      SCOPE,
    ).run;
    const rows = flakyTests([
      mk(1, 'flaky'),
      mk(2, 'passed'),
      mk(3, 'flaky'),
      counted,
    ]);
    expect(rows).toEqual([
      {
        scope: SCOPE,
        suite: 'ts-engine',
        title: 'a',
        file: 'test/a.test.ts',
        flaky_runs: 2,
        window_runs: 3,
      },
    ]);
  });

  it('counts logical runs, not shard records', () => {
    const shard = (i: number, s: number, status: string) =>
      shardOf(
        historyToRun(
          historyRow({
            run_id: `r${i}`,
            timestamp: new Date(Date.UTC(2026, 9, 1, 0, i, s)).toISOString(),
            tests: [{ test_name: 'a', test_file: 'test/a.test.ts', status }],
          }),
          SCOPE,
        ).run,
        `r${i}`,
        s,
      );
    const rows = flakyTests([
      shard(1, 1, 'flaky'),
      shard(1, 2, 'passed'),
      shard(2, 1, 'flaky'),
      shard(2, 2, 'passed'),
    ]);
    expect(rows).toMatchObject([{ title: 'a', flaky_runs: 2, window_runs: 2 }]);
    // Flaking on both shards of one run (two projects) is still one run.
    const both = flakyTests([shard(1, 1, 'flaky'), shard(1, 2, 'flaky')]);
    expect(both).toMatchObject([{ flaky_runs: 1, window_runs: 1 }]);
  });
});

describe('registerRows (fork C)', () => {
  const ledgerRow = (over = {}) => ({
    test: 'adds',
    file: 'tests/cart.test.ts',
    kind: 'skipped',
    marker: 'it.skip',
    commit: 'abc1234',
    author: 'Someone',
    date: '2026-10-01T12:00:00+02:00',
    reason: 'chore: skip cart',
    cause: '',
    issue: '',
    ...over,
  });

  it('maps a ledger row, without author, empty cause/issue as null', () => {
    const { rows, skipped } = registerRows([ledgerRow()], SCOPE);
    expect(skipped).toEqual([]);
    expect(rows).toEqual([
      {
        scope: SCOPE,
        title: 'adds',
        file: 'tests/cart.test.ts',
        kind: 'skipped',
        reason: 'chore: skip cart',
        recorded_at: '2026-10-01T12:00:00+02:00',
        commit: 'abc1234',
        cause: null,
        issue: null,
        expires_on: null,
      },
    ]);
  });

  it('carries a v1 ledger row ticket as the issue', () => {
    // v1 wrote the tracker link as `ticket` and had no `issue` (#781).
    const { issue: _, ...v1 } = ledgerRow();
    const { rows } = registerRows(
      [{ ...v1, ticket: 'https://example.test/issues/7' }],
      SCOPE,
    );
    expect(rows[0].issue).toBe('https://example.test/issues/7');
  });

  it('leaves out a row with no date, commit or reason, and counts it', () => {
    const { rows, skipped } = registerRows(
      [ledgerRow({ date: '' }), ledgerRow({ commit: '' })],
      SCOPE,
    );
    expect(rows).toEqual([]);
    expect(skipped).toHaveLength(2);
  });
});

describe('ciReadyAssessments (P1, crit 8)', () => {
  const NOW = '2026-10-06T12:00:00.000Z';
  const report = (checks: object[]) => ({
    observed_at: '2026-10-06T11:00:00.000Z',
    verdict: 'incomplete',
    checked: 1,
    checks,
  });
  /** Every row, real then synthetic. */
  const all = (...args: Parameters<typeof ciReadyAssessments>) => {
    const { real, synthetic } = ciReadyAssessments(...args);
    return [...real, ...synthetic];
  };

  it('is not-assessed for every metric when no report was supplied — planted absence', () => {
    const out = all(null, SCOPE, { now: NOW, source: null });
    expect(out.map((a: any) => a.metric)).toEqual(CI_READY_METRICS);
    for (const a of out) {
      expect(a.status).toBe('not-assessed');
      expect(a.value).toBeNull();
      expect(a.reason).toMatch(/no ci-ready report/);
      expect(validateDocument(a, { layer: 'assessment' }).errors).toEqual([]);
    }
  });

  it('carries a skipped check as not-assessed with its own reason (no inventory)', () => {
    const skip = {
      name: 'coverage-depth',
      verdict: 'skip',
      reason:
        'no .canary/test-inventory.json: run `canary inventory` to produce it',
      measure: null,
    };
    const a = all(report([skip]), SCOPE, {
      now: NOW,
      source: 'ci-ready.json',
    })[0];
    expect(a).toMatchObject({
      status: 'not-assessed',
      value: null,
      reason: skip.reason,
      observed_at: '2026-10-06T11:00:00.000Z',
    });
  });

  it('maps pass/warn/fail with a measure to healthy/degraded/critical', () => {
    const m = { value: 0.2, unit: 'ratio', denominator: 5 };
    const out = all(
      report(
        ['pass', 'warn', 'fail'].map((verdict) => ({
          name: 'flakiness',
          verdict,
          reason: 'x',
          measure: m,
        })),
      ),
      SCOPE,
      { now: NOW, source: 'ci-ready.json' },
    );
    const flak = out.filter((a: any) => a.metric === 'flakiness');
    expect(flak.map((a: any) => a.status)).toEqual([
      'healthy',
      'degraded',
      'critical',
    ]);
    expect(flak[0]).toMatchObject({
      value: 0.2,
      unit: 'ratio',
      evidence: { tier: null, denominator: 5 },
      sources: ['ci-ready.json'],
    });
    for (const a of out)
      expect(validateDocument(a, { layer: 'assessment' }).errors).toEqual([]);
  });

  it('a check with a verdict but no measure is not-assessed (thin window, structural zero)', () => {
    const out = all(
      report([
        {
          name: 'flakiness',
          verdict: 'pass',
          reason: 'structural zero',
          measure: null,
        },
      ]),
      SCOPE,
      { now: NOW, source: 'r.json' },
    );
    expect(out.find((a: any) => a.metric === 'flakiness')).toMatchObject({
      status: 'not-assessed',
      reason: 'structural zero',
    });
  });

  it('marks absences it generated as synthetic, never as real records', () => {
    const none = ciReadyAssessments(null, SCOPE, { now: NOW, source: null });
    expect(none.real).toEqual([]);
    expect(none.synthetic).toHaveLength(CI_READY_METRICS.length);
    const dated = ciReadyAssessments(report([]), SCOPE, {
      now: NOW,
      source: 'r.json',
    });
    expect(dated.real).toEqual([]);
    expect(dated.synthetic).toHaveLength(CI_READY_METRICS.length);
  });

  it('treats an undated report as absent, naming it and the missing observed_at', () => {
    const { observed_at: _, ...undated } = report([
      {
        name: 'flakiness',
        verdict: 'pass',
        reason: 'x',
        measure: { value: 0, unit: 'ratio', denominator: 9 },
      },
    ]);
    const out = ciReadyAssessments(undated, SCOPE, {
      now: NOW,
      source: 'r.json',
    });
    expect(out.real).toEqual([]);
    expect(out.note).toMatch(/r\.json.*observed_at/);
    for (const a of out.synthetic) {
      expect(a).toMatchObject({ status: 'not-assessed', value: null });
      expect(a.reason).toMatch(/r\.json.*observed_at/);
      expect(validateDocument(a, { layer: 'assessment' }).errors).toEqual([]);
    }
  });

  it('names a metric the report does not carry', () => {
    const out = all(report([]), SCOPE, {
      now: NOW,
      source: 'r.json',
    });
    expect(out.find((a: any) => a.metric === 'suite-runtime')?.reason).toMatch(
      /no suite-runtime check/,
    );
  });
});

describe('latestPerKey (crit 19)', () => {
  const a = (observed_at: string, value: number, scope = SCOPE) => ({
    scope,
    source: 's',
    metric: 'm',
    observed_at,
    value,
  });
  it('keeps only the latest observed_at per scope.id + scope.env + source + metric', () => {
    const out = latestPerKey([
      a('2026-10-01T00:00:00Z', 1),
      a('2026-10-03T00:00:00Z', 3),
      a('2026-10-02T00:00:00Z', 2),
      a('2026-10-01T00:00:00Z', 9, { id: 'canary', env: 'prod' }),
    ]);
    expect(out.map((x: any) => x.value).sort()).toEqual([3, 9]);
  });
  it('compares instants, not strings, across offsets', () => {
    const out = latestPerKey([
      a('2026-10-01T10:00:00+02:00', 1),
      a('2026-10-01T09:00:00Z', 2),
    ]);
    expect(out.map((x: any) => x.value)).toEqual([2]);
  });
});

describe('withAbstentions (D4)', () => {
  const row = (metric: string, status: string, source = 's') => ({
    scope: SCOPE,
    source,
    metric,
    status,
  });
  it('fills only keys no real record holds', () => {
    const out = withAbstentions(
      [row('m', 'healthy')],
      [row('m', 'not-assessed'), row('n', 'not-assessed')],
    );
    expect(out).toEqual([row('m', 'healthy'), row('n', 'not-assessed')]);
  });
});

describe('loadConfig and composeFeed', () => {
  it('reads scope and declared suites; refuses a config without a full scope', () => {
    expect(parseConfig({ scope: SCOPE, suites: ['ts-engine'] })).toMatchObject({
      scope: SCOPE,
      suites: [{ scope: SCOPE, suite: 'ts-engine' }],
    });
    expect(parseConfig({ scope: SCOPE }).suites).toBeNull(); // D12: undeclared ≠ []
    expect(() => parseConfig({ scope: { id: 'canary' } })).toThrow(
      /scope\.env/,
    );
  });

  it('composes a valid feed whose scopes are every scope it carries', () => {
    const run = runOf(historyRow());
    const other = { ...run, scope: { id: 'web', env: 'prod' } };
    const { doc, errors } = composeFeed({
      config: parseConfig({ scope: SCOPE, suites: ['ts-engine'] }),
      runs: [run, other],
      flaky: [],
      assessments: [],
      register: [],
      now: '2026-10-06T12:00:00.000Z',
    });
    expect(errors).toEqual([]);
    expect(doc.scopes).toEqual([SCOPE, { id: 'web', env: 'prod' }]);
  });

  it('returns the validator errors for an invalid feed', () => {
    const bad = { ...runOf(historyRow()), contract: 'canary.run/9' };
    const { errors } = composeFeed({
      config: parseConfig({ scope: SCOPE }),
      runs: [bad],
      flaky: [],
      assessments: [],
      register: [],
      now: '2026-10-06T12:00:00.000Z',
    });
    expect(errors.length).toBeGreaterThan(0);
  });
});

describe('canary-starling (end to end)', () => {
  const CI_AT = '2026-10-06T11:00:00.000Z';
  const runFile = {
    contract: 'canary.run/1',
    scope: { id: 'web', env: 'prod' },
    producer: {
      name: 'canary-test-cli/reporter',
      version: '9.0.0',
      channel: 'ci',
    },
    run: {
      id: '42-1',
      suite: 'e2e',
      branch: 'main',
      commit_sha: 'abc1234',
      started_at: '2026-10-06T09:00:00Z',
      finished_at: '2026-10-06T09:01:00Z',
      ci_url: null,
      status: 'passed',
      shard: null,
    },
    totals: {
      passed: 1,
      failed: 0,
      flaky: 0,
      skipped: 0,
      timed_out: 0,
      interrupted: 0,
      total: 1,
    },
    results: [
      {
        title: 'a',
        file: 'tests/a.spec.ts',
        status: 'passed',
        duration_ms: 5,
        retries: 0,
        area: null,
        tags: [],
        error: null,
      },
    ],
    collected: null,
  };
  const olderFlakiness = {
    contract: 'canary.assessment/1',
    scope: SCOPE,
    source: 'canary.ci-ready',
    metric: 'flakiness',
    status: 'healthy',
    value: 0,
    unit: 'ratio',
    reason: null,
    evidence: { tier: null, denominator: 10 },
    observed_at: '2026-10-01T00:00:00.000Z',
    sources: [],
    verified_by: null,
    verified_at: null,
  };
  const ciReady = {
    observed_at: CI_AT,
    verdict: 'incomplete',
    checked: 1,
    checks: [
      {
        name: 'coverage-depth',
        verdict: 'skip',
        reason:
          'no .canary/test-inventory.json: run `canary inventory` to produce it',
        measure: null,
      },
      {
        name: 'flakiness',
        verdict: 'warn',
        reason: '1 flaky',
        measure: { value: 0.05, unit: 'ratio', denominator: 20 },
      },
    ],
  };

  /** A tmp dir of inputs; `over` replaces a file's content, `null` omits it. */
  function fixture(over: Record<string, unknown> = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'starling-'));
    const files: Record<string, unknown> = {
      'canary-site.config.json': { scope: SCOPE, suites: ['ts-engine'] },
      'history-v2.jsonl': [
        historyRow({ run_id: 'h1' }),
        historyRow({ run_id: 'h2', timestamp: '2026-10-06T10:30:00Z' }),
      ],
      'ci-ready.json': ciReady,
      'old-assessment.json': olderFlakiness,
      'run.json': runFile,
      ...over,
    };
    for (const [name, content] of Object.entries(files)) {
      if (content === null) continue;
      const text = name.endsWith('.jsonl')
        ? (content as object[]).map((r) => JSON.stringify(r)).join('\n') + '\n'
        : JSON.stringify(content);
      writeFileSync(join(dir, name), text, 'utf8');
    }
    return dir;
  }
  const argv = (dir: string, extra: string[] = []) => [
    '--config',
    join(dir, 'canary-site.config.json'),
    '--history',
    join(dir, 'history-v2.jsonl'),
    '--ledger',
    join(dir, 'ledger.json'),
    '--ci-ready',
    join(dir, 'ci-ready.json'),
    '--out',
    join(dir, 'site.json'),
    ...extra,
  ];
  function capture(fn: () => number) {
    const out: string[] = [];
    const err: string[] = [];
    const log = vi
      .spyOn(console, 'log')
      .mockImplementation((...a) => void out.push(a.join(' ')));
    const error = vi
      .spyOn(console, 'error')
      .mockImplementation((...a) => void err.push(a.join(' ')));
    try {
      return { code: fn(), stdout: out.join('\n'), stderr: err.join('\n') };
    } finally {
      log.mockRestore();
      error.mockRestore();
    }
  }

  it('writes a valid feed; crit 8 planted absence and crit 19 latest-per-key hold', () => {
    const dir = fixture({
      'ledger.json': { schema_version: 1, entries: [] },
    });
    const res = capture(() =>
      starlingMain(
        argv(dir, [join(dir, 'old-assessment.json'), join(dir, 'run.json')]),
      ),
    );
    expect(res.code).toBe(0);
    const site = JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8'));
    expect(validateDocument(site, { layer: 'site' }).errors).toEqual([]);
    expect(
      site.assessments.find((a: any) => a.metric === 'coverage-depth'),
    ).toMatchObject({
      status: 'not-assessed',
      reason: expect.stringMatching(/test-inventory\.json/),
    });
    const flak = site.assessments.filter((a: any) => a.metric === 'flakiness');
    expect(flak).toHaveLength(1);
    expect(flak[0]).toMatchObject({
      observed_at: CI_AT,
      status: 'degraded',
    }); // the newer ci-ready one wins
    expect(site.runs).toHaveLength(3);
    expect(site.scopes).toEqual([SCOPE, { id: 'web', env: 'prod' }]);
    expect(site.suites).toEqual([{ scope: SCOPE, suite: 'ts-engine' }]);
  });

  it('carries the declared lists, history tags and a readable expiry; names the unreadable one', () => {
    const tests = [
      {
        test_name: 'a',
        test_file: 'test/a.test.ts',
        status: 'passed',
        tags: ['@case:ABC-1'],
      },
    ];
    const entry = (test: string, expiry: string) => ({
      test,
      file: 'test/a.test.ts',
      kind: 'skipped',
      commit: 'abc1234',
      date: '2026-10-01T12:00:00Z',
      reason: 'chore: skip',
      expiry,
    });
    const dir = fixture({
      'canary-site.config.json': {
        scope: SCOPE,
        suites: [{ suite: 'ts-engine', level: 'unit' }],
        featureMap: { 'test/**': ['engine'] },
        tagGroups: [{ prefix: 'case', label: 'Manual cases' }],
      },
      'history-v2.jsonl': [historyRow({ tests })],
      'ledger.json': {
        schema_version: 2,
        entries: [entry('a', '2026-12-31'), entry('b', 'soon')],
      },
    });
    const res = capture(() => starlingMain(argv(dir)));
    expect(res.code).toBe(0);
    expect(res.stderr).toContain('> b: expiry "soon" is not a real');
    const site = JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8'));
    expect(site.runs[0].results[0]).toMatchObject({
      tags: ['case:ABC-1'],
      features: ['engine'],
    });
    expect(site.register.map((r: any) => r.expires_on)).toEqual([
      '2026-12-31',
      null,
    ]);
    expect(site.tag_groups).toEqual([
      { prefix: 'case', label: 'Manual cases' },
    ]);
  });

  // composeFeed's own refusal is unit-tested in Task 16; this is the CLI's
  // earlier gate on a RECORD file that is not a valid record.
  it('refuses an invalid record file, writes nothing and exits 1, naming the file', () => {
    const dir = fixture({
      'run.json': { ...runFile, contract: 'canary.run/9' },
    });
    const res = capture(() => starlingMain(argv(dir, [join(dir, 'run.json')])));
    expect(res.code).toBe(1);
    expect(existsSync(join(dir, 'site.json'))).toBe(false);
    expect(res.stderr).toContain('run.json');
  });

  it('writes a feed whose latest run has no results, and names it on stderr (#1151)', () => {
    const dir = fixture({
      'history-v2.jsonl': [historyRow({ tests: undefined })],
      'ledger.json': { schema_version: 1, entries: [] },
    });
    const res = capture(() => starlingMain(argv(dir)));
    expect(res.code).toBe(0);
    expect(existsSync(join(dir, 'site.json'))).toBe(true);
    expect(res.stderr).toMatch(/feed warning: runs\[0\]\.results: is null/);
  });

  it('never prints a legacy workflow command from a scope or a run id (#1151)', () => {
    const dir = fixture({
      'canary-site.config.json': {
        scope: { id: 'canary', env: '##[error]scope' },
        suites: ['ts-engine'],
      },
      'history-v2.jsonl': [
        historyRow({ tests: undefined }),
        historyRow({ run_id: '##[error]run', duration_ms: null }),
      ],
      'ledger.json': { schema_version: 1, entries: [] },
    });
    const res = capture(() => starlingMain(argv(dir)));
    expect(res.code).toBe(0);
    // The feed warning names the scope, the left-out note names the run.
    expect(res.stderr).toMatch(/feed warning: .*## \[error\]scope/);
    expect(res.stderr).toMatch(/left out .*## \[error\]run/);
    expect(res.stderr).not.toContain('##[');
  });

  it('exits 1 on a missing config — scope is never inferred', () => {
    const dir = fixture({ 'canary-site.config.json': null });
    const res = capture(() => starlingMain(argv(dir)));
    expect(res.code).toBe(1);
    expect(res.stderr).toMatch(/config/);
    expect(existsSync(join(dir, 'site.json'))).toBe(false);
  });

  it('names left-out history rows and a dark ledger on stderr', () => {
    const dir = fixture({
      'history-v2.jsonl': [
        historyRow({ run_id: 'r-nodur', duration_ms: null }),
      ],
    });
    // No --ledger: the DEFAULT path (.canary/quarantine.json, relative to the
    // cwd) is read, so run from the fixture dir, never the repo root.
    const noLedger = argv(dir).filter(
      (a, i, all) => a !== '--ledger' && all[i - 1] !== '--ledger',
    );
    const cwd = process.cwd();
    process.chdir(dir);
    try {
      const res = capture(() => starlingMain(noLedger));
      expect(res.code).toBe(0);
      expect(res.stderr).toMatch(/left out history run r-nodur/);
      expect(res.stderr).toMatch(/no quarantine ledger/);
    } finally {
      process.chdir(cwd);
    }
  });

  // #1199: `register: []` alone cannot tell "read and empty" from "never
  // read". A dark ledger is carried in the feed as a not-assessed marker.
  const katana = (site: any) =>
    site.assessments.filter(
      (a: any) => a.source === 'canary.katana' && a.metric === 'register',
    );

  it('marks a dark ledger with a not-assessed register assessment (#1199)', () => {
    const dir = fixture();
    const cwd = process.cwd();
    process.chdir(dir);
    try {
      const res = capture(() => starlingMain(drop(argv(dir), '--ledger')));
      expect(res.code).toBe(0);
    } finally {
      process.chdir(cwd);
    }
    const site = JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8'));
    expect(validateDocument(site, { layer: 'site' }).errors).toEqual([]);
    expect(site.register).toEqual([]);
    expect(katana(site)).toEqual([
      expect.objectContaining({
        scope: SCOPE,
        status: 'not-assessed',
        value: null,
        reason: expect.stringMatching(/no quarantine ledger/),
      }),
    ]);
  });

  it('carries no marker when the ledger was read and is empty (#1199)', () => {
    const dir = fixture({ 'ledger.json': { schema_version: 1, entries: [] } });
    const res = capture(() => starlingMain(argv(dir)));
    expect(res.code).toBe(0);
    const site = JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8'));
    expect(site.register).toEqual([]);
    expect(katana(site)).toEqual([]);
  });

  it('leaves a run file missing shards out of the feed and names it on stderr (#1200)', () => {
    const shard2of3 = {
      ...runFile,
      run: { ...runFile.run, id: '42-2-s2of3', shard: { index: 2, total: 3 } },
    };
    const dir = fixture({
      'ledger.json': { entries: [] },
      'run.json': shard2of3,
    });
    const res = capture(() => starlingMain(argv(dir, [join(dir, 'run.json')])));
    expect(res.code).toBe(0);
    expect(res.stderr).toMatch(
      /left out run 42-2 \(suite e2e\): 1 of 3 shards reported/,
    );
    const site = JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8'));
    expect(site.runs.map((r: any) => r.run.id)).not.toContain('42-2-s2of3');
  });

  /** `args` without `flag` and its value. */
  const drop = (args: string[], flag: string) =>
    args.filter((a, i, all) => a !== flag && all[i - 1] !== flag);
  const fileFlakiness = {
    ...olderFlakiness,
    observed_at: '2026-10-05T00:00:00.000Z',
  };

  it('keeps a real assessment over the abstention for a report not supplied', () => {
    const dir = fixture({
      'ledger.json': { entries: [] },
      'old-assessment.json': fileFlakiness,
    });
    const args = drop(argv(dir), '--ci-ready');
    const res = capture(() =>
      starlingMain([...args, join(dir, 'old-assessment.json')]),
    );
    expect(res.code).toBe(0);
    const site = JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8'));
    const flak = site.assessments.filter((a: any) => a.metric === 'flakiness');
    expect(flak).toEqual([fileFlakiness]);
    expect(
      site.assessments.find((a: any) => a.metric === 'coverage-depth').reason,
    ).toMatch(/no ci-ready report/);
  });

  it('treats an undated ci-ready report as absent: the dated file wins, stderr says so', () => {
    const { observed_at: _, ...undated } = ciReady;
    const dir = fixture({
      'ledger.json': { entries: [] },
      'ci-ready.json': undated,
      'old-assessment.json': fileFlakiness,
    });
    const res = capture(() =>
      starlingMain(argv(dir, [join(dir, 'old-assessment.json')])),
    );
    expect(res.code).toBe(0);
    expect(res.stderr).toMatch(/ci-ready\.json.*observed_at/);
    const site = JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8'));
    const flak = site.assessments.filter((a: any) => a.metric === 'flakiness');
    expect(flak).toEqual([fileFlakiness]);
    expect(
      site.assessments.find((a: any) => a.metric === 'coverage-depth'),
    ).toMatchObject({
      status: 'not-assessed',
      reason: expect.stringMatching(/ci-ready\.json.*observed_at/),
    });
  });

  it('reads each RECORD file once: the text validated is the text parsed', () => {
    const dir = fixture({ 'ledger.json': { entries: [] } });
    const record = join(dir, 'run.json');
    const read = vi.spyOn(fs, 'readFileSync');
    try {
      expect(capture(() => starlingMain(argv(dir, [record]))).code).toBe(0);
      expect(read.mock.calls.filter(([f]) => f === record)).toHaveLength(1);
    } finally {
      read.mockRestore();
    }
  });

  it('names an unwritable --out and exits 1, with no stack', () => {
    const dir = fixture({ 'ledger.json': { entries: [] } });
    const args = drop(argv(dir), '--out');
    const res = capture(() => starlingMain([...args, '--out', dir]));
    expect(res.code).toBe(1);
    expect(res.stderr).toMatch(
      new RegExp(`^canary-starling: cannot write ${dir}: \\S`),
    );
    expect(res.stderr).not.toMatch(/\n\s+at /);
  });

  it('still writes the feed past an unparseable history timestamp, naming the run', () => {
    const dir = fixture({
      'history-v2.jsonl': [
        historyRow({ run_id: 'r-bad', timestamp: '2026-13-40T00:00:00Z' }),
        historyRow({ run_id: 'r-ok' }),
      ],
      'ledger.json': { entries: [] },
    });
    const res = capture(() => starlingMain(argv(dir)));
    expect(res.code).toBe(0);
    expect(res.stderr).toMatch(/history run r-bad: unparseable timestamp/);
    const site = JSON.parse(readFileSync(join(dir, 'site.json'), 'utf8'));
    expect(site.runs.map((r: any) => r.run.id)).toEqual(['r-ok']);
  });

  it('says abstained and, under --strict, exits 3 when the feed has zero runs', () => {
    const dir = fixture({
      'history-v2.jsonl': [],
      'ledger.json': { entries: [] },
    });
    const loose = capture(() => starlingMain(argv(dir)));
    expect(loose.code).toBe(0);
    expect(loose.stdout.toLowerCase()).toContain('abstained');
    expect(existsSync(join(dir, 'site.json'))).toBe(true);
    expect(capture(() => starlingMain(argv(dir, ['--strict']))).code).toBe(3);
  });
});

// #2084 suggested leaving an all-skipped row out. That would promote the last
// good run to "latest", so the row is kept and the site kit refuses to count it.
describe('a run that skipped every test', () => {
  it('is carried with its totals, not dropped', () => {
    const { run, skipped } = historyToRun(
      {
        run_id: 'r1',
        timestamp: '2026-10-01T00:00:00Z',
        duration_ms: 5,
        suite: 's',
        passed: 0,
        failed: 0,
        flaky: 0,
        skipped: 5,
      },
      { id: 'a', env: 'ci' },
    );
    expect(skipped).toBeNull();
    expect((run as any).totals).toMatchObject({
      passed: 0,
      skipped: 5,
      total: 5,
    });
  });
});
