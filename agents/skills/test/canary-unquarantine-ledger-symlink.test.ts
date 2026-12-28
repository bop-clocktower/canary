// unquarantine writes katana's ledger too (`quarantine`, `migrate --yes`), so
// the planted-symlink refusal has to live in the ledger write path itself, not
// in one caller's CLI (CWE-59, security-fleet audit pass 2, F3 follow-up). A
// branch that commits `.canary` as a link used to redirect both writes.

import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { main } from '../claude-code/unquarantine/scripts/cli.mjs';

const tmps: string[] = [];
const mkTmp = (prefix: string) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmps.push(d);
  return d;
};
afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

const noNetwork = () => ({
  status: 1,
  stdout: '',
  stderr: 'no network in this test',
  error: '',
});

function callMain(argv: string[]) {
  const err: string[] = [];
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(
    (...a: unknown[]) => void err.push(a.join(' ')),
  );
  const code = main(argv, { run: noNetwork, env: {} });
  vi.restoreAllMocks();
  return { code, stderr: err.join('\n') };
}

const PLAIN = `import { test, expect } from '@playwright/test';

test.describe('stock', () => {
  test('an order reserves stock', async () => {
    expect(1).toBe(1);
  });
});
`;

const TAGGED = `import { test } from '@playwright/test';

// Known failure: https://acme.atlassian.net/browse/CORE-202
test('a refund posts a credit @known-failure', async () => {});
`;

/** A repo whose `.canary` is a link to an empty directory outside it. */
function linkedRepo(spec: string) {
  const repo = mkTmp('unq-link-repo-');
  const outside = mkTmp('unq-link-outside-');
  fs.mkdirSync(path.join(repo, 'tests'));
  fs.writeFileSync(path.join(repo, 'tests', 'stock.spec.ts'), spec);
  fs.symlinkSync(outside, path.join(repo, '.canary'));
  return { repo, outside };
}

describe.skipIf(process.platform === 'win32')(
  'unquarantine refuses a symlinked .canary (CWE-59)',
  () => {
    it('quarantine writes no row through the link and leaves the test as it was', () => {
      const { repo, outside } = linkedRepo(PLAIN);

      const r = callMain([
        'quarantine',
        '--repo',
        repo,
        '--file',
        'tests/stock.spec.ts',
        '--test',
        'an order reserves stock',
        '--cause',
        'flaky',
      ]);

      expect(r.code).not.toBe(0);
      expect(r.stderr).toMatch(/symlink/);
      expect(fs.readdirSync(outside)).toEqual([]);
      expect(
        fs.readFileSync(path.join(repo, 'tests', 'stock.spec.ts'), 'utf8'),
      ).toBe(PLAIN);
    });

    it('migrate --yes writes no row through the link', () => {
      const { repo, outside } = linkedRepo(TAGGED);

      const r = callMain(['migrate', '--repo', repo, '--yes']);

      expect(r.code).not.toBe(0);
      expect(r.stderr).toMatch(/symlink/);
      expect(fs.readdirSync(outside)).toEqual([]);
    });
  },
);
