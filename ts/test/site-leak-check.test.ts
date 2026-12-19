/**
 * The leak check that stands between a built QA site and a public deploy
 * (#1151, criterion 24). It must count what it read, refuse to call nothing
 * clean, and never print the text it matched: the workflow log is public.
 */

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = join(
  import.meta.dirname,
  '..',
  '..',
  'scripts',
  'site-leak-check.mjs',
);
/** Resembles a denylist term, belongs to nobody. */
const TERM = 'Zorbatron';
const roots: string[] = [];

afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

function site(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'site-leak-'));
  roots.push(root);
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), body);
  }
  return root;
}

function check(args: string[], denylist = TERM, env = {}) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      CANARY_PROPRIETARY_DENYLIST: denylist,
      // Never the private list of the machine running the tests.
      CANARY_DENYLIST_FILE: join(tmpdir(), 'no-such-denylist'),
      ...env,
    },
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

describe('site-leak-check', () => {
  it('passes a clean site and says how many files it read', () => {
    const root = site({ 'index.html': '<p>ok</p>', 'a/site.json': '{}' });
    const r = check([root]);
    expect(r.out).toContain('clean, 2 file(s) checked');
    expect(r.status).toBe(0);
  });

  it.each(['index.html', 'a/site.json', 'kit/page.css', 'LICENSE'])(
    'fails on a denylisted term in %s, naming the file and not the text',
    (rel) => {
      const root = site({ 'ok.html': 'ok', [rel]: `x ${TERM} secret-words` });
      const r = check([root]);
      expect(r.status).toBe(1);
      expect(r.out).toContain(rel);
      expect(r.out).not.toContain(TERM);
      expect(r.out).not.toContain('secret-words');
    },
  );

  it('fails on a home-directory path, which needs no denylist term', () => {
    const path = ['', 'Users', 'someone', 'repo'].join('/');
    const r = check([site({ 'site.json': `{"title":"keeps ${path}"}` })]);
    expect(r.status).toBe(1);
    expect(r.out).toContain('site.json');
  });

  it('abstains, never passes, on a directory with no files', () => {
    const r = check([site({})]);
    expect(r.out).toContain('0 files');
    expect(r.status).toBe(3);
  });

  it('abstains when the directory does not exist', () => {
    const r = check([join(site({}), 'missing')]);
    expect(r.status).toBe(3);
  });

  it('abstains when there is no denylist: half the check did not run', () => {
    // Under Actions the scanner reports this as a failure, not a warning.
    for (const env of [{}, { GITHUB_ACTIONS: 'true' }]) {
      const r = check([site({ 'index.html': 'ok' })], '', env);
      expect(r.out).toMatch(/CANARY_PROPRIETARY_DENYLIST/);
      expect(r.status).toBe(3);
    }
  });

  it('abstains, not matches, when the scanner crashes', () => {
    const r = check([site({ 'index.html': 'ok' })], TERM, {
      NODE_OPTIONS: '',
      PATH: '/nonexistent',
    });
    expect(r.status).not.toBe(0);
    expect(r.out).not.toContain('match in');
  });

  it('exits 2 with usage when no directory is named', () => {
    const r = check([]);
    expect(r.out).toMatch(/usage:/);
    expect(r.status).toBe(2);
  });
});
