// results -- what the trial run said about each lifted test.
//
// Reads a Playwright JSON reporter document (the shape `--reporter=json`
// writes: suites -> specs -> tests -> results) or a JUnit XML file (pytest's
// `--junitxml`, and most other runners), and reduces it to one outcome per
// test case:
//
//   pass    every attempt that counted passed
//   fail    it failed (Playwright `unexpected`, JUnit <failure>/<error>)
//   flaky   it failed and then passed on retry (Playwright `flaky`)
//   skipped it did not run -- still switched off by something else
//
// match.mjs decides which of these cases belong to a lifted row.

import fs from 'node:fs';
import path from 'node:path';

import { junitTestcases } from '../../../lib/junit-cases.mjs';
import { dropScratch, scratchDir } from './git.mjs';

/**
 * @typedef {{file: string, titlePath: string[], outcome: string,
 *            classname?: string, repeated?: boolean, doc?: number}} Case
 *   `doc` numbers the document the case came from.
 */

// Null-prototype, so a status named like an Object.prototype key is not an outcome.
const PW_OUTCOME = Object.assign(Object.create(null), {
  expected: 'pass',
  unexpected: 'fail',
  flaky: 'flaky',
  skipped: 'skipped',
});

/** One Playwright test's outcome; an unknown status falls back to its attempts. */
function pwOutcome(t) {
  if (PW_OUTCOME[t.status]) return PW_OUTCOME[t.status];
  return (t.results ?? []).some((r) => r.status === 'passed') ? 'pass' : 'fail';
}

/** The cases one Playwright spec contributes. */
function specCases(spec, titles, file) {
  const where = spec.file ?? file ?? '';
  return (spec.tests ?? []).map((t) => ({
    file: where,
    titlePath: [...titles, spec.title],
    outcome: pwOutcome(t),
  }));
}

/** A suite and everything under it. The file-level suite's title is its path, not a describe. */
function suiteCases(suite, trail, file) {
  const here = suite.file ?? file;
  const titles =
    suite.title && suite.title !== here ? [...trail, suite.title] : trail;
  const own = (suite.specs ?? []).flatMap((spec) =>
    specCases(spec, titles, here),
  );
  const nested = (suite.suites ?? []).flatMap((child) =>
    suiteCases(child, titles, here),
  );
  return [...own, ...nested];
}

/**
 * Flatten a Playwright JSON report into cases.
 * @returns {Case[]}
 */
export function playwrightCases(doc) {
  return (doc.suites ?? []).flatMap((s) => suiteCases(s, [], s.file));
}

/**
 * A JUnit case's outcome. A case that failed and then passed on retry carries
 * surefire's <flakyFailure>/<flakyError> or pytest-rerunfailures' <rerun>
 * (also <rerunFailure>/<rerunError>) and no <failure>: that is a flake, and a
 * retry pass is not a fix.
 */
function junitOutcome(body) {
  if (/<(?:failure|error)\b/.test(body)) return 'fail';
  if (/<(?:flaky|rerun)(?:Failure|Error)?\b/.test(body)) return 'flaky';
  return /<skipped\b/.test(body) ? 'skipped' : 'pass';
}

/**
 * Flatten a JUnit XML document into cases. `file` is '' when the report names
 * none (pytest's default); match.mjs reads `classname` instead. `repeated`
 * marks a test one <testsuite> reports more than once.
 * @returns {Case[]}
 */
export function junitCases(xml) {
  const found = junitTestcases(xml);
  const keyOf = (t) => JSON.stringify([t.suite, t.file, t.classname, t.name]);
  const count = new Map();
  for (const t of found) count.set(keyOf(t), (count.get(keyOf(t)) ?? 0) + 1);
  return found.map((t) => ({
    file: t.file,
    classname: t.classname,
    titlePath: [t.classname, t.name].filter(Boolean),
    repeated: count.get(keyOf(t)) > 1,
    outcome: junitOutcome(t.body),
  }));
}

/** The cases in one document, or null when it is not a results document. */
function documentCases(file) {
  const text = fs.readFileSync(file, 'utf8');
  if (file.endsWith('.xml'))
    return text.includes('<testcase') ? junitCases(text) : null;
  try {
    const doc = JSON.parse(text);
    return Array.isArray(doc?.suites) ? playwrightCases(doc) : null;
  } catch {
    return null;
  }
}

/** Read every result document under `p` (a file or a directory). */
export function readCases(p) {
  const files = fs.statSync(p).isDirectory()
    ? fs.readdirSync(p, { recursive: true }).map((f) => path.join(p, String(f)))
    : [p];
  const cases = [];
  const read = [];
  for (const f of files.filter((x) => /\.(json|xml)$/.test(x))) {
    const found = documentCases(f);
    if (!found) continue;
    cases.push(...found.map((c) => ({ ...c, doc: read.length })));
    read.push(f);
  }
  return { cases, read };
}

/**
 * Fetch the trial run's result files: the newest COMPLETED run on the trial
 * commit, artifact `artifact`. Returns { dir } or { why } -- a run still in
 * progress, or one that uploaded no such artifact, is an abstention.
 */
export function downloadResults(
  run,
  { repo, headRefName, headRefOid, artifact },
) {
  const fields = 'databaseId,headSha,status,conclusion';
  const list = run(
    'gh',
    ['run', 'list', '--branch', headRefName, '--json', fields, '--limit', '20'],
    { cwd: repo },
  );
  if (list.status !== 0)
    return { why: `gh run list failed: ${(list.stderr || '').trim()}` };
  let listed;
  try {
    listed = JSON.parse(list.stdout || '[]');
  } catch (exc) {
    return { why: `gh run list returned unparseable JSON: ${exc.message}` };
  }
  if (!Array.isArray(listed))
    return { why: 'gh run list returned JSON that is not a list of runs' };
  const runs = listed.filter((r) => r.headSha === headRefOid);
  const sha = headRefOid.slice(0, 7);
  if (!runs.length) return { why: `no CI run on the trial commit ${sha} yet` };
  const done = runs.find((r) => r.status === 'completed');
  if (!done) return { why: `CI on the trial commit ${sha} has not finished` };
  const dir = scratchDir('unquarantine-results-');
  const dl = run(
    'gh',
    ['run', 'download', String(done.databaseId), '-n', artifact, '-D', dir],
    { cwd: repo },
  );
  if (dl.status !== 0) {
    dropScratch(dir);
    return {
      why: `run ${done.databaseId} has no artifact "${artifact}": ${(dl.stderr || '').trim()}`,
    };
  }
  // A copy of CI results: the caller calls `drop` when done, on failure too.
  return { dir, drop: () => dropScratch(dir) };
}
