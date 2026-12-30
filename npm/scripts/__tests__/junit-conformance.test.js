/**
 * The shared JUnit corpus against the ingest reporter (#2084). The corpus lives
 * with the skills, whose two readers run it in
 * agents/skills/test/junit-conformance.test.ts; the engine's runs it in
 * ts/test/junit-conformance.test.ts. It sits under `test/`, so it is never
 * shipped, and these tests only run inside a canary checkout.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { readJunitCases } = require('../../dist/reporters/ingest/junit.js');

const corpus = JSON.parse(
  fs.readFileSync(
    path.join(
      __dirname,
      '../../../agents/skills/test/fixtures/junit-conformance.json',
    ),
    'utf8',
  ),
);
const RANK = ['fail', 'flaky', 'skipped', 'pass'];
const OUTCOME = {
  passed: 'pass',
  failed: 'fail',
  flaky: 'flaky',
  skipped: 'skipped',
};

/** One row per test: a repeat (` [2]`) folds into the first, worst outcome wins. */
function testsOf(xml) {
  const tests = new Map();
  for (const c of readJunitCases(xml).cases) {
    const title = c.title.replace(/ \[\d+\]$/, '');
    const now = RANK.indexOf(OUTCOME[c.status]);
    const before = tests.get(title);
    tests.set(title, {
      file: c.file ?? '',
      rank: before ? Math.min(before.rank, now) : now,
    });
  }
  return [...tests].map(([title, t]) => [title, t.file, RANK[t.rank]]);
}

describe('JUnit conformance corpus: the ingest reporter', () => {
  it('holds every document', () => {
    assert.equal(corpus.documents.length, 5);
  });

  for (const { id, xml, cases } of corpus.documents) {
    it(`reads ${id}`, () => {
      const got = testsOf(xml);
      assert.deepEqual(
        got.map(([, file, outcome]) => [file, outcome]),
        cases.map((c) => [c.file, c.readers?.ingest ?? c.outcome]),
      );
      cases.forEach((c, i) => {
        const tail = `${c.classname} > ${c.name}`;
        assert.ok(got[i][0].endsWith(tail), `${got[i][0]} ends with ${tail}`);
      });
    });
  }
});
