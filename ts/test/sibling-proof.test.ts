/**
 * The sibling search reads each test once (#1363). Work is counted, not timed:
 * re-reading every sibling per question is quadratic, and a wall-clock bound
 * on that is a flake waiting for a loaded runner.
 */

import { expect, it } from 'vitest';

import { siblingFinder } from '../src/core/sibling-proof.js';
import { enumerateTests } from '../src/core/static-linter.js';

it('reads each test once, however many absence-only tests ask', () => {
  const code = Array.from(
    { length: 40 },
    (_, i) => `it('t${i}', () => {\n  save();\n  expect(x).toBeNull();\n});\n`,
  ).join('');
  const blocks = enumerateTests(code, code, false);
  let reads = 0;
  const find = siblingFinder(
    code,
    blocks,
    { direct: new Set(['save']), decls: [] },
    (b) => {
      reads += 1;
      return b.body.split('\n');
    },
  );
  const proven = blocks.filter((b) => find(b, new Set(['save']), true));
  expect(blocks).toHaveLength(40);
  expect(proven).toEqual([]);
  expect(reads).toBe(40);
});
