/**
 * The engine's failure categoriser (#1125) is a rule-for-rule port of
 * canary-fail-fast's `failures.mjs`. This pins the two together: one
 * vocabulary engine-wide, never two drifting copies.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  FAILURE_CATEGORIES,
  categorizeFailure,
} from '../src/analysis/enrich/failure-category.js';

interface SkillFailures {
  FAILURE_CATEGORIES: string[];
  categorizeFailure(error: string | null | undefined): string;
}

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = join(
  REPO_ROOT,
  'agents/skills/claude-code/canary-fail-fast/scripts/failures.mjs',
);
const skill = (await import(pathToFileURL(SCRIPT).href)) as SkillFailures;

// A real vitest 4 failure message for `expect(2 + 2).toBe(5)` (paths
// de-identified). Every vitest stack runs through `runWithTimeout`, which is
// how a plain assertion was recorded as `timeout` (#1947).
const VITEST_ASSERTION = [
  'AssertionError: expected 4 to be 5 // Object.is equality',
  '    at /repo/tests/fail.test.js:3:17',
  '    at file:///repo/node_modules/vitest/dist/chunks/run.js:1695:35',
  '    at new Promise (<anonymous>)',
  '    at runWithCancel (file:///repo/node_modules/vitest/dist/chunks/run.js:3397:10)',
  '    at new Promise (<anonymous>)',
  '    at runWithTimeout (file:///repo/node_modules/vitest/dist/chunks/run.js:3339:10)',
  '    at file:///repo/node_modules/vitest/dist/chunks/run.js:3989:64',
].join('\n');

// Chosen so every category is produced, and so the precedence rules are
// exercised: schema outranks server, auth outranks timeout.
const SAMPLES = [
  'ZodError: invalid_type at path "user.id"',
  'expected string, received number',
  'schema check failed with 500 and ZodError',
  'Request failed with status 401',
  '403 Forbidden',
  'token expired',
  'timed out waiting for 401',
  'Timeout 30000ms exceeded',
  'connect ECONNREFUSED 127.0.0.1:5432',
  'getaddrinfo ENOTFOUND api.example',
  '500 Internal Server Error',
  '502 Bad Gateway',
  '404 Not Found',
  '422 Unprocessable Entity',
  'response 409 conflict',
  'expected 3, got 4',
  VITEST_ASSERTION,
  '',
];

describe('categorizeFailure (engine port of canary-fail-fast)', () => {
  it('declares the same vocabulary as the skill script', () => {
    expect([...FAILURE_CATEGORIES]).toEqual(skill.FAILURE_CATEGORIES);
  });

  it('agrees with the skill script on every sample', () => {
    for (const s of SAMPLES) {
      expect([s, categorizeFailure(s)]).toEqual([
        s,
        skill.categorizeFailure(s),
      ]);
    }
  });

  it('produces all seven categories over the samples (parity is not vacuous)', () => {
    const seen = new Set(SAMPLES.map((s) => categorizeFailure(s)));
    expect([...seen].sort()).toEqual([...FAILURE_CATEGORIES].sort());
  });

  it('ignores stack frames: a vitest assertion is not a timeout (#1947)', () => {
    expect(categorizeFailure(VITEST_ASSERTION)).toBe('other');
  });

  it('still reads a category stated after the frames, as in a cause', () => {
    const caused = `Error: fetch failed\n    at run (/repo/a.js:1:1)\nCaused by: connect ETIMEDOUT 10.0.0.1:443\n    at x (/repo/b.js:2:2)`;
    expect(categorizeFailure(caused)).toBe('timeout');
  });

  it.each([
    'Error: Test timed out in 5000ms.\nIf this is a long-running test, pass a timeout value as the last argument or configure it globally with "testTimeout".\n    at runWithTimeout (file:///repo/node_modules/vitest/dist/chunks/run.js:3339:10)',
    "TimeoutError: locator.click: Timeout 30000ms exceeded.\nCall log:\n  - waiting for getByRole('button')\n    at /repo/e2e/login.spec.ts:12:3",
    'Error: connect ETIMEDOUT 10.0.0.1:443\n    at TCPConnectWrap.afterConnect [as oncomplete] (node:net:1555:16)',
    '13 DEADLINE_EXCEEDED: deadline exceeded after 4.999s',
    'Failed: Timeout >5.0s',
  ])('a real timeout still reads timeout: %s', (msg) => {
    expect(categorizeFailure(msg)).toBe('timeout');
  });

  it('falls back to other for missing text', () => {
    expect(categorizeFailure(undefined)).toBe('other');
    expect(categorizeFailure(null)).toBe('other');
  });
});
