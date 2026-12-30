/**
 * `.d.mts` and `.d.cts` are declaration files just as `.d.ts` is. The guardian
 * knew only the last, so a changed `.d.mts` was a finding no test could answer.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { isTypeOnlyModule } from '../src/guardian/coverage.js';
import { mutationTargets } from '../src/guardian/mutation-scope.js';
import { invokeGuardian, mkTmp, rmTmp } from './guardian-cli-testkit.js';

const TYPES = 'export interface Shape {\n  name: string;\n}\n';
// Not provably type-only by content, so the path rule has to answer for it.
const FUNCTION = 'export function area(name: string): number;\n';

let tmp: string;
beforeEach(() => {
  tmp = mkTmp();
});
afterEach(() => rmTmp(tmp));

async function findings(path: string, body: string): Promise<unknown[]> {
  mkdirSync(join(tmp, 'lib'), { recursive: true });
  writeFileSync(join(tmp, path), body);
  const lines = body.trimEnd().split('\n');
  const diff = [
    `diff --git a/${path} b/${path}`,
    'new file mode 100644',
    '--- /dev/null',
    `+++ b/${path}`,
    `@@ -0,0 +1,${lines.length} @@`,
    ...lines.map((line) => `+${line}`),
    '',
  ].join('\n');
  const args = ['pr-check', '--diff', '-', '--format', 'json'];
  const res = await invokeGuardian(args, { input: diff, cwd: tmp });
  return JSON.parse(res.stdout).findings;
}

describe.each(['.d.ts', '.d.mts', '.d.cts'])('a %s file', (suffix) => {
  it.each([
    ['types', TYPES],
    ['a function signature', FUNCTION],
  ])('with %s is no finding', async (_, body) => {
    expect(await findings(`lib/shape${suffix}`, body)).toEqual([]);
  });

  it('is type-only if its content is', () => {
    writeFileSync(join(tmp, `shape${suffix}`), TYPES);
    expect(isTypeOnlyModule(`shape${suffix}`, tmp)).toBe(true);
    writeFileSync(join(tmp, `shape${suffix}`), `${TYPES}register('x');\n`);
    expect(isTypeOnlyModule(`shape${suffix}`, tmp)).toBe(false);
  });

  it('is not mutated', () => {
    const path = `ts/src/shape${suffix}`;
    expect(mutationTargets([{ path, added_ranges: [[1, 1]] }])).toEqual([]);
  });
});

it('a name that only looks like one is mutated', () => {
  const path = 'ts/src/x.data.ts';
  const units = mutationTargets([{ path, added_ranges: [[1, 1]] }]);
  expect(units).toHaveLength(1);
});

it.each(['lib/shape.mts', 'lib/shape.cts', 'lib/shaped.ts', 'lib/x.d.js'])(
  '%s is still a finding',
  async (path) => {
    expect(await findings(path, 'export const a = 1;\n')).toHaveLength(1);
  },
);
