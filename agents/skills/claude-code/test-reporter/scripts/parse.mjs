// parse -- full-fidelity Playwright JSON parser (self-contained). Ported
// behavior-for-behavior from the Python original.
//
// Walks the Playwright JSON reporter's nested suites/specs/tests and classifies
// each test as passed, failed, flaky, skipped, or unknown. A failed/unexpected
// test with a passing retry is flaky and carries no error. Leading non-JSON
// banners are stripped before parsing (matches the reporter's defensive
// indexOf('{')).

import fs from 'node:fs';

import {
  jsonErrorReason,
  systemErrorReason,
} from '../../../lib/hardening/errors.mjs';
import { nothingRan, testStatus } from '../../../lib/playwright-status.mjs';

/**
 * @typedef {{title: string, status: string, file: (string|null),
 *            line: (number|null), duration_ms: (number|null),
 *            error: (string|null)}} TestResult
 */

/** Build a TestResult with the Python dataclass defaults (absent -> null). */
export function TestResult(fields) {
  return {
    title: fields.title,
    status: fields.status,
    file: fields.file ?? null,
    line: fields.line ?? null,
    duration_ms: fields.duration_ms ?? null,
    error: fields.error ?? null,
  };
}

/**
 * @typedef {{total: number, passed: number, failed: number, flaky: number,
 *            skipped: number, unknown: number, duration_ms: number,
 *            results: TestResult[]}} ReportData
 */

/** Build a ReportData (`unknown` defaults to 0; the rest are required). */
export function ReportData(fields) {
  return {
    total: fields.total,
    passed: fields.passed,
    failed: fields.failed,
    flaky: fields.flaky,
    skipped: fields.skipped,
    unknown: fields.unknown ?? 0,
    duration_ms: fields.duration_ms,
    results: fields.results,
  };
}

function isObject(x) {
  return x !== null && typeof x === 'object' && !Array.isArray(x);
}

// Mirror Python dict.get: `.get` on a non-dict (str/list/number/None) raises
// AttributeError, which parseResults converts into a structured error. Here a
// non-object access throws TypeError, caught by the same conversion.
function dget(obj, key, dflt) {
  if (!isObject(obj)) throw new TypeError('value is not an object');
  return key in obj ? obj[key] : dflt;
}

// Mirror Python's `container or []` for a for-loop target. Python truthiness
// differs from JS: an empty object `{}` and empty string `""` are FALSY in
// Python but TRUTHY in JS. A naive `x || []` would turn `{"suites": {}}` into a
// thrown "unexpected structure" (JS iterates the truthy `{}`) where Python
// quietly iterates nothing -- flipping a CI pass into a fail. So:
//   - any Python-falsy value (null/undefined/false/0/""/[]/{})  -> [] (iterate nothing)
//   - an Array                                                  -> the array
//   - any other truthy value (non-empty object/string/number)   -> returned as-is,
//     so `for...of` / `.some` reproduces Python's iterate-then-`.get`-fails path
//     (a string iterates its chars; a non-empty object/number is non-iterable and
//     throws), which surfaces as the same "unexpected structure" error.
function asItems(v) {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') return Object.keys(v).length ? v : [];
  if (v && typeof v !== 'object') return v; // non-empty string / truthy number
  return []; // null/undefined/false/0/""
}

/**
 * Classify a raw Playwright status into passed/failed/flaky/skipped/unknown
 * (#2074: unknown is not executed, so not a failure either). A failure
 * is flaky only when an attempt met the test's `expectedStatus` (default
 * `passed`): a test.fail() whose attempt passed is the failure itself, not a
 * recovered retry (#1194) -- the same call the ingest reporter makes.
 */
function classify(status, testResults, test) {
  const rawStatus = testStatus(status, testResults);
  if (rawStatus === 'unknown') return 'unknown';
  if (rawStatus === 'skipped' || rawStatus === 'pending') return 'skipped';
  if (rawStatus === 'passed' || rawStatus === 'expected') return 'passed';
  if (rawStatus === 'flaky') return 'flaky';
  if (rawStatus === 'failed' || rawStatus === 'unexpected') {
    const expectedStatus = dget(test, 'expectedStatus', 'passed');
    const recovered = testResults.some(
      (r) => dget(r, 'status', undefined) === expectedStatus,
    );
    return recovered ? 'flaky' : 'failed';
  }
  return 'failed';
}

/** Totals over parsed results; an empty list is the all-zero report. */
function summarize(results) {
  const count = (status) => results.filter((r) => r.status === status).length;
  return ReportData({
    total: results.length,
    passed: count('passed'),
    failed: count('failed'),
    flaky: count('flaky'),
    skipped: count('skipped'),
    unknown: count('unknown'),
    duration_ms: results.reduce((acc, r) => acc + (r.duration_ms || 0), 0),
    results,
  });
}

/** How many tests ran: every one neither skipped nor of unknown status. */
export function executedCount(data) {
  return data.total - data.skipped - data.unknown;
}

/**
 * Why the run abstained (no test executed), or null when it did not. The one
 * answer the exit code and both reports share (#2074).
 */
export function abstentionReason(data) {
  return executedCount(data) > 0 ? null : nothingRan(data);
}

/** Parse a Playwright JSON results file into a full ReportData. */
export function parseResults(resultsPath) {
  if (!fs.existsSync(resultsPath)) return summarize([]);

  let text = fs.readFileSync(resultsPath, 'utf8');
  const braceAt = text.indexOf('{');
  if (braceAt > 0) text = text.slice(braceAt);

  let data;
  try {
    data = JSON.parse(text);
  } catch (exc) {
    // Node 22's message quotes the bytes it failed on (#1965).
    throw new Error(`results file is ${jsonErrorReason(exc)}`);
  }

  if (!isObject(data)) {
    throw new Error("results file's top-level value must be an object");
  }

  const results = [];
  try {
    for (const suite of asItems(data.suites)) {
      processSuite(suite, results, '', '');
    }
  } catch (exc) {
    if (exc instanceof TypeError) {
      throw new Error(
        `results file has an unexpected structure: ${systemErrorReason(exc)}`,
      );
    }
    throw exc;
  }

  return summarize(results);
}

function processSuite(suite, results, parentPath, suiteFile) {
  const suiteTitle = dget(suite, 'title', '');
  const suitePath = parentPath ? `${parentPath} > ${suiteTitle}` : suiteTitle;
  const currentFile = dget(suite, 'file', undefined) || suiteFile;

  for (const child of asItems(dget(suite, 'suites', []))) {
    processSuite(child, results, suitePath, currentFile);
  }

  for (const spec of asItems(dget(suite, 'specs', []))) {
    const specTitle = dget(spec, 'title', '');
    const specPath = `${suitePath} > ${specTitle}`;
    const specLocation = dget(spec, 'location', undefined) || {};
    for (const test of asItems(dget(spec, 'tests', []))) {
      const rawTestTitle = dget(test, 'title', null);
      const testLocation = dget(test, 'location', undefined) || {};
      const testResults = asItems(dget(test, 'results', undefined));
      const rawStatus = dget(test, 'status', 'unknown');

      const status = classify(rawStatus, testResults, test);

      let error = null;
      let duration = null;
      if (testResults.length) {
        const last = testResults[testResults.length - 1];
        duration = dget(last, 'duration', null);
        if (status === 'failed') {
          const err = dget(last, 'error', undefined) || {};
          error = dget(err, 'message', null);
          if (error === null || error === undefined) {
            const errs = dget(last, 'errors', undefined) || [];
            if (errs.length) error = dget(errs[0], 'message', null);
          }
        }
      }

      const title =
        rawTestTitle && rawTestTitle !== specTitle
          ? `${specPath} > ${rawTestTitle}`
          : specPath;

      const testLine = dget(testLocation, 'line', null);
      const line =
        testLine !== null && testLine !== undefined
          ? testLine
          : dget(specLocation, 'line', null);

      results.push(
        TestResult({
          title,
          status,
          file:
            dget(testLocation, 'file', undefined) ||
            dget(specLocation, 'file', undefined) ||
            currentFile ||
            null,
          line,
          duration_ms: duration,
          error,
        }),
      );
    }
  }
}
