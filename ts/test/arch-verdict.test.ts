/**
 * Contract tests for `scripts/arch-verdict.mjs` and its wiring into
 * `scripts/harness-report-summary.mjs` (#626).
 *
 * Two harness commands read the same architecture data and reach opposite
 * verdicts. `harness check-arch` reports the **absolute** violation count and
 * exits 1; the ratchet inside `harness ci check` reports the **delta** and
 * passes when the delta is zero. On `main` that is `28 issues, exit 1` next to
 * `{"name":"arch","status":"pass","issues":[]}`.
 *
 * The cost is not the disagreement — both are correct — it is that the two
 * failure modes are indistinguishable at a glance and want opposite responses:
 *
 *   - new violations introduced by the diff  → fix the code
 *   - pre-existing debt tripping the ratchet → nothing; it is accepted (#1208)
 *
 * The `arch` entry in `harness ci check --json` is `{name, status, issues:[],
 * durationMs}` with **zero** error-severity issues in both cases, so nothing in
 * the CI report can tell them apart. These tests pin the behaviour that can:
 * classify the `check-arch --json` report, and say which of the two it is in a
 * sentence a reader cannot misread.
 *
 * The third state is load-bearing too. When the arch check failed and no detail
 * report is available, the summary must SAY it cannot tell — a silent omission
 * there is the same false-green shape (#588) the summariser exists to close.
 */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runCapture } from './subprocess-testkit.js';
import {
  commandLines,
  loadWorkflow,
  stepsOf,
} from './required-checks-testkit.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const VERDICT = join(REPO_ROOT, 'scripts', 'arch-verdict.mjs');
const SUMMARY = join(REPO_ROOT, 'scripts', 'harness-report-summary.mjs');

interface Violation {
  id: string;
  file: string;
  category: string;
  detail: string;
  severity: string;
}

function violation(
  file: string,
  detail: string,
  id = file + detail,
): Violation {
  return { id, file, category: 'complexity', detail, severity: 'error' };
}

/** The real `harness check-arch --json` shape (harness CLI 11.1.1). */
function archReport(
  overrides: Partial<{
    passed: boolean;
    mode: string;
    newViolations: Violation[];
    resolvedViolations: Violation[];
    preExisting: string[];
    regressions: unknown[];
    thresholdViolations: Violation[];
    measurements: unknown[];
  }> = {},
) {
  const thresholdViolations = overrides.thresholdViolations ?? [];
  return {
    passed: overrides.passed ?? false,
    mode: overrides.mode ?? 'baseline',
    totalViolations: thresholdViolations.length,
    newViolations: overrides.newViolations ?? [],
    resolvedViolations: overrides.resolvedViolations ?? [],
    preExisting: overrides.preExisting ?? [],
    regressions: overrides.regressions ?? [],
    thresholdViolations,
    ...(overrides.measurements ? { measurements: overrides.measurements } : {}),
  };
}

/** A metric that grew past its floor: the case an allowance exists for. */
function metricRegression() {
  return archReport({
    regressions: [{ metric: 'module-size', from: 26965, to: 28178 }],
  });
}

/** The `main`-as-of-#626 report: 28 absolute violations, zero of them new. */
function ratchetTrip() {
  const violations = Array.from({ length: 28 }, (_, i) =>
    violation('ts/src/guardian/coverage.ts', `cyclomaticComplexity=${16 + i}`),
  );
  return archReport({
    passed: false,
    thresholdViolations: violations,
    preExisting: violations.map((v) => v.id),
  });
}

/** No `measurements` block (harness <= 12.x): all three dependency metrics unmeasured. */
const PRE_13_UNMEASURED = [
  'circular-deps',
  'layer-violations',
  'forbidden-imports',
];

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'arch-verdict-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function writeJson(name: string, body: unknown | string): string {
  const path = join(dir, name);
  writeFileSync(
    path,
    typeof body === 'string' ? body : JSON.stringify(body),
    'utf-8',
  );
  return path;
}

function runVerdict(path: string) {
  return runCapture('node', [VERDICT, path]);
}

// #905: the decision table of `classifyArchReport`, pinned branch by branch so
// a refactor cannot reorder or collapse a verdict without a red test. Each case
// asserts the WHOLE returned object, so a changed default or a leaked `reason`
// key is caught as surely as a flipped verdict.
describe('classifyArchReport decision table (#905)', () => {
  type Classify = (report: unknown) => Record<string, unknown>;
  let classify: Classify;
  beforeEach(async () => {
    const mod = (await import(pathToFileURL(VERDICT).href)) as {
      classifyArchReport: Classify;
    };
    classify = mod.classifyArchReport;
  });
  const REASON =
    'the report carries no `newViolations` array — the new-vs-pre-existing split cannot be read from it';
  const v1 = violation('a.ts', 'x');

  it('B1: a null report abstains with every shape field defaulted', () => {
    expect(classify(null)).toEqual({
      newCount: 0,
      regressionCount: 0,
      preExistingCount: 0,
      totalViolations: 0,
      mode: 'unknown',
      newViolations: [],
      regressions: [],
      unmeasured: PRE_13_UNMEASURED,
      verdict: 'unknown',
      reason: REASON,
    });
  });

  it('B1: a missing newViolations abstains even over regressions and passed', () => {
    expect(
      classify({ passed: true, regressions: [{ metric: 'm' }], mode: 'm1' }),
    ).toEqual({
      newCount: 0,
      regressionCount: 1,
      preExistingCount: 0,
      totalViolations: 0,
      mode: 'm1',
      newViolations: [],
      regressions: [{ metric: 'm' }],
      unmeasured: PRE_13_UNMEASURED,
      verdict: 'unknown',
      reason: REASON,
    });
  });

  it('B1: a non-array newViolations abstains rather than counting it', () => {
    expect(classify({ passed: true, newViolations: 'nope' })).toMatchObject({
      verdict: 'unknown',
      newCount: 0,
      newViolations: [],
      reason: REASON,
    });
  });

  it('B2: a new violation is a regression even when passed is true', () => {
    expect(
      classify({
        passed: true,
        newViolations: [v1],
        regressions: 'bad',
        preExisting: ['p1', 'p2'],
        totalViolations: '7',
        mode: 'baseline',
      }),
    ).toEqual({
      newCount: 1,
      regressionCount: 0,
      preExistingCount: 2,
      totalViolations: 7,
      mode: 'baseline',
      newViolations: [v1],
      regressions: [],
      unmeasured: PRE_13_UNMEASURED,
      verdict: 'regression',
    });
  });

  it('B3: a metric regression alone is a regression even when passed is true', () => {
    const r = classify({
      passed: true,
      newViolations: [],
      regressions: [{ metric: 'module-size' }],
    });
    expect(r).toEqual({
      newCount: 0,
      regressionCount: 1,
      preExistingCount: 0,
      totalViolations: 0,
      mode: 'unknown',
      newViolations: [],
      regressions: [{ metric: 'module-size' }],
      unmeasured: PRE_13_UNMEASURED,
      verdict: 'regression',
    });
  });

  it('B4: nothing new and passed === true is clean', () => {
    const r = classify({ passed: true, newViolations: [], regressions: [] });
    expect(r.verdict).toBe('clean');
    expect(r).not.toHaveProperty('reason');
  });

  it('B5: a failure made only of baselined violations is accepted debt', () => {
    const r = classify(ratchetTrip());
    expect(r.verdict).toBe('accepted');
    expect(r.totalViolations).toBe(28);
    expect(r).not.toHaveProperty('reason');
  });

  // #1208: the calm verdict must be earned. Each row is a failure the listed
  // violations do not explain, one missing piece of evidence at a time.
  it.each<[string, Record<string, unknown>, RegExp]>([
    [
      'lists and counts no violations',
      { thresholdViolations: [], totalViolations: 0 },
      /lists 0/,
    ],
    [
      'has no thresholdViolations field',
      { thresholdViolations: undefined },
      /lists 0/,
    ],
    [
      'holds one violation the baseline does not',
      { preExisting: ratchetTrip().preExisting.slice(1) },
      /1 of its 28/,
    ],
    [
      'ran without a baseline (threshold-only)',
      { mode: 'threshold-only', preExisting: [] },
      /28 of its 28/,
    ],
    ['counts more than it lists', { totalViolations: 29 }, /counts 29/],
    ['has no regressions array', { regressions: undefined }, /`regressions`/],
    ['has no passed field', { passed: undefined }, /`passed`/],
    ['has a non-boolean passed', { passed: 'true' }, /`passed`/],
  ])('B6: a failure that %s is unexplained', (_name, patch, reason) => {
    const r = classify({ ...ratchetTrip(), ...patch });
    expect(r.verdict).toBe('unexplained');
    expect(r.reason).toMatch(reason);
  });
});

describe('arch-verdict', () => {
  describe('a ratchet trip and a real regression read differently', () => {
    it('states a pre-existing-only failure as accepted debt, with no annotation', () => {
      // #1208: this printed `::warning` on every main run, so nobody read it.
      const r = runVerdict(writeJson('arch.json', ratchetTrip()));
      expect(r.output).toMatch(
        /accepted debt: 28 .*recorded in the baseline.*#1208.*0 new/,
      );
      expect(r.output).not.toMatch(/^::/m);
      expect(r.output).not.toMatch(/REGRESSION|UNEXPLAINED/);
      // Nothing to do, so no remedy is offered.
      expect(r.output).not.toMatch(/allowances|refresh-baseline/);
    });

    it('keeps a warning on a failure its violations do not explain', () => {
      const r = runVerdict(
        writeJson('arch.json', { ...ratchetTrip(), preExisting: [] }),
      );
      expect(r.status).toBe(0);
      expect(r.output).toMatch(/UNEXPLAINED FAILURE/);
      expect(r.output).toMatch(
        /^::warning title=harness arch::.*28 of its 28/m,
      );
      expect(r.output).not.toMatch(/accepted debt/);
    });

    it('names the allowance file as the route, not the refresh label', () => {
      // #689: the annotation used to recommend `refresh-baseline`, which is
      // NOT how this repo clears module-size growth — six allowance files live
      // on `main` and the label is the rarer maintainer escalation. Four
      // independent workers (#680, #682, #683, #687) read the old text,
      // believed it, and reached the wrong conclusion in a single afternoon.
      // One of them had done the correct denominator check on a pristine
      // `main` worktree and was misled anyway, because the instrument's own
      // advice was wrong.
      const r = runVerdict(writeJson('arch.json', metricRegression()));
      expect(r.output).toContain('.harness/arch/allowances/');
      const allowanceAt = r.output.indexOf('.harness/arch/allowances/');
      const labelAt = r.output.indexOf('refresh-baseline');
      expect(allowanceAt).toBeGreaterThanOrEqual(0);
      // The label may still be mentioned, but never before the allowance.
      if (labelAt >= 0) expect(allowanceAt).toBeLessThan(labelAt);
    });

    it('names a new violation a regression and locates it', () => {
      const fresh = violation('ts/src/new.ts', 'cyclomaticComplexity=31');
      const r = runVerdict(
        writeJson(
          'arch.json',
          archReport({
            newViolations: [fresh],
            thresholdViolations: [fresh, violation('ts/src/old.ts', 'old')],
            preExisting: ['ts/src/old.tsold'],
          }),
        ),
      );
      expect(r.output).toMatch(/regression/i);
      expect(r.output).toContain('ts/src/new.ts');
      expect(r.output).toContain('cyclomaticComplexity=31');
    });

    it('treats a baselined-metric regression as a regression too', () => {
      const r = runVerdict(
        writeJson(
          'arch.json',
          archReport({
            regressions: [{ metric: 'complexity', from: 88, to: 94 }],
          }),
        ),
      );
      expect(r.output).toMatch(/regression/i);
    });

    it('labels the regression operands so the pair cannot read as a delta', () => {
      // #689 trap 1: the line printed `module-size 26965 -> 28178`, whose LEFT
      // operand is `baselines.json` — not `main`. Read as a delta it overstates
      // this PR's growth by every allowance ever merged, and the error GROWS
      // over the repo's life. Real deltas in the #680/#682/#683/#687 batch were
      // +55 and +88; the bare arrow implied ~1200 for both.
      const r = runVerdict(
        writeJson(
          'arch.json',
          archReport({
            regressions: [{ metric: 'module-size', from: 26965, to: 28178 }],
          }),
        ),
      );
      expect(r.output).toContain('26965');
      expect(r.output).toContain('28178');
      expect(r.output).toContain('baselines.json');
      expect(r.output).not.toMatch(/26965\s*->\s*28178/);
      expect(r.output).toMatch(
        /not .*(delta|diff|growth)|not this (PR|change)/i,
      );
    });
  });

  describe('the allowance mechanism needs a CLI that honours it (#689 trap 2)', () => {
    function runAt(version: string | undefined) {
      const env = { ...process.env };
      if (version === undefined) delete env.HARNESS_CLI_VERSION;
      else env.HARNESS_CLI_VERSION = version;
      return runCapture(
        'node',
        [VERDICT, writeJson('arch.json', metricRegression())],
        {
          env,
        },
      );
    }

    it('warns when the running CLI is too old to read an allowance', () => {
      // Under `@10` the allowance file is ignored ENTIRELY, so a correct
      // allowance appears to do nothing and the author concludes the mechanism
      // is wrong. Every workflow pins `@11`; a local install can differ.
      const r = runAt('10.4.2');
      expect(r.output).toMatch(/10\.4\.2/);
      expect(r.output).toMatch(/ignore/i);
      expect(r.output).toMatch(/11/);
    });

    it('stays quiet about the CLI version when it is new enough', () => {
      const r = runAt('11.1.1');
      expect(r.output).not.toMatch(/too old|ignores? .*allowance/i);
    });

    it('says so when it cannot determine the version, rather than assuming', () => {
      const r = runAt('not-a-version');
      expect(r.output).toMatch(/could not determine|unknown/i);
    });
  });

  describe('exit codes make the local run usable', () => {
    it('exits 0 on accepted debt, so a clean tree does not fail the developer', () => {
      // `harness check-arch` exits 1 here, which is why nobody runs it locally
      // and the ratchet's own reasoning goes unread.
      const r = runVerdict(writeJson('arch.json', ratchetTrip()));
      expect(r.status).toBe(0);
    });

    it('exits 0 when the report passed outright', () => {
      const r = runVerdict(
        writeJson('arch.json', archReport({ passed: true })),
      );
      expect(r.status).toBe(0);
      expect(r.output).toMatch(/clean|pass/i);
    });

    it('exits 1 when the change introduced a new violation', () => {
      const r = runVerdict(
        writeJson(
          'arch.json',
          archReport({
            newViolations: [violation('ts/src/new.ts', 'complexity=31')],
          }),
        ),
      );
      expect(r.status).toBe(1);
    });
  });

  describe('cannot-classify is a finding, not a skip', () => {
    it('abstains when the report is missing', () => {
      const r = runVerdict(join(dir, 'nope.json'));
      expect(r.status).toBe(3);
      expect(r.output).toMatch(/nope\.json/);
    });

    it('abstains when the report is truncated', () => {
      const r = runVerdict(
        writeJson('arch.json', JSON.stringify(ratchetTrip()).slice(0, 60)),
      );
      expect(r.status).toBe(3);
      expect(r.output).toMatch(/truncat|parse/i);
    });

    it('abstains when the ratchet fields are absent, rather than guessing', () => {
      // A future harness major that drops `newViolations` must not silently
      // read as "no new violations" — that is a fabricated green.
      const r = runVerdict(
        writeJson('arch.json', { passed: false, mode: 'baseline' }),
      );
      expect(r.status).toBe(3);
      expect(r.output).toMatch(/newViolations/);
    });
  });
});

describe('harness-report-summary --arch', () => {
  function ciReport(archStatus: string) {
    const checks = [
      { name: 'validate', status: 'pass', issues: [], durationMs: 5 },
      { name: 'arch', status: archStatus, issues: [], durationMs: 1082 },
    ];
    return {
      version: 1,
      project: 'canary',
      checks,
      summary: {
        total: 2,
        passed: checks.filter((c) => c.status === 'pass').length,
        failed: checks.filter((c) => c.status === 'fail').length,
        warnings: 0,
        skipped: 0,
      },
      exitCode: archStatus === 'fail' ? 1 : 0,
    };
  }

  function runSummary(reportPath: string, archPath?: string) {
    const args = [SUMMARY, reportPath];
    if (archPath !== undefined) args.push('--arch', archPath);
    return runCapture('node', args, { env: { ...process.env } });
  }

  it('states accepted debt as a plain line, not a warning (#1208)', () => {
    const r = runSummary(
      writeJson('harness-report.json', ciReport('pass')),
      writeJson('arch.json', ratchetTrip()),
    );
    expect(r.status).toBe(0);
    expect(r.output).toMatch(/accepted debt: 28 /);
    expect(r.output).not.toMatch(/^::/m);
  });

  // `harness ci check` judges the delta, so it passes on accepted debt. A
  // `fail` next to a debt-only detail report is a failure nobody explained.
  it('warns when the arch check failed and the detail shows only old debt', () => {
    const r = runSummary(
      writeJson('harness-report.json', ciReport('fail')),
      writeJson('arch.json', ratchetTrip()),
    );
    expect(r.status).toBe(0);
    expect(r.output).toMatch(/UNEXPLAINED FAILURE/);
    expect(r.output).toMatch(/^::warning title=harness arch::/m);
    expect(r.output).not.toMatch(/accepted debt/);
  });

  it('keeps a metric regression an ::error', () => {
    const r = runSummary(
      writeJson('harness-report.json', ciReport('fail')),
      writeJson('arch.json', metricRegression()),
    );
    expect(r.output).toMatch(/^::error title=harness arch::/m);
    expect(r.output).toMatch(/REGRESSION: 0 new/);
  });

  it('annotates a failing arch check that IS a regression as one', () => {
    const r = runSummary(
      writeJson('harness-report.json', ciReport('fail')),
      writeJson(
        'arch.json',
        archReport({
          newViolations: [violation('ts/src/new.ts', 'complexity=31')],
        }),
      ),
    );
    expect(r.output).toMatch(/::error[^\n]*arch/i);
    expect(r.output).toContain('ts/src/new.ts');
    expect(r.status).toBe(1);
  });

  it('says it cannot tell when arch failed with no detail report', () => {
    // The #626 condition exactly: a red arch check with zero error-severity
    // findings and nothing in the report to say which failure mode it was.
    const r = runSummary(writeJson('harness-report.json', ciReport('fail')));
    expect(r.status).toBe(0);
    expect(r.output).toMatch(/cannot/i);
    expect(r.output).toContain('check-arch');
  });

  it('stays quiet about arch when the check passed and no report was given', () => {
    const r = runSummary(writeJson('harness-report.json', ciReport('pass')));
    expect(r.status).toBe(0);
    expect(r.output).not.toMatch(/cannot/i);
  });

  // #968: once the summariser gates new violations, a supplied-but-unreadable
  // detail report is an ABSTENTION (exit 3) — exiting 0 would let a crashed
  // `check-arch` wave a new violation through. The summary still renders first.
  it('abstains, after rendering the summary, on an unreadable arch report', () => {
    const r = runSummary(
      writeJson('harness-report.json', ciReport('fail')),
      join(dir, 'missing.json'),
    );
    expect(r.status).toBe(3);
    expect(r.output).toContain('validate');
    expect(r.output).toMatch(/cannot/i);
  });

  it('abstains on the empty file a crashed check-arch leaves behind', () => {
    // `harness.yml` captures the detail with `… > arch-report.json || true`,
    // so a crashed `check-arch` leaves a zero-byte file rather than no file.
    // Reading that as "nothing new" would be the false green in miniature.
    const r = runSummary(
      writeJson('harness-report.json', ciReport('fail')),
      writeJson('arch.json', ''),
    );
    expect(r.status).toBe(3);
    expect(r.output).toMatch(/cannot/i);
  });
});

/**
 * #968 — the required `harness` check let NEW threshold violations merge.
 *
 * `harness ci check` exits non-zero only on a metric regression; a new
 * threshold violation is a warning. The summariser printed `REGRESSION … Fix
 * the code` and exited 0, so PR #959 merged `ts/src/history` at 2,013 lines
 * (threshold 1,800) on a green required check. These are planted positives:
 * each fixture is one row of the exit-code contract in the script header.
 */
describe('#968 — the summariser blocks new arch violations', () => {
  function ciReport() {
    const checks = [
      { name: 'arch', status: 'warn', issues: [], durationMs: 1 },
    ];
    return {
      version: 1,
      checks,
      summary: { total: 1, passed: 0, failed: 0, warnings: 1, skipped: 0 },
      exitCode: 0,
    };
  }

  function runSummary(archBody: unknown | string | undefined) {
    const args = [SUMMARY, writeJson('harness-report.json', ciReport())];
    if (archBody !== undefined) {
      args.push('--arch', writeJson('arch.json', archBody));
    }
    return runCapture('node', args, { env: { ...process.env } });
  }

  it('exits 1 on one new violation (the #959 shape)', () => {
    const fresh = violation(
      'ts/src/history',
      'Module has 2013 lines of code (threshold: 1800)',
    );
    const trip = ratchetTrip();
    const r = runSummary(
      archReport({
        newViolations: [fresh],
        thresholdViolations: [...trip.thresholdViolations, fresh],
        preExisting: trip.preExisting,
      }),
    );
    expect(r.status).toBe(1);
    expect(r.output).toContain('REGRESSION');
    expect(r.output).toContain('ts/src/history');
  });

  it('exits 0 when every threshold violation is pre-existing debt', () => {
    const r = runSummary(ratchetTrip());
    expect(r.status).toBe(0);
    expect(r.output).toMatch(/0 new/i);
  });

  it('exits 0 on a violation an allowance covers', () => {
    // `check-arch` applies `.harness/arch/allowances/*.json` `violationIds`
    // (filterDiffByAllowances) before emitting JSON, so an allowed violation
    // is counted in `thresholdViolations` and never appears in `newViolations`.
    const allowed = violation('ts/src/allowed.ts', 'cyclomaticComplexity=19');
    const r = runSummary(
      archReport({ passed: true, thresholdViolations: [allowed] }),
    );
    expect(r.status).toBe(0);
    expect(r.output).not.toContain('REGRESSION');
  });

  it('abstains with exit 3 when the ci report itself is missing', () => {
    const r = runCapture('node', [SUMMARY, join(dir, 'absent.json')], {
      env: { ...process.env },
    });
    expect(r.status).toBe(3);
  });
});

describe('#626 wiring — the summary in CI actually gets the split', () => {
  // A classifier nothing calls would leave the next author reading `arch FAIL`
  // exactly as they did on #584, #598 and #621.
  // Parsed, not substring-matched (#2098): the file name also appears in the
  // capture command and in comments, so a whole-file match cannot fail.
  const workflow = loadWorkflow('harness.yml');

  it('captures the check-arch detail report', () => {
    expect(commandLines(workflow)).toContainEqual(
      expect.stringMatching(/harness check-arch --json > arch-report\.json/),
    );
  });

  it('hands that report to the summariser', () => {
    expect(commandLines(workflow)).toContainEqual(
      expect.stringMatching(/--arch arch-report\.json/),
    );
  });

  it('uploads the detail report alongside the ci-check report', () => {
    const uploaded = stepsOf(workflow)
      .filter((s) => s.uses?.startsWith('actions/upload-artifact@'))
      .flatMap((s) => String(s.with?.path ?? '').split('\n'))
      .map((path) => path.trim());
    expect(uploaded).toContain('arch-report.json');
  });
});

// #1164 / harness#2235. In harness 12.10.1 three of the seven arch metrics are
// 0 by construction, whatever the code does: `circular-deps` builds its graph
// with a stub parser whose `parseFile` always fails (zero edges), and
// `layer-violations` / `forbidden-imports` call `validateDependencies` with
// `layers: []`. A planted cycle and a planted wrong-layer import both left
// `check-arch` reading `newViolations: []`. So an `arch — clean` line with no
// caveat reads as "layers and cycles are clean" when nothing looked. These
// tests pin the caveat on every verdict, and the docs that make the same claim.
describe('#1164 — the arch ratchet abstains on layers, imports and cycles', () => {
  const UNMEASURED = ['circular-deps', 'layer-violations', 'forbidden-imports'];

  function expectAbstentionCaveat(output: string): void {
    expect(output).toMatch(/NOT MEASURED/);
    for (const metric of UNMEASURED) expect(output).toContain(metric);
    expect(output).toContain('harness-engineering#2235');
    expect(output).toContain('check-deps');
    // The zero itself must not be presented as a result.
    expect(output).not.toMatch(/(layer-violations|circular-deps)[^\n]*: 0\b/);
  }

  // harness 13 (#2235 fixed) reports a `measurements` block with each
  // collector's denominator, so the abstention is read off the report rather
  // than assumed. A report with no `measurements` (CLI <= 12.x) still gets the
  // full caveat — the tests above and below use that shape.
  function measured(
    overrides: Record<string, Record<string, unknown>> = {},
  ): unknown[] {
    const base: Record<string, Record<string, unknown>> = {
      'circular-deps': { filesAnalyzed: 858, edgeCount: 1615 },
      'layer-violations': { layersConfigured: 13, modulesAnalyzed: 468 },
      'forbidden-imports': { rulesConfigured: 2, filesAnalyzed: 69 },
    };
    return Object.entries(base).map(([category, metadata]) => ({
      category,
      scope: 'project',
      value: 0,
      metadata: { ...metadata, ...overrides[category] },
    }));
  }

  it('drops the caveat when harness 13 shows all three collectors ran', () => {
    const r = runVerdict(
      writeJson(
        'arch.json',
        archReport({ passed: true, measurements: measured() }),
      ),
    );
    expect(r.status).toBe(0);
    expect(r.output).toMatch(/arch — clean/);
    expect(r.output).not.toMatch(/NOT MEASURED/);
  });

  it('names only the collector whose denominator is zero', () => {
    const r = runVerdict(
      writeJson(
        'arch.json',
        archReport({
          passed: true,
          measurements: measured({ 'circular-deps': { filesAnalyzed: 0 } }),
        }),
      ),
    );
    const line = r.output.split('\n').find((l) => l.includes('NOT MEASURED'));
    expect(line).toContain('circular-deps');
    expect(line).not.toContain('layer-violations');
    expect(line).not.toContain('forbidden-imports');
    expect(line).toContain('check-deps');
  });

  it('treats a collector that reports skipped as unmeasured', () => {
    const r = runVerdict(
      writeJson(
        'arch.json',
        archReport({
          passed: true,
          measurements: measured({ 'forbidden-imports': { skipped: true } }),
        }),
      ),
    );
    expect(r.output).toMatch(/NOT MEASURED: forbidden-imports\b/);
  });

  it('treats a category missing from measurements as unmeasured', () => {
    const r = runVerdict(
      writeJson(
        'arch.json',
        archReport({ passed: true, measurements: measured().slice(1) }),
      ),
    );
    expect(r.output).toMatch(/NOT MEASURED: circular-deps\b/);
  });

  it('reads an unconfigured layers/rules block as not-applicable, not abstained', () => {
    const r = runVerdict(
      writeJson(
        'arch.json',
        archReport({
          passed: true,
          measurements: measured({
            'layer-violations': { layersConfigured: 0, modulesAnalyzed: 0 },
            'forbidden-imports': { rulesConfigured: 0, filesAnalyzed: 0 },
          }),
        }),
      ),
    );
    expect(r.output).not.toMatch(/NOT MEASURED/);
  });

  it('a clean verdict says the three metrics were not measured, and still exits 0', () => {
    const r = runVerdict(writeJson('arch.json', archReport({ passed: true })));
    expect(r.status).toBe(0);
    expect(r.output).toMatch(/arch — clean/);
    expectAbstentionCaveat(r.output);
  });

  it('accepted debt carries the same caveat', () => {
    const r = runVerdict(writeJson('arch.json', ratchetTrip()));
    expect(r.status).toBe(0);
    expectAbstentionCaveat(r.output);
  });

  it('a regression carries the same caveat, and still exits 1', () => {
    const r = runVerdict(
      writeJson(
        'arch.json',
        archReport({ newViolations: [violation('a.ts', 'x')] }),
      ),
    );
    expect(r.status).toBe(1);
    expectAbstentionCaveat(r.output);
  });

  it('the CI summariser prints the caveat on a passing arch check', () => {
    const report = {
      version: 1,
      project: 'canary',
      checks: [{ name: 'arch', status: 'pass', issues: [], durationMs: 1 }],
      summary: { total: 1, passed: 1, failed: 0, warnings: 0, skipped: 0 },
      exitCode: 0,
    };
    const r = runCapture(
      'node',
      [
        SUMMARY,
        writeJson('harness-report.json', report),
        '--arch',
        writeJson('arch.json', archReport({ passed: true })),
      ],
      { env: { ...process.env } },
    );
    expect(r.status).toBe(0);
    expectAbstentionCaveat(r.output);
  });

  // The docs a reader reaches first when an arch run is green.
  const docs = {
    'harness-dependency-surface.md': join(
      REPO_ROOT,
      'docs',
      'guides',
      'harness-dependency-surface.md',
    ),
    'arch-baseline-semantics.md': join(
      REPO_ROOT,
      'docs',
      'knowledge',
      'gates',
      'arch-baseline-semantics.md',
    ),
  };
  for (const [name, path] of Object.entries(docs)) {
    it(`${name} names the abstention and check-deps as the real gate`, () => {
      const text = readFileSync(path, 'utf-8');
      expect(text).toContain('harness-engineering#2235');
      for (const metric of UNMEASURED) expect(text).toContain(metric);
      expect(text).toMatch(
        /check-deps[^.]*(layer|cycle)|(layer|cycle)[^.]*check-deps/i,
      );
    });
  }
});
