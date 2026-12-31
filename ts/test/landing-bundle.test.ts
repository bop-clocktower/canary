/**
 * The landing page links to fonts and images elsewhere in the repo, so it opens
 * from a checkout. `landing-bundle.mjs` copies those beside it for the deploy.
 * A file it misses is a broken image on the public page, so it must fail.
 */

import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = join(import.meta.dirname, '..', '..');
const SCRIPT = join(REPO_ROOT, 'scripts', 'landing-bundle.mjs');
const roots: string[] = [];

afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'landing-'));
  roots.push(root);
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), body);
  }
  return root;
}

function bundle(...args: string[]) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

function bundlePage(files: Record<string, string>) {
  const root = tree(files);
  const out = join(root, 'out');
  const r = bundle('--page', join(root, 'docs/index.html'), '--out', out);
  return { ...r, dir: out };
}

describe('landing-bundle', () => {
  it('bundles the real page with every file it uses', () => {
    const out = join(tree({}), 'site');
    const r = bundle('--out', out);
    expect(r.status, r.out).toBe(0);
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    expect(html).not.toContain('../');
    const used = [...html.matchAll(/(?:src="|href="|url\(')(assets\/[^"']+)/g)];
    const names = [...new Set(used.map((m) => m[1]!))];
    expect(names).toContain('assets/montserrat-700.woff2');
    expect(names).toContain('assets/canary-cry.png');
    for (const name of names)
      expect(existsSync(join(out, name)), name).toBe(true);
    // The font licence asks for its text to travel with the fonts.
    expect(readdirSync(join(out, 'assets'))).toEqual(
      expect.arrayContaining(['OFL-Inter.txt', 'OFL-Montserrat.txt']),
    );
  });

  // Vercel serves this path itself, so the bundle must leave it as it is.
  it('keeps the Vercel analytics script on the real page', () => {
    const out = join(tree({}), 'site');
    expect(bundle('--out', out).status).toBe(0);
    expect(readFileSync(join(out, 'index.html'), 'utf8')).toContain(
      '<script defer src="/_vercel/insights/script.js"></script>',
    );
  });

  it('copies a file used twice once, and leaves other links alone', () => {
    const rest =
      '<a href="#top">t</a><a href="https://x.example/a.png">x</a>' +
      '<a href="/reports/">r</a><a href="mailto:a@x.example">m</a>';
    const r = bundlePage({
      'img/a.png': 'A',
      'docs/b.png': 'B',
      'docs/index.html': `<img src="../img/a.png"><img src="../img/a.png"><img src="b.png">${rest}`,
    });
    expect(r.status, r.out).toBe(0);
    expect(readFileSync(join(r.dir, 'index.html'), 'utf8')).toBe(
      `<img src="assets/a.png"><img src="assets/a.png"><img src="assets/b.png">${rest}`,
    );
    expect(readdirSync(join(r.dir, 'assets')).sort()).toEqual([
      'a.png',
      'b.png',
    ]);
  });

  it.each([
    [
      'a file that is not there',
      { 'docs/index.html': '<img src="../img/gone.png">' },
      /gone\.png/,
    ],
    [
      'two files with one name',
      {
        'x/a.png': 'X',
        'y/a.png': 'Y',
        'docs/index.html': '<img src="../x/a.png"><img src="../y/a.png">',
      },
      /both named a\.png/,
    ],
    [
      'a path a script puts together',
      {
        'img/a.png': 'A',
        'docs/index.html': '<script>i.src = `../img/${n}.png`;</script>',
      },
      /still points outside/,
    ],
    [
      'a path it did not rewrite',
      {
        'img/a.png': 'A',
        'docs/index.html': '<img srcset="../img/a.png 2x">',
      },
      /still points outside/,
    ],
    [
      'a file beside the page that it did not see used',
      { 'docs/b.png': 'B', 'docs/index.html': '<img srcset="b.png 2x">' },
      /b\.png is beside the page/,
    ],
    [
      'a link to a directory',
      { 'docs/index.html': '<a href="./">here</a>' },
      /is not a file/,
    ],
  ])('writes nothing for %s', (_what, files, message) => {
    const r = bundlePage(files as Record<string, string>);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(message);
    expect(existsSync(r.dir)).toBe(false);
  });

  it('refuses a directory with files in it', () => {
    const root = tree({ 'keep.txt': 'mine' });
    const r = bundle('--out', root);
    expect(r.status).toBe(1);
    expect(r.out).toContain('not empty');
    expect(readdirSync(root)).toEqual(['keep.txt']);
  });

  it.each([[[]], [['--bogus']]])('is a usage error for %j', (args) => {
    const r = bundle(...args);
    expect(r.status).toBe(2);
    expect(r.out).toMatch(/usage:/);
  });
});
