#!/usr/bin/env node
// Classifies a `harness check-arch --json` report into the ONE thing a reader
// actually needs from it: is this failure mine, or is it the ratchet? (#626)
//
// Two harness commands read the same architecture data and disagree, both
// correctly:
//
//   harness check-arch      -> absolute count. 28 issues, exit 1.
//   harness ci check --json -> the ratchet delta. {"name":"arch","status":
//                              "pass","issues":[]}, exit 0.
//
// The `arch` entry in the CI report is `{name, status, issues, durationMs}`
// and carries ZERO error-severity issues whether the failure is a genuine new
// violation or a stale baseline. So a red `arch` looks identical in the two
// cases that want opposite responses:
//
//   new violations introduced by the diff  -> fix the code
//   pre-existing debt, already recorded    -> nothing; it is accepted (#1208)
//
// That misreading happened three times in one day (#584, #598, #621). The
// distinguishing data exists — `check-arch --json` has `newViolations`,
// `preExisting` and `regressions` — it just never reaches the reader. This
// module is the single place that reads those fields, shared by the CI
// summariser (`harness-report-summary.mjs --arch`) and by a local run, so the
// two paths can never drift into different verdicts on the same report.
//
// As a CLI it is also the local command `check-arch` cannot be: a clean tree
// and accepted debt both exit 0, so running it costs nothing and the
// ratchet's reasoning gets read.
//
// Exit codes follow the repo's gate convention (#508):
//   0 = no new violations (clean, or accepted debt only). Also UNEXPLAINED
//       FAILURE, which keeps its ::warning: check-arch failed and the
//       violations it lists do not account for that.
//   1 = REGRESSION — this change introduced violations
//   2 = usage error
//   3 = ABSTENTION — the report is missing, truncated, or lacks the ratchet
//       fields, so nothing was classified. Guessing "no new violations" from
//       an absent field would be a fabricated green.
//
//   node scripts/arch-verdict.mjs [arch-report.json]
//
// Produce the input with:  harness check-arch --json > arch-report.json
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

import { isMain } from './lib/is-main.mjs';
import { annotation, logLine } from './lib/workflow-command.mjs';

/** New violations listed before the remainder is summarised. */
const NEW_DETAIL_CAP = 25;

const BASELINE_PATH = '.harness/arch/baselines.json';
const ALLOWANCE_DIR = '.harness/arch/allowances/';

/** The first harness major that reads `.harness/arch/allowances/` at all. */
const ALLOWANCE_MIN_MAJOR = 11;

/**
 * The three arch metrics that harness <= 12.x reported as 0 by construction
 * (#1164, Intense-Visions/harness-engineering#2235): `circular-deps` built its
 * graph with a stub parser (zero edges), and `layer-violations` /
 * `forbidden-imports` validated against `layers: []`. harness 13 fixed all
 * three and added a `measurements` block carrying each collector's
 * denominator, so the abstention is now read off the report instead of
 * assumed: a report with no `measurements` (an older CLI) is treated as all
 * three unmeasured, exactly as before.
 *
 * Each probe returns true when the collector ran over something. An
 * unconfigured `layers` / `forbiddenImports` block (`*Configured: 0`) is
 * not-applicable rather than an abstention, matching harness's own warning.
 */
const ARCH_DENOMINATORS = Object.freeze({
  'circular-deps': (m) => m.filesAnalyzed > 0,
  'layer-violations': (m) => m.layersConfigured === 0 || m.modulesAnalyzed > 0,
  'forbidden-imports': (m) => m.rulesConfigured === 0 || m.filesAnalyzed > 0,
});

/** The dependency metrics this report cannot vouch for. */
function unmeasuredArchMetrics(measurements) {
  const byCategory = new Map(
    listOrEmpty(measurements).map((m) => [m?.category, m?.metadata ?? {}]),
  );
  return Object.entries(ARCH_DENOMINATORS)
    .filter(([category, ran]) => {
      const metadata = byCategory.get(category);
      return !metadata || metadata.skipped === true || !ran(metadata);
    })
    .map(([category]) => category);
}

/** Says what the verdict above it did NOT cover, and where that is gated. */
function unmeasuredLines(unmeasured) {
  if (unmeasured.length === 0) return [];
  return [
    `  NOT MEASURED: ${unmeasured.join(', ')} — this report shows no analysis behind these (no \`measurements\` from` +
      ` harness <= 12.x, Intense-Visions/harness-engineering#2235, or a zero denominator), so this verdict says nothing about` +
      ` them. Layers, forbidden imports and cycles are also gated by \`harness check-deps\` (the deps-and-validate check and the \`deps\` step of \`harness ci check\`).`,
  ];
}

/**
 * Reads and parses a `check-arch --json` report.
 *
 * @returns {{ok: true, report: object} | {ok: false, reason: string}}
 */
export function loadArchReport(path) {
  let raw;
  try {
    raw = readFileSync(path, 'utf-8');
  } catch (error) {
    return { ok: false, reason: `cannot read ${path}: ${error.message}` };
  }
  try {
    return { ok: true, report: JSON.parse(raw) };
  } catch (error) {
    return {
      ok: false,
      reason: `${path} is not parseable JSON (${raw.length} bytes) — likely truncated: ${error.message}`,
    };
  }
}

function count(value) {
  return Array.isArray(value) ? value.length : 0;
}

/**
 * Classifies a parsed report.
 *
 * `newViolations` and `regressions` are the two ways a change can be at fault.
 * Any other failure is either debt the baseline already records, which is
 * accepted (#1208), or a failure the report does not explain. A report missing
 * `newViolations` is classified `unknown` rather than defaulting to zero — a
 * harness major that renames the field must surface as an abstention, not as a
 * clean bill of health.
 *
 * @param {string} [ciStatus] the `arch` status in the `harness ci check` report
 * @returns {{verdict: 'clean'|'regression'|'accepted'|'unexplained'|'unknown', reason?: string,
 *   newCount: number, regressionCount: number, preExistingCount: number,
 *   totalViolations: number, mode: string, newViolations: object[],
 *   regressions: object[]}}
 */
export function classifyArchReport(report, ciStatus) {
  // `?? {}` once, instead of `?.` on every read: each optional chain counts as
  // a branch, which is how this function reached complexity 20 (#905).
  const fields = report ?? {};
  const shape = readArchShape(fields);
  const verdict = archVerdictFor(fields, shape);
  if (verdict === 'unknown') {
    return { ...shape, verdict, reason: NO_SPLIT_REASON };
  }
  if (verdict !== 'failed') return { ...shape, verdict };
  const reason = unexplainedReason(fields, shape, ciStatus);
  if (reason === undefined) return { ...shape, verdict: 'accepted' };
  return { ...shape, verdict: 'unexplained', reason };
}

/**
 * Why a failure with nothing new is NOT just accepted debt, or `undefined` when
 * it is (#1208). `check-arch` fails on accepted debt every time, so its exit
 * says nothing: the calm verdict needs every listed violation to be one the
 * baseline records. The threshold-only mode (no baseline found) fails that by
 * itself, because nothing is recorded there and `newViolations` is always [].
 */
function unexplainedReason(fields, shape, ciStatus) {
  const listed = listOrEmpty(fields.thresholdViolations);
  const recorded = new Set(listOrEmpty(fields.preExisting));
  const unrecorded = listed.filter((v) => !recorded.has(v?.id)).length;
  const checks = [
    [fields.passed !== false, 'it carries no true/false `passed`'],
    [!Array.isArray(fields.regressions), 'it carries no `regressions` array'],
    [listed.length === 0, 'it lists 0 violations'],
    [
      unrecorded > 0,
      `${unrecorded} of its ${listed.length} violation(s) are neither new nor recorded in the baseline (mode: ${shape.mode})`,
    ],
    [
      listed.length !== shape.totalViolations,
      `it counts ${shape.totalViolations} violation(s) but lists ${listed.length}`,
    ],
    [
      ciStatus === 'fail',
      '`harness ci check`, which passes on recorded debt, failed its arch check too',
    ],
  ];
  return checks.find(([failed]) => failed)?.[1];
}

const NO_SPLIT_REASON =
  'the report carries no `newViolations` array — the new-vs-pre-existing split cannot be read from it';

function listOrEmpty(value) {
  return Array.isArray(value) ? value : [];
}

/** The counts and lists every verdict carries, with absent fields defaulted. */
function readArchShape(fields) {
  const newViolations = listOrEmpty(fields.newViolations);
  const regressions = listOrEmpty(fields.regressions);
  return {
    newCount: newViolations.length,
    regressionCount: regressions.length,
    preExistingCount: count(fields.preExisting),
    totalViolations: Number(fields.totalViolations ?? 0),
    mode: String(fields.mode ?? 'unknown'),
    newViolations,
    regressions,
    unmeasured: unmeasuredArchMetrics(fields.measurements),
  };
}

/**
 * The decision table, in precedence order: abstain when the split is
 * unreadable, then any change-caused finding is a regression, then only a
 * strict `passed === true` is clean; everything else failed on something the
 * change did not add, which `unexplainedReason` then has to account for.
 */
function archVerdictFor(fields, shape) {
  if (!Array.isArray(fields.newViolations)) return 'unknown';
  if (shape.newCount > 0 || shape.regressionCount > 0) return 'regression';
  return fields.passed === true ? 'clean' : 'failed';
}

function describeViolation(v) {
  const where = v?.file ? `${logLine(v.file)} — ` : '';
  return `  ${where}${logLine(v?.detail ?? JSON.stringify(v))}`;
}

// #689 trap 1. This line used to read `module-size 26965 -> 28178`, and the
// arrow invited everyone to subtract. They should not: the LEFT operand is the
// value recorded in `baselines.json`, NOT the value on `main`. Every allowance
// merged since the baseline was last refreshed sits inside that gap, so the
// implied "delta" overstates the PR's own growth by the whole accumulated
// total — and the error GROWS over the repo's life. In the #680/#682/#683/#687
// batch the real contributions were +55 and +88 while the arrow implied ~1200
// for both, which is precisely how four authors concluded their own change was
// the problem. The operands are named, the arrow is gone, and the sentence says
// out loud what the number is not.
function describeRegression(r) {
  if (r?.metric === undefined)
    return `  metric regression: ${logLine(JSON.stringify(r))}`;
  const from = logLine(r.from ?? '?');
  const to = logLine(r.to ?? '?');
  return (
    `  metric regression: ${logLine(r.metric)} is ${to} now, against ${from} recorded in ${BASELINE_PATH}.` +
    ` That pair is NOT this change's delta — the left operand is the baseline, which every allowance` +
    ` merged since it was last refreshed already sits above. Measure your own contribution against the` +
    ` merge base before believing the gap.`
  );
}

/**
 * The version of the harness CLI in play, or `undefined` when it cannot be
 * read. `HARNESS_CLI_VERSION` overrides the probe — CI already knows what it
 * installed, and the tests need a seam that does not depend on the machine.
 */
function detectHarnessCliVersion() {
  const declared = process.env.HARNESS_CLI_VERSION;
  if (declared !== undefined && declared !== '') return declared.trim();
  try {
    return execFileSync('harness', ['--version'], {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return undefined;
  }
}

/**
 * #689 trap 2: allowances are silently inert below harness 11.
 *
 * Under `@10` the CLI ignores `.harness/arch/allowances/` entirely, so a
 * correctly written allowance appears to do nothing at all and the author
 * concludes the mechanism is wrong rather than the toolchain. Every workflow
 * pins `@11`; a local install can differ without saying so. An unreadable
 * version is reported rather than assumed green — guessing "probably fine"
 * here is the abstention-as-pass shape this repo keeps closing.
 */
function allowanceSupportLines(version) {
  const major = Number.parseInt(String(version ?? '').replace(/^v/, ''), 10);
  if (Number.isNaN(major)) {
    return [
      `  NOTE: could not determine the running harness CLI version (unknown: ${logLine(version ?? 'not found on PATH')}).` +
        ` Allowances need >= ${ALLOWANCE_MIN_MAJOR}; below that the file is ignored and a correct allowance looks like a no-op.`,
    ];
  }
  if (major >= ALLOWANCE_MIN_MAJOR) return [];
  return [
    `  WARNING: the running harness CLI is ${logLine(version)}, which ignores ${ALLOWANCE_DIR} entirely.` +
      ` Write the allowance against >= ${ALLOWANCE_MIN_MAJOR} or it will read as having no effect. CI pins @${ALLOWANCE_MIN_MAJOR}.`,
  ];
}

// `preExisting` is deliberately absent from every rendered sentence. On `main`
// it holds 94 baselined ids while `totalViolations` is 28 — they count
// different things, and printing them side by side would invite exactly the
// misreading this script exists to end. `totalViolations` is the one number
// that matches what `harness check-arch` prints to a human.
function regressionLines(v) {
  const lines = [
    `arch — REGRESSION: ${v.newCount} new violation(s) and ${v.regressionCount} metric regression(s) came from this change (${v.totalViolations} violation(s) in total).`,
  ];
  // Only a NEW violation is a code fix. A metric that grew is handled below,
  // by an allowance — telling the author of a legitimate refactor to "fix the
  // code" is how #689 started.
  if (v.newCount > 0) {
    lines.push('  Fix the code. Refreshing the baseline would bank it.');
  }
  for (const item of v.newViolations.slice(0, NEW_DETAIL_CAP)) {
    lines.push(describeViolation(item));
  }
  const hidden = v.newCount - NEW_DETAIL_CAP;
  if (hidden > 0) lines.push(`  … +${hidden} more new violation(s)`);
  for (const item of v.regressions) lines.push(describeRegression(item));
  // A metric regression is the case the allowance mechanism exists for — a
  // refactor that legitimately grows module-size cannot be "fixed" in code, and
  // this is the branch every one of #680/#682/#683/#687 actually landed in.
  if (v.regressionCount > 0) {
    lines.push(
      `  A metric that grew for a defensible reason is recorded, not fixed: add ${ALLOWANCE_DIR}<slug>.json` +
        ` with the absolute value and the argument for it.`,
      ...allowanceSupportLines(detectHarnessCliVersion()),
    );
  }
  return lines;
}

// #1208: the owner accepted this debt, so the line states it and asks for
// nothing. The count is there so that growth is visible, not as a gate.
function acceptedLines(v) {
  return [
    `arch — accepted debt: ${v.totalViolations} pre-existing violation(s), recorded in the baseline and accepted (see #1208); 0 new violation(s), 0 regression(s).`,
  ];
}

function unexplainedLines(v) {
  return [
    `arch — UNEXPLAINED FAILURE: check-arch reported 0 new violation(s) and still failed, and recorded debt does not account for it: ${logLine(v.reason)}.`,
    '  Run `harness check-arch` and read its output before trusting this result.',
  ];
}

const LINES_BY_VERDICT = {
  regression: regressionLines,
  accepted: acceptedLines,
  unexplained: unexplainedLines,
  clean: (v) => [
    `arch — clean: ${v.totalViolations} threshold violation(s), none new (mode: ${logLine(v.mode)}).`,
  ],
};

/**
 * Human-readable lines for a verdict. `unknown` is rendered by the caller.
 * Every verdict ends with the #1164 caveat whenever the report cannot show
 * its dependency collectors ran: a reader of `clean` must not take an
 * unmeasured 0 as evidence about layers or cycles.
 */
export function archVerdictLines(v) {
  const render = LINES_BY_VERDICT[v.verdict] ?? LINES_BY_VERDICT.clean;
  return [...render(v), ...unmeasuredLines(v.unmeasured ?? [])];
}

/** GitHub annotations — one per verdict, since the arch check emits none. */
export function archAnnotations(v) {
  if (v.verdict === 'regression') {
    return [
      annotation(
        'error',
        { title: 'harness arch' },
        `${v.newCount} new architecture violation(s) introduced by this change — fix the code, do not refresh the baseline`,
      ),
    ];
  }
  // `accepted` has none on purpose: a warning on every main run is one nobody
  // reads (#1208).
  if (v.verdict === 'unexplained') {
    return [
      annotation(
        'warning',
        { title: 'harness arch' },
        `check-arch failed with 0 new violations and recorded debt does not account for it: ${v.reason}`,
      ),
    ];
  }
  return [];
}

const EXIT_BY_VERDICT = {
  clean: 0,
  accepted: 0,
  unexplained: 0,
  regression: 1,
  unknown: 3,
};

function abstain(reason) {
  console.log(
    annotation('error', { title: 'Arch verdict unavailable' }, reason),
  );
  console.error(`ABSTAINED: ${logLine(reason)}`);
  process.exit(3);
}

function main() {
  const path = process.argv[2] ?? 'arch-report.json';
  if (path.startsWith('-')) {
    console.error('usage: arch-verdict.mjs [arch-report.json]');
    process.exit(2);
  }
  const loaded = loadArchReport(path);
  if (!loaded.ok) abstain(loaded.reason);
  const verdict = classifyArchReport(loaded.report);
  if (verdict.verdict === 'unknown') abstain(`${path}: ${verdict.reason}`);
  for (const line of archVerdictLines(verdict)) console.log(line);
  for (const line of archAnnotations(verdict)) console.log(line);
  process.exit(EXIT_BY_VERDICT[verdict.verdict]);
}

// Importable as a module (the CI summariser shares the classifier) and
// executable as a CLI. `isMain` compares real paths, so it is true only in the
// latter case, including when the CLI is invoked through a symlink (#1189).
if (isMain(import.meta.url)) {
  main();
}
