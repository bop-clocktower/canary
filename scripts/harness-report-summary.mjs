#!/usr/bin/env node
// Human-readable summary of a `harness ci check --json` report (#588).
//
// The report is ~162 KB and TWO independent truncations kept anyone from
// reading it in CI:
//
//   1. The Actions log stops at 60 KB, mid-token, with no marker.
//   2. Node's stdout is ASYNC when it is a pipe, so `process.exit()` drops
//      whatever is still buffered — ~64 KB in practice. Redirecting to a file
//      makes the fd synchronous, which is why `harness.yml` now writes
//      `harness-report.json` instead of piping.
//
// On PR #584 the first cut landed after check four of nine. The log showed
// `pass/pass/warn/warn` and zero error-severity findings on a job that exited
// 1; the real cause, `arch: fail`, was past the cut. A failing job whose log
// reads "nothing failed" is a false green wearing a byte limit.
//
// This prints the part a human needs — every check, its status, and every
// error-severity issue — small enough that no limit can reach it. The full
// report is uploaded as an artifact for everything else.
//
// Warning-severity detail IS capped, because 139 "undocumented file" lines
// help nobody. The cap always states its remainder: a silent cap is the bug
// this script closes, so reproducing it at a smaller scale would be worse
// than not summarising at all.
//
// Exit codes follow the repo's gate convention (#508):
//   0 = summarised. What the CI report itself said does not change this —
//       `harness ci check` gates its own failures (metric regressions among
//       them), and a second failure here would only obscure which step is
//       authoritative. Pre-existing threshold violations the baseline records
//       (accepted debt, printed as a plain line, #1208) and violations an
//       allowance covers also exit 0. So does an arch failure that neither
//       explains, but that one keeps its ::warning.
//   1 = NEW ARCH VIOLATION (#968) — the `--arch` detail report lists at least
//       one entry in `newViolations`. `harness ci check` prints these as
//       warnings and exits 0, so without this exit NOTHING gated them: PR #959
//       merged `ts/src/history` at 2,013 lines (threshold 1,800) on a green
//       required check whose own summary said "REGRESSION … Fix the code".
//       Allowances cannot hide a real one by accident: `check-arch` removes an
//       allowance's `violationIds` from `newViolations` before emitting JSON.
//       Takes precedence over exit 3, because a known failure is the more
//       actionable of the two.
//   2 = usage error
//   3 = ABSTENTION — the report is missing, truncated, or has zero checks,
//       so this script verified nothing. That is precisely the #588 condition
//       returning, so it is reported loudly rather than passing quietly.
//       ALSO returned when the `traceability` check reports on a denominator
//       this script cannot see (below), and when an `--arch` report WAS
//       supplied but is unreadable or lacks `newViolations` — now that this
//       script gates new violations, a crashed `check-arch` must not read as
//       "none new". And when `--arch` WAS passed but the CI report has no
//       `arch` check entry at all (#1369): the arch verdict was asked for and
//       the report holds none, so a skipped or unrun arch check cannot read as
//       green. A new violation in the supplied detail report still exits 1
//       there, per the precedence above. Without `--arch` a missing entry
//       stays exit 0 — nothing was requested.
//
// The `traceability` check gets the same treatment, for a harder reason. It is
// a pure function of `.harness/graph/graph.json`, which is gitignored and
// untracked, and upstream renders an unloadable graph as an empty issue list —
// which the reporter prints as `pass`. So on a bare `actions/checkout` the CI
// report said `traceability pass, 0 issues` having read ZERO requirements, on
// every run the check has ever made. `pass` on nothing is the exact false
// green the rest of this file exists to close, and unlike `arch` it was not
// even failing to draw attention. `--traceability <harness traceability --json>`
// supplies the missing denominator; without it, or with a report showing zero
// requirements, this script ABSTAINS (exit 3) rather than reprinting `pass`.
//
// The `arch` check gets one extra section (#626). Its entry in the report is
// `{name, status, issues: [], durationMs}` with zero error-severity issues
// whether it failed on a NEW violation or on something the change did not
// add — two states wanting opposite responses, indistinguishable
// here. `--arch <check-arch --json>` supplies the missing split; without it, a
// failing arch check says so rather than looking like an ordinary red.
//
//   node scripts/harness-report-summary.mjs [path] [--arch arch-report.json]
//                                    [--traceability traceability-report.json]
//                                           (default harness-report.json)
import { appendFileSync, readFileSync } from 'node:fs';

import {
  archAnnotations,
  archVerdictLines,
  classifyArchReport,
  loadArchReport,
} from './arch-verdict.mjs';
import { annotation, fence, logLine } from './lib/workflow-command.mjs';
import {
  classifyTraceabilityReport,
  loadTraceabilityReport,
  traceabilityAnnotations,
  traceabilityVerdictLines,
} from './traceability-verdict.mjs';

/** Warning/info issues shown per check before the remainder is summarised. */
const WARN_DETAIL_CAP = 10;

const STATUS_ORDER = { fail: 0, warn: 1, skip: 2, pass: 3 };

function abstain(message) {
  console.log(
    annotation('error', { title: 'Harness summary unavailable' }, message),
  );
  console.error(`ABSTAINED: ${logLine(message)}`);
  process.exit(3);
}

/** Reads and parses the report, abstaining on every unreadable shape. */
function loadReport(path) {
  let raw;
  try {
    raw = readFileSync(path, 'utf-8');
  } catch (error) {
    abstain(`cannot read ${path}: ${error.message}`);
  }
  let report;
  try {
    report = JSON.parse(raw);
  } catch (error) {
    // The overwhelmingly likely cause is a truncated write, which is the
    // failure mode this whole script exists for — so name it, rather than
    // reporting a bare SyntaxError nobody can act on.
    abstain(
      `${path} is not parseable JSON (${raw.length} bytes) — likely truncated: ${error.message}`,
    );
  }
  if (!Array.isArray(report?.checks)) {
    abstain(`${path} carries no checks array — nothing was summarised`);
  }
  if (report.checks.length === 0) {
    abstain(`${path} reports zero checks; zero checks verified is not a pass`);
  }
  return report;
}

function issuesBySeverity(check) {
  const issues = Array.isArray(check.issues) ? check.issues : [];
  return {
    errors: issues.filter((i) => i.severity === 'error'),
    rest: issues.filter((i) => i.severity !== 'error'),
    total: issues.length,
  };
}

/** An issue's message and location, both repository text, flattened (#1958). */
function issueText(issue) {
  if (!issue.file) return logLine(issue.message);
  const at = issue.line ? `${issue.file}:${issue.line}` : issue.file;
  return `${logLine(issue.message)} (${logLine(at)})`;
}

/** One fixed-width line per check — the part #584's log never got to. */
function checkLine(check) {
  const status = logLine(check.status).padEnd(5);
  const name = logLine(check.name).padEnd(14);
  const count = `${issuesBySeverity(check).total} issue(s)`.padEnd(12);
  return `  ${status} ${name} ${count} ${orUnknown(check.durationMs)}ms`;
}

/**
 * A count the report did not carry prints as `?`, never as a fabricated 0. One
 * it did carry is still report text, so it is flattened like the rest.
 */
function orUnknown(value) {
  return logLine(value ?? '?');
}

function headline(report) {
  const s = report.summary ?? {};
  const counts = [
    `${orUnknown(s.passed)} passed`,
    `${orUnknown(s.failed)} failed`,
    `${orUnknown(s.warnings)} warning(s)`,
    `${orUnknown(s.skipped)} skipped`,
  ].join(', ');
  return `harness ci check — ${report.checks.length} check(s): ${counts} (exit ${orUnknown(report.exitCode)})`;
}

/** Detail lines for one check: every error, then capped warnings. */
function detailFor(check) {
  const { errors, rest, total } = issuesBySeverity(check);
  if (total === 0) return [];
  const lines = [`${logLine(check.name)} — ${total} issue(s):`];
  // Errors are never capped: an unshown error is the #588 defect exactly.
  for (const issue of errors) {
    lines.push(`  error  ${issueText(issue)}`);
  }
  for (const issue of rest.slice(0, WARN_DETAIL_CAP)) {
    lines.push(`  ${logLine(issue.severity)}  ${issueText(issue)}`);
  }
  const hidden = rest.length - WARN_DETAIL_CAP;
  if (hidden > 0) {
    lines.push(`  … +${hidden} more — see the harness-report artifact`);
  }
  return lines;
}

function annotations(report) {
  const lines = [];
  for (const check of report.checks) {
    for (const issue of issuesBySeverity(check).errors) {
      const title = `harness ${check.name}`;
      lines.push(annotation('error', { title }, issueText(issue)));
    }
  }
  return lines;
}

/**
 * The arch section (#626): which of the two indistinguishable failures is it?
 *
 * A missing or unreadable detail report is reported, never skipped — "the arch
 * check is red and I cannot tell you why" is the finding, and a silent omission
 * would leave the reader exactly where #626 found them.
 */
function archSection(report, archPath) {
  const check = report.checks.find((c) => c.name === 'arch');
  if (!check) return missingArchSection(report, archPath);
  const failing = check.status === 'fail' || check.status === 'warn';

  if (archPath === undefined) {
    if (!failing) return { lines: [], annotations: [], exitCode: 0 };
    const message =
      'arch — CANNOT DISAMBIGUATE: no `harness check-arch --json` report was supplied, ' +
      'so a new violation and accepted debt are indistinguishable here. Re-run with ' +
      '`--arch <report>`, or run `harness check-arch --json` locally and read `newViolations`.';
    // No detail report was asked for, so there is nothing to abstain on — the
    // local and test invocations that omit `--arch` keep their exit 0.
    return {
      lines: [message],
      annotations: [annotation('error', { title: 'harness arch' }, message)],
      exitCode: 0,
    };
  }

  const loaded = loadArchReport(archPath);
  const verdict = loaded.ok
    ? classifyArchReport(loaded.report, check.status)
    : { verdict: 'unknown', reason: loaded.reason };
  if (verdict.verdict === 'unknown') {
    const message = `arch — CANNOT DISAMBIGUATE: ${logLine(verdict.reason)}. Run \`harness check-arch --json\` and read \`newViolations\`.`;
    return {
      lines: [message],
      annotations: [annotation('error', { title: 'harness arch' }, message)],
      exitCode: 3,
    };
  }
  // Only NEW violations block here (#968). A metric regression is already
  // gated by `harness ci check`; failing on it twice would blur which step
  // owns it.
  return {
    lines: archVerdictLines(verdict),
    annotations: archAnnotations(verdict),
    exitCode: verdict.newCount > 0 ? 1 : 0,
  };
}

/**
 * `--arch` was passed but the CI report has no `arch` entry (#1369).
 *
 * The caller asked for an arch verdict and the report holds none, so this is an
 * abstention (exit 3), not a quiet pass. The supplied detail report is still
 * read: a new violation in it is a known failure, and exit 1 outranks exit 3
 * here as everywhere else in this file. Without `--arch`, nothing was asked
 * for and the section stays silent.
 */
function missingArchSection(report, archPath) {
  if (archPath === undefined)
    return { lines: [], annotations: [], exitCode: 0 };
  const message =
    `arch — RESULT MISSING: \`--arch\` was requested but the CI report has no \`arch\` check entry ` +
    `(${report.checks.length} check(s) present), so the arch result was not verified. ` +
    'A skipped or unrun arch check is an abstention, not a pass.';
  const missing = {
    lines: [message],
    annotations: [annotation('error', { title: 'harness arch' }, message)],
  };
  const loaded = loadArchReport(archPath);
  const verdict = loaded.ok ? classifyArchReport(loaded.report) : undefined;
  if (verdict === undefined || verdict.verdict === 'unknown') {
    return { ...missing, exitCode: 3 };
  }
  return {
    lines: [...missing.lines, ...archVerdictLines(verdict)],
    annotations: [...missing.annotations, ...archAnnotations(verdict)],
    exitCode: verdict.newCount > 0 ? 1 : 3,
  };
}

/**
 * The traceability section: what was the denominator?
 *
 * Unlike `archSection`, this fires whatever the check's status is. A failing
 * `arch` at least announces itself; a `traceability` entry reading `pass` over
 * zero requirements announces the opposite of what happened, and has done on
 * every CI run since the check was enabled. So the absence of a detail report
 * is a finding here even — especially — when the CI report says everything is
 * fine.
 *
 * `abstained` is returned rather than exiting inline so the rest of the summary
 * still renders. Costing the reader the report to deliver a verdict about the
 * report is the #588 trade, in the other direction.
 */
function traceabilitySection(report, tracePath) {
  const check = report.checks.find((c) => c.name === 'traceability');
  if (!check) return { lines: [], annotations: [], abstained: false };

  if (tracePath === undefined) {
    const message =
      'traceability — CANNOT VERIFY: no `harness traceability --json` report was supplied, so the ' +
      'number of requirements behind this status is unknown. The check reads .harness/graph/graph.json, ' +
      'which is gitignored and untracked, and renders a missing graph as `pass` over zero requirements. ' +
      'Re-run with `--traceability <report>` after `harness graph scan`.';
    return {
      lines: [message],
      annotations: [
        annotation('error', { title: 'harness traceability' }, message),
      ],
      abstained: true,
    };
  }

  const loaded = loadTraceabilityReport(tracePath);
  const verdict = loaded.ok
    ? classifyTraceabilityReport(loaded.report)
    : {
        verdict: 'unknown',
        reason: loaded.reason,
        specs: 0,
        requirements: 0,
        codeTraced: 0,
        testTraced: 0,
        untraced: [],
      };
  return {
    lines: traceabilityVerdictLines(verdict),
    annotations: traceabilityAnnotations(verdict),
    abstained: verdict.verdict !== 'measured',
  };
}

function render(report) {
  const ordered = [...report.checks].sort(
    (a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9),
  );
  const lines = [headline(report), '', ...ordered.map(checkLine)];
  for (const check of ordered) {
    const detail = detailFor(check);
    if (detail.length > 0) lines.push('', ...detail);
  }
  return lines;
}

/**
 * Mirrors the summary into the job summary panel. Best-effort on purpose: a
 * missing or unwritable `GITHUB_STEP_SUMMARY` must not cost the stdout
 * summary, which is the copy that actually closes #588.
 */
function writeStepSummary(lines) {
  const path = process.env.GITHUB_STEP_SUMMARY;
  if (!path) return;
  const body = ['## Harness checks', '', ...fence(lines, 'text'), ''];
  try {
    appendFileSync(path, `${body.join('\n')}\n`, 'utf-8');
  } catch (error) {
    const title = 'Step summary unavailable';
    const why = `${error.message} (stdout summary is unaffected)`;
    console.log(annotation('warning', { title }, why));
  }
}

/**
 * `[report.json] [--arch arch.json] [--traceability trace.json]`, in any order.
 */
function parseArgs(argv) {
  const positional = [];
  const paths = {};
  const options = { '--arch': 'arch', '--traceability': 'traceability' };
  for (let i = 0; i < argv.length; i++) {
    const key = options[argv[i]];
    if (key !== undefined) {
      paths[key] = argv[++i];
      if (paths[key] === undefined)
        return { usage: `${argv[i - 1]} needs a path` };
    } else if (argv[i].startsWith('-')) {
      return { usage: `unknown option ${argv[i]}` };
    } else {
      positional.push(argv[i]);
    }
  }
  return {
    path: positional[0] ?? 'harness-report.json',
    arch: paths.arch,
    traceability: paths.traceability,
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.usage !== undefined) {
    console.error(
      `harness-report-summary.mjs: ${args.usage}\nusage: harness-report-summary.mjs [report.json] [--arch arch-report.json]`,
    );
    process.exit(2);
  }
  const report = loadReport(args.path);
  const arch = archSection(report, args.arch);
  const trace = traceabilitySection(report, args.traceability);
  const lines = [...render(report)];
  if (arch.lines.length > 0) lines.push('', ...arch.lines);
  if (trace.lines.length > 0) lines.push('', ...trace.lines);
  for (const line of lines) console.log(line);
  for (const line of [
    ...annotations(report),
    ...arch.annotations,
    ...trace.annotations,
  ]) {
    console.log(line);
  }
  writeStepSummary(lines);
  // Last, so the summary above is delivered in full first.
  process.exit(exitCodeFor(arch, trace));
}

/**
 * A new arch violation (1) outranks an abstention (3): both fail the job, and
 * the known failure is the one a reader can act on. A traceability status
 * reported over an unknown denominator is this script failing to verify a
 * check, which is exit 3, as is a supplied arch report it could not read, and
 * a requested arch result the CI report does not contain (#1369).
 */
function exitCodeFor(arch, trace) {
  if (arch.exitCode === 1) return 1;
  return trace.abstained ? 3 : arch.exitCode;
}

main();
