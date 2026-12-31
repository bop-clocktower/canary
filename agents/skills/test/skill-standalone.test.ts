/**
 * A skill folder copied out on its own still runs (#2194).
 *
 * `npx skills add` copies one folder, without the shared `lib/` its code
 * imports, so every script died with ERR_MODULE_NOT_FOUND. `cli.mjs` now hands
 * over to the published CLI in that case. A fake `npx` stands in for npm here:
 * it records how it was called and puts a fake package on the PATH, whose
 * skills print where they ran and exit 7.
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
let home: string;
let repo: string;
let pkg: string;

const FAKE_SKILL = `console.log(JSON.stringify({
  file: process.argv[1], cwd: process.cwd(), args: process.argv.slice(2),
}));
process.exitCode = ${FAKE_EXIT};
`;

function put(file: string, text: string, mode = 0o644) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { mode });
}

beforeAll(() => {
  root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'skill-standalone-')),
  );
  bin = path.join(root, 'bin');
  home = path.join(root, 'home');
  repo = path.join(root, 'repo');
  const modules = path.join(root, 'cache', 'node_modules');
  pkg = path.join(modules, 'canary-test-cli', 'agents', 'skills');
  for (const dir of [home, repo, path.join(modules, '.bin')]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  put(path.join(pkg, 'lib/hardening/output.mjs'), '');
  for (const folder of skills) {
    put(path.join(pkg, 'claude-code', folder, 'scripts/cli.mjs'), FAKE_SKILL);
  }
  put(
    path.join(bin, 'npx'),
    `#!/bin/sh
{ pwd; printf '%s\\n' "$@"; } > '${root}/npx-call'
echo '${modules}/.bin:/usr/bin'
`,
    0o755,
  );
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

function runAlone(folder: string, args: string[], PATH: string) {
  const dir = path.join(repo, '.claude', 'skills', `canary-${folder}`);
  fs.cpSync(path.join(SKILL_ROOT, folder), dir, { recursive: true });
  return spawnSync(
    process.execPath,
    [path.join(dir, 'scripts', 'cli.mjs'), ...args],
    {
      cwd: repo,
      encoding: 'utf8',
      env: { ...process.env, PATH, HOME: home },
    },
  );
}

describe.skipIf(process.platform === 'win32')('a skill on its own', () => {
  it('finds the skills it is checking', () => {
    expect(skills.length).toBeGreaterThanOrEqual(23);
  });

  it('exits 3 when the package it got has no shared code', () => {
    const shared = path.join(pkg, 'lib');
    fs.renameSync(shared, `${shared}-gone`);
    try {
      const r = runAlone('blackhawk', [], `${bin}:${process.env.PATH}`);
      expect(r.status).toBe(3);
    } finally {
      fs.renameSync(`${shared}-gone`, shared);
    }
  });

  it.each(skills)('%s runs the published copy', (folder) => {
    const args = ['a b', '--json', '$HOME; x'];
    const r = runAlone(folder, args, `${bin}:${process.env.PATH}`);
    expect(r.stderr).not.toContain('ERR_MODULE_NOT_FOUND');
    expect(JSON.parse(r.stdout)).toEqual({
      file: path.join(pkg, 'claude-code', folder, 'scripts/cli.mjs'),
      cwd: repo,
      args,
    });
    expect(r.status).toBe(FAKE_EXIT);
  });

  // In the repo, npx would read its .npmrc. `canary skills run` would let its
  // .canary/skills replace the skill, with nobody asked.
  it('takes nothing from the repo it runs in', () => {
    runAlone('blackhawk', [], `${bin}:${process.env.PATH}`);
    expect(read(path.join(root, 'npx-call')).trimEnd().split('\n')).toEqual([
      home,
      '-y',
      '-p',
      'canary-test-cli@latest',
      'node',
      '-p',
      'process.env.PATH',
    ]);
  });

  it('every starter is the same apart from its name and exports', () => {
    const shapes = skills.map((folder) =>
      read(path.join(SKILL_ROOT, folder, 'scripts', 'cli.mjs'))
        .replaceAll(`canary-${folder}`, 'canary-NAME')
        .replace(/^export const .*\n/gm, ''),
    );
    expect(new Set(shapes).size).toBe(1);
  });

  // 1 is what --strict uses for findings, so it can't also mean "not run".
  it('exits 3 and says what to install when npx is missing', () => {
    const r = runAlone('cassandra', [], path.join(root, 'nothing-here'));
    expect(r.status).toBe(3);
    expect(r.stderr).toContain('npm install -g canary-test-cli@latest');
  });
});
