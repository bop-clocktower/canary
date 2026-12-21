// #1323 criterion 8: a repo with no parked unit gets the `--check` text output
// it got before units existed, byte for byte. The fixtures in
// fixtures/katana-check-main/ were printed by origin/main's katana (before
// #1323) for the same three repos: one unledgered skip, an empty repo, and a
// PATH that matches nothing. JSON may add `units: 0`; text may not change.

import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { main } from '../claude-code/canary-katana/scripts/cli.mjs';

const FIXTURES = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'katana-check-main',
);
const fixture = (name: string) =>
  fs.readFileSync(path.join(FIXTURES, name), 'utf8');

const tmps: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop()!, { recursive: true, force: true });
});

/** A repo named `one` or `empty`, as the fixtures were printed against. */
function repo(name: 'one' | 'empty') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katana-text-'));
  tmps.push(root);
  const dir = path.join(root, name);
  fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
  if (name === 'one')
    fs.writeFileSync(
      path.join(dir, 'tests', 'cart.test.ts'),
      fixture('cart.test.ts.txt'),
    );
  else fs.writeFileSync(path.join(dir, 'README.md'), '# x\n');
  return dir;
}

/** Text output, with the temp repo path written as the fixture's `--repo`. */
function text(dir: string, extra: string[] = []) {
  const out: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((s?: unknown) => {
    out.push(String(s));
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  main(['--check', '--repo', dir, ...extra]);
  return `${out.join('\n')}\n`.split(dir).join(path.basename(dir));
}

describe('katana --check text with no parked units matches origin/main', () => {
  it('one unledgered skip', () => {
    expect(text(repo('one'))).toBe(fixture('one.txt'));
  });

  it('an empty repo abstains with the same words', () => {
    expect(text(repo('empty'))).toBe(fixture('empty.txt'));
  });

  it('a PATH that matches nothing abstains with the same words', () => {
    expect(text(repo('one'), ['nope'])).toBe(fixture('typo.txt'));
  });
});
