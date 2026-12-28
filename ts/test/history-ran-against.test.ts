/**
 * What a run ran against, on the way into the history store (ADR 0057): the
 * `--ran-against` flag, the Playwright annotation, and the local-only fields.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createHistoryCommand } from '../src/history/cli.js';
import { buildRunFromReport } from '../src/history/run-recorder.js';
import {
  serializeRun,
  serializeTestResult,
  type RunInput,
  type TestResultInput,
} from '../src/history/schema.js';
import type { AsyncHistoryStore } from '../src/history/store.js';
import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';

const ENV = {
  GITHUB_REPOSITORY: 'acme/widgets',
  GITHUB_REF_NAME: 'feat/x',
  GITHUB_SHA: 'deadbeefcafe1234',
};
const VITEST = {
  startTime: 1_754_000_000_000,
  testResults: [
    {
      name: 'test/checkout.test.ts',
      assertionResults: [
        { fullName: 'pays', title: 'pays', status: 'passed', duration: 5 },
      ],
    },
  ],
};

let dir = '';
let report = '';
let store = '';
beforeEach(() => {
  dir = mkTmp();
  report = join(dir, 'vitest.json');
  store = join(dir, 'history.jsonl');
  writeFileSync(report, JSON.stringify(VITEST));
});
afterEach(() => {
  rmTmp(dir);
});

const record = (...extra: string[]) =>
  invokeCanary(
    ['history', 'record', report, '--suite', 'e2e', '--path', store, ...extra],
    { cwd: dir, env: ENV },
  );

type Stored = Record<string, unknown> & { tests: Record<string, unknown>[] };
const stored = (): Stored =>
  JSON.parse(readFileSync(store, 'utf-8').trim()) as Stored;

describe('history record --ran-against', () => {
  it('stores the label on the run, and none on its tests', async () => {
    expect((await record('--ran-against', 'live')).code).toBe(0);
    const run = stored();
    expect(run['ran_against']).toBe('live');
    expect(run.tests).toHaveLength(1);
    expect('ran_against' in run.tests[0]!).toBe(false);
  });

  it('stores no field without the flag', async () => {
    expect((await record()).code).toBe(0);
    expect('ran_against' in stored()).toBe(false);
  });

  it.each(['staging', 'LIVE', ''])(
    'refuses %j, names the three labels and writes nothing',
    async (label) => {
      const res = await record('--ran-against', label);
      expect(res.code).toBe(1);
      expect(res.stdout).toContain('live, fake-backend, mocked');
      expect(existsSync(store)).toBe(false);
    },
  );
});

/** `history record` against a remote store that accepts everything. */
async function recordRemote(...extra: string[]): Promise<string> {
  const err: string[] = [];
  const fake = {
    pushRun: () => Promise.resolve(),
  } as unknown as AsyncHistoryStore;
  await createHistoryCommand({
    out: () => undefined,
    err: (s) => err.push(s),
    env: ENV as NodeJS.ProcessEnv,
    makeStore: () => fake,
  }).parseAsync(
    [
      'record',
      report,
      '--suite',
      'e2e',
      '--db-url',
      'https://db.example',
      ...extra,
    ],
    { from: 'user' },
  );
  return err.join('\n');
}

describe('the remote store', () => {
  const NOTE = 'the remote store has no column for it';

  it('says the label was not kept', async () => {
    expect(await recordRemote('--ran-against', 'live')).toContain(NOTE);
  });

  it('says nothing when there is no label', async () => {
    expect(await recordRemote()).not.toContain(NOTE);
  });

  it('is never sent the field, which would fail every write', () => {
    const run = { ran_against: 'live' } as RunInput;
    const row = { ran_against: null } as TestResultInput;
    expect('ran_against' in serializeRun(run)).toBe(false);
    expect('ran_against' in serializeTestResult(row)).toBe(false);
  });
});

describe('the ran-against annotation in a Playwright report', () => {
  const rowFor = (annotations?: unknown): TestResultInput => {
    const parsed = {
      suites: [
        {
          title: 'a.spec.ts',
          file: 'a.spec.ts',
          specs: [
            {
              title: 'pays',
              file: 'a.spec.ts',
              tests: [
                {
                  status: 'expected',
                  expectedStatus: 'passed',
                  ...(annotations === undefined ? {} : { annotations }),
                  results: [{ status: 'passed', duration: 5 }],
                },
              ],
            },
          ],
        },
      ],
    };
    const { results } = buildRunFromReport('playwright', parsed, {
      suite: 'e2e',
      repo: 'acme/widgets',
      branch: 'main',
      commitSha: 'deadbeef',
      nowMs: 0,
    });
    expect(results).toHaveLength(1);
    return results[0]!;
  };
  const said = (description?: string) => ({
    type: 'ran-against',
    ...(description === undefined ? {} : { description }),
  });

  it.each([
    ['none', undefined],
    ['another type', [{ type: 'issue', description: '1' }]],
  ])('leaves the field out: %s', (_name, annotations) => {
    expect('ran_against' in rowFor(annotations)).toBe(false);
  });

  it.each([
    ['one label', [said('mocked')], 'mocked'],
    ['two labels', [said('live'), said('mocked')], 'mocked'],
    ['a label that is not valid', [said('staging')], null],
    ['no description', [said()], null],
  ])('reads %s', (_name, annotations, want) => {
    expect(rowFor(annotations).ran_against).toBe(want);
  });
});
