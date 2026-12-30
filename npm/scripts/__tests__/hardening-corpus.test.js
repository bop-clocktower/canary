/**
 * The ADR 0051 hostile-input corpus against the npm copy of the character
 * policy (#1963).
 *
 * `npm/src/reporters/hardening/{text,visible}.ts` are verbatim mirrors of
 * `ts/src/core/hardening/` (scripts/sync-gate-result.mjs, `--check` as
 * pretest), but they compile under this package's CommonJS settings, so the
 * engine's corpus run does not prove these copies behave. Each row must give
 * the shared skill module's exact bytes, as the engine side asserts. The
 * corpus is read from the repo root; it sits under `test/`, so it is never
 * shipped, and these tests only run inside a canary checkout.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  plain,
  md,
  splitCommands,
  splitLineCommands,
} = require('../../dist/reporters/hardening/text.js');
const { visible } = require('../../dist/reporters/hardening/visible.js');

const CORPUS = path.join(
  __dirname,
  '..',
  '..',
  '..',
  'agents/skills/test/fixtures/hardening-corpus.json',
);
const corpus = JSON.parse(fs.readFileSync(CORPUS, 'utf8'));
const TERMINAL = new RegExp(corpus.terminalForbid, 'u');
const RUN = { plain, md, visible };

describe('hardening corpus: npm copy of the policy', () => {
  it('reads every row of the corpus', () => {
    assert.equal(corpus.rows.length, 36);
  });

  for (const row of corpus.rows) {
    for (const [fn, want] of Object.entries(row.expect)) {
      it(`${row.id}: ${fn} gives the shared module's exact bytes`, () => {
        const got = RUN[fn](row.input);
        assert.equal(got, want);
        assert.doesNotMatch(got, TERMINAL);
      });
    }
  }
});

describe('runner prefix corpus: npm copy of the policy (#2053, #2079)', () => {
  const { rows } = JSON.parse(
    fs.readFileSync(
      path.join(path.dirname(CORPUS), 'runner-prefix-corpus.json'),
      'utf8',
    ),
  );

  it('reads a non-empty corpus', () => {
    assert.ok(rows.length > 10);
  });

  for (const row of rows) {
    it(`${row.id}: gives the shared module's exact bytes`, () => {
      assert.equal(splitCommands(plain(row.input)), row.expect.logLine);
      assert.equal(
        splitLineCommands(plain(row.input)),
        row.expect.lineCommands,
      );
    });
  }
});
