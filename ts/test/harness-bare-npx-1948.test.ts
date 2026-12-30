/**
 * #1948: `harness` is not the harness CLI's package name. A bare
 * `npx harness` falls back to the registry and fetches the unrelated package
 * called `harness`, with this repo's token in its environment. The CLI is
 * either the installed `harness`, or `npx -p @harness-engineering/cli harness`.
 *
 * Offline: PATH holds nothing but recording stubs, so no real `harness`, `npx`
 * or `gh` can start.
 */

import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runCapture } from './subprocess-testkit.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = join(REPO_ROOT, 'scripts', 'roadmap-sync.mjs');

describe('roadmap-sync.mjs without HARNESS_BIN (#1948)', () => {
  let dir: string;
  let log: string;

  /** An executable named `name` that logs its call, then runs `body`. */
  const stub = (name: string, body = ''): void => {
    const path = join(dir, name);
    writeFileSync(
      path,
      `#!${process.execPath}
require('node:fs').appendFileSync(
  ${JSON.stringify(log)},
  JSON.stringify([${JSON.stringify(name)}, ...process.argv.slice(2)]) + '\\n',
);
${body}
`,
    );
    chmodSync(path, 0o755);
  };

  const calls = (): string[][] =>
    existsSync(log)
      ? readFileSync(log, 'utf-8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line) as string[])
      : [];

  const run = (...args: string[]) =>
    runCapture(process.execPath, [SCRIPT, ...args], {
      env: { PATH: dir, GH_BIN: join(dir, 'gh') },
      failureStatus: 99,
    });

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'bare-npx-'));
    log = join(dir, 'calls.log');
    // The preflight needs every linked issue to carry the tracker label.
    stub(
      'gh',
      `console.log(JSON.stringify(Array.from({ length: 9999 }, (_, i) => ({
  number: i + 1, state: 'OPEN', labels: [{ name: 'harness-managed' }],
}))));`,
    );
    stub('npx');
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('runs the installed harness, never npx', () => {
    stub('harness', 'process.exit(3);');
    const { status, output } = run('--json');

    expect(status, output).toBe(3);
    expect(calls().map(([name]) => name)).toEqual(['gh', 'harness']);
    expect(calls()[1]).toEqual([
      'harness',
      'roadmap',
      'sync',
      '--no-state-change',
      '--json',
    ]);
  });

  it('exits 2 and names the package when harness is not installed', () => {
    const { status, output } = run();

    expect(status).toBe(2);
    expect(output).toContain('npm install -g @harness-engineering/cli');
    expect(calls().map(([name]) => name)).toEqual(['gh']);
  });
});

/**
 * A package runner asked for `harness` with no package named. Covers the shell
 * form (`npx --yes harness ...`) and the argument-list form
 * (`'npx', ['harness'`).
 */
const BARE =
  /\b(?:npx|npm exec|pnpm dlx|pnpx|yarn dlx|bunx)(?:['"`]\s*,\s*\[?\s*['"`]|\s+)(?:(?:--yes|-y|--no|--)(?:['"`]\s*,\s*['"`]|\s+))*harness(?![\w@/.-])/g;

/** Comments may name the bad form; a command may not. */
const withoutComments = (text: string): string =>
  text.replace(/^\s*(?:#|\/\/|\*|\/\*).*$/gm, '');

const bareUses = (text: string): string[] =>
  withoutComments(text).match(BARE) ?? [];

describe('no script or workflow runs a bare `npx harness` (#1948)', () => {
  it.each([
    'npx harness validate',
    'npx --yes harness validate',
    'run: npm exec -- harness validate',
    "spawnSync('npx', ['harness', ...args])",
    "spawnSync('npx', ['--yes', 'harness'])",
    'pnpm dlx harness validate',
  ])('sees %s', (text) => {
    expect(bareUses(text)).toHaveLength(1);
  });

  it.each([
    "npx --yes -p '@harness-engineering/cli@14' harness validate",
    'npx --yes -p "$HARNESS_CLI" harness validate',
    '# npx harness validate',
    'npx harness-something',
  ])('allows %s', (text) => {
    expect(bareUses(text)).toEqual([]);
  });

  it('finds none in the tracked scripts, workflows and skills', () => {
    const files = execFileSync(
      'git',
      [
        'ls-files',
        '.github',
        '.githooks',
        '.harness/hooks',
        'scripts',
        'npm',
        'agents',
        'ts/src',
        'ts/scripts',
        'ts/package.json',
      ],
      { cwd: REPO_ROOT, encoding: 'utf-8', maxBuffer: 32 * 1024 * 1024 },
    )
      .split('\n')
      .filter((f) =>
        /\.(?:[cm]?[jt]s|json|ya?ml|sh|md|toml)$|^\.githooks\//.test(f),
      )
      .filter((f) => existsSync(join(REPO_ROOT, f)));

    expect(files).toContain('scripts/roadmap-sync.mjs');
    expect(files.length).toBeGreaterThan(200);
    const found = files.flatMap((f) =>
      bareUses(readFileSync(join(REPO_ROOT, f), 'utf-8')).map(
        (use) => `${f}: ${use}`,
      ),
    );
    expect(found).toEqual([]);
  });
});
