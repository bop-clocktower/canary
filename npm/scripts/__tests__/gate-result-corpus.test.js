/**
 * The ADR 0051 hostile-input corpus against the npm copy of `skippedSuffix`
 * (#1993, #1966).
 *
 * `npm/src/gate-result.ts` is a verbatim mirror of the engine helper, but it
 * compiles under this package's CommonJS settings, so the engine's corpus run
 * (`ts/test/hardening-corpus.test.ts`) does not prove this copy behaves. Each
 * row must give the shared module's exact `plain` bytes, as the engine side
 * does. The corpus is read from the repo root; it sits under `test/`, so it
 * is never shipped, and these tests only run inside a canary checkout.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { skippedSuffix } = require('../../dist/gate-result.js');

const CORPUS = path.join(
  __dirname,
  '..',
  '..',
  '..',
  'agents/skills/test/fixtures/hardening-corpus.json',
);
const corpus = JSON.parse(fs.readFileSync(CORPUS, 'utf8'));
const TERMINAL = new RegExp(corpus.terminalForbid, 'u');

describe('hardening corpus: npm skippedSuffix', () => {
  it('reads every row of the corpus', () => {
    assert.equal(corpus.rows.length, 30);
  });

  for (const row of corpus.rows) {
    it(`${row.id} renders the shared module's plain bytes`, () => {
      const want = row.expect.plain;
      const got = skippedSuffix([{ name: row.input, reason: row.input }]);
      assert.equal(got, ` (1 skipped: ${want} [${want}])`);
      assert.doesNotMatch(got, TERMINAL);
    });
  }
});
