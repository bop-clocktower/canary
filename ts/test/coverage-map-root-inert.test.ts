/**
 * `--root` reaches both of coverage-map's abstention lines, through the `say`
 * alias the output-sink guards used to miss (#2089). A directory name can hold
 * an escape sequence, a line break or a CI runner command.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';
import { expectNoRaw } from './hostile-text-testkit.js';

const NAME = 'x\u001b]0;t\u0007\u202e\n##[error]PWN';

let dir: string;
beforeEach(() => {
  dir = mkTmp();
});
afterEach(() => rmTmp(dir));

async function report(json: boolean) {
  const args = ['coverage-map', 'report', '--root', NAME];
  return invokeCanary(json ? [...args, '--json'] : args, { cwd: dir });
}

describe('coverage-map prints a hostile --root inert (#2089)', () => {
  it.each([false, true])('when it does not exist (--json %s)', async (json) => {
    const r = await report(json);
    const said = json ? r.stderr : r.stdout;
    expect(r.code).toBe(3);
    expect(said).toMatch(/Root does not exist .*x ## \[error\]PWN\. First/);
    expectNoRaw(r.stdout + r.stderr);
    if (json) expect(JSON.parse(r.stdout).reason).toContain('PWN');
  });

  // Windows allows no control character in a directory name.
  it.skipIf(process.platform === 'win32').each([false, true])(
    'when it holds nothing to map (--json %s)',
    async (json) => {
      mkdirSync(join(dir, NAME));
      const r = await report(json);
      const said = json ? r.stderr : r.stdout;
      expect(r.code).toBe(3);
      expect(said).toMatch(/Nothing to map under .*x ## \[error\]PWN \(/);
      expectNoRaw(r.stdout + r.stderr);
    },
  );
});
