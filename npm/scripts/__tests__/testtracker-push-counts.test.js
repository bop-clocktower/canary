/**
 * `canary testtracker push --junit` (#1864): a testcase that stands for many
 * tests (a rolled-up row, one per feature) says how many with its own
 * `<property>` counts, and those counts reach TestTracker as one `counts`
 * annotation on the row. Without them a green rolled-up row shows its status
 * and no denominator: "passed" with no way to tell 400 tests from 0.
 *
 * Pinned: only a testcase's own properties count (a suite's `<properties>`
 * describe the run, not the case); `total` is required, since counts with no
 * denominator are the gap this closes; a value that is not a whole number is
 * not a count; and a case with no counts sends no `annotations` key, so a
 * plain JUnit run still reads as "this reporter doesn't send notes".
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { push, row, tempReport } = require('./testtracker-harness.js');
const { readJunitCases } = require(
  path.join(__dirname, '..', '..', 'dist', 'reporters', 'ingest', 'junit.js'),
);

const props = (pairs) =>
  `<properties>${Object.entries(pairs)
    .map(([k, v]) => `<property name="${k}" value="${v}"/>`)
    .join('')}</properties>`;

const report = (cases, suiteProps = '') =>
  `<?xml version="1.0"?>\n<testsuites name="empower-unit"><testsuite name="rollup">${suiteProps}${cases}</testsuite></testsuites>`;

const testcase = (name, inner = '') =>
  `<testcase classname="unit-features/${name}" file="unit-features/${name}" name="unit tests" time="1.5">${inner}</testcase>`;

const countsOf = (xml) => readJunitCases(xml).cases.map((c) => c.annotations);

test('a testcase with count properties carries one counts annotation', () => {
  const xml = report(
    testcase(
      'habits',
      props({ total: 312, passed: 300, failed: 2, skipped: 10, parked: 1 }),
    ),
  );
  assert.deepEqual(countsOf(xml), [
    [
      {
        type: 'counts',
        description: '312 tests: 300 passed, 2 failed, 10 skipped (1 parked)',
      },
    ],
  ]);
});

test('the namespaced canary.count.* form reads the same, and wins over a bare name', () => {
  const xml = report(
    testcase(
      'steps',
      props({ total: 1, 'canary.count.total': 40, 'canary.count.passed': 40 }),
    ),
  );
  assert.deepEqual(countsOf(xml), [
    [{ type: 'counts', description: '40 tests: 40 passed' }],
  ]);
});

test('a counted row of 0 tests says 0, never drops the note', () => {
  const xml = report(
    testcase(
      'quiz',
      props({ total: 0, passed: 0, failed: 0, skipped: 0, parked: 0 }) +
        '<failure message="abstained: 0 tests ran" type="abstained"/>',
    ),
  );
  assert.deepEqual(countsOf(xml), [
    [
      {
        type: 'counts',
        description: '0 tests: 0 passed, 0 failed, 0 skipped (0 parked)',
      },
    ],
  ]);
});

test('no total, a total that is not a whole number, or only suite-level properties: no annotation', () => {
  const xml = report(
    [
      testcase('a', props({ passed: 3, failed: 0 })),
      testcase('b', props({ total: 'lots', passed: 3 })),
      testcase('c'),
      testcase('d', props({ total: '-1' })),
      testcase('e', props({ total: '2.5' })),
    ].join(''),
    props({ total: 99, passed: 99 }),
  );
  assert.deepEqual(countsOf(xml), [
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
});

test('a malformed count beside a good total is left out, not guessed', () => {
  const xml = report(testcase('a', props({ total: 5, passed: 5, failed: 'n/a' })));
  assert.deepEqual(countsOf(xml), [
    [{ type: 'counts', description: '5 tests: 5 passed' }],
  ]);
});

test('push sends the counts on the row; a row without counts sends no annotations key', async () => {
  const file = tempReport(
    report(
      testcase(
        'habits',
        props({ total: 312, passed: 312, failed: 0, skipped: 4, parked: 1 }),
      ) + testcase('plain'),
    ),
  );
  const { code, payload } = await push([file]);
  assert.equal(code, 0);
  const counted = row(payload, 'unit-features/habits > rollup > unit tests');
  assert.equal(counted.status, 'passed');
  assert.deepEqual(counted.annotations, [
    {
      type: 'counts',
      description: '312 tests: 312 passed, 0 failed, 4 skipped (1 parked)',
    },
  ]);
  const plain = row(payload, 'unit-features/plain > rollup > unit tests');
  assert.equal('annotations' in plain, false);
});

test('a plain JUnit run (no counts anywhere) sends no annotations at all', async () => {
  const file = tempReport(report(testcase('x') + testcase('y')));
  const { payload } = await push([file]);
  assert.equal(payload.results.length, 2);
  for (const r of payload.results) assert.equal('annotations' in r, false);
});

test('two reports sharing a title keep the counts from whichever row has them', async () => {
  const a = tempReport(report(testcase('dup')));
  const b = tempReport(report(testcase('dup', props({ total: 7, passed: 7 }))));
  const { payload } = await push([a, b]);
  const r = row(payload, 'unit-features/dup > rollup > unit tests');
  assert.deepEqual(r.annotations, [
    { type: 'counts', description: '7 tests: 7 passed' },
  ]);
});
