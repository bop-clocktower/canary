/**
 * #2150: a `test(` line inside a multi-line string is sample text, not a test.
 * The weak-test note must skip it, and still flag a real empty test beside it.
 */

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { type ChangedUnit } from '../src/guardian/coverage.js';
import { filterTestUnits, scopeDiff } from '../src/guardian/pr-check.js';
import { buildWeakTestFindings } from '../src/guardian/weak-test.js';

function testUnits(diff: string): ChangedUnit[] {
  const [, units] = filterTestUnits(scopeDiff(diff));
  return units;
}

const SOURCE = [
  "import { expect, test } from 'vitest';",
  '',
  'const e2e = (body: string): string =>',
  "  `import { test } from '@playwright/test';",
  "test('t', async ({ page }) => {",
  '  ${body}',
  '});',
  '`;',
  '',
  "test('reads the fixture', () => {",
  "  expect(e2e('x')).toContain('x');",
  '});',
  '',
  "test('real empty test', () => {",
  '  const x = 1;',
  '});',
];

const path = 'src/fixture.test.ts';

/** A diff that adds lines `from`..`to` (1-based) of SOURCE, as one hunk. */
function hunk(from: number, to: number, newFile: boolean): string {
  const lines = SOURCE.slice(from - 1, to);
  const head = newFile
    ? `diff --git a/${path} b/${path}\nnew file mode 100644\n--- /dev/null\n+++ b/${path}\n`
    : `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n`;
  const range = `@@ -0,0 +${from},${lines.length} @@\n`;
  return head + range + lines.map((l) => `+${l}`).join('\n') + '\n';
}

const titles = (diff: string, root?: string): string[] =>
  buildWeakTestFindings(testUnits(diff), diff, root).map(
    (f) => /"(.*)"/.exec(f.evidence)?.[1] ?? '',
  );

describe('weak-test skips test text inside a string (#2150)', () => {
  it('flags only the real empty test in a new file', () => {
    const diff = hunk(1, SOURCE.length, true);
    expect(titles(diff)).toEqual(['real empty test']);
  });

  describe('with only part of the file in the diff', () => {
    let root: string;
    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), 'canary-weak-str-'));
      mkdirSync(join(root, 'src'));
      writeFileSync(join(root, path), SOURCE.join('\n') + '\n');
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    it('reads the file to see the string', () => {
      expect(titles(hunk(5, 7, false), root)).toEqual([]);
    });

    it('still flags a real empty test', () => {
      expect(titles(hunk(14, 16, false), root)).toEqual(['real empty test']);
    });
  });
});
