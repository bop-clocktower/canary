/**
 * `canary check` end to end (proof-first slice 3): which findings fail a run,
 * and what a run that can't give an answer says instead.
 */
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { changesSince } from '../src/check/changes.js';
import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';
import { useQuietFixtureGit } from './git-fixture-testkit.js';

useQuietFixtureGit();

let root: string;
beforeEach(() => {
  root = mkTmp();
});
afterEach(() => rmTmp(root));

function git(...args: string[]): string {
  const id = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];
  return execFileSync('git', ['-C', root, ...id, ...args], {
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function put(path: string, body: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), body);
}

/** A test that compares a value with itself, so it always has a finding. */
const vacuous = (name: string): string =>
  `it('${name}', () => {\n  const x = 1;\n  expect(x).toBe(x);\n});\n`;
const sound = (name: string): string =>
  `it('${name}', () => {\n  expect(1 + 1).toBe(2);\n});\n`;

function commit(): void {
  git('add', '-A');
  git('commit', '-qm', 'work');
}

/** `main` holds one old finding; the work happens on `pr`. */
function repo(): void {
  git('init', '-q', '-b', 'main');
  put('tests/old.test.ts', vacuous('old'));
  put('tests/fine.test.ts', sound('fine'));
  commit();
  git('checkout', '-qb', 'pr');
}

const check = (...args: string[]) =>
  invokeCanary(['check', ...args], { cwd: root });

interface Payload {
  checked: number;
  abstained: boolean;
  base: { ref: string; found: boolean; reason: string | null } | null;
  findings: {
    status: string;
    file: string;
    line: number;
    anchor: string;
    rule: string;
  }[];
  counts: { new: number; older: number; baselined: number };
}
const json = async (...args: string[]) => {
  const r = await check(...args, '--json');
  return { code: r.code, body: JSON.parse(r.stdout) as Payload };
};

describe('canary check without a base', () => {
  it('fails on any finding and says what, why and what to do', async () => {
    put('tests/old.test.ts', vacuous('old'));
    const r = await check('tests');
    expect(r.code).toBe(1);
    expect(r.stdout).toContain('tests/old.test.ts:3');
    expect(r.stdout).toMatch(/Problem: .*compares a value with itself/);
    expect(r.stdout).toMatch(/Why it matters: \S/);
    expect(r.stdout).toMatch(/What to do: \S/);
  });

  it('uses no codenames or rule ids in the text', async () => {
    put('tests/old.test.ts', vacuous('old'));
    const r = await check('tests');
    expect(r.code).toBe(1);
    expect(r.stdout).not.toMatch(/VAC-|cassandra|vacuous/i);
  });

  it('exits 0 on a clean suite, with what it checked', async () => {
    put('tests/fine.test.ts', sound('fine'));
    const r = await check();
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('No new findings in 1 test');
  });

  it('exits 3 when no test was scanned, and never reads as clean', async () => {
    put('tests/helper.ts', 'export const a = 1;\n');
    const r = await check('tests');
    expect(r.code).toBe(3);
    expect(r.stdout).toContain('not a pass');
    expect(r.stdout).not.toContain('No new findings');
    expect((await json('tests')).body.abstained).toBe(true);
  });

  it('counts the tests it could only partly check, with no rule codes', async () => {
    put(
      'tests/a.test.ts',
      "import { save } from '../src/save';\n" +
        "it('fine', () => {\n  expect(save(1)).toBe(1);\n});\n" +
        "it('empty', () => {\n  save(1);\n});\n",
    );
    const r = await check('tests');
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('Only partly checked: 1 ');
    expect(r.stdout).not.toMatch(/VAC-|LINT-/);
    const { body } = await json('tests');
    expect(JSON.stringify(body)).toContain('no recognised assertion');
  });

  it('names a nested git checkout it did not scan', async () => {
    put('tests/fine.test.ts', sound('fine'));
    put('tests/vendored/.git', 'gitdir: elsewhere\n');
    put('tests/vendored/old.test.ts', vacuous('old'));
    const r = await check('tests');
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('Not scanned: 1 git checkout inside tests.');
  });

  it('reports what the detector reports on its own', async () => {
    put('tests/old.test.ts', vacuous('old') + sound('fine'));
    const own = JSON.parse(
      (await invokeCanary(['vacuity-check', 'tests', '--json'], { cwd: root }))
        .stdout,
    ) as {
      checked: number;
      findings: { file: string; line: number; rule: string; test: string }[];
    };
    const { body } = await json('tests', '--only', 'vacuity');
    expect(own.findings).toHaveLength(1);
    expect(body.checked).toBe(own.checked);
    expect(
      body.findings.map((f) => [f.file, f.line, f.rule, f.anchor]),
    ).toEqual(own.findings.map((f) => [f.file, f.line, f.rule, f.test]));
  });
});

describe('canary check --base', () => {
  it('passes on an older finding, and counts it', async () => {
    repo();
    put('tests/fine.test.ts', `// Edited.\n${sound('fine')}`);
    commit();
    const r = await check('--base', 'main');
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('1 older finding from before this PR');
    expect(r.stdout).not.toContain('old.test.ts');
  });

  it('fails on a finding in a changed file only', async () => {
    repo();
    put('tests/new.test.ts', vacuous('new'));
    commit();
    const { code, body } = await json('--base', 'main');
    expect(code).toBe(1);
    expect(body.findings.map((f) => [f.file, f.status])).toEqual([
      ['tests/new.test.ts', 'new'],
      ['tests/old.test.ts', 'older'],
    ]);
  });

  it('passes when a changed file only keeps a finding it already had', async () => {
    repo();
    put('tests/old.test.ts', `${vacuous('old')}${sound('added')}`);
    commit();
    const { code, body } = await json('--base', 'main');
    expect(code).toBe(0);
    expect(body.findings.map((f) => [f.file, f.status])).toEqual([
      ['tests/old.test.ts', 'older'],
    ]);
  });

  it('fails only on the finding a change adds to a file that had one', async () => {
    repo();
    put('tests/old.test.ts', `${vacuous('old')}${vacuous('added')}`);
    commit();
    const { code, body } = await json('--base', 'main');
    expect(code).toBe(1);
    expect(body.findings.map((f) => [f.anchor, f.status])).toEqual([
      ['old', 'older'],
      ['added', 'new'],
    ]);
  });

  it('counts a second copy of an old finding as new', async () => {
    repo();
    put('tests/old.test.ts', `${vacuous('old')}${vacuous('old')}`);
    commit();
    const { body } = await json('--base', 'main', '--only', 'vacuity');
    expect(body.counts).toEqual({ new: 1, older: 1, baselined: 0 });
  });

  it('compares the base copy for the script detectors too', async () => {
    repo();
    const clock =
      "it('ages', () => {\n  expect(new Date().getFullYear()).toBe(2026);\n});\n";
    put('tests/old.test.ts', clock);
    commit();
    git('checkout', '-q', 'main');
    git('merge', '-q', '--ff-only', 'pr');
    git('checkout', '-q', 'pr');
    put('tests/old.test.ts', `${clock}${sound('added')}`);
    commit();
    const { body } = await json('--base', 'main', '--only', 'time-dep');
    expect(body.findings.length).toBeGreaterThan(0);
    expect(body.findings.every((f) => f.status === 'older')).toBe(true);
  });

  // Same rule, same test name: the base finding must not answer for a new
  // test that took the old one's name after the old one was fixed.
  it('fails on a new test that reuses a fixed test’s name', async () => {
    repo();
    const group = (name: string, test: string) =>
      `describe('${name}', () => {\n${test}});\n`;
    git('checkout', '-q', 'main');
    put('tests/old.test.ts', group('a', vacuous('works')));
    commit();
    git('checkout', '-q', 'pr');
    git('merge', '-q', '--ff-only', 'main');
    put(
      'tests/old.test.ts',
      `${group('a', sound('works'))}${group('b', vacuous('works'))}`,
    );
    commit();
    const { code, body } = await json('--base', 'main', '--only', 'vacuity');
    expect(code).toBe(1);
    expect(body.counts).toEqual({ new: 1, older: 0, baselined: 0 });
  });

  it('fails when a fix and a new finding share a test name', async () => {
    repo();
    const group = (name: string, test: string) =>
      `describe('${name}', () => {\n${test}});\n`;
    git('checkout', '-q', 'main');
    put(
      'tests/old.test.ts',
      `${group('add', vacuous('works'))}${group('sub', sound('works'))}`,
    );
    commit();
    git('checkout', '-q', 'pr');
    git('merge', '-q', '--ff-only', 'main');
    const broken = `it('works', () => {\n  expect(false).toBe(false);\n});\n`;
    put(
      'tests/old.test.ts',
      `${group('add', sound('works'))}${group('sub', broken)}`,
    );
    commit();
    const { code, body } = await json('--base', 'main', '--only', 'vacuity');
    expect(code).toBe(1);
    expect(body.counts).toEqual({ new: 1, older: 0, baselined: 0 });
  });

  it('keeps an old finding older when only line endings changed', async () => {
    repo();
    git('checkout', '-q', 'main');
    put('tests/old.test.ts', vacuous('old').replaceAll('\n', '\r\n'));
    commit();
    git('checkout', '-q', 'pr');
    git('merge', '-q', '--ff-only', 'main');
    put('tests/old.test.ts', vacuous('old'));
    commit();
    const { code, body } = await json('--base', 'main', '--only', 'vacuity');
    expect(code).toBe(0);
    expect(body.counts.older).toBe(1);
  });

  it('resolves path aliases at the base the way it does now', async () => {
    repo();
    const nothing =
      "it('proves nothing', () => {\n  expect(1 + 1).toBe(2);\n});\n";
    const adds = (name: string) =>
      `it('${name}', () => {\n  expect(add(1, 2)).toBe(3);\n});\n`;
    const uses = `import { add } from '@/add';\n${adds('adds')}${nothing}`;
    git('checkout', '-q', 'main');
    put('tsconfig.json', '{"compilerOptions":{"paths":{"@/*":["./src/*"]}}}');
    put('src/add.ts', 'export const add = (a, b) => a + b;\n');
    put('tests/alias.test.ts', uses);
    commit();
    git('checkout', '-q', 'pr');
    git('merge', '-q', '--ff-only', 'main');
    put('tests/alias.test.ts', `${uses}${adds('more')}`);
    commit();
    const { body } = await json('--base', 'main', '--only', 'vacuity');
    const alias = body.findings.filter((f) => f.file === 'tests/alias.test.ts');
    expect(alias.map((f) => [f.anchor, f.status])).toEqual([
      ['proves nothing', 'older'],
    ]);
  });

  it('runs no git filter to read the base', async () => {
    repo();
    const marker = join(root, '.git', 'smudged');
    git('config', 'filter.probe.smudge', `touch '${marker}'; cat`);
    put('.gitattributes', 'assets/* filter=probe\n');
    put('assets/big.bin', 'data\n');
    commit();
    git('checkout', '-q', 'main');
    git('merge', '-q', '--ff-only', 'pr');
    git('checkout', '-q', 'pr');
    put('tests/old.test.ts', `${vacuous('old')}${sound('added')}`);
    commit();
    rmSync(marker, { force: true });
    const { body } = await json('--base', 'main', '--only', 'vacuity');
    expect(body.counts.older).toBe(1);
    expect(existsSync(marker)).toBe(false);
  });

  it.each([
    ['uncommitted', () => put('tests/fine.test.ts', vacuous('now'))],
    ['untracked', () => put('tests/extra.test.ts', vacuous('now'))],
    [
      'renamed',
      () =>
        renameSync(
          join(root, 'tests/old.test.ts'),
          join(root, 'tests/moved.test.ts'),
        ),
    ],
  ])('counts an %s file as changed', async (_how, change) => {
    repo();
    change();
    const { body } = await json('--base', 'main', '--only', 'vacuity');
    expect(body.counts.new).toBe(1);
  });

  it('counts a file deleted since the base as changed', () => {
    repo();
    rmSync(join(root, 'tests/old.test.ts'));
    const { problem, touches } = changesSince('main', root);
    expect(problem).toBeNull();
    expect(touches(join(root, 'tests/old.test.ts'))).toBe(true);
    expect(touches(join(root, 'tests/fine.test.ts'))).toBe(false);
  });

  it('ignores what landed on the base after the branch started', async () => {
    repo();
    git('checkout', '-q', 'main');
    put('tests/old.test.ts', `${vacuous('old')}// later\n`);
    commit();
    git('checkout', '-q', 'pr');
    expect((await check('--base', 'main')).code).toBe(0);
  });

  it('works from a subfolder and on a non-ASCII file name', async () => {
    repo();
    put('tests/d\u00e9j\u00e0 vu.test.ts', vacuous('new'));
    commit();
    const r = await invokeCanary(['check', '.', '--base', 'main'], {
      cwd: join(root, 'tests'),
    });
    expect(r.code).toBe(1);
    expect(r.stdout).toContain('1 older finding');
  });

  it('scans everything and fails on any finding when the base is missing', async () => {
    repo();
    const r = await check('--base', 'origin/nope');
    expect(r.code).toBe(1);
    expect(r.stdout).toContain('origin/nope');
    expect(r.stdout).toContain('every finding counts');
    expect(r.stdout).toContain('old.test.ts');
  });

  it('says so when the folder is not a git checkout', async () => {
    put('tests/old.test.ts', vacuous('old'));
    const { code, body } = await json('--base', 'main');
    expect(code).toBe(1);
    expect(body.base).toMatchObject({ ref: 'main', found: false });
    expect(body.base?.reason).toContain('git');
  });

  it('says so when the branches share no history', async () => {
    repo();
    git('checkout', '-q', '--orphan', 'island');
    put('island.txt', 'not the same root commit\n');
    commit();
    const { code, body } = await json('--base', 'main');
    expect(code).toBe(1);
    expect(body.base?.reason).toContain('no shared commit');
  });

  it('says the test setup changed, and still passes older findings', async () => {
    repo();
    put('package-lock.json', '{}\n');
    commit();
    const r = await check('--base', 'main');
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('Test setup changed (package-lock.json)');
    expect(r.stdout).toContain('1 older finding');
  });

  it.each(['', '-x'])('refuses %j as a base', async (ref) => {
    repo();
    const r = await check(`--base=${ref}`);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain('--base');
  });
});

describe('canary check --baseline', () => {
  const baseline = async (): Promise<void> => {
    const made = await invokeCanary(
      ['vacuity-check', 'tests', '--update-baseline', 'known.json'],
      { cwd: root },
    );
    expect(made.code).toBe(0);
  };

  it('passes a finding the baseline holds, and counts it', async () => {
    put('tests/old.test.ts', vacuous('old'));
    await baseline();
    const r = await check('tests', '--baseline', 'known.json');
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('1 finding already in a baseline');
  });

  it('fails on a second copy of a finding it holds once', async () => {
    put('tests/old.test.ts', vacuous('old'));
    await baseline();
    put('tests/old.test.ts', vacuous('old') + vacuous('old'));
    const twice = ['--baseline', 'known.json', '--baseline', 'known.json'];
    const { code, body } = await json('tests', ...twice);
    expect(code).toBe(1);
    expect(body.counts).toEqual({ new: 1, older: 0, baselined: 1 });
  });

  it.each([
    ['missing', null, 'not found'],
    ['not JSON', '{', 'JSON'],
    [
      'owned by no detector',
      '{"schemaVersion":1,"tool":"someone-else","findings":[]}',
      'someone-else',
    ],
    [
      'the wrong shape',
      '{"schemaVersion":1,"tool":"canary vacuity-check"}',
      'findings',
    ],
  ])('exits 2 and names a file that is %s', async (_why, body, says) => {
    put('tests/fine.test.ts', sound('fine'));
    if (body !== null) put('gone.json', body);
    const r = await check('tests', '--baseline', 'gone.json');
    expect(r.code).toBe(2);
    expect(r.stderr).toContain('gone.json');
    expect(r.stderr).toContain(says);
  });

  it('refuses an empty value', async () => {
    put('tests/fine.test.ts', sound('fine'));
    const r = await check('tests', '--baseline=');
    expect(r.code).toBe(2);
    expect(r.stderr).toContain('--baseline');
  });
});

describe('canary check usage', () => {
  it.each(['nope', '', 'vacuity,', 'constructor'])(
    'refuses --only %j and lists the names',
    async (only) => {
      put('tests/fine.test.ts', sound('fine'));
      const r = await check('tests', `--only=${only}`);
      expect(r.code).toBe(2);
      expect(r.stderr).toContain('vacuity');
    },
  );

  it.each(['missing', ''])('exits 2 for the path %j', async (path) => {
    const r = await check(path);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain('path');
  });

  it('shows no control characters from a test name', async () => {
    put('tests/a.test.ts', vacuous('a\u001b[31mb'));
    const r = await check('tests');
    expect(r.code).toBe(1);
    expect(r.stdout).not.toContain('\u001b');
  });
});

describe('the older command', () => {
  it('points to canary check on stderr and keeps its output', async () => {
    put('tests/old.test.ts', vacuous('old'));
    const r = await invokeCanary(['vacuity-check', 'tests', '--json'], {
      cwd: root,
    });
    expect(r.code).toBe(0);
    expect(() => JSON.parse(r.stdout) as unknown).not.toThrow();
    expect(r.stderr.match(/canary check/g)).toHaveLength(1);
  });
});
