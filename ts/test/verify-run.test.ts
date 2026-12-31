/**
 * `canary verify` end to end (proof-first slice 4, phase 2): it runs the tests
 * and says which journeys they proved. The test runner here is a small script
 * that writes a Playwright report from `fake.json`.
 *
 * The Windows CI job runs this file too, because stopping a process tree works
 * differently there.
 */
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { familyOf } from '../src/verify/processes.js';
import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';
import { useQuietFixtureGit } from './git-fixture-testkit.js';

useQuietFixtureGit();

const PAY = 'e2e/checkout/pay.spec.ts';
const LOGIN = 'e2e/sign-in/login.spec.ts';
const REPORT = 'results.json';

/** Runs what `fake.json` says, and leaves `ran.json` behind to show it ran. */
const RUNNER = `
const fs = require('fs');
const { spawn } = require('child_process');
const fake = JSON.parse(fs.readFileSync('fake.json', 'utf8'));
const asked = process.argv.slice(2);
fs.writeFileSync('ran.json', JSON.stringify(asked));
const tests = fake.tests ?? Object.fromEntries(asked.map((f) => [f, [{}]]));
const toTest = ({ title = 'works', status = 'expected', label, error, tries }) => ({
  title,
  tests: [{
    status,
    expectedStatus: 'passed',
    annotations: label ? [{ type: 'ran-against', description: label }] : [],
    results: tries ?? [{
      status: { expected: 'passed', skipped: 'skipped' }[status] ?? 'failed',
      ...(error ? { error: { message: error } } : {}),
    }],
  }],
});
if (fake.output) console.log(fake.output);
const write = () => {
  fs.writeFileSync('results.json', JSON.stringify({
    config: { rootDir: process.cwd() },
    // blackhawk-ignore BH001 -- canary compares this with the real clock
    stats: { startTime: fake.startTime ?? new Date().toISOString() },
    errors: (fake.errors ?? []).map((message) => ({ message })),
    suites: Object.entries(tests).map(([file, list]) => ({
      title: file, file, specs: list.map(toTest),
    })),
  }));
};
if (fake.raw !== undefined) fs.writeFileSync('results.json', fake.raw);
else if (!fake.noReport) write();
if (fake.leftBehind) {
  // It holds the output open after the command has ended. It runs elsewhere
  // because Windows locks the folder a process runs in.
  const left = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { stdio: 'inherit', detached: true, cwd: require('os').tmpdir() });
  fs.writeFileSync('left.pid', String(left.pid));
  left.unref();
}
if (fake.hang) {
  const beat = (name) => "setInterval(() => require('fs').writeFileSync('" + name + "', String(Date.now())), 50)";
  // The second is in a process group of its own, like Playwright's web server.
  spawn(process.execPath, ['-e', beat('child.beat')], { stdio: 'ignore' });
  spawn(process.execPath, ['-e', beat('detached.beat')], { stdio: 'ignore', detached: true });
  if (fake.ignoreSignals) process.on('SIGINT', () => {});
  if (fake.reportOnStop) process.on('SIGINT', () => { write(); process.exit(0); });
  setInterval(() => {}, 1000);
} else process.exitCode = fake.exit ?? 0;
`;

let root: string;
beforeEach(() => {
  root = mkTmp();
});
afterEach(() => rmTmp(root));

function put(path: string, body: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), body);
}
const read = (path: string): string => readFileSync(join(root, path), 'utf-8');
const ran = (): boolean => existsSync(join(root, 'ran.json'));
const asked = (): string[] => JSON.parse(read('ran.json')) as string[];

const spec = (body = "await page.goto('/');"): string =>
  "import { test, expect } from '@playwright/test';\n" +
  "test('works', async ({ page }) => {\n" +
  `  ${body}\n` +
  "  await expect(page).toHaveTitle('Shop');\n" +
  '});\n';

const VERIFY: Record<string, unknown> = {
  command: ['node', 'runner.cjs'],
  report: REPORT,
  ranAgainst: 'live',
  unrelated: ['docs/**'],
};
const JOURNEYS = [
  { id: 'checkout', critical: true, paths: ['src/checkout/**', PAY] },
  { id: 'sign-in', critical: true, paths: ['src/sign-in/**', LOGIN] },
  { id: 'settings', paths: ['src/settings/**'] },
];

function config(
  verify: Record<string, unknown> = {},
  journeys: unknown = JOURNEYS,
): void {
  put(
    '.canary/coverage.json',
    JSON.stringify({
      schema: 'canary.coverage-config/1',
      journeys,
      verify: { ...VERIFY, ...verify },
    }),
  );
}

interface FakeTest {
  title?: string;
  status?: string;
  label?: string;
  error?: string;
  tries?: { status: string }[];
}
// blackhawk-ignore BH001 -- canary compares report times with the real clock
const fromNow = (ms: number) => new Date(Date.now() + ms).toISOString();
const sleep = (ms: number): Promise<void> =>
  // blackhawk-ignore BH002 -- waits on real processes, which no fake clock moves
  new Promise((r) => setTimeout(r, ms));

interface Fake {
  tests?: Record<string, FakeTest[]>;
  output?: string;
  raw?: string;
  noReport?: boolean;
  startTime?: string;
  errors?: string[];
  hang?: boolean;
  ignoreSignals?: boolean;
  reportOnStop?: boolean;
  leftBehind?: boolean;
  exit?: number;
}
const fake = (what: Fake = {}): void => put('fake.json', JSON.stringify(what));

/** Two critical journeys with one test file each. */
function app(verify: Record<string, unknown> = {}, what: Fake = {}): void {
  put('runner.cjs', RUNNER);
  put(PAY, spec());
  put(LOGIN, spec());
  config(verify);
  fake(what);
}

function git(...args: string[]): void {
  const id = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];
  execFileSync('git', ['-C', root, ...id, ...args], { stdio: 'ignore' });
}
function commit(): void {
  git('add', '-A');
  git('commit', '-qm', 'work');
}
/** `app` on `main`, with a `pr` branch checked out. */
function appOnMain(verify: Record<string, unknown> = {}): void {
  git('init', '-q', '-b', 'main');
  put('.gitignore', 'ran.json\nfake.json\nresults.json\n');
  put('src/checkout/cart.ts', 'export const cart = 1;\n');
  put('docs/a.md', 'a\n');
  app(verify);
  commit();
  git('checkout', '-qb', 'pr');
}

type Env = Record<string, string | undefined>;
const verify = (args: string[] = [], env: Env = {}) =>
  invokeCanary(['verify', ...args], {
    cwd: root,
    env: { ...process.env, ...env },
  });

interface JourneyOut {
  id: string;
  verdict: string;
  passed: Record<string, number>;
  retried: number;
  failed: { name: string; file: string; error?: string }[];
  skipped: string[];
  noResult: string[];
}
interface Payload {
  status: string;
  reason?: string;
  journeys: JourneyOut[];
  run: {
    exitCode: number | null;
    timedOut: boolean;
    problem: string | null;
    failedWithoutFile: { name: string; error?: string }[];
    passedWithoutFile: number;
    otherFiles: { file: string; tests: number; failed: number }[];
  };
  labels: { unchecked: string[] };
}

async function json(
  code: number,
  args: string[] = [],
  env: Env = {},
): Promise<Payload> {
  const res = await verify(['--json', ...args], env);
  expect(res.code, res.stderr + res.stdout).toBe(code);
  return JSON.parse(res.stdout) as Payload;
}
const row = (p: Payload, id: string): JourneyOut => {
  const found = p.journeys.find((j) => j.id === id);
  if (!found) throw new Error(`no row for ${id}`);
  return found;
};
const verdicts = (p: Payload): Record<string, string> =>
  Object.fromEntries(p.journeys.map((j) => [j.id, j.verdict]));

describe('verify: proved, failed, not proved', () => {
  it('exits 0 when every critical journey passed live', async () => {
    app();
    const res = await verify();
    expect(res.code, res.stderr).toBe(0);
    expect(res.stdout).toContain('2 of 2 critical journeys proved');
    expect(res.stdout).toMatch(/PROVED\s+checkout\s+1 passed live/);
    expect(asked()).toEqual([PAY, LOGIN]);
    expect((await json(0)).status).toBe('proved');
  });

  it.each([
    ['mocked', { ranAgainst: 'mocked' }, '1 passed, mocked'],
    ['fake-backend', { ranAgainst: 'fake-backend' }, 'with a fake backend'],
    ['unlabelled', { ranAgainst: undefined }, 'with no "ran against" label'],
  ])(
    'does not prove a journey whose passes are %s',
    async (kind, over, said) => {
      app(over);
      const p = await json(1);
      expect(p.status).toBe('not-proved');
      expect(row(p, 'checkout')).toMatchObject({
        verdict: 'not-proved',
        passed: { live: 0, [kind]: 1 },
      });
      expect((await verify()).stdout).toContain(said);
    },
  );

  it('does not believe a live label when the test file has a mock', async () => {
    app();
    put(PAY, spec("await page.route('**/api/**', (r) => r.fulfill());"));
    const p = await json(1);
    expect(verdicts(p)).toEqual({
      checkout: 'not-proved',
      'sign-in': 'proved',
    });
    expect(row(p, 'checkout').passed).toMatchObject({ live: 0, disputed: 1 });
    expect((await verify()).stdout).toContain(`${PAY}:3`);
  });

  it('counts a mocked pass beside a live one, and still proves', async () => {
    app(
      {},
      {
        tests: { [PAY]: [{}, { title: 'b', label: 'mocked' }], [LOGIN]: [{}] },
      },
    );
    const p = await json(0);
    expect(row(p, 'checkout').passed).toMatchObject({ live: 1, mocked: 1 });
    expect((await verify()).stdout).toContain('1 passed live, 1 passed mocked');
  });

  it('fails a journey with one live pass and one failed test', async () => {
    const bad = {
      title: 'pays',
      status: 'unexpected',
      label: 'mocked',
      error: 'Error: no total\nExpected: 12\nReceived: 0',
    };
    app({}, { exit: 1, tests: { [PAY]: [{}, bad], [LOGIN]: [{}] } });
    const p = await json(1);
    expect(verdicts(p)).toEqual({ checkout: 'failed', 'sign-in': 'proved' });
    expect(row(p, 'checkout').failed[0]?.name).toContain('pays');
    const { stdout } = await verify();
    expect(stdout).toMatch(/FAILED\s+checkout/);
    expect(stdout).toContain('Error: no total');
    expect(stdout).toContain('Received: 0');
  });

  it('does not prove a journey whose tests were all skipped, and names them', async () => {
    const skipped = { title: 'filters by price', status: 'skipped' };
    app({}, { tests: { [PAY]: [skipped], [LOGIN]: [{}, skipped] } });
    const p = await json(1);
    expect(verdicts(p)).toEqual({
      checkout: 'not-proved',
      'sign-in': 'proved',
    });
    const { stdout } = await verify();
    expect(stdout).toMatch(/sign-in\s+1 passed live, 1 skipped: .*filters by/);
  });

  it('counts a pass on a retry, and says so', async () => {
    const flaky = {
      status: 'flaky',
      tries: [{ status: 'failed' }, { status: 'passed' }],
    };
    app({}, { tests: { [PAY]: [flaky], [LOGIN]: [{}] } });
    expect(row(await json(0), 'checkout').retried).toBe(1);
    expect((await verify()).stdout).toContain('1 only on a retry');
  });

  it('does not prove a journey with no API or end-to-end test', async () => {
    app();
    put(PAY, "import { it } from 'vitest';\nit('adds', () => {});\n");
    const { stdout, code } = await verify();
    expect(code).toBe(1);
    expect(stdout).toMatch(/NOT PROVED\s+checkout\s+no API or end-to-end test/);
    expect(asked()).toEqual([LOGIN]);
  });

  it('names an unset variable even when no journey has a test', async () => {
    app({ env: ['NOPE_X'] });
    put(PAY, '');
    put(LOGIN, '');
    const { code, stdout, stderr } = await verify();
    expect(code).toBe(3);
    expect(stdout + stderr).toContain('NOPE_X');
  });

  it('starts nothing when no needed journey has a test', async () => {
    app();
    put(PAY, '');
    put(LOGIN, '');
    expect(verdicts(await json(1))).toEqual({
      checkout: 'not-proved',
      'sign-in': 'not-proved',
    });
    expect(ran()).toBe(false);
  });

  it('lists files whose mocks it cannot check', async () => {
    const flow = 'maestro/pay.yaml';
    app();
    config({}, [{ id: 'checkout', critical: true, paths: [flow] }]);
    put(flow, 'appId: com.example.shop\n---\n- launchApp\n');
    const p = await json(0);
    expect(row(p, 'checkout').verdict).toBe('proved');
    expect(p.labels.unchecked).toEqual([flow]);
    expect((await verify()).stdout).toContain(flow);
  });

  it("doesn't count a live pass from a test file that is gone", async () => {
    app({ command: ['node', 'gone.cjs'] });
    put(
      'gone.cjs',
      `require('fs').rmSync('${PAY}');\nrequire('./runner.cjs');\n`,
    );
    const { code, stdout } = await verify();
    expect(code).toBe(1);
    expect(stdout).toContain(
      `${PAY} can't be read, so "live" doesn't count there`,
    );
    expect(stdout).toMatch(/^NOT PROVED +checkout/m);
  });

  it("names a file with a label it doesn't know", async () => {
    app({}, { tests: { [PAY]: [{ label: 'staging' }], [LOGIN]: [{}] } });
    const { code, stdout } = await verify();
    expect(code).toBe(1);
    expect(stdout).toContain(`${PAY} has a label canary doesn't know`);
    expect(stdout).toMatch(/^NOT PROVED +checkout/m);
  });
});

describe('verify: which report it believes', () => {
  it('ignores a report left by an earlier run', async () => {
    app();
    await json(0);
    fake({ noReport: true });
    const p = await json(1);
    expect(p.run.problem).toContain('results.json');
    expect(row(p, 'checkout').passed['live']).toBe(0);
    expect((await verify()).stdout).toContain('from an earlier run');
  });

  it('ignores a new file whose own start time is before the run', async () => {
    app({}, { startTime: '2020-01-01T00:00:00.000Z' });
    expect((await json(1)).run.problem).toContain('earlier run');
  });

  it('ignores an old report moved into place by the command', async () => {
    app();
    await json(0);
    renameSync(join(root, REPORT), join(root, 'cached.json'));
    const old = new Date('2020-01-01T00:00:00Z');
    utimesSync(join(root, 'cached.json'), old, old);
    config({
      command: [
        'node',
        '-e',
        "require('fs').renameSync('cached.json', 'results.json')",
      ],
    });
    expect((await json(1)).run.problem).toContain('earlier run');
    expect(statSync(join(root, REPORT)).mtimeMs).toBe(old.getTime());
  });

  it('does not believe a report with no start time', async () => {
    const suites = [
      { file: PAY, specs: [{ title: 'a', tests: [{ status: 'expected' }] }] },
    ];
    app(
      {},
      { raw: JSON.stringify({ config: { rootDir: root }, suites, stats: {} }) },
    );
    expect((await json(1)).run.problem).toContain('when it started');
  });

  it.each([
    ['2020-01-01T00:00:00Z', 'not-proved'],
    ['2020-01-01T00:00:00+02:00', 'not-proved'],
    ['2020-01-01T00:00:00', 'not-proved'],
    [fromNow(60_000), 'proved'],
    // No zone: a clock up to 14 hours away is still this run.
    [fromNow(-9 * 3_600_000).slice(0, 19), 'proved'],
    [null, 'proved'],
  ])('reads a JUnit report that started at %s: %s', async (at, verdict) => {
    const when = at === null ? '' : ` timestamp="${at}"`;
    const passed = [PAY, LOGIN].map((f) => `<testcase name="a" file="${f}"/>`);
    app({}, { raw: `<testsuite${when}>${passed.join('')}</testsuite>` });
    const p = await json(verdict === 'proved' ? 0 : 1);
    expect(row(p, 'checkout').verdict).toBe(verdict);
  });

  it('ignores a recent report the command did not touch', async () => {
    app({}, { noReport: true });
    put(
      REPORT,
      JSON.stringify({
        config: { rootDir: root },
        stats: { startTime: fromNow(0) },
        suites: [],
      }),
    );
    expect((await json(1)).run.problem).toContain('earlier run');
  });

  it('ignores an old file moved into place, whatever time it claims', async () => {
    app({
      command: [
        'node',
        '-e',
        "require('fs').renameSync('cached.json', 'results.json')",
      ],
    });
    put(
      'cached.json',
      JSON.stringify({
        config: { rootDir: root },
        stats: { startTime: fromNow(60_000) },
        suites: [],
      }),
    );
    const old = new Date('2020-01-01T00:00:00Z');
    utimesSync(join(root, 'cached.json'), old, old);
    expect((await json(1)).run.problem).toContain('earlier run');
  });

  it('shows the end of long output, not the start', async () => {
    const output = Array.from({ length: 40 }, (_, i) => `step ${i + 100}`);
    app({}, { noReport: true, output: output.join('\n') });
    const { stdout } = await verify();
    expect(stdout).toContain('step 139');
    expect(stdout).not.toContain('step 109');
  });

  it.each([
    ['was not written', { noReport: true, output: 'no browser found' }],
    ['is not JSON', { raw: '{', output: 'no browser found' }],
    ['is not a test report', { raw: '{}', output: 'no browser found' }],
  ])('proves nothing when the report %s', async (_, what) => {
    app({}, what);
    const res = await verify();
    expect(res.code).toBe(1);
    expect(res.stdout).toContain('0 of 2 critical journeys proved');
    expect(res.stdout).toContain('no browser found');
  });

  it('names a file with no result, and gives other files no say', async () => {
    app({}, { tests: { [PAY]: [{}], 'e2e/other.spec.ts': [{}, {}] } });
    const p = await json(1);
    expect(verdicts(p)).toEqual({
      checkout: 'proved',
      'sign-in': 'not-proved',
    });
    expect(row(p, 'sign-in').noResult).toEqual([LOGIN]);
    expect(p.run.otherFiles).toEqual([
      { file: 'e2e/other.spec.ts', tests: 2, failed: 0 },
    ]);
    const { stdout } = await verify();
    expect(stdout).toContain(`no result for ${LOGIN}`);
    expect(stdout).toContain('e2e/other.spec.ts');
  });

  it('fails the run on a failure that names no file', async () => {
    app({}, { errors: ['Error: global setup broke'] });
    const p = await json(1);
    expect(p.status).toBe('not-proved');
    expect(p.run.failedWithoutFile).toHaveLength(1);
    expect((await verify()).stdout).toContain('global setup broke');
  });

  it("fails the run when the command fails but no journey's test did", async () => {
    app({}, { exit: 7, output: 'teardown broke' });
    const p = await json(1);
    expect(p.run.exitCode).toBe(7);
    const { stdout } = await verify();
    expect(stdout).toContain('exit code 7');
    expect(stdout).toContain('teardown broke');
  });
});

describe('verify: the command', () => {
  it("exits 2 when the command can't be started", async () => {
    app({ command: ['no-such-program-here'] });
    const res = await verify();
    expect(res.code).toBe(2);
    expect(res.stderr).toContain("can't start");
    expect(res.stderr).toContain('no-such-program-here');
  });

  it("exits 2 when the system won't take the command at all", async () => {
    app({ command: ['node', 'a\0b'] });
    const res = await verify();
    expect(res.code).toBe(2);
    expect(res.stderr).toContain("can't start");
  });

  it('escapes a path for Playwright, which reads it as a pattern', async () => {
    app({ command: ['node', 'bin/playwright.cjs'] });
    put('bin/playwright.cjs', RUNNER);
    const odd = 'e2e/checkout/[id]/(a)+b.spec.ts';
    put(odd, spec());
    config({ command: ['node', 'bin/playwright.cjs'] }, [
      { id: 'checkout', critical: true, paths: ['e2e/checkout/**'] },
    ]);
    fake({ tests: { [PAY]: [{}], [odd]: [{}] } });
    await json(0);
    const patterns = asked().map((a) => new RegExp(a));
    expect(patterns.some((p) => p.test(`/repo/${odd}`))).toBe(true);
  });

  it('passes a path as it is to any other runner', async () => {
    app();
    const odd = 'e2e/checkout/[id].spec.ts';
    put(odd, spec());
    config({}, [
      { id: 'checkout', critical: true, paths: ['e2e/checkout/**'] },
    ]);
    await json(0);
    expect(asked()).toContain(odd);
  });

  // On Windows both are `.cmd` files, which need canary's own way in.
  it.each([
    ['npm', ['npm', 'run', '--silent', 'e2e', '--']],
    ['npx', ['npx', '--no', 'canary-fake-e2e']],
  ])('starts a command that goes through %s', async (_, command) => {
    app({ command });
    put(
      'package.json',
      JSON.stringify({ scripts: { e2e: 'node runner.cjs' } }),
    );
    const bin = 'node_modules/.bin/canary-fake-e2e';
    put(bin, "#!/usr/bin/env node\nrequire('../../runner.cjs');\n");
    chmodSync(join(root, bin), 0o755);
    put(`${bin}.cmd`, '@node "%~dp0\\..\\..\\runner.cjs" %*\r\n');
    await json(0);
    expect(asked()).toEqual([PAY, LOGIN]);
  });

  it.each([
    ['any other runner', 'runner.cjs', './-pay.spec.ts'],
    ['Playwright', 'bin/playwright.cjs', '/-pay\\.spec\\.ts'],
  ])(
    'does not pass a file that starts with a dash as an option to %s',
    async (_, runner, argument) => {
      app();
      put(runner, RUNNER);
      put('-pay.spec.ts', spec());
      config({ command: ['node', runner] }, [
        { id: 'checkout', critical: true, paths: ['-pay.spec.ts'] },
      ]);
      await verify();
      expect(asked()).toEqual([argument]);
    },
  );

  it('does not wait for a process that keeps the output open', async () => {
    app({}, { leftBehind: true });
    const started = performance.now();
    try {
      await json(0);
      expect(performance.now() - started).toBeLessThan(15_000);
    } finally {
      process.kill(Number(read('left.pid')), 'SIGKILL');
    }
  });

  it('does not time out at once on a very long limit', async () => {
    app({ minutes: 1e9 });
    expect((await json(0)).run.timedOut).toBe(false);
  });

  it('leaves no signal handler behind', async () => {
    const counts = (): number[] =>
      ['SIGINT', 'SIGTERM', 'SIGHUP'].map((s) => process.listenerCount(s));
    const before = counts();
    app();
    await json(0);
    expect(counts()).toEqual(before);
  });

  it.each([[undefined], [''], ['  ']])(
    'exits 3 and starts nothing when a variable is %j',
    async (value) => {
      app({ env: ['E2E_USER', 'E2E_HOST'] });
      const env = { E2E_USER: value, E2E_HOST: 'shop.test' };
      const p = await json(3, [], env);
      expect(p.status).toBe('could-not-check');
      expect(p.reason).toContain('E2E_USER');
      expect(p.reason).not.toContain('E2E_HOST');
      expect((await verify([], env)).stdout).toContain('not a pass');
      expect(ran()).toBe(false);
    },
  );
});

describe('verify: secrets', () => {
  const SECRETS = {
    E2E_USER: 'q7',
    E2E_PASSWORD: 'p@ss "w\u00f6rd" 1',
    E2E_KEY: 'line-one\nline-two',
  };

  it('never prints the value of a variable the tests need', async () => {
    const all = Object.values(SECRETS).join(' | ');
    const encoded = encodeURIComponent(SECRETS.E2E_PASSWORD);
    const title = `signs in as ${all} ${encoded}`;
    const leaky = (status: string): FakeTest => ({
      title,
      status,
      error: `Error: ${all}\n  at ${encoded} p@ss \u001b[7m"w\u00f6rd"\u001b[27m 1`,
    });
    app(
      { env: Object.keys(SECRETS) },
      {
        tests: {
          [PAY]: [leaky('unexpected'), leaky('skipped')],
          [`e2e/${SECRETS.E2E_USER}.spec.ts`]: [{}],
        },
        errors: [all],
        output: all,
        exit: 1,
      },
    );
    const outputs = [
      await verify([], SECRETS),
      await verify(['--json'], SECRETS),
    ];
    fake({ noReport: true, output: `${all}\n${encoded}`, exit: 1 });
    outputs.push(await verify([], SECRETS), await verify(['--json'], SECRETS));
    for (const { code, stdout, stderr } of outputs) {
      expect(code).toBe(1);
      for (const said of [stdout, stderr]) {
        expect(said).not.toContain('q7');
        expect(said).not.toContain('p@ss');
        expect(said).not.toContain(encoded);
        expect(said).not.toContain('line-one');
        expect(said).not.toContain('line-two');
      }
    }
    expect(outputs[0]?.stdout).toContain('signs in as ***');
  });

  // The report reader redacts too, and could leave half of a value behind.
  it.each([
    ['P@ss!word9', (v: string) => `https://admin:${v}@shop.test/`, 'word9'],
    ['ab;Hunter2zz', (v: string) => `password=${v}`, 'Hunter2'],
    ['q7!Hunter2zz', (v: string) => `Authorization: Bearer ${v}`, 'Hunter2'],
    ['Hunter2-Hunter2', (v: string) => 'x'.repeat(1992) + v, 'Hunter2'],
    ['Hunter2-Hunter2', (v: string) => '\n'.repeat(1992) + v, 'Hunter2'],
  ])('hides all of %s in an error', async (value, say, part) => {
    const failed = { status: 'unexpected', error: say(value) };
    app(
      { env: ['KEY'] },
      { tests: { [PAY]: [failed] }, errors: [say(value)], exit: 1 },
    );
    for (const args of [[], ['--json']]) {
      const { stdout } = await verify(args, { KEY: value });
      expect(stdout).not.toContain(part);
    }
  });
});

describe('verify: forms of a secret', () => {
  it.each([
    ['one value starts another', ['zq', 'zq-rest9'], 'zq-rest9', 'rest9'],
    ['escaped as JSON', ['ab"cd9'], 'ab\\"cd9', 'cd9'],
    ['encoded as a form', ['ab cd&9'], 'ab+cd%269', 'cd%269'],
    ['spaced twice', ['open  sesame'], 'open  sesame', 'sesame'],
    ['full of pattern characters', ['a+b(9'], 'a+b(9', 'b(9'],
    ['with one line quoted', ['{\nzebra9\n}'], 'got zebra9', 'zebra9'],
    [
      'half removed by the report reader',
      ['me@shop.test:zebra9'],
      'me@shop.test:zebra9',
      'zebra9',
    ],
  ])('hides a value %s', async (_, values, printed, never) => {
    const env = Object.fromEntries(values.map((v, i) => [`E2E_${i}`, v]));
    const bad = { status: 'unexpected', error: `Error: ${printed}` };
    app(
      { env: Object.keys(env) },
      { exit: 1, tests: { [PAY]: [bad], [LOGIN]: [{}] } },
    );
    for (const args of [[], ['--json']]) {
      const { stdout } = await verify(args, env);
      expect(stdout).toContain('***');
      expect(stdout).not.toContain(never);
    }
  });

  it("applies canary's own redaction to what the tests printed", async () => {
    const token = 'abc123'.repeat(7);
    app({}, { noReport: true, output: `got ${token}` });
    const { stdout } = await verify();
    expect(stdout).toContain('got <token>');
    expect(stdout).not.toContain(token);
  });

  it('hides a value before it cuts a long line', async () => {
    const env = { E2E_KEY: 'zebra-crossing' };
    const output = `${'y '.repeat(147)}${env.E2E_KEY}`;
    app({ env: ['E2E_KEY'] }, { noReport: true, output });
    expect((await verify([], env)).stdout).not.toContain('zebra');
  });

  it('drops the line that the output limit cut in half', async () => {
    const env = { E2E_KEY: 'zebra-crossing' };
    // The last 64 KB start five characters into the value.
    const first = `${env.E2E_KEY} said`;
    const rest = 'y'.repeat(64 * 1024 - first.length - 1 + 5 - 1);
    app({ env: ['E2E_KEY'] }, { noReport: true, output: `${first}\n${rest}` });
    const { stdout } = await verify([], env);
    expect(stdout).toContain('yyy');
    expect(stdout).not.toContain('crossing');
  });

  it('hides a value the report reader would cut in half', async () => {
    const env = { E2E_KEY: 'zebra-crossing' };
    const head = 'Error: boom\n';
    // The reader keeps 2000 characters, which ends inside the value.
    const filler = 'y '.repeat(1000).slice(0, 2000 - head.length - 8);
    const error = `${head}${filler}\n${env.E2E_KEY}`;
    const bad = { status: 'unexpected', error };
    app(
      { env: ['E2E_KEY'] },
      { exit: 1, tests: { [PAY]: [bad], [LOGIN]: [{}] } },
    );
    const { stdout } = await verify([], env);
    expect(stdout).toContain('Error: boom');
    expect(stdout).not.toContain('zebra');
  });
});

describe('verify: the time limit', () => {
  // A new node process takes far longer to start on Windows, and both of the
  // runner's children have to be up before the limit.
  const SHORT = process.platform === 'win32' ? 0.15 : 0.03;

  const beating = async (name: string): Promise<boolean> => {
    const at = existsSync(join(root, name)) ? read(name) : '';
    await sleep(400);
    return (existsSync(join(root, name)) ? read(name) : '') !== at;
  };

  it.each([[false], [true]])(
    'stops the command and everything it started (ignoring signals: %s)',
    async (ignoreSignals) => {
      app(
        { minutes: SHORT },
        { hang: true, ignoreSignals, tests: { [PAY]: [{}] } },
      );
      const p = await json(1);
      expect(existsSync(join(root, 'child.beat'))).toBe(true);
      expect(existsSync(join(root, 'detached.beat'))).toBe(true);
      expect(await beating('child.beat')).toBe(false);
      expect(await beating('detached.beat')).toBe(false);
      expect(p.run.timedOut).toBe(true);
      // A report can leave out the tests it never reached.
      expect(verdicts(p)).toEqual({
        checkout: 'not-proved',
        'sign-in': 'not-proved',
      });
    },
  );

  it.skipIf(process.platform === 'win32')(
    'reads what a runner wrote when told to stop, and still fails',
    async () => {
      app(
        { minutes: 0.05 },
        { hang: true, noReport: true, reportOnStop: true },
      );
      const p = await json(1);
      expect(p.run).toMatchObject({
        exitCode: 0,
        timedOut: true,
        problem: null,
      });
      expect(p.status).toBe('not-proved');
      expect(verdicts(p)).toEqual({
        checkout: 'not-proved',
        'sign-in': 'not-proved',
      });
    },
  );

  // Where there is no /proc, the list of processes comes from `ps`.
  it.skipIf(process.platform === 'win32')(
    'stops the group even when processes cannot be listed',
    async () => {
      app(
        { minutes: 0.05, command: [process.execPath, 'runner.cjs'] },
        { hang: true, ignoreSignals: true },
      );
      vi.stubEnv('PATH', '');
      try {
        await json(1);
      } finally {
        vi.unstubAllEnvs();
      }
      expect(await beating('child.beat')).toBe(false);
    },
  );

  it('does not prove a journey with a file the limit never reached', async () => {
    app({ minutes: 0.05 }, { hang: true, tests: { [PAY]: [{}] } });
    put('e2e/checkout/refund.spec.ts', spec());
    config({ minutes: 0.05 }, [
      { id: 'checkout', critical: true, paths: ['e2e/checkout/**'] },
    ]);
    expect(verdicts(await json(1))).toEqual({ checkout: 'not-proved' });
  });

  it('shows the output of a cut-off run even with a failed test', async () => {
    const bad = { status: 'unexpected' };
    app(
      { minutes: 0.05 },
      { hang: true, output: 'last words', tests: { [PAY]: [bad] } },
    );
    expect((await verify()).stdout).toContain('last words');
  });

  it('does not prove a journey with tests that were cut off', async () => {
    const cut = { title: 'pays by card', status: 'skipped' };
    app(
      { minutes: SHORT },
      { hang: true, tests: { [PAY]: [{}, cut], [LOGIN]: [{}] } },
    );
    const { stdout, code } = await verify();
    expect(code).toBe(1);
    expect(stdout).toMatch(/NOT PROVED\s+checkout/);
    expect(stdout).toContain('time limit');
  });

  const started = async (): Promise<void> => {
    while (!existsSync(join(root, 'detached.beat'))) {
      await sleep(50);
    }
  };

  it.each([
    ['SIGINT', 130],
    ['SIGHUP', 129],
  ] as const)('stops the tests on %s too', async (signal, code) => {
    app({}, { hang: true });
    const running = verify();
    await started();
    process.emit(signal, signal);
    expect((await running).code).toBe(code);
  });

  it('does not wait for the grace period on a second signal', async () => {
    app({}, { hang: true, ignoreSignals: true });
    const running = verify();
    await started();
    const told = performance.now();
    process.emit('SIGTERM', 'SIGTERM');
    await sleep(200);
    process.emit('SIGTERM', 'SIGTERM');
    expect((await running).code).toBe(143);
    expect(performance.now() - told).toBeLessThan(9000);
  });

  it('stops the tests when canary itself is told to stop', async () => {
    app({}, { hang: true });
    const running = verify();
    while (!existsSync(join(root, 'detached.beat'))) {
      await sleep(50);
    }
    process.emit('SIGTERM', 'SIGTERM');
    expect((await running).code).toBe(143);
    expect(await beating('child.beat')).toBe(false);
    expect(await beating('detached.beat')).toBe(false);
  });
});

describe('verify: which processes it stops', () => {
  const proc = (pid: number, parent: number, group: number) => ({
    pid,
    parent,
    group,
  });
  const found = (all: ReturnType<typeof proc>[]) =>
    familyOf(10, all, [proc(10, 1, 10), proc(20, 10, 20)]).map((p) => p.pid);

  it('leaves alone a new process that reuses a pid', () => {
    expect(found([proc(20, 1, 99)])).toEqual([]);
  });

  it('stops what joined a group whose leader has ended', () => {
    expect(found([proc(21, 1, 20)])).toEqual([21]);
  });
});

describe('verify --base', () => {
  it('counts a run as mocked when the PR relabels it live', async () => {
    appOnMain({ ranAgainst: 'mocked' });
    config({ ranAgainst: 'live' });
    commit();
    const p = await json(1, ['--base', 'main']);
    expect(row(p, 'checkout').passed).toMatchObject({ live: 0, mocked: 1 });
  });

  it('runs only what the change needs, and says why', async () => {
    appOnMain();
    put('src/checkout/cart.ts', 'export const cart = 2;\n');
    commit();
    const res = await verify(['--base', 'main']);
    expect(res.code, res.stderr).toBe(0);
    expect(asked()).toEqual([PAY]);
    expect(res.stdout).toContain('1 of 1 critical journey proved');
    expect(res.stdout).toContain('changed: src/checkout/cart.ts');
    expect(res.stdout).toMatch(/Left out: sign-in/);
  });

  it('never says a journey passed when none was needed', async () => {
    appOnMain({ env: ['E2E_USER'] });
    put('docs/a.md', 'b\n');
    commit();
    const res = await verify(['--base', 'main']);
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('Not needed for this change');
    expect(res.stdout).toContain('sign-in');
    expect(res.stdout).not.toMatch(/proved|passed/i);
    expect(ran()).toBe(false);
    expect((await json(0, ['--base', 'main'])).status).toBe('not-needed');
  });

  it('passes a PR that moves the tests and updates paths and command', async () => {
    appOnMain();
    mkdirSync(join(root, 'tests'));
    renameSync(join(root, PAY), join(root, 'tests/pay.spec.ts'));
    renameSync(join(root, 'runner.cjs'), join(root, 'run-e2e.cjs'));
    config({ command: ['node', 'run-e2e.cjs'] }, [
      { ...JOURNEYS[0], paths: ['src/checkout/**', 'tests/**'] },
      ...JOURNEYS.slice(1),
    ]);
    commit();
    const res = await verify(['--base', 'main']);
    expect(res.code, res.stdout).toBe(0);
    expect(asked()).toEqual([LOGIN, 'tests/pay.spec.ts']);
    expect(res.stdout).toContain('THIS PR CHANGES');
    expect(res.stdout).toContain("command (this PR's version is used)");
  });
});
