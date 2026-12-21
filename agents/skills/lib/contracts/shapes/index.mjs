// shapes -- made-up projects, one per way a project can look (#1151, ADR 0053).
//
// Every site-kit panel is tested against every shape, so a panel built around
// the one project its author had in mind cannot merge. They ship in the npm
// package (`canary-test-cli/project-shapes`) so another dashboard can test its
// own pages the same way.
//
// To add a way a project can look, add a shape here; no panel test changes.

import {
  DAY,
  MINUTE,
  ciReady,
  collectedFrom,
  iso,
  makeQuarantine,
  makeResult,
  makeRun,
  makeSite,
  seeded,
  unreadLedger,
} from './build.mjs';

const scopeOf = (name) => ({ id: `shape-${name}`, env: 'ci' });
const day = (now, days) => iso(now + days * DAY).slice(0, 10);

/**
 * `count` results; `over(i)` adds what a shape says about test `i`.
 * @param {number} count
 * @param {string} dir
 * @param {string} ext
 * @param {(i: number) => Record<string, any>} [over]
 */
const tests = (count, dir, ext, over = () => ({})) =>
  Array.from({ length: count }, (_, i) =>
    makeResult({
      title: `${dir} case ${i + 1}`,
      file: `tests/${dir}/${Math.floor(i / 10)}.${ext}`,
      ...over(i),
    }),
  );

/** `count` daily runs of one suite, newest last; `results(age)` per run. */
const daily = (count, now, results, run) =>
  Array.from({ length: count }, (_, i) => {
    const age = count - 1 - i;
    const list = results(age);
    return makeRun({
      ...run,
      id: `${run.suite}-${i + 1}`,
      finished: now - age * DAY - 60 * MINUTE,
      results: list,
      collected: run.collects ? collectedFrom(list) : null,
    });
  });

/** Everything `full` declares beside its runs. */
const fullSite = (scope, now) => ({
  suites: ['units', 'services', 'browser'].map((suite) => ({ scope, suite })),
  features: [
    { slug: 'cart', name: 'Cart' },
    { slug: 'search', name: 'Search' },
    { slug: 'returns', name: 'Returns' },
  ],
  tag_groups: [{ prefix: 'case', label: 'Manual cases' }],
  assessments: ciReady(scope, now, {
    'coverage-depth': { status: 'degraded', value: 0.61 },
    flakiness: { status: 'healthy', value: 0.01 },
    'assertion-quality': { status: 'healthy', value: 0.97 },
    'critical-paths': { status: 'healthy', value: 0.9 },
    'suite-runtime': { status: 'healthy', value: 0.4 },
  }),
  register: [
    makeQuarantine(scope, now - 40 * DAY, {
      title: 'units retired case',
      file: 'tests/units/9.spec.ts',
      expires_on: day(now, -3),
    }),
    makeQuarantine(scope, now - 2 * DAY, {
      title: 'browser slow case',
      file: 'tests/browser/9.spec.ts',
      expires_on: day(now, 30),
    }),
  ],
});

/** A test of `full`, which says everything the standard asks for. */
const complete = (suite, i) => {
  const feature = i % 2 ? 'search' : 'cart';
  return {
    features: [feature],
    description: `Checks ${suite} rule ${i + 1}.`,
    area: feature,
    tags: i === 0 ? ['case:ABC-1'] : [],
  };
};

function full(scope, now) {
  /** @type {(name: string, level: string, count: number, extra?: (i: number, age: number) => object) => any[]} */
  const suite = (name, level, count, extra = () => ({})) =>
    daily(
      5,
      now,
      (age) =>
        tests(count, name, 'spec.ts', (i) => ({
          ...complete(name, i),
          ...extra(i, age),
        })),
      { scope, suite: name, level, collects: true },
    );
  const runs = [
    ...suite('units', 'unit', 40),
    ...suite('services', 'integration', 12, (i, age) =>
      i === 1 && age === 0 ? { status: 'failed' } : {},
    ),
    ...suite('browser', 'e2e', 8, (i, age) =>
      i === 2 && age < 2 ? { status: 'flaky' } : {},
    ),
  ];
  return { runs, site: fullSite(scope, now) };
}

function unitOnly(scope, now) {
  const random = seeded(2);
  const flaky = Math.floor(random() * 3000);
  return {
    runs: daily(
      3,
      now,
      () =>
        tests(3000, 'lib', 'test.ts', (i) => ({
          status: i === flaky ? 'flaky' : i % 500 === 7 ? 'skipped' : 'passed',
          ...(i < 2000 ? { features: [`module-${i % 14}`] } : {}),
        })),
      { scope, suite: 'unit', level: 'unit', minutes: 1 },
    ),
    site: {
      suites: [{ scope, suite: 'unit', level: 'unit' }],
      not_applicable: [
        { item: 'quarantine', reason: 'Skipped tests are deleted, not kept.' },
      ],
      assessments: [
        ...ciReady(scope, now, {
          'coverage-depth': { status: 'healthy', value: 0.93 },
        }),
        unreadLedger(scope, now),
      ],
    },
  };
}

function browserOnly(scope, now) {
  const shards = (suite, age) =>
    [1, 2, 3].map((index) => {
      const results = tests(6, `${suite}-${index}`, 'spec.ts', (i) => ({
        status:
          suite === 'webkit' && index === 2 && i === 0 ? 'timed_out' : 'passed',
        ...(i < 3 ? { description: `Walks page ${i + 1} as a visitor.` } : {}),
      }));
      return makeRun({
        scope,
        suite,
        level: 'e2e',
        id: `${suite}-${5 - age}`,
        // Shards of one run finish together, so each suite's newest is one run.
        finished: now - age * DAY - 30 * MINUTE,
        shard: { index, total: 3 },
        results,
        collected: collectedFrom(results),
        ciUrl: 'https://ci.example.test/runs/1',
      });
    });
  return {
    runs: ['chromium', 'webkit'].flatMap((s) =>
      [2, 1, 0].flatMap((age) => shards(s, age)),
    ),
    site: { assessments: [...ciReady(scope, now), unreadLedger(scope, now)] },
  };
}

const junit = (scope, now) => ({
  runs: daily(
    4,
    now,
    (age) =>
      tests(25, 'api', 'py', (i) => ({
        status: i < age ? 'failed' : 'passed',
        area: i < 10 ? 'billing' : null,
      })),
    {
      scope,
      suite: 'pytest',
      level: 'integration',
      producer: 'canary-testtracker-push',
    },
  ),
  site: {
    suites: [{ scope, suite: 'pytest' }],
    assessments: [...ciReady(scope, now), unreadLedger(scope, now)],
  },
});

function tagDriven(scope, now) {
  const campaigns = ['SPRING', 'SUMMER', 'AUTUMN'];
  return {
    runs: daily(
      3,
      now,
      () =>
        tests(18, 'offers', 'spec.ts', (i) => ({
          tags: i < 15 ? [`promo:${campaigns[i % 3]}`, 'smoke'] : [],
          status: i === 4 ? 'failed' : 'passed',
        })),
      { scope, suite: 'offers' },
    ),
    site: {
      suites: [{ scope, suite: 'offers', level: 'e2e' }],
      tag_groups: [{ prefix: 'promo', label: 'Promotions' }],
      assessments: ciReady(scope, now),
      not_applicable: [
        { item: 'features', reason: 'Work is organized by campaign.' },
      ],
    },
  };
}

/** A RECORD-only feed: one file, and nobody ran starling's other inputs. */
const sparse = (scope, now) => ({
  runs: daily(1, now, () => tests(3, 'smoke', 'spec.ts'), {
    scope,
    suite: 'smoke',
  }),
  site: { assessments: [...ciReady(scope, now), unreadLedger(scope, now)] },
});

const empty = (scope, now) => ({
  runs: [],
  site: {
    suites: ['api', 'web'].map((suite) => ({ scope, suite })),
    assessments: [...ciReady(scope, now), unreadLedger(scope, now)],
  },
});

const SHAPES = {
  full: ['Reports every item in the standard', full],
  'unit-only': ['One level, thousands of tests, no browser suite', unitOnly],
  'browser-only': ['Browser projects and shards, no unit tests', browserOnly],
  junit: ['Pushed from JUnit XML by a non-JavaScript suite', junit],
  'tag-driven': ['Organized by campaign tags, no declared features', tagDriven],
  sparse: ['One suite, one run, nothing else reported', sparse],
  empty: ['Declared suites, zero runs', empty],
};

/** Every shape's name, in a stable order. */
export const SHAPE_NAMES = Object.keys(SHAPES);

/**
 * One made-up project.
 * @param {string} name one of SHAPE_NAMES
 * @param {{now?: number}} [options] the clock its dates are relative to (ms)
 * @returns {{name: string, about: string, runs: any[], site: any}} `runs` are
 *   canary.run/1 records with every result; `site` is the canary.site/1 feed.
 */
export function projectShape(name, { now = Date.now() } = {}) {
  if (!Object.hasOwn(SHAPES, name))
    throw new Error(
      `unknown project shape ${JSON.stringify(name)}; one of ${SHAPE_NAMES.join(', ')}`,
    );
  if (!Number.isFinite(now))
    throw new Error('`now` must be milliseconds since the epoch');
  const [about, build] = SHAPES[name];
  const scope = scopeOf(name);
  const { runs, site } = build(scope, now);
  return { name, about, runs, site: makeSite({ scope, now, runs, ...site }) };
}
