// build -- makes canary.run/1 and canary.site/1 records from a few facts.
//
// Everything is a function of its arguments: no clock, no Math.random. The
// same seed and `now` give the same bytes, so a test that fails on a made-up
// project fails the same way every time. Pure ESM with no node import, so a
// browser test can load it.

export const MINUTE = 60_000;
export const DAY = 86_400_000;
export const iso = (ms) => new Date(ms).toISOString();

/** mulberry32: a small seeded generator of numbers in [0, 1). */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * One per-test result. An optional field is written only when it is given.
 * @param {Record<string, any>} fields
 */
export function makeResult({ title, file, status = 'passed', ...over }) {
  const failed = status === 'failed' || status === 'timed_out';
  return {
    title,
    file,
    status,
    duration_ms: 20,
    retries: status === 'flaky' ? 1 : 0,
    area: null,
    tags: [],
    error: failed
      ? { message: `Expected ${title} to hold`, stack: null }
      : null,
    ...over,
  };
}

const STATUSES = [
  'passed',
  'failed',
  'flaky',
  'skipped',
  'timed_out',
  'interrupted',
];

const totalsOf = (results) => ({
  ...Object.fromEntries(
    STATUSES.map((s) => [s, results.filter((r) => r.status === s).length]),
  ),
  total: results.length,
});

const statusOf = (t) => (t.failed + t.timed_out > 0 ? 'failed' : 'passed');

/**
 * A whole run, or one shard of it; its totals always match its results.
 * @param {Record<string, any>} facts
 */
export function makeRun({
  scope,
  suite,
  id,
  finished,
  results,
  level,
  ranAgainst,
  status,
  shard = null,
  collected = null,
  minutes = 4,
  ciUrl = null,
  producer = 'canary-test-cli/reporter',
}) {
  const totals = totalsOf(results);
  return {
    contract: 'canary.run/1',
    scope,
    producer: { name: producer, version: '1.0.0', channel: 'ci' },
    run: {
      id: shard ? `${id}-s${shard.index}of${shard.total}` : id,
      suite,
      branch: 'main',
      commit_sha: null,
      started_at: iso(finished - minutes * MINUTE),
      finished_at: iso(finished),
      ci_url: ciUrl,
      status: status ?? statusOf(totals),
      shard,
      ...(level === undefined ? {} : { level }),
      ...(ranAgainst === undefined ? {} : { ran_against: ranAgainst }),
    },
    totals,
    results,
    collected,
  };
}

/** The test list a run collected: one `{title, file, tags}` per result. */
export const collectedFrom = (results) =>
  results.map(({ title, file, tags }) => ({ title, file, tags }));

/**
 * One assessment; a `reason` instead of a value is "not assessed".
 * @param {{id: string, env: string}} scope
 * @param {number} now
 * @param {string} metric
 * @param {{status?: string, value?: number, reason?: string}} found
 */
function makeMeasure(scope, now, metric, { status, value, reason }) {
  const assessed = reason === undefined;
  return {
    contract: 'canary.assessment/1',
    scope,
    source: 'canary.ci-ready',
    metric,
    status: assessed ? status : 'not-assessed',
    value: assessed ? value : null,
    unit: assessed ? 'ratio' : null,
    reason: assessed ? null : reason,
    evidence: { tier: null, denominator: assessed ? 100 : null },
    observed_at: iso(now - DAY / 4),
    sources: [],
    verified_by: null,
    verified_at: null,
  };
}

const CI_READY = [
  'coverage-depth',
  'flakiness',
  'assertion-quality',
  'critical-paths',
  'suite-runtime',
];

/**
 * The five ci-ready measures canary-starling always writes: each one `found`
 * has, and "not assessed" for the rest.
 * @param {{id: string, env: string}} scope
 * @param {number} now
 * @param {Record<string, {status: string, value: number}>} [found]
 */
export const ciReady = (scope, now, found = {}) =>
  CI_READY.map((metric) =>
    makeMeasure(
      scope,
      now,
      metric,
      found[metric] ?? {
        reason: 'no ci-ready report supplied (run `canary ci-ready --json`)',
      },
    ),
  );

/** What canary-starling adds when no quarantine ledger was read (#1199). */
export const unreadLedger = (scope, now) => ({
  ...makeMeasure(scope, now, 'register', {
    reason: 'no quarantine ledger at .canary/quarantine.json',
  }),
  source: 'canary.katana',
});

export const makeQuarantine = (scope, recorded, { title, file, ...over }) => ({
  scope,
  title,
  file,
  kind: 'skipped',
  reason: `test: skip ${title}`,
  recorded_at: iso(recorded),
  commit: 'abc1234',
  cause: 'flaky',
  issue: null,
  expires_on: null,
  ...over,
});

/** Distinct flaky tests over `runs`, as canary-starling counts them (D13). */
function flakyRows(runs) {
  const rows = new Map();
  const logical = (r) => r.run.id.replace(/-s\d+of\d+$/, '');
  const windowOf = (suite) =>
    new Set(runs.filter((r) => r.run.suite === suite).map(logical)).size;
  for (const r of runs)
    for (const t of r.results.filter((x) => x.status === 'flaky')) {
      const key = [r.run.suite, t.file, t.title].join('\u0000');
      const row = rows.get(key) ?? { r, t, seen: new Set() };
      rows.set(key, { ...row, seen: row.seen.add(logical(r)) });
    }
  return [...rows.values()].map(({ r, t, seen }) => ({
    scope: r.scope,
    suite: r.run.suite,
    title: t.title,
    file: t.file,
    flaky_runs: seen.size,
    window_runs: windowOf(r.run.suite),
  }));
}

/** Each suite's newest run keeps its results; older ones carry counts only. */
function carried(runs) {
  const newest = new Map();
  for (const r of runs) {
    const at = Date.parse(r.run.finished_at);
    newest.set(r.run.suite, Math.max(newest.get(r.run.suite) ?? 0, at));
  }
  return runs.map((r) =>
    Date.parse(r.run.finished_at) === newest.get(r.run.suite)
      ? r
      : { ...r, results: null },
  );
}

/** The canary.site/1 feed canary-starling would compose from these inputs. */
export const makeSite = ({ scope, now, runs, ...over }) => ({
  contract: 'canary.site/1',
  generated_at: iso(now),
  scopes: [scope],
  suites: null,
  runs: carried(runs),
  flaky: flakyRows(runs),
  assessments: [],
  register: [],
  features: null,
  tag_groups: null,
  not_applicable: null,
  ...over,
});
