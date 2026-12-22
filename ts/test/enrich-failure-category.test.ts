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

// Real pytest 9.2 failures as `canary history record` stores them from JUnit
// XML: the `message` attribute, then the longrepr (paths de-identified, long
// pytest-internal frames cut). A plain `assert 4 == 5` raised inside
// `fetch_with_timeout`, whose source reads `timeout=self.timeout` (#2048).
const PYTEST_LONG_ASSERTION = [
  'assert 4 == 5',
  'def test_plain_assertion():',
  '>       Client().fetch_with_timeout(4)',
  '',
  'tests/test_client.py:23: ',
  '_ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ _ ',
  '',
  'self = <tests.test_client.Client object at 0x10afe96a0>, value = 4',
  '',
  '    def fetch_with_timeout(self, value):',
  '        result = compute(value, timeout=self.timeout)',
  '>       assert result == 5',
  'E       assert 4 == 5',
  '',
  'tests/test_client.py:14: AssertionError',
].join('\n');
const PYTEST_SHORT_ASSERTION = [
  'assert 4 == 5',
  'tests/test_client.py:23: in test_plain_assertion',
  '    Client().fetch_with_timeout(4)',
  'tests/test_client.py:14: in fetch_with_timeout',
  '    result = compute(value, timeout=self.timeout)',
  'E   assert 4 == 5',
].join('\n');
// pytest's assertion introspection quotes the call: ` +  where 4 = …(…)`.
const PYTEST_WHERE_ASSERTION = [
  'assert 4 == 5',
  ' +  where 4 = fetch_with_timeout(4, timeout=5)',
  'def test_where_introspection():',
  '>       assert fetch_with_timeout(4, timeout=5) == 5',
  'E       assert 4 == 5',
  'E        +  where 4 = fetch_with_timeout(4, timeout=5)',
  '',
  'tests/test_where.py:6: AssertionError',
].join('\n');
// `--tb=native`: CPython's own frames, with 3.11+ caret lines under the source.
const PYTHON_NATIVE_ASSERTION = [
  'assert 4 == 5',
  'Traceback (most recent call last):',
  '  File "/repo/.venv/lib/_pytest/runner.py", line 361, in from_call',
  '    result: TResult | None = func()',
  '                             ~~~~^^',
  '  File "/repo/tests/test_client.py", line 14, in fetch_with_timeout',
  '    result = compute(value, timeout=self.timeout)',
  '  File "/repo/tests/test_client.py", line 15, in fetch_with_timeout',
  '    assert result == 5',
  '           ^^^^^^^^^^^',
  'AssertionError: assert 4 == 5',
].join('\n');
// `--tb=native` has no `E   ` lines, but JUnit's `message` attribute still
// carries the introspection line, unprefixed.
const PYTHON_NATIVE_WHERE_ASSERTION = [
  'assert 4 == 5',
  ' +  where 4 = fetch_with_timeout(4, timeout=5)',
  'Traceback (most recent call last):',
  '  File "/repo/tests/test_where.py", line 6, in test_where_introspection',
  '    assert fetch_with_timeout(4, timeout=5) == 5',
  'AssertionError: assert 4 == 5',
  ' +  where 4 = fetch_with_timeout(4, timeout=5)',
].join('\n');

// Real timeouts from the same run, which must still read `timeout`.
const PYTEST_TIMEOUT_LONG = [
  'Failed: Timeout (>1.0s) from pytest-timeout.',
  '@pytest.mark.timeout(1)',
  '    def test_slow():',
  '>       time.sleep(3)',
  'E       Failed: Timeout (>1.0s) from pytest-timeout.',
  '',
  'tests/test_slow.py:28: Failed',
].join('\n');
const SOCKET_TIMEOUT_LONG = [
  'TimeoutError: timed out',
  'silent_server = 57281',
  '',
  '    def test_socket(silent_server):',
  '        s = socket.create_connection(("127.0.0.1", silent_server), timeout=0.5)',
  '>       s.recv(10)',
  'E       TimeoutError: timed out',
  '',
  'tests/test_socket.py:46: TimeoutError',
].join('\n');
const REQUESTS_READ_TIMEOUT_LINE = [
  "requests.exceptions.ReadTimeout: HTTPConnectionPool(host='127.0.0.1', port=57298): Read timed out. (read timeout=0.5)",
  'E   TimeoutError: timed out',
  '',
  'The above exception was the direct cause of the following exception:',
  "E   urllib3.exceptions.ReadTimeoutError: HTTPConnectionPool(host='127.0.0.1', port=57298): Read timed out. (read timeout=0.5)",
].join('\n');
const REQUESTS_READ_TIMEOUT_NATIVE = [
  "requests.exceptions.ReadTimeout: HTTPConnectionPool(host='127.0.0.1', port=57292): Read timed out. (read timeout=0.5)",
  'Traceback (most recent call last):',
  '  File "/repo/.venv/lib/urllib3/connectionpool.py", line 540, in _make_request',
  '    response = conn.getresponse()',
  '  File "/repo/lib/socket.py", line 729, in readinto',
  '    return self._sock.recv_into(b)',
  '           ~~~~~~~~~~~~~~~~~~~~^^^',
  'TimeoutError: timed out',
].join('\n');
const PYTHON_TIMEOUTS = [
  PYTEST_TIMEOUT_LONG,
  SOCKET_TIMEOUT_LONG,
  REQUESTS_READ_TIMEOUT_LINE,
  REQUESTS_READ_TIMEOUT_NATIVE,
];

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
  PYTEST_LONG_ASSERTION,
  PYTEST_SHORT_ASSERTION,
  PYTEST_WHERE_ASSERTION,
  PYTHON_NATIVE_ASSERTION,
  PYTHON_NATIVE_WHERE_ASSERTION,
  ...PYTHON_TIMEOUTS,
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

  it.each([
    ['pytest --tb=long (the default)', PYTEST_LONG_ASSERTION],
    ['pytest --tb=short', PYTEST_SHORT_ASSERTION],
    ['pytest assertion introspection', PYTEST_WHERE_ASSERTION],
    ['pytest --tb=native', PYTHON_NATIVE_ASSERTION],
    ['pytest --tb=native introspection', PYTHON_NATIVE_WHERE_ASSERTION],
  ])(
    'ignores Python frames and source: a %s assertion is not a timeout (#2048)',
    (_style, text) => {
      expect(categorizeFailure(text)).toBe('other');
    },
  );

  it.each(PYTHON_TIMEOUTS)(
    'a real Python timeout still reads timeout: %s',
    (msg) => {
      expect(categorizeFailure(msg)).toBe('timeout');
    },
  );

  it('still reads a category from a pytest E line after a source line', () => {
    const text =
      '>       resp.raise_for_status()\nE   requests.exceptions.HTTPError: 503 Server Error';
    expect(categorizeFailure(text)).toBe('server');
  });

  it('falls back to other for missing text', () => {
    expect(categorizeFailure(undefined)).toBe('other');
    expect(categorizeFailure(null)).toBe('other');
  });
});
