/**
 * The deploy adds Vercel Web Analytics to the report pages barda builds. Barda
 * itself stays host-neutral: other people run it, and off Vercel the script
 * would 404. The review page is skipped because it promises that nothing
 * leaves the browser.
 */

import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = join(
  import.meta.dirname,
  '..',
  '..',
  'scripts',
  'site-analytics.mjs',
);
const TAG = '<script defer src="/_vercel/insights/script.js"></script>';
const PAGE =
  '<!doctype html>\n<html>\n  <head>\n    <title>x</title>\n  </head>\n  <body></body>\n</html>\n';
const roots: string[] = [];

afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

function site(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'site-analytics-'));
  roots.push(root);
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), body);
  }
  return root;
}

function run(args: string[]) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

const read = (root: string, rel: string) =>
  readFileSync(join(root, rel), 'utf8');
const count = (s: string) => s.split(TAG).length - 1;

describe('site-analytics', () => {
  it('adds the script to every page head except the review page', () => {
    const root = site({
      'index.html': PAGE,
      'canary/index.html': PAGE,
      'case-review/index.html': PAGE,
      'kit/page.css': 'body{}',
    });
    const r = run([root]);
    expect(r.status).toBe(0);
    expect(r.out).toContain('2 pages');
    for (const rel of ['index.html', 'canary/index.html']) {
      expect(read(root, rel)).toContain(`${TAG}\n  </head>`);
    }
    expect(read(root, 'case-review/index.html')).toBe(PAGE);
    expect(read(root, 'kit/page.css')).toBe('body{}');
  });

  it('adds it once when run twice', () => {
    const root = site({ 'index.html': PAGE });
    run([root]);
    expect(run([root]).status).toBe(0);
    expect(count(read(root, 'index.html'))).toBe(1);
  });

  it('fails on a page with no head, naming it', () => {
    const root = site({ 'index.html': PAGE, 'bad/index.html': '<p>x</p>' });
    const r = run([root]);
    expect(r.status).toBe(1);
    expect(r.out).toContain(join('bad', 'index.html'));
  });

  it('abstains when there are no pages to tag', () => {
    const root = site({ 'case-review/index.html': PAGE });
    const r = run([root]);
    expect(r.status).toBe(3);
    expect(read(root, 'case-review/index.html')).toBe(PAGE);
  });

  it('rejects a missing directory', () => {
    expect(run([]).status).toBe(2);
    expect(run([join(tmpdir(), 'no-such-site-dir')]).status).toBe(2);
  });
});
