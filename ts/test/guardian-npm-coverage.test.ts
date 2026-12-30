/**
 * #1444, ADR 0024: the guardian jobs measure `npm/` next to `ts/` and hand
 * pr-check one lcov with both, for the head and for the base. The steps are run
 * here with stand-ins for `gh`, so a half that goes missing is seen to say so.
 */

import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { resolveCoverageWithInput } from '../src/guardian/coverage.js';
import { resolveCoverageDelta } from '../src/guardian/diff-coverage/coverage-delta.js';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHA = 'a'.repeat(40);

interface Step {
  name?: string;
  id?: string;
  if?: string;
  run?: string;
  with?: Record<string, unknown>;
}

function steps(workflow: string, job: string): Step[] {
  const path = join(REPO, '.github', 'workflows', workflow);
  const wf = load(readFileSync(path, 'utf-8')) as {
    jobs: Record<string, { steps: Step[] }>;
  };
  return wf.jobs[job]!.steps;
}

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'guardian-npm-'));
  mkdirSync(join(root, 'bin'));
  mkdirSync(join(root, 'tmp'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function write(path: string, text: string): string {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
  return full;
}

/** Run a step's script the way Actions does, in `root`, stubs first on PATH. */
function runStep(step: Step | undefined, env: Record<string, string> = {}) {
  const output = write('output', '');
  const res = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', step!.run!], {
    cwd: root,
    encoding: 'utf-8',
    env: {
      ...process.env,
      PATH: `${join(root, 'bin')}${delimiter}${process.env['PATH']}`,
      RUNNER_TEMP: join(root, 'tmp'),
      GITHUB_OUTPUT: output,
      ...env,
    },
  });
  const said = res.stdout + res.stderr;
  return { status: res.status, said, output: readFileSync(output, 'utf-8') };
}

const lcov = (path: string, hit: number) =>
  `SF:${path}\nDA:1,${hit}\nend_of_record\n`;

describe.each(['guardian.yml', 'guardian-queue.yml'])('%s', (workflow) => {
  const find = (text: string) =>
    steps(workflow, 'guardian').findIndex((s) => s.run?.includes(text));
  const step = (text: string) => steps(workflow, 'guardian')[find(text)];

  it('measures npm/ and merges its report before pr-check reads it', () => {
    const order = [
      'npm --prefix ts test',
      'npm --prefix npm run test:coverage',
      'if [ ! -s "$report" ]',
      '>> ts/coverage/lcov.info',
      'guardian pr-check',
    ].map(find);
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));

    write('ts/coverage/lcov.info', lcov('src/a.ts', 1));
    write('npm/coverage/lcov.info', lcov('npm/src/b.ts', 0));
    expect(runStep(step('>> ts/coverage/lcov.info')).status).toBe(0);
    expect(readFileSync(join(root, 'ts/coverage/lcov.info'), 'utf-8')).toBe(
      lcov('src/a.ts', 1) + lcov('npm/src/b.ts', 0),
    );
  });

  it.each(['ts', 'npm'])('an empty %s report fails the job', (empty) => {
    for (const dir of ['ts', 'npm']) {
      write(`${dir}/coverage/lcov.info`, dir === empty ? '' : lcov('a', 1));
    }
    const { status, said } = runStep(step('if [ ! -s "$report" ]'));
    expect(status).toBe(1);
    expect(said).toContain(`${empty}/coverage/lcov.info is absent or empty`);
  });

  describe('base report', () => {
    /** Resolve the base with only the artifacts in `have` on the server. */
    function resolveBase(have: string[]) {
      const stub = (name: string, body: string) =>
        chmodSync(write(`bin/${name}`, `#!/bin/sh\n${body}\n`), 0o755);
      stub('git', `echo ${SHA}`);
      // The listing is the artifact id, which `jq` then has nothing to pick
      // from; the "zip" is the id again, which `unzip` turns into a report.
      const ids = have.map(
        (n) => `*name=${n}-coverage-lcov-${SHA}*) echo ${n};;`,
      );
      const zips = have.map((n) => `*/${n}/zip) echo ${n};;`);
      stub('gh', `case "$2" in ${[...ids, ...zips].join(' ')} esac`);
      stub('jq', 'cat');
      stub('unzip', 'mkdir -p "$5" && echo "SF:$(cat "$3")" > "$5/lcov.info"');
      return runStep(
        steps(workflow, 'guardian').find((s) => s.id === 'base'),
        {
          REPO: 'o/r',
          BASE: 'main',
          BASE_REF: 'refs/heads/main',
          QUEUE_BASE_SHA: SHA,
        },
      );
    }
    const base = () =>
      readFileSync(join(root, 'tmp', 'base-lcov.info'), 'utf-8');

    it('joins the two artifacts of the base commit', () => {
      const { status, said, output } = resolveBase(['ts', 'npm']);
      expect(status, said).toBe(0);
      expect(said).not.toContain('::notice');
      expect(output).toContain(`path=${join(root, 'tmp', 'base-lcov.info')}`);
      expect(base()).toBe('SF:ts\nSF:npm\n');
    });

    it('without the npm half, keeps ts and says so', () => {
      const { status, said, output } = resolveBase(['ts']);
      expect(status).toBe(0);
      expect(said).toMatch(/::notice title=[^:]*for npm::.*no unexpired/);
      expect(output).toContain('path=');
      expect(base()).toBe('SF:ts\n');
    });

    // `set -e` is off inside a function called from a condition, so a copy
    // that broke off used to pass for a complete base report.
    it.each(['ts', 'npm'])('never uses a %s half that broke off', (bad) => {
      const cat = [
        '#!/bin/sh',
        `case "$*" in *${bad}-coverage-lcov-*) echo SF:half; exit 1;; esac`,
        'exec /bin/cat "$@"',
      ];
      chmodSync(write('bin/cat', cat.join('\n')), 0o755);
      const { status, said, output } = resolveBase(['ts', 'npm']);
      expect(status).toBe(0);
      expect(said).toMatch(/::notice .*could not be copied/);
      expect(base()).toBe(bad === 'ts' ? '' : 'SF:ts\n');
      expect(output.includes('path=')).toBe(bad === 'npm');
    });

    it('without the ts half, falls back to head-only', () => {
      const { status, said, output } = resolveBase(['npm']);
      expect(status).toBe(0);
      expect(said).toMatch(/::notice title=Coverage delta head-only::/);
      expect(output).not.toContain('path=');
    });
  });
});

it('the npm job runs the coverage gate and uploads the base half', () => {
  const npm = steps('harness-quality.yml', 'npm-validate');
  expect(npm.some((s) => /^npm run test:coverage /m.test(s.run ?? ''))).toBe(
    true,
  );
  const upload = npm.find((s) => s.with?.['path'] === 'npm/coverage/lcov.info');
  expect(upload!.with).toMatchObject({
    name: 'npm-coverage-lcov-${{ github.sha }}',
    'if-no-files-found': 'error',
  });
  expect(upload!.if).toMatch(/event_name == 'push' && .*refs\/heads\/main/);
});

describe('the merged report', () => {
  const units = ['ts/src/a.ts', 'npm/src/b.ts'].map((path) => ({
    path,
    added_ranges: [[1, 1]] as [number, number][],
  }));
  beforeEach(() => units.forEach((u) => write(`repo/${u.path}`, 'run();\n')));
  const merged = (path: string, npmHits: number) =>
    write(path, lcov('src/a.ts', 1) + lcov('npm/src/b.ts', npmHits));

  it('scores a changed file of either package from its own record', () => {
    const { results, coverage } = resolveCoverageWithInput(units, {
      coveragePath: merged('repo/ts/coverage/lcov.info', 0),
      graphPath: join(root, 'none.json'),
      repoRoot: join(root, 'repo'),
    });
    expect(coverage.unitsMatched).toBe(2);
    expect(results.map((r) => r.covered)).toEqual([true, false]);
  });

  it('compares both with a base report kept outside the repo', () => {
    const { deltas, state } = resolveCoverageDelta(units, {
      baseCoveragePath: merged('tmp/base-lcov.info', 1),
      headCoveragePath: merged('repo/ts/coverage/lcov.info', 0),
      repoRoot: join(root, 'repo'),
    });
    expect(state.unitsCompared).toBe(2);
    expect(deltas.map((d) => d.regressed)).toEqual([false, true]);
  });
});
