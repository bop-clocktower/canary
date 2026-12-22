/**
 * Diff-scoped mutation testing, tool-independent core (#486).
 *
 * The load-bearing tests here are the abstention ones. A mutation check that
 * cannot run has exactly one honest answer, and it is not "0 survived".
 */
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  RUNNER_ISSUE,
  runnerCompatibility,
  threadUnsafeTests,
} from '../src/guardian/mutation.js';
import {
  abstainedReport,
  applyMutantSuppressions,
  mapStrykerReport,
  mutantSuppressionReason,
  mutationExitCode,
  renderMutationReport,
} from '../src/guardian/mutation-report.js';
import type { StrykerReport } from '../src/guardian/mutation.js';

/** A Stryker JSON report with one mutant per (line, status) tuple. */
function report(
  mutants: Array<{
    line: number;
    status: string;
    coveredBy?: string[];
    mutator?: string;
    replacement?: string;
  }>,
  path = 'ts/src/guardian/pr-check.ts',
): StrykerReport {
  return {
    schemaVersion: '1',
    files: {
      [path]: {
        language: 'typescript',
        source: '',
        mutants: mutants.map((m, i) => ({
          id: String(i),
          mutatorName: m.mutator ?? 'ConditionalExpression',
          replacement: m.replacement ?? 'false',
          status: m.status,
          location: { start: { line: m.line, column: 1 } },
          ...(m.coveredBy === undefined ? {} : { coveredBy: m.coveredBy }),
        })),
      },
    },
    testFiles: {
      'ts/test/a.test.ts': {
        tests: [
          { id: 't1', name: 'suppression strips the reason' },
          { id: 't2', name: 'suppression keeps the finding' },
        ],
      },
    },
  };
}

const NO_EXCLUSIONS: string[] = [];

describe('runnerCompatibility (the abstain guard, F6)', () => {
  it('refuses the runner that runs zero tests per mutant on vitest 5', () => {
    const verdict = runnerCompatibility('10.0.0', '5.0.0');
    expect(verdict.compatible).toBe(false);
    expect(verdict.reason).toContain(RUNNER_ISSUE);
  });

  it('refuses an absent runner rather than assuming it would have worked', () => {
    const verdict = runnerCompatibility(null, '5.0.0');
    expect(verdict.compatible).toBe(false);
    expect(verdict.reason).toContain('not installed');
  });

  it('accepts a newer runner and an older vitest', () => {
    expect(runnerCompatibility('10.1.0', '5.0.0').compatible).toBe(true);
    expect(runnerCompatibility('10.0.0', '4.9.0').compatible).toBe(true);
  });

  it('refuses an unparseable version rather than guessing', () => {
    expect(runnerCompatibility('next', '5.0.0').compatible).toBe(false);
  });
});

describe('mapStrykerReport', () => {
  it('maps every stryker status onto the guardian model', () => {
    const mapped = mapStrykerReport(
      report([
        { line: 10, status: 'Killed', coveredBy: ['t1'] },
        { line: 11, status: 'Survived', coveredBy: ['t1', 't2'] },
        { line: 12, status: 'NoCoverage' },
        { line: 13, status: 'Timeout', coveredBy: ['t1'] },
      ]),
      { excludedTests: NO_EXCLUSIONS },
    );
    expect(mapped.findings.map((f) => f.status)).toEqual([
      'killed',
      'survived',
      'no-coverage',
      'timeout',
    ]);
    expect(mapped.killed).toBe(1);
    expect(mapped.survived).toBe(1);
    expect(mapped.noCoverage).toBe(1);
    expect(mapped.verdict).toBe('survivors');
  });

  it('resolves coveredBy test ids to the names that failed to kill (SC-2)', () => {
    const mapped = mapStrykerReport(
      report([{ line: 11, status: 'Survived', coveredBy: ['t1', 't2'] }]),
      { excludedTests: NO_EXCLUSIONS },
    );
    expect(mapped.findings[0]!.coveredBy).toEqual([
      'suppression strips the reason',
      'suppression keeps the finding',
    ]);
  });

  it('demotes a survivor with no covering test to no-coverage (SC-2)', () => {
    const mapped = mapStrykerReport(
      report([{ line: 11, status: 'Survived', coveredBy: [] }]),
      { excludedTests: NO_EXCLUSIONS },
    );
    expect(mapped.findings[0]!.status).toBe('no-coverage');
    expect(mapped.survived).toBe(0);
  });

  it('reports all-killed with the denominator intact', () => {
    const mapped = mapStrykerReport(
      report([
        { line: 10, status: 'Killed', coveredBy: ['t1'] },
        { line: 11, status: 'Killed', coveredBy: ['t1'] },
      ]),
      { excludedTests: NO_EXCLUSIONS },
    );
    expect(mapped.verdict).toBe('all-killed');
    expect(mapped.generated).toBe(2);
    expect(mapped.sampled).toBe(2);
  });

  it('discloses the excluded thread-unsafe tests on every report (F6)', () => {
    const mapped = mapStrykerReport(
      report([{ line: 10, status: 'Killed', coveredBy: ['t1'] }]),
      { excludedTests: ['test/guardian-cli.test.ts'] },
    );
    expect(mapped.excludedTests).toEqual(['test/guardian-cli.test.ts']);
  });
});

describe('abstention (D6, ADR 0009 — a zero denominator is not a pass)', () => {
  it('abstains when stryker generated no mutants', () => {
    const mapped = mapStrykerReport(report([]), {
      excludedTests: NO_EXCLUSIONS,
    });
    expect(mapped.verdict).toBe('abstained');
    expect(mapped.abstainReason).toContain('zero mutants');
  });

  it('abstains when no mutant was covered by any test', () => {
    const mapped = mapStrykerReport(
      report([
        { line: 10, status: 'NoCoverage' },
        { line: 11, status: 'NoCoverage' },
      ]),
      { excludedTests: NO_EXCLUSIONS },
    );
    expect(mapped.verdict).toBe('abstained');
    expect(mapped.survived).toBe(0);
  });

  it('abstains when every mutant timed out, because a timeout verified nothing', () => {
    const mapped = mapStrykerReport(
      report([
        { line: 10, status: 'Timeout', coveredBy: ['t1'] },
        { line: 11, status: 'Timeout', coveredBy: ['t1'] },
      ]),
      { excludedTests: NO_EXCLUSIONS },
    );
    expect(mapped.killed).toBe(0);
    expect(mapped.timeout).toBe(2);
    expect(mapped.verdict).toBe('abstained');
    expect(mapped.abstainReason).toContain('timed out');
    expect(mutationExitCode(mapped)).toBe(3);
  });

  it('never carries a survived finding on an abstention', () => {
    const abstained = abstainedReport('stryker crashed', ['test/a.test.ts']);
    expect(abstained.verdict).toBe('abstained');
    expect(abstained.findings).toEqual([]);
    expect(abstained.survived).toBe(0);
    expect(abstained.generated).toBe(0);
    expect(abstained.excludedTests).toEqual(['test/a.test.ts']);
  });

  it('exits 3 on abstention, 1 on survivors, 0 on all-killed', () => {
    expect(mutationExitCode(abstainedReport('no diff', NO_EXCLUSIONS))).toBe(3);
    expect(
      mutationExitCode(
        mapStrykerReport(
          report([{ line: 11, status: 'Survived', coveredBy: ['t1'] }]),
          { excludedTests: NO_EXCLUSIONS },
        ),
      ),
    ).toBe(1);
    expect(
      mutationExitCode(
        mapStrykerReport(
          report([{ line: 11, status: 'Killed', coveredBy: ['t1'] }]),
          { excludedTests: NO_EXCLUSIONS },
        ),
      ),
    ).toBe(0);
  });
});

describe('canary:allow-mutant suppression (D9, SC-5)', () => {
  it('reads a reason from either comment leader', () => {
    expect(
      mutantSuppressionReason('const x = 1; // canary:allow-mutant equivalent'),
    ).toBe('equivalent');
    expect(
      mutantSuppressionReason('x = 1  # canary:allow-mutant equivalent'),
    ).toBe('equivalent');
  });

  it('ignores a bare marker with no reason', () => {
    expect(mutantSuppressionReason('const x = 1; // canary:allow-mutant')).toBe(
      null,
    );
  });

  it('moves a suppressed survivor out of the survived count', () => {
    const mapped = mapStrykerReport(
      report(
        [{ line: 2, status: 'Survived', coveredBy: ['t1'] }],
        'ts/src/a.ts',
      ),
      { excludedTests: NO_EXCLUSIONS },
    );
    const suppressed = applyMutantSuppressions(mapped, {
      'ts/src/a.ts': [
        'const a = 1;',
        'const b = 2; // canary:allow-mutant equivalent',
      ],
    });
    expect(suppressed.survived).toBe(0);
    expect(suppressed.suppressed).toHaveLength(1);
    expect(suppressed.suppressed[0]!.reason).toBe('equivalent');
    // Nothing was killed once the only mutant was suppressed, so the run
    // abstains rather than claiming a clean pass it did not earn.
    expect(suppressed.verdict).toBe('abstained');
  });

  it('still reports all-killed when a kill survives the suppression pass', () => {
    const mapped = mapStrykerReport(
      report(
        [
          { line: 1, status: 'Killed', coveredBy: ['t1'] },
          { line: 2, status: 'Survived', coveredBy: ['t1'] },
        ],
        'ts/src/a.ts',
      ),
      { excludedTests: NO_EXCLUSIONS },
    );
    const suppressed = applyMutantSuppressions(mapped, {
      'ts/src/a.ts': [
        'const a = 1;',
        'const b = 2; // canary:allow-mutant equivalent',
      ],
    });
    expect(suppressed.verdict).toBe('all-killed');
    expect(suppressed.survived).toBe(0);
  });

  it('leaves a survivor alone when the marker carries no reason', () => {
    const mapped = mapStrykerReport(
      report(
        [{ line: 1, status: 'Survived', coveredBy: ['t1'] }],
        'ts/src/a.ts',
      ),
      { excludedTests: NO_EXCLUSIONS },
    );
    const suppressed = applyMutantSuppressions(mapped, {
      'ts/src/a.ts': ['const a = 1; // canary:allow-mutant'],
    });
    expect(suppressed.survived).toBe(1);
  });
});

describe('renderMutationReport', () => {
  it('always shows the denominator', () => {
    const text = renderMutationReport(
      mapStrykerReport(
        report([
          { line: 10, status: 'Killed', coveredBy: ['t1'] },
          { line: 11, status: 'Killed', coveredBy: ['t1'] },
        ]),
        { excludedTests: NO_EXCLUSIONS },
      ),
    );
    expect(text).toContain('2/2 mutants killed');
  });

  it('names the timeouts, which the killed numerator excludes', () => {
    const mapped = mapStrykerReport(
      report([
        { line: 10, status: 'Killed', coveredBy: ['t1'] },
        { line: 11, status: 'Timeout', coveredBy: ['t1'] },
        { line: 12, status: 'Timeout', coveredBy: ['t1'] },
        { line: 13, status: 'Timeout', coveredBy: ['t1'] },
        { line: 14, status: 'Timeout', coveredBy: ['t1'] },
      ]),
      { excludedTests: NO_EXCLUSIONS },
    );
    const text = renderMutationReport(mapped);
    expect(text).toContain('1/5 mutants killed');
    expect(text).toContain('4 mutant(s) timed out');
  });

  it('renders the timeout count even when it is zero', () => {
    const text = renderMutationReport(
      mapStrykerReport(
        report([{ line: 10, status: 'Killed', coveredBy: ['t1'] }]),
        { excludedTests: NO_EXCLUSIONS },
      ),
    );
    expect(text).toContain('0 mutant(s) timed out');
  });

  it('says so when the cap truncated the run', () => {
    const mapped = mapStrykerReport(
      report([{ line: 10, status: 'Killed', coveredBy: ['t1'] }]),
      { excludedTests: NO_EXCLUSIONS, generated: 400 },
    );
    expect(renderMutationReport(mapped)).toContain('sampled 1 of 400');
  });

  it('renders an abstention as an abstention, never as a pass', () => {
    const text = renderMutationReport(
      abstainedReport(`runner incompatible, ${RUNNER_ISSUE}`, NO_EXCLUSIONS),
    );
    expect(text).toContain('Abstained');
    // #1956: the reason is `md`, so its `#` reads escaped in the raw text.
    expect(text).toContain(RUNNER_ISSUE.replace('#', '\\#'));
    expect(text).not.toContain('0 survived');
    expect(text).not.toContain('mutants killed');
  });

  it('discloses the excluded tests in the rendered body (F6)', () => {
    const text = renderMutationReport(
      abstainedReport('no diff', ['test/guardian-cli.test.ts']),
    );
    expect(text).toContain('test/guardian-cli.test.ts');
    expect(text).toContain('excluded');
  });
});

describe('threadUnsafeTests', () => {
  it('lists the suites Stryker cannot run, repo-relative and sorted', () => {
    const root = mkdtempSync(join(tmpdir(), 'canary-mutation-'));
    mkdirSync(join(root, 'test'), { recursive: true });
    mkdirSync(join(root, 'src', 'guardian'), { recursive: true });
    writeFileSync(join(root, 'test', 'a.test.ts'), 'process.chdir(dir);');
    writeFileSync(
      join(root, 'test', 'b.test.ts'),
      "import { run } from './guardian-cli-testkit.js';",
    );
    writeFileSync(join(root, 'test', 'c.test.ts'), 'expect(1).toBe(1);');
    writeFileSync(
      join(root, 'src', 'guardian', 'd.test.ts'),
      'process.chdir(dir);',
    );
    expect(threadUnsafeTests(root)).toEqual([
      'src/guardian/d.test.ts',
      'test/a.test.ts',
      'test/b.test.ts',
    ]);
  });

  it('lists nothing, without throwing, for a root with no src or test dir', () => {
    // Only `--pool threads` reaches this since #486 slice 2, on a supplied
    // report whose repo root may not be a canary checkout at all.
    expect(
      threadUnsafeTests(mkdtempSync(join(tmpdir(), 'canary-mutation-'))),
    ).toEqual([]);
  });
});

// bug-fleet A5: Stryker omits `coveredBy` unless coverageAnalysis is
// perTest. An ABSENT field is "not measured", not "covered by nothing" -- a
// Survived mutant was run against the suite and lived.
describe('survivor with coveredBy absent (bug-fleet A5)', () => {
  it('is not reported as all-killed', () => {
    const mapped = mapStrykerReport(
      report([
        { line: 10, status: 'Killed' },
        { line: 11, status: 'Survived' },
      ]),
      { excludedTests: NO_EXCLUSIONS },
    );
    expect(mapped.verdict).not.toBe('all-killed');
  });
});

// ADR 0037 F1, disclosure half (#1404). `toStatus` demotes an EXPLICIT empty
// `coveredBy` to no-coverage, so a `survived` finding with an empty list can only
// mean the field was absent: attribution was not recorded, which is a different
// claim from "no test covers this" and must never be worded as it.
describe('unattributed survivor disclosure (ADR 0037 F1)', () => {
  const POINTER = 'coverageAnalysis: perTest';
  const render = (mutants: Parameters<typeof report>[0]): string =>
    renderMutationReport(
      mapStrykerReport(report(mutants), { excludedTests: NO_EXCLUSIONS }),
    );

  it('says attribution was not recorded, not that no test covers it', () => {
    const text = render([
      { line: 10, status: 'Killed' },
      { line: 11, status: 'Survived' },
    ]);
    expect(text).toContain('ran but did not fail: attribution not recorded');
    expect(text).not.toContain('no covering test');
  });

  it('counts only the unattributed survivors, in a line under the headline', () => {
    const lines = render([
      { line: 10, status: 'Survived', coveredBy: ['t1'] },
      { line: 11, status: 'Survived' },
      { line: 12, status: 'Survived' },
    ]).split('\n');
    const disclosure = lines.findIndex((l) => l.includes(POINTER));
    expect(lines[disclosure]).toMatch(/^2 survivor\(s\) /);
    expect(disclosure).toBeGreaterThan(
      lines.findIndex((l) => l.includes('mutants killed')),
    );
    expect(disclosure).toBeLessThan(lines.indexOf('3 survived:'));
    // The attributed survivor beside them still names its test.
    expect(lines.join('\n')).toContain(
      'ran but did not fail: `suppression strips the reason`',
    );
  });

  it('keeps the measured no-coverage count separate from the unattributed one', () => {
    const lines = render([
      { line: 10, status: 'Killed', coveredBy: ['t1'] },
      { line: 11, status: 'Survived' },
      { line: 12, status: 'Survived', coveredBy: [] },
      { line: 13, status: 'NoCoverage' },
    ]).split('\n');
    expect(lines.find((l) => l.includes(POINTER))).toMatch(/^1 survivor\(s\) /);
    expect(lines).toContain('2 mutant(s) had no covering test.');
  });

  it('adds no pointer when every survivor is attributed', () => {
    const text = render([{ line: 11, status: 'Survived', coveredBy: ['t1'] }]);
    expect(text).not.toContain(POINTER);
    expect(text).not.toContain('attribution not recorded');
  });

  it('adds no pointer for an explicit empty coveredBy, which was measured', () => {
    const text = render([
      { line: 10, status: 'Killed', coveredBy: ['t1'] },
      { line: 11, status: 'Survived', coveredBy: [] },
    ]);
    expect(text).not.toContain(POINTER);
    expect(text).toContain('1 mutant(s) had no covering test.');
  });

  it('stops counting a survivor once the author suppressed it', () => {
    const mapped = mapStrykerReport(
      report([
        { line: 1, status: 'Killed', coveredBy: ['t1'] },
        { line: 2, status: 'Survived' },
      ]),
      { excludedTests: NO_EXCLUSIONS },
    );
    const text = renderMutationReport(
      applyMutantSuppressions(mapped, {
        'ts/src/guardian/pr-check.ts': [
          '',
          'x(); // canary:allow-mutant equivalent',
        ],
      }),
    );
    expect(text).toContain('pr-check.ts:2`: `equivalent`');
    expect(text).not.toContain(POINTER);
  });
});

// bug-fleet A5 repro: Ignored / CompileError / RuntimeError mutants were never
// tested at all; counting them as "no covering test" misstates the run.
describe('bug-fleet A5: non-tested stryker statuses', () => {
  it('does not count Ignored/CompileError/RuntimeError as no-coverage', () => {
    const mapped = mapStrykerReport(
      report([
        { line: 10, status: 'Killed', coveredBy: ['t1'] },
        { line: 11, status: 'Ignored' },
        { line: 12, status: 'CompileError' },
        { line: 13, status: 'RuntimeError' },
      ]),
      { excludedTests: NO_EXCLUSIONS },
    );
    expect(mapped.noCoverage).toBe(0);
    // ADR 0037 F2: counted apart, outside the tested denominator.
    expect(mapped.untested).toBe(3);
    expect(mapped.sampled).toBe(1);
    expect(mapped.findings).toHaveLength(1);
    expect(mapped.verdict).toBe('all-killed');
  });

  it('counts Pending, and a status Stryker adds later, as untested', () => {
    const mapped = mapStrykerReport(
      report([
        { line: 10, status: 'Killed', coveredBy: ['t1'] },
        { line: 11, status: 'Pending' },
        { line: 12, status: 'SomeFutureStatus' },
        { line: 13, status: 'NoCoverage' },
      ]),
      { excludedTests: NO_EXCLUSIONS },
    );
    expect(mapped.untested).toBe(2);
    // NoCoverage keeps its mapping: it is the one real coverage gap here.
    expect(mapped.noCoverage).toBe(1);
    expect(mapped.sampled).toBe(2);
  });

  it('keeps generated as the Stryker total and sampled + untested = it', () => {
    const mapped = mapStrykerReport(
      report([
        { line: 10, status: 'Killed', coveredBy: ['t1'] },
        { line: 11, status: 'Survived', coveredBy: ['t2'] },
        { line: 12, status: 'CompileError' },
      ]),
      { excludedTests: NO_EXCLUSIONS },
    );
    expect(mapped.generated).toBe(3);
    expect(mapped.sampled + mapped.untested).toBe(3);
    expect(mapped.sampled).toBe(
      mapped.killed + mapped.survived + mapped.noCoverage + mapped.timeout,
    );
  });

  it('abstains naming the untested count when nothing was tested', () => {
    const mapped = mapStrykerReport(
      report([
        { line: 11, status: 'CompileError' },
        { line: 12, status: 'RuntimeError' },
      ]),
      { excludedTests: NO_EXCLUSIONS },
    );
    expect(mapped.verdict).toBe('abstained');
    expect(mapped.sampled).toBe(0);
    expect(mapped.untested).toBe(2);
    expect(mapped.abstainReason).toContain(
      'none of the 2 mutant(s) ran a test',
    );
    expect(mapped.abstainReason).not.toContain('zero mutants');
    expect(mutationExitCode(mapped)).toBe(3);
  });

  it('keeps untested through suppressions', () => {
    const mapped = mapStrykerReport(
      report([
        { line: 1, status: 'Killed', coveredBy: ['t1'] },
        { line: 2, status: 'Survived', coveredBy: ['t2'] },
        { line: 3, status: 'Ignored' },
      ]),
      { excludedTests: NO_EXCLUSIONS },
    );
    const sources = {
      'ts/src/guardian/pr-check.ts': [
        'a',
        'b // canary:allow-mutant intentional',
        'c',
      ],
    };
    const after = applyMutantSuppressions(mapped, sources);
    expect(after.untested).toBe(1);
    expect(after.verdict).toBe('all-killed');
  });

  it('renders the untested line unconditionally, zero included', () => {
    const clean = renderMutationReport(
      mapStrykerReport(report([{ line: 1, status: 'Killed' }]), {
        excludedTests: NO_EXCLUSIONS,
      }),
    );
    expect(clean).toContain('0 mutant(s) never ran a test');

    const text = renderMutationReport(
      mapStrykerReport(
        report([
          { line: 1, status: 'Killed', coveredBy: ['t1'] },
          { line: 2, status: 'CompileError' },
          { line: 3, status: 'Ignored' },
        ]),
        { excludedTests: NO_EXCLUSIONS },
      ),
    );
    expect(text).toContain('1/1 mutants killed.');
    expect(text).toContain('2 mutant(s) never ran a test');
    // An untested gap is not the D7 cap, and not a coverage gap.
    expect(text).not.toContain('sampled 1 of 3');
    expect(text).not.toContain('had no covering test');
  });

  it('still attributes a real D7 cap to the cap, beside untested', () => {
    const text = renderMutationReport(
      mapStrykerReport(
        report([
          { line: 1, status: 'Killed', coveredBy: ['t1'] },
          { line: 2, status: 'CompileError' },
        ]),
        { excludedTests: NO_EXCLUSIONS, generated: 10 },
      ),
    );
    expect(text).toContain('(sampled 2 of 10)');
    expect(text).toContain('1 mutant(s) never ran a test');
  });

  it('abstainedReport carries untested: 0', () => {
    expect(abstainedReport('why', NO_EXCLUSIONS).untested).toBe(0);
  });

  // ADR 0037 F2: the untested line is printed unconditionally, so an
  // abstention for another reason must not hide a non-zero count.
  const UNTESTED_LINE = 'mutant(s) never ran a test';

  it('renders the untested count on a timeout-only abstention', () => {
    const mapped = mapStrykerReport(
      report([
        { line: 1, status: 'Timeout', coveredBy: ['t1'] },
        { line: 2, status: 'CompileError' },
        { line: 3, status: 'Ignored' },
      ]),
      { excludedTests: NO_EXCLUSIONS },
    );
    expect(mapped.verdict).toBe('abstained');
    const text = renderMutationReport(mapped);
    expect(text).toContain('1 timed out');
    expect(text).toContain(
      '2 mutant(s) never ran a test (ignored, pending, failed to compile, ' +
        'or errored), so they are not counted above.',
    );
  });

  it('renders the untested count on a no-covering-test abstention', () => {
    const mapped = mapStrykerReport(
      report([
        { line: 1, status: 'NoCoverage' },
        { line: 2, status: 'RuntimeError' },
      ]),
      { excludedTests: NO_EXCLUSIONS },
    );
    expect(mapped.abstainReason).toContain('no mutant was covered');
    expect(renderMutationReport(mapped)).toContain(`1 ${UNTESTED_LINE}`);
  });

  it('adds no untested line to an abstention with untested = 0', () => {
    const text = renderMutationReport(abstainedReport('why', NO_EXCLUSIONS));
    expect(text).not.toContain(UNTESTED_LINE);
  });
});

// #1568 item 2: a survivor proves a test ran against it, so once every
// survivor is suppressed the abstention must not claim nothing was covered.
describe('abstain reason when only suppressed survivors remain (#1568)', () => {
  const SUPPRESSED = {
    'ts/src/guardian/pr-check.ts': [
      'const a = 1; // canary:allow-mutant equivalent mutant',
    ],
  };

  it('names the suppression, not a coverage gap that did not happen', () => {
    const mapped = applyMutantSuppressions(
      mapStrykerReport(
        report([{ line: 1, status: 'Survived', coveredBy: ['t1'] }]),
        { excludedTests: NO_EXCLUSIONS },
      ),
      SUPPRESSED,
    );
    expect(mapped.verdict).toBe('abstained');
    expect(mapped.abstainReason).not.toMatch(/covered by any test/);
    expect(mapped.abstainReason).toMatch(
      /1 survivor\(s\) .*canary:allow-mutant/,
    );
  });

  it('still names the no-coverage mutants beside the suppressed ones', () => {
    const mapped = applyMutantSuppressions(
      mapStrykerReport(
        report([
          { line: 1, status: 'Survived', coveredBy: ['t1'] },
          { line: 2, status: 'NoCoverage' },
        ]),
        { excludedTests: NO_EXCLUSIONS },
      ),
      SUPPRESSED,
    );
    expect(mapped.verdict).toBe('abstained');
    expect(mapped.abstainReason).toMatch(/canary:allow-mutant/);
    expect(mapped.abstainReason).toMatch(/1 had no covering test/);
  });
});

// #1568 item 4: report text went into Markdown raw. Stryker's StringLiteral
// mutator turns a template literal into an empty one, so a replacement of
// two backticks is an ordinary survivor, and it closed the code span early.
describe('renderMutationReport escapes report text (#1568)', () => {
  it('keeps backticks in the path, mutator, replacement and test name inert', () => {
    const r = report(
      [
        {
          line: 10,
          status: 'Survived',
          coveredBy: ['t1'],
          mutator: 'String`Literal',
          replacement: '``',
        },
      ],
      'ts/src/a`b.ts',
    );
    r.testFiles!['ts/test/a.test.ts']!.tests[0]!.name = 'renders `x` safely';
    const text = renderMutationReport(
      mapStrykerReport(r, { excludedTests: NO_EXCLUSIONS }),
    );
    const line = text.split('\n').find((l) => l.startsWith('- '));
    expect(line).toBe(
      '- ``ts/src/a`b.ts:10`` ``String`Literal`` \u{2192} ``` `` ``` ' +
        '\u{2014} ran but did not fail: ``renders `x` safely``',
    );
  });

  it('keeps an empty or multi-line replacement on one readable line', () => {
    const text = renderMutationReport(
      mapStrykerReport(
        report([
          { line: 1, status: 'Survived', coveredBy: ['t1'], replacement: '' },
          {
            line: 2,
            status: 'Survived',
            coveredBy: ['t1'],
            replacement: '{\n# x\n}',
          },
        ]),
        { excludedTests: NO_EXCLUSIONS },
      ),
    );
    expect(text).toContain('\u{2192} (empty) \u{2014}');
    expect(text).toContain('\u{2192} `{ # x }` \u{2014}');
    expect(text).not.toMatch(/^# x/m);
  });

  it('escapes the excluded test paths in the disclosure line', () => {
    const text = renderMutationReport(
      abstainedReport('why', ['test/a`b.test.ts', 'test/[x](y)\n# z.test.ts']),
    );
    expect(text).toContain('``test/a`b.test.ts``, `test/[x](y) # z.test.ts`');
    expect(text).not.toMatch(/^# z/m);
  });

  it('escapes the path and reason of a suppressed survivor', () => {
    const mapped = applyMutantSuppressions(
      mapStrykerReport(
        report([{ line: 1, status: 'Survived', coveredBy: ['t1'] }], 'a`b.ts'),
        { excludedTests: NO_EXCLUSIONS },
      ),
      { 'a`b.ts': ['x; // canary:allow-mutant `y` is equivalent'] },
    );
    expect(renderMutationReport(mapped)).toContain(
      '- suppressed ``a`b.ts:1``: `` `y` is equivalent ``',
    );
  });
});

// #1673: a test name and an abstain reason are untrusted text too. GitHub
// autolinks `#N`, `@user` and bare URLs in plain Markdown (a stray issue link,
// a notification to a stranger), but never inside a code span.
describe('renderMutationReport neutralizes autolinks (#1673)', () => {
  const HOSTILE = 'fixes #123 for @octocat see https://evil.example';

  const survivorLine = (name: string): string => {
    const r = report([{ line: 7, status: 'Survived', coveredBy: ['t1'] }]);
    r.testFiles!['ts/test/a.test.ts']!.tests[0]!.name = name;
    const text = renderMutationReport(
      mapStrykerReport(r, { excludedTests: NO_EXCLUSIONS }),
    );
    return text.split('\n').find((l) => l.startsWith('- '))!;
  };

  it('renders a hostile test name as a code span', () => {
    const line = survivorLine(HOSTILE);
    expect(line.endsWith(`ran but did not fail: \`${HOSTILE}\``)).toBe(true);
  });

  it('keeps a test name with a backtick inside one code span', () => {
    expect(survivorLine('renders `x` for #9')).toMatch(
      /ran but did not fail: ``renders `x` for #9``$/,
    );
  });

  it('keeps a multi-line test name on one line, inside the span', () => {
    const text = (() => {
      const r = report([{ line: 7, status: 'Survived', coveredBy: ['t1'] }]);
      r.testFiles!['ts/test/a.test.ts']!.tests[0]!.name =
        'first line @octocat\n# heading';
      return renderMutationReport(
        mapStrykerReport(r, { excludedTests: NO_EXCLUSIONS }),
      );
    })();
    expect(text).toContain(
      'ran but did not fail: `first line @octocat # heading`',
    );
    expect(text).not.toMatch(/^# heading/m);
  });

  it('names at most three covering tests per survivor and counts the rest (slice 2)', () => {
    // A real run attributes ~20 tests to one guardian survivor; listing all of
    // them on every survivor buried the report. The artifact keeps them all.
    const r = report([
      {
        line: 7,
        status: 'Survived',
        coveredBy: ['t1', 't2', 't3', 't4', 't5'],
      },
    ]);
    const text = renderMutationReport(
      mapStrykerReport(r, { excludedTests: NO_EXCLUSIONS }),
    );
    expect(text).toContain(
      'ran but did not fail: `suppression strips the reason`; ' +
        '`suppression keeps the finding`; `t3` and 2 more',
    );
    expect(text).not.toContain('`t4`');
  });

  it('joins several covering test names as separate code spans', () => {
    const r = report([
      { line: 7, status: 'Survived', coveredBy: ['t1', 't2'] },
    ]);
    expect(
      renderMutationReport(
        mapStrykerReport(r, { excludedTests: NO_EXCLUSIONS }),
      ),
    ).toContain(
      'ran but did not fail: `suppression strips the reason`; ' +
        '`suppression keeps the finding`',
    );
  });

  // The CLI builds this reason from a report path plus the parse error.
  const HOSTILE_ERROR =
    'the stryker report at /tmp/@octocat/report.json could not be read: ' +
    'Unexpected token in JSON\n  see #9 and [docs](https://evil.example)\n' +
    '# not a heading ' +
    'x'.repeat(250);

  const abstainLine = (reason: string): string =>
    renderMutationReport(abstainedReport(reason, NO_EXCLUSIONS)).split(
      '\n',
    )[1]!;

  /** The reason as GitHub displays it: `md`'s escapes and defangs undone. */
  const shownReason = (line: string): string =>
    /^Abstained \u{2014} (.*)\. This is not a pass\.$/u
      .exec(line)![1]!
      .replace(/\\\[([:.@])\\\]/g, '$1')
      .replace(/\\(.)/g, '$1');

  // #1956: the reason goes through the shared `md`, not a code span: escaped,
  // with `@user`, `#N` and URLs defanged, and no control character left.
  it('renders the abstain reason as inert Markdown on one line', () => {
    const line = abstainLine(HOSTILE_ERROR);
    expect(line).not.toMatch(/(?<!\\\[)@octocat/);
    expect(line).not.toMatch(/(?<!\\)#9/);
    expect(line).not.toMatch(/(?<!\\)\]\(/);
    expect(shownReason(line)).toMatch(
      /^the stryker report at \/tmp\/@octocat\/report\.json could not be read: Unexpected token in JSON see #9 and \[docs\]\(https:\/\/evil\.example\) # not a heading x+/,
    );
    expect(
      renderMutationReport(abstainedReport(HOSTILE_ERROR, NO_EXCLUSIONS)),
    ).not.toMatch(/^# not a heading/m);
  });

  it('truncates a long abstain reason to 200 characters with an ellipsis', () => {
    const shown = shownReason(abstainLine(HOSTILE_ERROR));
    expect(shown).toHaveLength(200);
    expect(shown.endsWith('\u{2026}')).toBe(true);
  });

  it('leaves a short abstain reason whole, with no ellipsis', () => {
    expect(abstainLine('no diff')).toBe(
      'Abstained \u{2014} no diff. This is not a pass.',
    );
  });

  it('keeps a backtick in the abstain reason inert', () => {
    expect(abstainLine('bad `files` map')).toBe(
      'Abstained \u{2014} bad \\`files\\` map. This is not a pass.',
    );
  });
});

// #1680: the allow-mutant reason is prose the PR author writes, and the
// mutator name comes from the report JSON. mdText escaped their Markdown
// structure but left `#N`, `@user` and URLs to autolink; both now render as
// code spans, like the test names and abstain reason (#1673).
describe('renderMutationReport neutralizes autolinks in reasons and mutators (#1680)', () => {
  const HOSTILE = '@someuser #12 https://evil.example';

  const suppressedLine = (reason: string): string => {
    const mapped = applyMutantSuppressions(
      mapStrykerReport(
        report([{ line: 1, status: 'Survived', coveredBy: ['t1'] }], 'a.ts'),
        { excludedTests: NO_EXCLUSIONS },
      ),
      { 'a.ts': [`x; // canary:allow-mutant ${reason}`] },
    );
    return renderMutationReport(mapped)
      .split('\n')
      .find((l) => l.startsWith('- suppressed'))!;
  };

  it('renders a hostile allow-mutant reason as one code span', () => {
    expect(suppressedLine(HOSTILE)).toBe(
      `- suppressed \`a.ts:1\`: \`${HOSTILE}\``,
    );
  });

  it('keeps a backtick in the allow-mutant reason inside one code span', () => {
    expect(suppressedLine('`y` is equivalent, see #12')).toBe(
      '- suppressed `a.ts:1`: `` `y` is equivalent, see #12 ``',
    );
  });

  it('renders a hostile mutator name as a code span', () => {
    const text = renderMutationReport(
      mapStrykerReport(
        report([
          { line: 3, status: 'Survived', coveredBy: ['t1'], mutator: HOSTILE },
        ]),
        { excludedTests: NO_EXCLUSIONS },
      ),
    );
    const line = text.split('\n').find((l) => l.startsWith('- '))!;
    expect(line).toContain(` \`${HOSTILE}\` \u{2192} `);
  });
});
