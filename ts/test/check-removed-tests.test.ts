/**
 * `canary check`'s `removed-tests` detector: tests switched off or deleted with
 * no record in the ledger.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { changesSince } from '../src/check/changes.js';
import { removedTestsDetector } from '../src/check/removed-tests/detector.js';
import { renderCheck } from '../src/check/render.js';
import { exitCodeOf, runCheck } from '../src/check/run.js';
import { shippedScript } from '../src/check/shipped-script.js';
import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';
import { useQuietFixtureGit } from './git-fixture-testkit.js';

useQuietFixtureGit();

const LEDGER = '.canary/quarantine.json';
const A = 'tests/a.test.ts';
const KATANA = shippedScript('katana');

let root: string;
beforeEach(() => {
  root = mkTmp();
  git('init', '-q', '-b', 'main');
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmTmp(root);
});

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

const source = (name: string, marker = ''): string =>
  `it${marker}('${name}', () => {\n  expect(1 + 1).toBe(2);\n});\n`;

function commit(): void {
  git('add', '-A');
  git('commit', '-qm', 'work');
}

/** `main` holds two tests in one file, and one in a folder of its own. */
function branch(): void {
  put(A, source('stays') + source('goes'));
  put('tests/deep/b.test.ts', source('deep'));
  commit();
  git('checkout', '-qb', 'pr');
}

interface Finding {
  status: string;
  file: string;
  line: number;
  anchor: string;
  rule: string;
  problem: string;
  fix: string;
}
interface Payload {
  checked: number;
  detectors: { name: string; error: string | null; notes: string[] }[];
  findings: Finding[];
}

async function check(args: string[], cwd = root) {
  const only = ['--only', 'removed-tests'];
  const r = await invokeCanary(['check', ...args, ...only, '--json'], { cwd });
  const body = JSON.parse(r.stdout) as Payload;
  const seen = body.findings.map((f) => `${f.rule} ${f.file} ${f.anchor}`);
  return { code: r.code, body, seen, summary: body.detectors[0]! };
}
const text = (...args: string[]) =>
  invokeCanary(['check', ...args, '--only', 'removed-tests'], { cwd: root });

/**
 * Runs a printed command the way a shell would, with this repo's katana. The
 * command must opt in to executable skills, or `skills run` refuses it in CI
 * and any shell without a terminal.
 */
const PRINTED_RUN =
  /canary skills run canary-katana --allow-executable-skills(?: --)?/;
function runPrinted(command: string): void {
  expect(command).toMatch(PRINTED_RUN);
  const at = command.replace(PRINTED_RUN, `'${process.execPath}' '${KATANA}'`);
  const res = spawnSync('/bin/sh', ['-c', at], {
    cwd: root,
    encoding: 'utf-8',
  });
  expect(res.status, res.stderr + res.stdout).toBe(0);
}
const printed = (fix: string): string => fix.slice(fix.indexOf('repo: ') + 6);

describe('a test that is switched off', () => {
  it('fails when no record says so', async () => {
    put(A, source('on') + source('off', '.skip'));
    const { code, body } = await check(['tests']);
    expect(code).toBe(1);
    expect(body.findings).toMatchObject([
      { rule: 'unrecorded-skip', file: A, line: 4, anchor: 'off' },
    ]);
  });

  it('passes once the printed command has recorded it', async () => {
    put(A, source('off', '.skip'));
    const before = await check(['tests']);
    runPrinted(printed(before.body.findings[0]!.fix).replace(/<[^>]*>/g, 'x'));
    expect(existsSync(join(root, LEDGER))).toBe(true);
    expect((await check(['tests'])).code).toBe(0);
  });

  it('fails on a marker that runs one test alone', async () => {
    put(A, source('on') + source('alone', '.only'));
    const { code, seen } = await check(['tests']);
    expect(code).toBe(1);
    expect(seen).toEqual([`focused-test ${A} alone`]);
  });

  it('only counts it when the file is unchanged since the base', async () => {
    put(A, source('off', '.skip'));
    commit();
    git('checkout', '-qb', 'pr');
    put('tests/new.test.ts', source('fresh', '.skip'));
    const { code, body } = await check(['tests', '--base', 'main']);
    expect(code).toBe(1);
    const status = body.findings.map((f) => `${f.anchor} ${f.status}`);
    expect(status.sort()).toEqual(['fresh new', 'off older']);
  });
});

describe('a deleted test', () => {
  beforeEach(branch);

  it('fails when no record says so', async () => {
    put(A, source('stays'));
    const { code, seen } = await check(['tests', '--base', 'main']);
    expect(code).toBe(1);
    expect(seen).toEqual([`deleted-test ${A} goes`]);
  });

  it('is seen when its file or its folder is gone', async () => {
    rmSync(join(root, 'tests/deep'), { recursive: true });
    const { code, body } = await check(['tests', '--base', 'main']);
    expect(code).toBe(1);
    expect(body.findings).toMatchObject([
      { file: 'tests/deep/b.test.ts', anchor: 'deep', status: 'new' },
    ]);
  });

  it('passes once the printed command has recorded it', async () => {
    put(A, source('stays'));
    commit();
    const before = await check(['tests', '--base', 'main']);
    runPrinted(printed(before.body.findings[0]!.fix));
    expect((await check(['tests', '--base', 'main'])).code).toBe(0);
    commit();
    expect((await check(['tests', '--base', 'main'])).code).toBe(0);
  });

  it('says what it may be called now, and still fails', async () => {
    const adds = (name: string): string =>
      `it('${name}', () => {\n  const cart = add(2, 3);\n  expect(cart.total).toBe(5);\n});\n`;
    put(A, source('stays') + adds('goes'));
    commit();
    git('branch', '-f', 'main');
    put(A, source('stays') + adds('goes away'));
    const { code, body } = await check(['tests', '--base', 'main']);
    expect(code).toBe(1);
    expect(body.findings[0]!.problem).toContain('"goes away"');
  });

  it('is not one whose file was renamed', async () => {
    renameSync(join(root, A), join(root, 'tests/c.test.ts'));
    git('add', '-A');
    const { code, seen } = await check(['tests', '--base', 'main']);
    expect(seen).toEqual([]);
    expect(code).toBe(0);
  });

  it('is left out when it is outside the path', async () => {
    put(A, source('stays'));
    expect((await check(['tests/deep', '--base', 'main'])).code).toBe(0);
    expect((await check([A, '--base', 'main'])).seen).toEqual([
      `deleted-test ${A} goes`,
    ]);
  });

  it('is found from a subfolder, with the path from there', async () => {
    put(A, source('stays'));
    const at = join(root, 'tests');
    const { code, seen } = await check(['.', '--base', 'main'], at);
    expect(code).toBe(1);
    expect(seen).toEqual(['deleted-test a.test.ts goes']);
  });

  it('ignores what the base deleted after the branch started', async () => {
    git('checkout', '-q', 'main');
    put(A, source('stays'));
    commit();
    git('checkout', '-q', 'pr');
    expect((await check(['tests', '--base', 'main'])).code).toBe(0);
  });

  it("is seen whatever the user's own diff settings are", async () => {
    git('config', 'diff.noprefix', 'true');
    git('config', 'diff.external', 'false');
    git('config', 'color.diff', 'always');
    put(A, source('stays'));
    const { seen } = await check(['tests', '--base', 'main']);
    expect(seen).toEqual([`deleted-test ${A} goes`]);
  });

  it('is seen when a git hook runs the check for another repo', async () => {
    put(A, source('stays') + source('goes', '.skip'));
    vi.stubEnv('GIT_DIR', join(root, 'nowhere'));
    expect((await check(['tests'])).seen).toEqual([
      `unrecorded-skip ${A} goes`,
    ]);
  });

  it('quotes a base the shell would read as something else', async () => {
    git('branch', "o'dd$x", 'main');
    put(A, source('stays'));
    commit();
    const { body } = await check(['tests', '--base', "o'dd$x"]);
    runPrinted(printed(body.findings[0]!.fix));
    expect((await check(['tests', '--base', 'main'])).code).toBe(0);
  });
});

describe('a record with a date', () => {
  const PAST = '2020-01-01';
  const row = (test: string, expiry: unknown, more = {}) => ({
    ...{ test, file: A, kind: 'skipped', marker: 'it.skip', expiry },
    ...more,
  });
  const record = (...entries: unknown[]): void =>
    put(LEDGER, JSON.stringify({ schema_version: 2, entries }));

  /** What a check at `now` finds, and what it could not judge. */
  function at(now: string) {
    const detector = removedTestsDetector(undefined, () => new Date(now));
    const { findings, skipped } = detector.run(join(root, 'tests'), null);
    return { found: findings.map((f) => `${f.rule} ${f.anchor}`), skipped };
  }
  const EXPIRED = ['expired-quarantine off'];

  beforeEach(() => put(A, source('on') + source('off', '.skip')));

  it('fails once the date has passed, and names the test and date', async () => {
    record(row('off', PAST));
    const { code, body } = await check(['tests']);
    expect(code).toBe(1);
    expect(body.findings).toMatchObject([
      { rule: 'expired-quarantine', file: A, anchor: 'off', status: 'new' },
    ]);
    expect(body.findings[0]!.problem).toContain(`ran until ${PAST}`);
    expect((await text('tests')).stdout).toContain(PAST);
  });

  it('passes with a later date, or none', async () => {
    record(row('off', '2999-01-01'));
    expect((await check(['tests'])).code).toBe(0);
    record(row('off', ''));
    expect((await check(['tests'])).code).toBe(0);
  });

  it('lets the whole day go by, in UTC', () => {
    record(row('off', '2027-01-15'));
    expect(at('2027-01-15T23:59:59.999Z').found).toEqual([]);
    expect(at('2027-01-16T00:00:00Z').found).toEqual(EXPIRED);
  });

  it('reads a date with a time to the moment', () => {
    record(row('off', '2027-01-15T10:00:00Z'));
    expect(at('2027-01-15T09:59:59Z').found).toEqual([]);
    expect(at('2027-01-15T10:00:01Z').found).toEqual(EXPIRED);
  });

  it('goes by the latest date when a test has several entries', () => {
    const later = row('off', '2027-06-01', { commit: 'b' });
    for (const rows of [
      [row('off', PAST), later],
      [later, row('off', PAST)],
    ]) {
      record(...rows);
      expect(at('2027-01-01T00:00:00Z').found).toEqual([]);
      expect(at('2027-07-01T00:00:00Z').found).toEqual(EXPIRED);
    }
  });

  it('keeps tests of the same name in two files apart', () => {
    record(
      row('off', PAST),
      row('off', '2999-01-01', { file: 'tests/b.test.ts' }),
    );
    expect(at('2027-01-01T00:00:00Z').found).toEqual(EXPIRED);
  });

  it.each([
    'next sprint',
    '01/02/2020',
    '2020-02-31',
    '2020-13-01',
    // Date.parse reads this one, in local time.
    '2020-01-01 10:00',
    20200101,
  ])('says when it can not read the date %s', (expiry) => {
    record(row('off', expiry));
    const { found, skipped } = at('2027-01-01T00:00:00Z');
    expect(found).toEqual([]);
    expect(skipped).toMatchObject([{ name: 'off' }]);
    expect(skipped[0]!.reason).toContain(`"${expiry}"`);
  });

  it('ignores spaces around a date, and an empty entry', () => {
    record(null, row('off', ` ${PAST} `));
    expect(at('2027-01-01T00:00:00Z')).toEqual({ found: EXPIRED, skipped: [] });
  });

  it('is left out when its file is outside the path', () => {
    const elsewhere = { file: 'e2e/x.test.ts' };
    record(row('off', ''), row('x', PAST, elsewhere), row('y', '?', elsewhere));
    expect(at('2027-01-01T00:00:00Z')).toEqual({ found: [], skipped: [] });
  });

  it('counts for a deleted test too', async () => {
    record(row('off', ''), row('gone', PAST, { kind: 'removed' }));
    const { seen } = await check(['tests']);
    expect(seen).toEqual([`expired-quarantine ${A} gone`]);
  });

  it('only fails a change that touched the test file', async () => {
    record(row('off', PAST));
    commit();
    git('checkout', '-qb', 'pr');
    put('tests/other.test.ts', source('other'));
    const untouched = await check(['tests', '--base', 'main']);
    expect(untouched.code).toBe(0);
    expect(untouched.body.findings).toMatchObject([{ status: 'older' }]);
    put(A, source('on') + source('off', '.skip') + source('more'));
    expect((await check(['tests', '--base', 'main'])).code).toBe(1);
  });
});

describe('what it can not look at', () => {
  beforeEach(branch);

  it('says deletions need a base, and still passes', async () => {
    put(A, source('stays'));
    const { code, summary } = await check(['tests']);
    expect(code).toBe(0);
    expect(summary.notes.join()).toMatch(/Deleted tests were not checked/);
    expect((await text('tests')).stdout).toMatch(/needs --base/);
  });

  it('never passes when the base is missing', async () => {
    const { code, summary } = await check(['tests', '--base', 'gone']);
    expect(code).toBe(3);
    expect(summary.error).toMatch(/without the base/);
  });

  it('never passes when the record is unreadable', async () => {
    put(LEDGER, '{ nope');
    put(A, source('stays', '.skip'));
    const { code, seen, summary } = await check(['tests', '--base', 'main']);
    expect(code).toBe(3);
    expect(seen).toEqual([]);
    expect(summary.error).toBeTruthy();
  });

  it('still reports what needs no record when it is unreadable', async () => {
    put(LEDGER, '{ nope');
    put(A, source('alone', '.only'));
    const { code, seen, summary } = await check(['tests', '--base', 'main']);
    expect(code).toBe(1);
    expect(seen).toEqual([`focused-test ${A} alone`]);
    expect(summary.error).toBeTruthy();
    expect((await text('tests')).stdout).toContain('did not finish');
  });

  it('exits 3 when there is no test file', async () => {
    put('src/a.ts', 'export {};\n');
    expect((await check(['src'])).code).toBe(3);
  });

  it('names a nested git checkout it did not read', async () => {
    put('tests/inner/x.test.ts', source('off', '.skip'));
    execFileSync('git', ['init', '-q', join(root, 'tests/inner')]);
    const r = await text('tests');
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('Not scanned: 1 git checkout inside tests.');
  });

  it('works outside git, for skipped tests', async () => {
    rmSync(join(root, '.git'), { recursive: true });
    put(A, source('off', '.skip'));
    const { code, seen } = await check(['tests']);
    expect(code).toBe(1);
    expect(seen).toEqual([`unrecorded-skip ${A} off`]);
  });
});

describe('the ledger', () => {
  beforeEach(branch);

  it('is never written', async () => {
    put(A, source('stays', '.skip'));
    expect((await check(['tests', '--base', 'main'])).code).toBe(1);
    expect(existsSync(join(root, LEDGER))).toBe(false);
    const ledger = '{"version":1,"entries":[]}\n';
    put(LEDGER, ledger);
    await check(['tests', '--base', 'main']);
    expect(readFileSync(join(root, LEDGER), 'utf-8')).toBe(ledger);
  });

  it('is where the only codename in the text comes from', async () => {
    put(A, source('stays', '.skip'));
    const out = (await text('tests', '--base', 'main')).stdout;
    expect(out).toContain('no record says so');
    expect(out.replace(/canary skills run canary-katana/g, '')).not.toMatch(
      /katana|unrecorded-skip|deleted-test/,
    );
  });
});

describe('a script that gives no usable answer', () => {
  const okSkips = {
    checked: 1,
    unledgered: [],
    focused: [],
    oversize: [],
    nested_repos: [],
  };
  const answer = (skips: unknown, diff: unknown): string =>
    'const check = process.argv.includes("--check");\n' +
    `console.log(JSON.stringify(check ? ${JSON.stringify(skips)} : ${JSON.stringify(diff)}));\n`;
  const gone = { file: A, name: 'goes', kind: 'removed', line: 4 };

  it.each([
    ['stops', 'process.exit(1);\n', 'exit code 1'],
    ['prints half', 'process.stdout.write("{");\n', 'not complete JSON'],
    ['leaves a list out', answer({ checked: 1 }, {}), 'unknown format'],
    ['prints no diff report', answer(okSkips, {}), 'unknown format'],
    [
      "can't say what is recorded",
      answer(okSkips, { captured: [gone] }),
      'unknown format',
    ],
    [
      'lost track of a file',
      answer(okSkips, { captured: [], malformed_files: [A] }),
      A,
    ],
    [
      'could not read a renamed file',
      answer(okSkips, {
        captured: [],
        renamed_out: [{ from: A, read: false }],
      }),
      A,
    ],
  ])('exits 3 when it %s', (_why, body, says) => {
    branch();
    put(A, source('stays'));
    put('fake.mjs', body);
    const report = runCheck({
      path: join(root, 'tests'),
      cwd: root,
      detectors: [removedTestsDetector(join(root, 'fake.mjs'))],
      baselines: [],
      base: 'main',
    });
    expect(exitCodeOf(report)).toBe(3);
    const out = renderCheck(report);
    expect(out).toContain('removed-tests did not finish');
    expect(out).toContain(says);
    expect(out).not.toContain('No new findings');
  });

  it('says a file was too large to read', () => {
    put(A, source('stays'));
    put('fake.mjs', answer({ ...okSkips, oversize: [A] }, {}));
    const report = runCheck({
      path: join(root, 'tests'),
      cwd: root,
      detectors: [removedTestsDetector(join(root, 'fake.mjs'))],
      baselines: [],
      base: 'main',
    });
    expect(report.detectors[0]!.skipped).toEqual([
      { name: A, reason: 'the file is too large to read' },
    ]);
  });

  it('keeps the skipped tests it found when the diff half stops', () => {
    branch();
    put(A, source('stays'));
    const off = { file: A, test: 'off', marker: 'it.skip', fix: 'x', line: 1 };
    const skips = { ...okSkips, unledgered: [off] };
    put('fake.mjs', answer(skips, {}));
    const report = runCheck({
      path: join(root, 'tests'),
      cwd: root,
      detectors: [removedTestsDetector(join(root, 'fake.mjs'))],
      baselines: [],
      base: 'main',
    });
    expect(exitCodeOf(report)).toBe(1);
    expect(renderCheck(report)).toContain('removed-tests did not finish');
  });
});

describe('changesSince', () => {
  it('knows a deleted folder through a linked path', () => {
    branch();
    const link = join(root, 'link');
    symlinkSync(join(root, 'tests'), link);
    rmSync(join(root, 'tests/deep'), { recursive: true });
    const changes = changesSince('main', link);
    expect(changes.touches(join(link, 'deep/b.test.ts'))).toBe(true);
    expect(changes.touches(join(link, 'a.test.ts'))).toBe(false);
  });
});
