/**
 * Behavioural tests for the leak-scan step of `.githooks/pre-commit`.
 *
 * This repo is public. A branch is readable the moment it is pushed, and a PR
 * keeps every commit it carried under `refs/pull/N` after the branch is gone,
 * so the required leak-gate check in CI fires too late to keep a company
 * identifier private. The hook runs the same script before the commit exists,
 * over exactly what is staged (the index, via the script's tree mode), not
 * the working tree.
 *
 * Hermetic: each case runs the real hook and the real scan script in a
 * throwaway git repo. The denylist comes from `CANARY_PROPRIETARY_DENYLIST`
 * with a made-up term, and the throwaway repo has no main checkout to fall
 * back to, so the host's private denylist never takes part. Only `.yml` files
 * are staged, so the markdownlint and prettier gates never
 * fire and nothing depends on the host's installs.
 */

import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** Invented for these tests; matches nothing real. */
const TERM = 'zorblaxcorp';
const FILE = 'notes.yml';

const createdDirs: string[] = [];

afterAll(() => {
  for (const dir of createdDirs) rmSync(dir, { recursive: true, force: true });
});

function git(dir: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd: dir, encoding: 'utf-8' });
}

function makeRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'canary-precommit-leak-'));
  createdDirs.push(dir);
  git(dir, 'init', '--quiet');
  git(dir, 'config', 'user.email', 'test@example.invalid');
  git(dir, 'config', 'user.name', 'Test');
  for (const rel of [
    '.githooks/pre-commit',
    'scripts/check_removed_symbols.mjs',
    'scripts/lib/authorship-scan.mjs',
    // The gate's ADR 0051 output policy (#1957).
    'scripts/lib/workflow-command.mjs',
    'scripts/lib/is-main.mjs',
    'agents/skills/lib/hardening/text.mjs',
    'agents/skills/lib/hardening/visible.mjs',
  ]) {
    mkdirSync(join(dir, dirname(rel)), { recursive: true });
    cpSync(join(REPO_ROOT, rel), join(dir, rel));
  }
  chmodSync(join(dir, '.githooks', 'pre-commit'), 0o755);
  writeFileSync(join(dir, FILE), 'name: neutral\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '--quiet', '--no-verify', '-m', 'seed');
  return dir;
}

interface HookResult {
  code: number;
  out: string;
}

/** Runs the hook with a controlled denylist: `TERM`, or none at all. */
function runHook(dir: string, denylist: string | null = TERM): HookResult {
  const env = { ...process.env };
  delete env.CANARY_PROPRIETARY_DENYLIST;
  delete env.CANARY_DENYLIST_FILE;
  delete env.CANARY_LEAK_SCAN_ROOT;
  delete env.CANARY_LEAK_SCAN_TREE;
  delete env.GITHUB_EVENT_NAME;
  if (denylist !== null) env.CANARY_PROPRIETARY_DENYLIST = denylist;
  try {
    const out = execFileSync('bash', ['.githooks/pre-commit'], {
      cwd: dir,
      encoding: 'utf-8',
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { code: 0, out };
  } catch (err) {
    const e = err as { status: number; stdout: string; stderr: string };
    return { code: e.status, out: `${e.stdout}${e.stderr}` };
  }
}

describe('pre-commit leak scan', () => {
  it('blocks a commit that stages a denylisted identifier and names the line', () => {
    const dir = makeRepo();
    writeFileSync(join(dir, FILE), `name: ${TERM} console\n`);
    git(dir, 'add', FILE);

    const { code, out } = runHook(dir);

    expect(code, out).toBe(1);
    expect(out).toContain(`${FILE}:1`);
    expect(out).toContain('leak scan FAILED');
  });

  it('passes a clean staged change and says it scanned', () => {
    const dir = makeRepo();
    writeFileSync(join(dir, FILE), 'name: acme console\n');
    git(dir, 'add', FILE);

    const { code, out } = runHook(dir);

    expect(code, out).toBe(0);
    expect(out).toContain('check_removed_symbols: clean');
  });

  it('scans the index, not the working tree: a staged leak fails even if the file on disk is clean', () => {
    const dir = makeRepo();
    writeFileSync(join(dir, FILE), `name: ${TERM}\n`);
    git(dir, 'add', FILE);
    writeFileSync(join(dir, FILE), 'name: acme\n');

    {
      const r = runHook(dir);
      expect(r.code, r.out).toBe(1);
    }
  });

  it('does not fail a clean commit over an unstaged leak', () => {
    const dir = makeRepo();
    writeFileSync(join(dir, 'other.yml'), 'ok: true\n');
    git(dir, 'add', 'other.yml');
    writeFileSync(join(dir, FILE), `name: ${TERM}\n`);

    {
      const r = runHook(dir);
      expect(r.code, r.out).toBe(0);
    }
  });

  it('says DEGRADED, not clean, when no denylist is available', () => {
    const dir = makeRepo();
    writeFileSync(join(dir, FILE), `name: ${TERM}\n`);
    git(dir, 'add', FILE);

    const { code, out } = runHook(dir, null);

    expect(code, out).toBe(0);
    expect(out).toContain('DEGRADED');
    expect(out).not.toContain('check_removed_symbols: clean');
  });
});
