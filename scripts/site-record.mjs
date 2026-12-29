#!/usr/bin/env node
// Record one suite's report into the QA site's history (#1151, criterion 22).
//
//   node scripts/site-record.mjs <reports>/<suite>.<json|xml> <history.jsonl>
//
// `canary history record` stores what a report says. A suite can break in ways
// its report does not show: every file fails to load, one file does, or a
// timeout cuts the report off. The site would then show an older green run, or
// a green one for today. So a suite that exited nonzero (`<suite>.exit` beside
// the report) with no failed test on record, or whose report cannot be
// recorded, gets one failed run that says so.
//
// Each run is labelled with what its suite ran against, except that failed run:
// no test ran in it.
//
// A suite with no report at all is skipped: its last run ages on the page.
//
// Exit 0 recorded or skipped, 1 the history could not be written, 2 usage.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';

import { annotation } from './lib/workflow-command.mjs';

const CANARY = join(import.meta.dirname, '..', 'ts', 'bin', 'canary.js');

/**
 * What each suite ran against (ADR 0057): a claim by us, checked against the
 * suites' code. A suite missing here is recorded without a label, and the page
 * calls it unknown. None is `live`; each one replaces or stands in for something.
 */
const RAN_AGAINST = {
  // Unit tests. Some replace the file system, a child process or `fetch`.
  'ts-engine': 'mocked',
  skills: 'mocked',
  reporter: 'mocked',
  // The real skills in a real browser, against a small shop and a file server
  // the tests start themselves.
  'skills-e2e': 'fake-backend',
};
const WORKFLOW = '.github/workflows/site-deploy.yml';

const warn = (text) =>
  console.log(annotation('warning', { title: 'QA site' }, text));
const textOf = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');

function record(report, suite, history, extra = []) {
  const args = ['history', 'record', report, '--suite', suite];
  const r = spawnSync(
    process.execPath,
    [CANARY, ...args, '--path', history, ...extra],
    { stdio: 'inherit' },
  );
  return r.status === 0;
}

const labelArgs = (suite) =>
  RAN_AGAINST[suite] ? ['--ran-against', RAN_AGAINST[suite]] : [];

/** Failed tests in the run stored last. */
const lastFailed = (history) =>
  JSON.parse(textOf(history).trimEnd().split('\n').at(-1)).failed;

/** One failed run in place of a report that does not show the failure. */
function recordBroken(report, suite, history) {
  const file = `${report}.broken.xml`;
  writeFileSync(
    file,
    `<testsuites><testcase name="${suite} did not finish" file="${WORKFLOW}" time="0"><failure/></testcase></testsuites>\n`,
  );
  const id = `${suite}-broken-${process.env.GITHUB_RUN_ID ?? Date.now()}`;
  return record(file, suite, history, ['--run-id', id]);
}

function main([report, history]) {
  if (!report || !history) {
    console.error('usage: site-record.mjs <report> <history.jsonl>');
    return 2;
  }
  const suite = basename(report, extname(report));
  if (!existsSync(report) || statSync(report).size === 0) {
    warn(`${suite} wrote no report; its last run will age on the page`);
    return 0;
  }
  const exit = textOf(join(report, '..', `${suite}.exit`)).trim() || '0';
  const stored = record(report, suite, history, labelArgs(suite));
  if (stored && (exit === '0' || lastFailed(history) > 0)) return 0;
  warn(
    `${suite} exited ${exit} and its report does not show why; recorded as failed`,
  );
  return recordBroken(report, suite, history) ? 0 : 1;
}

process.exitCode = main(process.argv.slice(2));
