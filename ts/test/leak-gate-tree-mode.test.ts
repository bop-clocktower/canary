/**
 * Tree mode for the leak gate (#843, ADR 0023 rule 3).
 *
 * Under `pull_request_target` the checkout is BASE. Scanning it would report a
 * green about the wrong tree, which is the false-green shape this gate exists
 * to refuse. So the scanner reads the PR head commit's blobs straight from the
 * object store (`CANARY_LEAK_SCAN_TREE=<sha>`), never materialising head files
 * on disk.
 *
 * The decisive cases are the crossed ones: a leak only in the commit must fail
 * over a clean working tree, and a clean commit must pass over a dirty one.
 * Either alone could be satisfied by a scanner that ignored the variable.
 *
 * NOTE FOR EDITORS: this file is scanned by the gate. Offenders are synthetic.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = join(REPO_ROOT, 'scripts', 'check_removed_symbols.mjs');
const FIXTURE_TERM = 'Quuxlander';

const roots: string[] = [];
afterEach(() => {
  for (const d of roots.splice(0)) rmSync(d, { recursive: true, force: true });
});

function write(root: string, rel: string, body: string): void {
  const abs = join(root, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, body, 'utf-8');
}

/** A fixture repo with one commit of `files`; returns [root, sha]. */
function committed(files: Record<string, string>): [string, string] {
  const root = mkdtempSync(join(tmpdir(), 'leak-tree-'));
  roots.push(root);
  const git = (...a: string[]) =>
    execFileSync('git', ['-C', root, ...a], { encoding: 'utf-8' }).trim();
  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'test');
  git('config', 'commit.gpgsign', 'false');
  for (const [rel, body] of Object.entries(files)) write(root, rel, body);
  git('add', '-A');
  git('commit', '-q', '-m', 'fixture');
  return [root, git('rev-parse', 'HEAD')];
}

function gitIn(root: string, ...a: string[]): string {
  return execFileSync('git', ['-C', root, ...a], { encoding: 'utf-8' }).trim();
}

function run(root: string, extra: Record<string, string | undefined>) {
  const env: Record<string, string | undefined> = {
    ...process.env,
    CANARY_LEAK_SCAN_ROOT: root,
    CANARY_PROPRIETARY_DENYLIST: FIXTURE_TERM,
    CANARY_LEAK_SCAN_TREE: undefined,
    GITHUB_EVENT_NAME: undefined,
    // Cleared so a CI run of this suite reads like a local one: on any
    // Actions run the gate withholds match details (see below).
    GITHUB_ACTIONS: undefined,
    GITHUB_BASE_REF: undefined,
    GITHUB_EVENT_BEFORE: undefined,
    CANARY_AUTHOR_RANGE: undefined,
    ...extra,
  };
  for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  const res = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf-8', env });
  return { status: res.status ?? -1, out: `${res.stdout}${res.stderr}` };
}

describe('leak gate tree mode reads the named commit, not the working tree', () => {
  it('fails on a leak present only in the commit (working tree clean)', () => {
    const [root, sha] = committed({
      'src/widget.ts': `// for ${FIXTURE_TERM}\n`,
    });
    write(root, 'src/widget.ts', 'export const clean = 1;\n');

    const { status, out } = run(root, { CANARY_LEAK_SCAN_TREE: sha });

    expect(out).toContain('src/widget.ts');
    expect(out).toContain(`scanned commit ${sha}`);
    expect(status).toBe(1);
  });

  it('passes a clean commit even when the working tree carries the term', () => {
    const [root, sha] = committed({ 'docs/notes.md': 'Nothing here.\n' });
    write(root, 'docs/notes.md', `Shipped for ${FIXTURE_TERM}.\n`);

    const { status, out } = run(root, { CANARY_LEAK_SCAN_TREE: sha });

    expect(out).toContain('clean');
    expect(status).toBe(0);
  });

  it('fails a removed-symbol reference inside an included path of the commit', () => {
    const [root, sha] = committed({
      'docs/guides/run.md': 'Run `python3 -m agent.cli` to start.\n',
    });
    write(root, 'docs/guides/run.md', 'fine\n');

    const { status, out } = run(root, { CANARY_LEAK_SCAN_TREE: sha });

    expect(out).toContain('docs/guides/run.md');
    expect(status).toBe(1);
  });

  // L4 (#2090 review): the removed-symbol half used to print the whole
  // matched line even on a public log, so a line carrying a denylist term
  // next to a removed symbol published the term. On a public log it names
  // path:line and the (public) reason only.
  it('names only path:line for a removed-symbol hit on a public log', () => {
    const [root, sha] = committed({
      'docs/guides/run.md': 'Run `python3 -m agent.cli` near secretline.\n',
    });

    const { status, out } = run(root, {
      CANARY_LEAK_SCAN_TREE: sha,
      GITHUB_EVENT_NAME: 'merge_group',
    });

    expect(out).toContain('docs/guides/run.md:1');
    expect(out).not.toContain('secretline');
    expect(out).not.toContain('python3 -m agent.cli');
    expect(status).toBe(1);
  });

  it('prints the removed-symbol line in full on a local run', () => {
    const [root, sha] = committed({
      'docs/guides/run.md': 'Run `python3 -m agent.cli` near secretline.\n',
    });

    const { out } = run(root, { CANARY_LEAK_SCAN_TREE: sha });

    expect(out).toContain('secretline');
  });

  it('does not follow a symlink committed in the head tree', () => {
    const outside = mkdtempSync(join(tmpdir(), 'leak-outside-'));
    roots.push(outside);
    writeFileSync(join(outside, 'secret.md'), `${FIXTURE_TERM}\n`, 'utf-8');
    const [root] = committed({ 'docs/a.md': 'ok\n' });
    symlinkSync(join(outside, 'secret.md'), join(root, 'docs', 'link.md'));
    gitIn(root, 'add', '-A');
    gitIn(root, 'commit', '-q', '-m', 'link');
    const sha = gitIn(root, 'rev-parse', 'HEAD');

    const { status, out } = run(root, { CANARY_LEAK_SCAN_TREE: sha });

    expect(out).not.toContain('docs/link.md');
    expect(status).toBe(0);
  });

  it('abstains when the named commit does not resolve', () => {
    const [root] = committed({ 'docs/a.md': 'ok\n' });

    const { status, out } = run(root, {
      CANARY_LEAK_SCAN_TREE: 'f'.repeat(40),
    });

    expect(out).toMatch(/ABSTAIN/);
    expect(status).toBe(1);
  });

  it('rejects a value that is not a full commit SHA', () => {
    const [root] = committed({ 'docs/a.md': 'ok\n' });

    const { status, out } = run(root, { CANARY_LEAK_SCAN_TREE: 'HEAD' });

    expect(out).toMatch(/ABSTAIN/);
    expect(status).toBe(1);
  });

  it('withholds the matched line text in a pull_request_target log', () => {
    // Two guesses, one per file: the log must not reveal which one matched.
    const [root, sha] = committed({
      'docs/probe-a.md': `guess list: ${FIXTURE_TERM}\n`,
      'docs/probe-b.md': 'guess list: Nonmatchia\n',
    });

    const { status, out } = run(root, {
      CANARY_LEAK_SCAN_TREE: sha,
      GITHUB_EVENT_NAME: 'pull_request_target',
    });

    expect(out).toContain('withheld');
    expect(out).not.toContain('probe-a');
    expect(out).not.toContain('guess list');
    expect(status).toBe(1);
  });

  // A merge_group log is as public as a pull_request_target one, and the
  // queued commit can come from a fork: the same one-guess-per-file oracle.
  it('withholds the matched line text in a merge_group log', () => {
    const [root, sha] = committed({
      'docs/probe-a.md': `guess list: ${FIXTURE_TERM}\n`,
      'docs/probe-b.md': 'guess list: Nonmatchia\n',
    });

    const { status, out } = run(root, {
      CANARY_LEAK_SCAN_TREE: sha,
      GITHUB_EVENT_NAME: 'merge_group',
    });

    expect(out).toContain('withheld');
    expect(out).not.toContain('probe-a');
    expect(out).not.toContain('guess list');
    expect(status).toBe(1);
  });

  // Every Actions log of this public repo is public, whatever the event, so
  // details print only on a local run.
  it('withholds the matched line text on any GitHub Actions run', () => {
    const [root, sha] = committed({
      'docs/probe-a.md': `guess list: ${FIXTURE_TERM}\n`,
    });

    const { status, out } = run(root, {
      CANARY_LEAK_SCAN_TREE: sha,
      GITHUB_ACTIONS: 'true',
      GITHUB_EVENT_NAME: 'push',
    });

    expect(out).toContain('withheld');
    expect(out).not.toContain('probe-a');
    expect(out).not.toContain('guess list');
    expect(status).toBe(1);
  });

  it('prints the match detail on a local run', () => {
    const [root, sha] = committed({
      'docs/probe-a.md': `guess list: ${FIXTURE_TERM}\n`,
    });

    const { status, out } = run(root, { CANARY_LEAK_SCAN_TREE: sha });

    expect(out).toContain('probe-a');
    expect(status).toBe(1);
  });

  it('never prints matched head content at column zero (workflow commands)', () => {
    const [root, sha] = committed({
      'docs/guides/cmd.md': '::error::agent.cli spoof\n',
    });

    const { status, out } = run(root, { CANARY_LEAK_SCAN_TREE: sha });

    expect(status).toBe(1);
    // The runner may honour an indented command, so leading whitespace is no guard.
    expect(
      out.split(/\r?\n|\r/).some((l) => l.trimStart().startsWith('::')),
    ).toBe(false);
  });

  // NTFS forbids "\n" in a file name, so the fixture cannot exist on Windows.
  it.skipIf(process.platform === 'win32')(
    'a newline inside a head file name cannot start a workflow command line',
    () => {
      // Security review of #948: ls-tree -z permits "\n" in a path, which would
      // put attacker text on its own log line.
      const [root, sha] = committed({
        'docs/guides/x\n::add-mask::spoof.md': 'Run `python3 -m agent.cli`.\n',
      });

      const { status, out } = run(root, { CANARY_LEAK_SCAN_TREE: sha });

      expect(status).toBe(1);
      expect(out).toContain('spoof');
      expect(
        out.split(/\r?\n|\r/).some((l) => l.trimStart().startsWith('::')),
      ).toBe(false);
    },
  );

  // On merge_group the checkout is main's tip, not the queue commit, so a
  // missing tree is the same wrong-tree case.
  it('refuses to scan the trusted checkout under merge_group', () => {
    const [root] = committed({ 'docs/a.md': 'ok\n' });

    const { status, out } = run(root, { GITHUB_EVENT_NAME: 'merge_group' });

    expect(out).toMatch(/ABSTAIN/);
    expect(out).toContain('CANARY_LEAK_SCAN_TREE');
    expect(status).toBe(1);
  });

  it('refuses to scan the base checkout under pull_request_target', () => {
    const [root] = committed({ 'docs/a.md': 'ok\n' });

    const { status, out } = run(root, {
      GITHUB_EVENT_NAME: 'pull_request_target',
    });

    expect(out).toMatch(/ABSTAIN/);
    expect(out).toContain('CANARY_LEAK_SCAN_TREE');
    expect(status).toBe(1);
  });
});
