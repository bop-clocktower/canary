/**
 * A skill folder copied out on its own still runs (#2194).
 *
 * `npx skills add` copies one folder, without the shared `lib/` its code
 * imports, so every script died with ERR_MODULE_NOT_FOUND. `cli.mjs` now hands
 * over to the published CLI in that case. A fake `npx` stands in for npm here:
 * it records what it was asked to run and exits 7.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SKILL_ROOT = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'claude-code',
);
const FAKE_EXIT = 7;

const LEAVES_FOLDER = /(?:from|import) '(?:\.\.\/){2,}/;
const read = (file: string) => fs.readFileSync(file, 'utf8');

/** Skills whose own scripts import something outside their folder. */
const skills = fs
  .readdirSync(SKILL_ROOT)
  .filter((folder) => {
    const scripts = path.join(SKILL_ROOT, folder, 'scripts');
    return (
      fs.existsSync(path.join(scripts, 'cli.mjs')) &&
      fs
        .readdirSync(scripts)
        .some(
          (f) =>
            f.endsWith('.mjs') &&
            LEAVES_FOLDER.test(read(path.join(scripts, f))),
        )
    );
  })
  .sort();

let root: string;
let bin: string;

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-standalone-'));
  bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(
    path.join(bin, 'npx'),
    `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a"; done\nexit ${FAKE_EXIT}\n`,
    { mode: 0o755 },
  );
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

function runAlone(folder: string, args: string[], PATH: string) {
  const dir = path.join(root, '.claude', 'skills', `canary-${folder}`);
  fs.cpSync(path.join(SKILL_ROOT, folder), dir, { recursive: true });
  return spawnSync(
    process.execPath,
    [path.join(dir, 'scripts', 'cli.mjs'), ...args],
    { encoding: 'utf8', env: { ...process.env, PATH } },
  );
}

describe.skipIf(process.platform === 'win32')('a skill on its own', () => {
  it('finds the skills it is checking', () => {
    expect(skills.length).toBeGreaterThanOrEqual(23);
  });

  it.each(skills)('%s runs the published copy', (folder) => {
    const args = ['a b', '--json', '$HOME; x'];
    const r = runAlone(folder, args, `${bin}:${process.env.PATH}`);
    expect(r.stderr).not.toContain('ERR_MODULE_NOT_FOUND');
    expect(r.stdout.trimEnd().split('\n')).toEqual([
      '-y',
      '-p',
      'canary-test-cli@latest',
      'canary',
      'skills',
      'run',
      `canary-${folder}`,
      '--allow-executable-skills',
      '--',
      ...args,
    ]);
    expect(r.status).toBe(FAKE_EXIT);
  });

  it('every starter is the same apart from its name and exports', () => {
    const shapes = skills.map((folder) =>
      read(path.join(SKILL_ROOT, folder, 'scripts', 'cli.mjs'))
        .replaceAll(`canary-${folder}`, 'canary-NAME')
        .replace(/^export const .*\n/gm, ''),
    );
    expect(new Set(shapes).size).toBe(1);
  });

  it('fails and says what to install when npx is missing', () => {
    const r = runAlone('cassandra', [], path.join(root, 'nothing-here'));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('npm install -g canary-test-cli@latest');
  });
});
