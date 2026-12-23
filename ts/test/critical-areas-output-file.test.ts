/** A failed write names its cause even when the error has no code (#1575). */
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { writeAtomically } from '../src/critical-areas/output-file.js';
import { mkTmp, rmTmp } from './canary-cli-testkit.js';

vi.mock('node:fs', { spy: true });

let root: string;
beforeEach(() => {
  root = mkTmp();
});
afterEach(() => {
  rmTmp(root);
});

it.each([
  ['its message without a code', new Error('disk went away'), 'disk went away'],
  ['a thrown value that is not an Error', 'plain text', 'plain text'],
  ['its code first', Object.assign(new Error('x'), { code: 'EIO' }), 'EIO'],
])('reports %s', (_name, thrown, expected) => {
  vi.mocked(mkdtempSync).mockImplementationOnce(() => {
    throw thrown;
  });
  expect(writeAtomically(join(root, 'x.json'), '{}')).toBe(expected);
});
