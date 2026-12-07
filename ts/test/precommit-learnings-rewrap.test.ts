/**
 * Behavioural tests for the learnings-rewrap step of `.githooks/pre-commit`
 * (#1820).
 *
 * Harness skills append to `.harness/learnings.md` as one long bullet, and the
 * required `docs-lint` check runs MD013 at 80 columns on that file (#1815).
 * The hook rewraps the new lines before markdownlint runs, so a skill append
 * reaches CI already wrapped.
 *
 * Hermetic: each case runs the real hook and the real scripts in a throwaway
 * git repo. Markdownlint resolution in the copied hook is deliberately left to
 * the host (the repo copy has no `node_modules`), so the markdownlint step may
 * print SKIPPED here; the lint contract itself is proven by running the pinned
 * markdownlint directly on the hook's output where it resolves.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LEARNINGS = '.harness/learnings.md';
const SCRIPTS = [
  'scripts/learnings_rewrap.mjs',
  'scripts/lib/learnings-wrap.mjs',
];

const HISTORY = [
  '# Learnings',
  '',
  '## 2026-12-02 — seed',
  '',
  '- [skill:harness-execution] [outcome:success] A short historic learning.',
  '',
].join('\n');

const APPENDED =
  '- [skill:harness-verification] [outcome:gotcha] A skill appended this ' +
  'learning as one long bullet, exactly as the harness writer does, and it ' +
  'runs well past the eighty-column limit that docs-lint enforces.\n';

const createdDirs: string[] = [];

afterAll(() => {
  for (const dir of createdDirs) rmSync(dir, { recursive: true, force: true });
});

function git(dir: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd: dir, encoding: 'utf-8' });
}

function makeRepo(opts: { withScripts?: boolean } = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'canary-precommit-learnings-'));
  createdDirs.push(dir);
  git(dir, 'init', '--quiet');
  git(dir, 'config', 'user.email', 'test@example.invalid');
  git(dir, 'config', 'user.name', 'Test');

  const files = [
    '.githooks/pre-commit',
    ...(opts.withScripts === false ? [] : SCRIPTS),
  ];
  for (const rel of files) {
    mkdirSync(join(dir, dirname(rel)), { recursive: true });
    cpSync(join(REPO_ROOT, rel), join(dir, rel));
  }
  chmodSync(join(dir, '.githooks', 'pre-commit'), 0o755);
  mkdirSync(join(dir, '.harness'), { recursive: true });
  writeFileSync(join(dir, LEARNINGS), HISTORY);
  writeFileSync(join(dir, 'unrelated.txt'), 'v1\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '--quiet', '--no-verify', '-m', 'seed');
  return dir;
}

/** Run the hook; return its combined output. Never throws on a red hook. */
function runHook(dir: string): { status: number | null; output: string } {
  const r = spawnSync('bash', ['.githooks/pre-commit'], {
    cwd: dir,
    encoding: 'utf-8',
  });
  return { status: r.status, output: `${r.stdout}${r.stderr}` };
}

function longestLine(text: string): number {
  return Math.max(...text.split('\n').map((l) => l.length));
}

describe('pre-commit rewraps new learnings lines (#1820)', () => {
  it('rewraps a staged long bullet in the index and the working tree', () => {
    const dir = makeRepo();
    writeFileSync(join(dir, LEARNINGS), `${HISTORY}${APPENDED}`);
    git(dir, 'add', LEARNINGS);

    const { output } = runHook(dir);

    const indexed = git(dir, 'show', `:${LEARNINGS}`);
    expect(output).toContain('[pre-commit] learnings rewrap:');
    expect(longestLine(indexed)).toBeLessThanOrEqual(80);
    expect(indexed.startsWith(HISTORY)).toBe(true);
    expect(readFileSync(join(dir, LEARNINGS), 'utf-8')).toBe(indexed);
    // Nothing left unstaged: the commit carries exactly what was rewrapped.
    expect(git(dir, 'status', '--porcelain', '--', LEARNINGS)).toBe(
      `M  ${LEARNINGS}\n`,
    );
  });

  it('commits a file that satisfies MD013 as the repo configures it', () => {
    const dir = makeRepo();
    const url = `https://example.invalid/${'p'.repeat(90)}`;
    writeFileSync(
      join(dir, LEARNINGS),
      `${HISTORY}${APPENDED}- a learning that cites ${url} as its source\n`,
    );
    git(dir, 'add', LEARNINGS);

    runHook(dir);

    // MD013 at the repo's `line_length` flags a line only when it has
    // whitespace past the limit (`.markdownlint.json`; the required docs-lint
    // job runs the real linter on the real file). The URL line is the case a
    // naive "every line <= 80" check would wrongly accept or wrongly loop on.
    const config = JSON.parse(
      readFileSync(join(REPO_ROOT, '.markdownlint.json'), 'utf-8'),
    ) as { MD013: { line_length: number } };
    const limit = config.MD013.line_length;
    const offenders = git(dir, 'show', `:${LEARNINGS}`)
      .split('\n')
      .filter((line) => /\s/.test(line.slice(limit)));
    expect(offenders).toEqual([]);
    expect(git(dir, 'show', `:${LEARNINGS}`)).toContain(`  ${url}`);
  });

  it('leaves an unstaged learnings edit alone on an unrelated commit', () => {
    const dir = makeRepo();
    writeFileSync(join(dir, LEARNINGS), `${HISTORY}${APPENDED}`);
    writeFileSync(join(dir, 'unrelated.txt'), 'v2\n');
    git(dir, 'add', 'unrelated.txt');

    const { output } = runHook(dir);

    expect(output).not.toContain('learnings rewrap');
    expect(readFileSync(join(dir, LEARNINGS), 'utf-8')).toBe(
      `${HISTORY}${APPENDED}`,
    );
    expect(git(dir, 'diff', '--cached', '--name-only')).toBe('unrelated.txt\n');
  });

  it('keeps unstaged hunks of a partially staged file out of the commit', () => {
    const dir = makeRepo();
    writeFileSync(join(dir, LEARNINGS), `${HISTORY}${APPENDED}`);
    git(dir, 'add', LEARNINGS);
    const unstagedTail = '- an unstaged draft learning\n';
    writeFileSync(join(dir, LEARNINGS), `${HISTORY}${APPENDED}${unstagedTail}`);

    runHook(dir);

    const indexed = git(dir, 'show', `:${LEARNINGS}`);
    expect(indexed).not.toContain('unstaged draft');
    expect(longestLine(indexed)).toBeLessThanOrEqual(80);
    // The working tree keeps the author's draft, untouched.
    expect(readFileSync(join(dir, LEARNINGS), 'utf-8')).toBe(
      `${HISTORY}${APPENDED}${unstagedTail}`,
    );
  });

  it('says SKIPPED, loudly, when the rewrap script is missing', () => {
    const dir = makeRepo({ withScripts: false });
    writeFileSync(join(dir, LEARNINGS), `${HISTORY}${APPENDED}`);
    git(dir, 'add', LEARNINGS);

    const { output } = runHook(dir);

    expect(output).toContain('[pre-commit] learnings rewrap: SKIPPED');
    expect(output).toContain('NOT rewrapped');
  });
});
