#!/usr/bin/env node
// canary-blackhawk -- temporal-dependency linter for test files.
//
// Statically flags tests that depend on wall-clock time, a real delay, or the
// local timezone: the ones that pass all day and fail at midnight, across a DST
// boundary, or on Feb 29.
//
//   <paths>    files or directories to scan (default: the current directory).
//   --json     emit machine-readable findings instead of human text.
//   --strict   exit 1 when there are findings (default is advisory: exit 0).
//   --baseline FILE / --update-baseline FILE [--allow-growth]
//              ratchet mode (#1322): fail only on findings FILE does not hold.
//
// Tier-0 deterministic analysis -- no LLM, no network, no secrets, no
// dependency on any other skill.
//
// Invoked via `canary skills run canary-blackhawk -- [paths] [--json] [--strict]`.

import fs from 'node:fs';
import { scanPaths, toJson } from './scanner.mjs';
import { RULES } from './rules.mjs';
import {
  createParser,
  formatUsageError,
  EXIT_USAGE,
  logJson,
  logNote,
  logText,
} from '../../../lib/parse-args.mjs';
import { isMain } from '../../../lib/is-main.mjs';
import * as baseline from '../../../lib/scan-baseline-run.mjs';
import { unreadableNote } from '../../../lib/source-walk.mjs';

export const SCHEMA_VERSION = 1;

const PREFIX = 'canary-blackhawk:';

// --- no-silent-abstention (#508 D2, skill-CLI convention half) ---------------
//
// Skill CLIs are deliberately self-contained -- no engine import, no shared
// module -- so they cannot call `gateOutcome`. They honour the doctrine by
// CONVENTION instead, emitting the same greppable line the engine helper does.
// The skill-layer conformance registry (agents/skills/test/gate-conformance.
// test.ts) is what holds them to it: a row whose fixture collapses the
// denominator and asserts the loud outcome.
//
// U+26A0 / U+2014 are written as escapes so this source stays ASCII, matching
// ts/src/core/gate-result.ts.
const ABSTAINED_LINE =
  '\u{26A0} Abstained \u{2014} verified zero items; this is not a pass.';

// The rules block is GENERATED from RULES, never hand-typed: a new rule shows
// up in --help the moment it is registered, so the help text cannot drift
// behind the linter as rules are added.
const USAGE =
  'usage: canary-blackhawk [-h] [--json] [--strict] [--baseline FILE]\n' +
  '                        [--update-baseline FILE [--allow-growth]] [--]\n' +
  '                        [path ...]\n' +
  '\n' +
  'Temporal-dependency linter for test files: flags tests that depend on the\n' +
  'wall clock, a real delay, or the local timezone.\n' +
  '\n' +
  'positional arguments:\n' +
  '  path        files or directories to scan (default: the current directory)\n' +
  '\n' +
  'options:\n' +
  '  -h, --help  show this help message and exit\n' +
  '  --json      emit machine-readable findings instead of human text\n' +
  '  --strict    exit 1 when there are findings (default is advisory: exit 0)\n' +
  '\n' +
  '\n' +
  baseline.BASELINE_HELP +
  '\n\n' +
  'rules:\n' +
  RULES.map((r) => `  ${r.ruleId} (${r.severity})`).join('\n');

function summary(result) {
  const bySeverity = {};
  for (const f of result.findings) {
    bySeverity[f.severity] = (bySeverity[f.severity] || 0) + 1;
  }
  return {
    files_scanned: result.filesScanned,
    findings: result.findings.length,
    by_severity: bySeverity,
    suppressed: result.suppressed ?? 0,
    skipped_nested_repos: result.nestedRepos ?? [],
    unreadable_files: result.unreadable ?? [],
  };
}

// What the total leaves out: inline-ignored lines, and files it can't read.
function leftOutNote(result) {
  const n = result.suppressed ?? 0;
  const ignored = n ? `\n${n} suppressed (inline blackhawk-ignore).` : '';
  return ignored + unreadableNote(result);
}

function renderText(result) {
  const count = result.findings.length;
  const files = result.filesScanned;
  const fp = files === 1 ? '' : 's';
  // #508: zero findings over zero scanned files is an ABSENT result, not a
  // clean one. Findings outrank abstention (a finding proves a file was read),
  // so this is checked only on the no-findings path.
  if (!count && !files) {
    return (
      `${ABSTAINED_LINE} No file matched the given paths, so there is ` +
      'nothing to report. Point at a directory that holds test files, or ' +
      'pass a file directly.' +
      leftOutNote(result)
    );
  }
  if (!count) {
    return (
      `No temporal-dependency findings (${files} file${fp} scanned).` +
      leftOutNote(result)
    );
  }
  const sp = count === 1 ? '' : 's';
  const lines = [
    `${count} temporal-dependency finding${sp} in ${files} file${fp}:`,
    '',
  ];
  for (const f of result.findings) {
    const file = baseline.oneLine(f.file); // #2042: a path is one line
    lines.push(`  ${file}:${f.line}  [${f.severity}] ${f.ruleId}`);
    lines.push(`      ${f.snippet}`);
    lines.push(`      why: ${f.why}`);
  }
  lines.push('');
  lines.push(
    'Advisory by default. Re-run with --strict to fail the step on findings.',
  );
  return lines.join('\n') + leftOutNote(result);
}

/**
 * blackhawk takes paths, so it gets the `--` end-of-options terminator (a file
 * literally named `--json` stays reachable) and treats a lone `-` as a
 * positional, as argparse does. The four shared invariants live in the shared
 * parser (#479).
 */
export const CLI_SPEC = {
  prog: 'canary-blackhawk',
  booleans: {
    '--json': 'json',
    '--strict': 'strict',
    ...baseline.BASELINE_FLAGS.booleans,
  },
  values: baseline.BASELINE_FLAGS.values,
  positionals: { key: 'paths', defaults: ['.'] },
};

const parseArgs = createParser(CLI_SPEC);

function emit(opts, result, bl) {
  if (!opts.json) {
    console.log(logText(baseline.withBaselineText(renderText(result), bl)));
    return;
  }
  const payload = {
    schema_version: SCHEMA_VERSION,
    findings: result.findings.map(toJson),
    summary: summary(result),
    ...(bl && { baseline: baseline.baselineJson(bl) }),
  };
  console.log(logJson(JSON.stringify(payload, null, 2)));
}

function exitCodeFor(opts, result, bl) {
  // Ratchet mode owns the exit code: 0 / 1 new / 3 abstained (#1322).
  if (bl) return bl.exitCode;
  // Advisory by default (D3). Under --strict the CLI carries an exit-code
  // contract, so a collapsed denominator inherits EXIT_ABSTAINED (3) -- distinct
  // from 1 ("found something real"), so CI can tell them apart.
  if (opts.strict && !result.filesScanned) return 3;
  return opts.strict && result.findings.length ? 1 : 0;
}

export function main(argv = []) {
  const parsed = parseArgs(argv);
  const { positionals: paths, opts, help } = parsed;
  const error = parsed.error ?? baseline.baselineFlagError(opts);

  // Usage and parse errors resolve before any filesystem work, so `--help`
  // never reports a missing path and a typo never half-runs a scan.
  if (help) {
    console.log(USAGE);
    return 0;
  }
  if (error) {
    console.error(formatUsageError(CLI_SPEC.prog, error));
    return EXIT_USAGE;
  }

  for (const entry of paths) {
    if (!fs.existsSync(entry)) {
      console.error(logNote(`${PREFIX} path not found: ${entry}`));
      // A missing path is a usage error, not a finding (#955).
      return EXIT_USAGE;
    }
  }

  const result = scanPaths(paths);
  const bl = baseline.skillBaseline(CLI_SPEC.prog, opts, result);
  if (bl?.error) {
    console.error(logNote(`${PREFIX} ${baseline.oneLine(bl.error)}`));
    return EXIT_USAGE;
  }
  emit(opts, result, bl);
  return exitCodeFor(opts, result, bl);
}

// Direct execution (the skill runner execs this file via its shebang).
//
// `process.exitCode`, not `process.exit()`: a large `--json` payload exceeds
// the pipe buffer, and `process.exit` tears the process down mid-write, leaving
// truncated JSON that still exits 0 (#791).
if (isMain(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
