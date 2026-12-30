/**
 * `canary audit` (proof-first slice 2): criteria 5, 6, 15 and 21 of
 * docs/changes/proof-first/proposal.md, driven through the real command over
 * real folders. Criterion 7 (this repo's own CI) is recorded in the proposal.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createCanaryCommand } from '../src/cli.js';
import { CliExitError } from '../src/cli-common.js';

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'canary-audit-'));
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

function write(path: string, content: unknown): void {
  const full = join(base, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(
    full,
    typeof content === 'string' ? content : JSON.stringify(content),
    'utf-8',
  );
}

interface Ran {
  code: number;
  out: string;
  err: string;
}

async function audit(...args: string[]): Promise<Ran> {
  const out: string[] = [];
  const err: string[] = [];
  const program = createCanaryCommand({
    out: (s: string) => void out.push(s),
    err: (s: string) => void err.push(s),
    cwd: () => base,
  });
  let code = 0;
  try {
    await program.parseAsync(['node', 'canary', 'audit', ...args]);
  } catch (e) {
    if (!(e instanceof CliExitError)) throw e;
    code = e.code;
  }
  return { code, out: out.join('\n'), err: err.join('\n') };
}

const json = async (...args: string[]) => {
  const ran = await audit(...args, '--json');
  return { ...ran, body: JSON.parse(ran.out) };
};

/** `[name, seconds]`, or a raw child element for a skipped or retried case. */
const junit = (...cases: [string, number, string?][]): string =>
  `<testsuites>${cases
    .map(
      ([name, s, child]) =>
        `<testcase classname="test/pay.test.ts" name="${name}" time="${s}">${child ?? ''}</testcase>`,
    )
    .join('')}</testsuites>`;

const result = (title: string, ms: number, more: object = {}) => ({
  title,
  file: 'e2e/pay.spec.ts',
  status: 'passed',
  duration_ms: ms,
  retries: 0,
  area: null,
  tags: [],
  error: null,
  ...more,
});
const runFile = (results: unknown, run: object = {}) => ({
  contract: 'canary.run/1',
  run: { id: 'r', suite: 'e2e', shard: null, ...run },
  results,
});

const at = (s: number): string =>
  new Date(Date.UTC(2026, 0, 1) + s * 1000).toISOString();
const job = (name: string, from: number, to: number, more: object = {}) => ({
  name,
  status: 'completed',
  conclusion: 'success',
  run_attempt: 1,
  created_at: at(from),
  started_at: at(from),
  completed_at: at(to),
  ...more,
});
const jobs = (...list: object[]) => ({ total_count: list.length, jobs: list });

describe('repeats (criterion 5)', () => {
  it('lists a test run by three jobs once, with the time of two extra runs', async () => {
    for (const [name, s] of [
      ['unit', 3],
      ['guardian', 2],
      ['health', 1],
    ] as const)
      write(`r/run-1/${name}/results.xml`, junit(['pays', s], [name, 9]));
    const { code, body } = await json('r');
    expect(code).toBe(0);
    expect(body.repeats).toHaveLength(1);
    expect(body.repeats[0].jobs).toEqual(['guardian', 'health', 'unit']);
    expect(body.abstained).toBe(false);
    expect(body.notes.join()).not.toMatch(/more than one job/);
    expect(body.repeats[0].tests).toEqual([
      {
        file: 'test/pay.test.ts',
        title: 'pays',
        browser: null,
        extraRuns: 2,
        extraMs: 3000,
      },
    ]);
    const { out } = await audit('r');
    expect(out).toContain('1 test ran in 3 jobs: guardian, health, unit');
    expect(out).toContain('3.0s');
  });

  it('does not list shards, browsers, retries or skipped tests', async () => {
    const setup = [result('login setup', 10)];
    write(
      'r/run-1/shard-1/run.json',
      runFile(setup, { shard: { index: 1, total: 2 } }),
    );
    write(
      'r/run-1/shard-2/run.json',
      runFile(setup, { shard: { index: 2, total: 2 } }),
    );
    for (const b of ['chromium', 'firefox'])
      write(
        `r/run-1/${b}/run.json`,
        runFile([result('buys', 10, { tags: [`project:${b}`] })]),
      );
    write(
      'r/run-1/retry/a.xml',
      junit(['flaky', 1, '<failure/>'], ['flaky', 1]),
    );
    write('r/run-1/retry/b.xml', junit(['flaky', 1]));
    write('r/run-1/skip-a/a.xml', junit(['later', 0, '<skipped/>']));
    write('r/run-1/skip-b/a.xml', junit(['later', 0, '<skipped/>']));
    const { body } = await json('r');
    expect(body.repeats).toEqual([]);
    expect(body.repeatsWithOtherLabel).toEqual([]);
    expect((await audit('r')).out).toContain(
      'No test ran in more than one job',
    );
  });

  it('lists a repeat with another label apart', async () => {
    write(
      'r/run-1/a/run.json',
      runFile([result('buys', 100)], { ran_against: 'mocked' }),
    );
    write(
      'r/run-1/b/run.json',
      runFile([result('buys', 900)], { ran_against: 'live' }),
    );
    const { body } = await json('r');
    expect(body.repeats).toEqual([]);
    expect(body.repeatsWithOtherLabel).toHaveLength(1);
    expect(body.repeatsWithOtherLabel[0].labels).toEqual(['live', 'mocked']);
    const { out } = await audit('r');
    expect(out).toContain('None with the same label.');
    expect(out).toMatch(/## Same test, different "ran against" label/);
  });

  it('puts the repeat that costs most first', async () => {
    for (const name of ['a', 'b'])
      write(`r/run-1/${name}/a.xml`, junit(['quick', 1], ['slow', 5]));
    const { body } = await json('r');
    const titles = body.repeats[0].tests.map((t: { title: string }) => t.title);
    expect(titles).toEqual(['slow', 'quick']);
  });

  it('never compares two CI runs with each other', async () => {
    write('r/run-1/unit/a.xml', junit(['pays', 1]));
    write('r/run-2/unit/a.xml', junit(['pays', 1]));
    const { body } = await json('r');
    expect(body.ciRuns).toBe(2);
    expect(body.repeats).toEqual([]);
  });

  it('says two packages can share a path and a name, only beside a repeat', async () => {
    write('r/run-1/a/a.xml', junit(['pays', 1]));
    expect((await audit('r')).out).not.toMatch(/Two packages/);
    write('r/run-1/b/a.xml', junit(['pays', 1]));
    expect((await audit('r')).out).toMatch(/Two packages .*file path/);
  });

  it('says browser runs may be listed when no report names the browser', async () => {
    write('r/run-1/a/a.xml', junit(['pays', 1]));
    write('r/run-1/b/a.xml', junit(['pays', 1]));
    expect((await audit('r')).out).toMatch(/don't name the browser/);
    rmSync(join(base, 'r'), { recursive: true });
    const named = runFile([result('buys', 1, { tags: ['project:chromium'] })]);
    write('r/run-1/a/run.json', named);
    write('r/run-1/b/run.json', named);
    const { out } = await audit('r');
    expect(out).toContain('1 test ran in 2 jobs');
    expect(out).not.toMatch(/don't name the browser/);
  });
});

describe('time', () => {
  it('gives wait and machine time, and keeps a job with no folder (criterion 21)', async () => {
    write(
      'r/run-1/jobs.json',
      jobs(
        job('Unit tests', 0, 60),
        job('Lint', 30, 150, { created_at: at(25) }),
      ),
    );
    write('r/run-1/unit-tests/a.xml', junit(['pays', 2]));
    write('r/run-1/stray/a.xml', junit(['other', 2]));
    const { body } = await json('r');
    expect(body.time).toMatchObject({ waitMs: 150_000, machineMs: 180_000 });
    expect(body.jobs).toEqual([
      { job: 'Lint', waitMs: 125_000, machineMs: 120_000, testMs: null },
      { job: 'Unit tests', waitMs: 60_000, machineMs: 60_000, testMs: 2000 },
      { job: 'stray', waitMs: null, machineMs: null, testMs: 2000 },
    ]);
    const { out } = await audit('r');
    expect(out).toMatch(/Lint.*2m 0s.*no results/);
    expect(out).toMatch(/stray.*untimed/);
  });

  it('says it has test time only without jobs.json', async () => {
    write('r/run-1/unit/a.xml', junit(['pays', 2]));
    const { body, out } = await json('r');
    expect(out).not.toContain('undefined');
    expect(body.time).toMatchObject({ waitMs: null, machineMs: null });
    expect((await audit('r')).out).toMatch(/No job list.*test time only/);
  });

  it('adds up the job lists of several workflows on one commit', async () => {
    write('r/run-1/jobs-ci.json', jobs(job('check', 0, 60, { id: 1 })));
    write('r/run-1/jobs-guard.json', [
      jobs(job('guard', 30, 90, { id: 2 }), job('check', 0, 60, { id: 1 })),
    ]);
    write('r/run-1/check/a.xml', junit(['pays', 1]));
    const { body } = await json('r');
    expect(body.time).toMatchObject({ waitMs: 90_000, machineMs: 120_000 });
  });

  it('leaves out skipped and unfinished jobs, and the wait of a re-run', async () => {
    write(
      'r/run-1/jobs.json',
      jobs(
        job('unit', 0, 60),
        job('skip', 0, 500, { conclusion: 'skipped' }),
        job('going', 0, 0, { completed_at: null, conclusion: null }),
        job('again', 90_000, 90_060, { run_attempt: 2 }),
      ),
    );
    write('r/run-1/unit/a.xml', junit(['pays', 1]));
    const { body } = await json('r');
    expect(body.time).toMatchObject({ waitMs: null, machineMs: 120_000 });
    expect(body.notes.join('\n')).toMatch(/going.*not finished/);
    expect(body.notes.join('\n')).toMatch(/re-run/);
  });

  it('says how many CI runs have no job list, and prints hours', async () => {
    write('r/run-1/jobs.json', jobs(job('unit', 0, 3900)));
    write('r/run-1/unit/a.xml', junit(['pays', 1]));
    write('r/run-2/unit/a.xml', junit(['pays', 1]));
    const { out } = await audit('r');
    expect(out).toMatch(/No job list in 1 of 2 CI runs/);
    expect(out).toContain('1h 5m');
  });

  it('warns when the job list was cut off', async () => {
    write('r/run-1/jobs.json', { total_count: 41, jobs: [job('unit', 0, 60)] });
    write('r/run-1/unit/a.xml', junit(['pays', 1]));
    expect((await audit('r')).out).toMatch(/1 of 41 jobs/);
  });

  it('leaves a folder untimed when two jobs share its name', async () => {
    write(
      'r/run-1/jobs.json',
      jobs(
        job('test', 0, 60, { workflow_name: 'CI' }),
        job('test', 0, 30, { workflow_name: 'Nightly' }),
      ),
    );
    write('r/run-1/test/a.xml', junit(['pays', 1]));
    write('r/run-1/ci-test/a.xml', junit(['pays', 1]));
    const { body } = await json('r');
    expect(body.jobs).toEqual([
      { job: 'CI / test', waitMs: 60_000, machineMs: 60_000, testMs: 1000 },
      {
        job: 'Nightly / test',
        waitMs: 30_000,
        machineMs: 30_000,
        testMs: null,
      },
      { job: 'test', waitMs: null, machineMs: null, testMs: 1000 },
    ]);
    expect(body.notes.join('\n')).toMatch(/test.*more than one job/);
  });
});

it('gives test time by label, with unknown as its own row', async () => {
  write(
    'r/run-1/a/run.json',
    runFile([
      result('one', 100, { ran_against: 'live' }),
      result('two', 300),
      result('three', 50, { ran_against: 'lvie' }),
    ]),
  );
  const { body } = await json('r');
  expect(body.testTimeByLabel).toEqual([
    { label: 'live', tests: 1, ms: 100 },
    { label: 'unknown', tests: 2, ms: 350 },
  ]);
});

describe('compare (criteria 6 and 15)', () => {
  const set = (dir: string, runs: number, split: boolean) => {
    for (let i = 0; i < runs; i += 1) {
      const list = split
        ? [job('s1', 0, 70 + i), job('s2', 0, 70 + i)]
        : [job('s1', 0, 120 + i)];
      write(`${dir}/run-${i}/jobs.json`, jobs(...list));
      write(`${dir}/run-${i}/s1/a.xml`, junit(['pays', 1]));
    }
  };

  it('shows a shorter wait and more machine time as two numbers', async () => {
    set('old', 5, false);
    set('new', 5, true);
    const { body } = await json('new', '--compare', 'old');
    expect(body.compare).toMatchObject({
      runs: { before: 5, now: 5 },
      wait: { beforeMs: 122_000, nowMs: 72_000, verdict: 'shorter' },
      machine: { beforeMs: 122_000, nowMs: 144_000, verdict: 'longer' },
    });
  });

  it('gives numbers and no verdict on fewer than five runs', async () => {
    set('old', 4, false);
    set('new', 5, true);
    const { body } = await json('new', '--compare', 'old');
    expect(body.compare.wait).toEqual({
      beforeMs: 121_500,
      nowMs: 72_000,
      verdict: null,
    });
    const { out } = await audit('new', '--compare', 'old');
    expect(out).toMatch(/No verdict: .*five/);
    expect(out).not.toMatch(/shorter|longer/);
  });

  it('calls a change inside the usual spread no clear change', async () => {
    set('old', 5, false);
    set('new', 6, false);
    const { body } = await json('new', '--compare', 'old');
    expect(body.compare.wait.verdict).toBe('no clear change');
  });

  it('calls two identical sets no clear change', async () => {
    set('old', 5, false);
    set('new', 5, false);
    const { body } = await json('new', '--compare', 'old');
    expect(body.compare.test.verdict).toBe('no clear change');
  });

  it('abstains when the other folder holds nothing', async () => {
    set('new', 5, true);
    mkdirSync(join(base, 'old'));
    const { code, out } = await audit('new', '--compare', 'old');
    expect(code).toBe(3);
    expect(out).toContain('Nothing was measured in old: no test result');
  });
});

describe('nothing to read (criterion 15)', () => {
  it('says nothing was measured, and never "no repeats"', async () => {
    mkdirSync(join(base, 'r'));
    const { code, out } = await audit('r');
    expect(code).toBe(3);
    expect(out).toMatch(/Nothing was measured/);
    expect(out).not.toMatch(/No test ran in more than one job/);
    const j = await json('r');
    expect(j.code).toBe(3);
    expect(j.body).toMatchObject({ abstained: true, checked: 0 });
    expect(j.body.repeats).toBeNull();
    expect(j.err).toMatch(/Nothing was measured in r: .*First step/);
  });

  it('keeps the job times, but says repeats were not measured', async () => {
    write('r/run-1/jobs.json', jobs(job('unit', 0, 60)));
    const { code, out } = await audit('r');
    expect(code).toBe(3);
    expect(out).toMatch(/1m 0s/);
    expect(out).toMatch(/Repeats were not measured/);
  });

  it('names files it could not read, and loose files outside a job folder', async () => {
    write('r/run-1/unit/a.xml', junit(['pays', 1]));
    write('r/run-1/unit/broken.xml', '<testsuites><testcase');
    write('r/run-1/unit/coverage.json', { lines: 90 });
    write('r/run-1/unit/none.json', runFile(null));
    write('r/run-1/loose.xml', junit(['pays', 1]));
    const { body } = await json('r');
    const notes = body.notes.join('\n');
    for (const f of ['broken.xml', 'coverage.json', 'none.json', 'loose.xml'])
      expect(notes).toContain(f);
  });

  it('names five unused files and counts the rest', async () => {
    write('r/run-1/unit/a.xml', junit(['pays', 1]));
    for (let i = 1; i <= 5; i += 1) write(`r/run-1/loose-${i}.xml`, '<a/>');
    const five = (await json('r')).body.notes.join();
    expect(five).toContain('loose-5.xml.');
    write('r/run-1/loose-6.xml', '<a/>');
    const six = (await json('r')).body.notes.join();
    expect(six).toContain('loose-5.xml and 1 more.');
  });

  it('exits 2 on a missing folder and on a job list it cannot read', async () => {
    expect((await audit('nope')).code).toBe(2);
    write('r/run-1/jobs.json', { jobs: [{ name: 'x' }] });
    write('r/run-1/unit/a.xml', junit(['pays', 1]));
    const { code, err } = await audit('r');
    expect(code).toBe(2);
    expect(err).toContain('jobs.json');
    write('r/run-1/jobs.json', '{not json');
    expect((await audit('r')).err).toMatch(/jobs\.json: could not be read/);
    write('r/run-1/jobs.json', { message: 'Not Found' });
    expect((await audit('r')).err).toMatch(/jobs\.json: .*no "jobs"/);
  });
});

it('says it cannot see work inside a step, and keeps names on one line', async () => {
  write('r/run-1/a/run.json', runFile([result('x\u001b[31m\nFAKE LINE', 1)]));
  write('r/run-1/b/run.json', runFile([result('x\u001b[31m\nFAKE LINE', 1)]));
  const { out } = await audit('r');
  expect(out).toMatch(/can't see .*inside a step/);
  expect(out).not.toMatch(/^FAKE LINE/m);
  expect(out).not.toContain('\u001b');
});
