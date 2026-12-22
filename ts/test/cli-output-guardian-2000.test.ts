/**
 * `canary guardian` command lines (#2000, phase 2 of #1966, after #1956):
 * coverage paths and problem locations, the harden-gate repo and check, a
 * `--gate` typo, and the read errors of a coverage or Stryker report. Each
 * carries PR- or operator-supplied text; planted with the hostile value it
 * must print inert, and a parse error names its position, never the bytes.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { mkTmp, rmTmp } from './canary-cli-testkit.js';
import { invokeGuardian } from './guardian-cli-testkit.js';
import { HOSTILE, expectInert } from './hostile-text-testkit.js';

async function withFile<T>(
  body: string,
  fn: (path: string, dir: string) => Promise<T>,
): Promise<T> {
  const dir = mkTmp();
  try {
    const path = join(dir, 'f.json');
    writeFileSync(path, body);
    return await fn(path, dir);
  } finally {
    rmTmp(dir);
  }
}

const all = (r: { stdout: string; stderr: string }) =>
  `${r.stdout}\n${r.stderr}`;

describe('guardian command lines (#2000)', () => {
  it('validate-coverage: a hostile missing path', async () => {
    const res = await invokeGuardian(['validate-coverage', HOSTILE]);
    expect(res.code).toBe(2);
    expectInert(all(res));
  });

  it('validate-coverage: a parse error names its position only', async () => {
    const res = await withFile(`{"files": ${HOSTILE}}`, (path) =>
      invokeGuardian(['validate-coverage', path]),
    );
    expect(res.code).toBe(2);
    expect(all(res)).toContain('not valid JSON: SyntaxError');
    expect(all(res)).not.toContain('evil');
    expectInert(all(res));
  });

  it('validate-coverage: a hostile problem location', async () => {
    const doc = JSON.stringify({ version: 1, files: { [HOSTILE]: 7 } });
    const res = await withFile(doc, (path) =>
      invokeGuardian(['validate-coverage', path]),
    );
    expect(all(res)).toContain('error');
    expectInert(all(res));
  });

  it('harden-gate: a hostile repo, branch and check', async () => {
    const res = await invokeGuardian([
      'harden-gate',
      ...['--repo', HOSTILE, '--branch', HOSTILE, '--check', HOSTILE],
    ]);
    expect(res.stdout).toContain('Dry run');
    expectInert(all(res));
  });

  it.each([
    ['abstained', [] as string[]],
    ['blocked', ['other-check']],
  ])(
    'harden-gate --apply: a hostile branch and check in the %s playbook',
    async (_, observed) => {
      const client = {
        requiredCheckContexts: async () => [],
        observedCheckContexts: async () => observed,
        setRequiredChecks: async () => undefined,
      };
      const res = await invokeGuardian(
        [
          'harden-gate',
          ...['--repo', 'a/b', '--branch', HOSTILE, '--check', HOSTILE],
          ...['--apply', '--token', 'x'],
        ],
        { deps: { buildBranchProtectionClient: () => client as never } },
      );
      expect(res.stdout).toContain('Manual steps');
      expectInert(all(res));
    },
  );

  it('mutation: an unreadable report names the parse error only', async () => {
    const res = await withFile(`{"files": ${HOSTILE}}`, (path) =>
      invokeGuardian(['mutation', '--report', path]),
    );
    expect(res.code).toBe(3);
    expect(all(res)).not.toContain('evil');
    expectInert(all(res));
  });

  it('prints a valid document unchanged', async () => {
    const doc = JSON.stringify({
      files: { 'a.py': { line_hits: { '1': 2 } } },
    });
    const res = await withFile(doc, (path) =>
      invokeGuardian(['validate-coverage', path]),
    );
    expect(res.stdout).toMatch(/\S+f\.json is a valid coverage-json document/);
  });
});
