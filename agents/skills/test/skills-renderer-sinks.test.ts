// #1965, PR B: the Markdown renderers of test-reporter, signal, sweep and
// question print test titles, ledger rows, scanned-app text and history rows
// raw. A hostile value must render inert: no escape or invisible character,
// no forged line or heading, and no live mention, `#N`, link or image. An
// ordinary value must render as before.
import { describe, expect, it } from 'vitest';

import { renderMarkdown as reporter } from '../claude-code/canary-test-reporter/scripts/render.mjs';
import { renderDigest } from '../claude-code/canary-signal/scripts/digest.mjs';
import { renderMarkdown as sweep } from '../claude-code/canary-sweep/scripts/render.mjs';
import { fixFor } from '../claude-code/canary-sweep/scripts/wcag.mjs';
import { renderMarkdown as question } from '../claude-code/canary-question/scripts/render.mjs';
import { plainSpaced } from '../lib/hardening/output.mjs';
import {
  HOSTILE,
  expectInertLines,
  expectInertMarkdown,
} from './sink-assertions.js';

const result = (over: Record<string, unknown>) => ({
  title: HOSTILE,
  status: 'failed',
  file: HOSTILE,
  line: 4,
  error: `${HOSTILE}\n\`\`\`\n# Escaped the fence\n    at x (a.ts:1:2)`,
  ...over,
});
const reportData = (results: unknown[]) => ({
  total: results.length,
  passed: 0,
  failed: 1,
  flaky: 1,
  skipped: 0,
  duration_ms: 1000,
  results,
});

describe('test-reporter (#1965)', () => {
  it('a hostile title, file and error render inert', () => {
    const text = reporter(
      reportData([result({}), result({ status: 'flaky' })]),
    );
    expectInertMarkdown(text);
    // The error fence is longer than the backtick run inside it, so the
    // forged heading after that run is still fenced text.
    expect(text).toMatch(/^````\n[^]*^# Escaped the fence\n[^]*^````$/m);
  });

  it('keeps an ordinary failure byte-for-byte', () => {
    const text = reporter(
      reportData([
        result({
          title: 'login works',
          file: 'a.spec.ts',
          error: 'boom\n  at x',
        }),
      ]),
    );
    expect(text).toContain(
      '\n### login works\n\n`a.spec.ts:4`\n\n```\nboom\n  at x\n```\n',
    );
  });
});

const metric = (value: number) => ({ value, denominator: 3 });
const tally = (over: Record<string, unknown> = {}) => ({
  state: 'ok',
  branch: HOSTILE,
  window: {
    since: new Date('2026-12-01T00:00:00Z'),
    until: new Date('2026-12-08T00:00:00Z'),
  },
  sample: { runs: 30, suites: 2, days: 7 },
  tests: metric(10),
  preMerge: metric(1),
  reached: metric(0),
  flaky: { abstained: true, reason: HOSTILE },
  quarantine: {
    ...metric(1),
    undated: 0,
    byKind: [[HOSTILE, 1]],
    byCause: [['timing', 1]],
  },
  undatedRuns: 0,
  unbranched: 0,
  unitemizedRuns: 0,
  dark: [`${HOSTILE}: not read`],
  ...over,
});

describe('signal (#1965)', () => {
  it('hostile ledger kinds, branches and dark sources render inert', () => {
    const { markdown, chatBlock } = renderDigest(tally());
    expectInertMarkdown(markdown);
    expectInertLines(chatBlock);
  });

  it('keeps an ordinary digest line', () => {
    const { markdown } = renderDigest(
      tally({ branch: 'main', dark: ['ci: no CI source'] }),
    );
    expect(markdown).toContain(
      '- Failures caught on branches other than main: 1 distinct failing test across 3 runs',
    );
    expect(markdown).toContain('- ci: no CI source');
  });
});

const finding = (over: Record<string, unknown> = {}) => ({
  component: HOSTILE,
  rule: HOSTILE,
  attribution: HOSTILE,
  occurrences: 1,
  pages: [HOSTILE],
  impact: HOSTILE,
  wcag: { labelled: true, criteria: [HOSTILE], level: HOSTILE },
  sample_targets: [HOSTILE],
  // report.mjs takes the fix from fixFor, fed axe's rule, help and URL.
  fix: fixFor(HOSTILE, HOSTILE, HOSTILE),
  ...over,
});
const sweepReport = (f: unknown) => ({
  summary: {
    abstained: false,
    pages: 1,
    rule_evaluations: 3,
    violation_nodes: 1,
    components: 1,
    unattributed_nodes: 0,
    findings: 1,
  },
  findings: [f],
  coverage: {
    routes_scanned: 1,
    routes_expected: 2,
    routes_unscanned: [HOSTILE],
  },
});

describe('sweep (#1965)', () => {
  it('hostile DOM attributes, URLs and selectors render inert', () => {
    expectInertMarkdown(sweep(sweepReport(finding())));
  });

  it('keeps an ordinary finding', () => {
    const text = sweep(
      sweepReport(
        finding({
          component: 'Nav',
          rule: 'color-contrast',
          attribution: 'data-component',
          pages: ['home'],
          impact: 'serious',
          wcag: { labelled: true, criteria: ['1.4.3'], level: 'AA' },
          sample_targets: ['nav > a'],
          fix: 'Raise the contrast.',
        }),
      ),
    );
    expect(text).toContain('### Nav — `color-contrast`');
    expect(text).toContain('Example selector(s): `nav > a`');
    expect(text).toContain('Fix: Raise the contrast.');
  });
});

const evidence = [{ signal: HOSTILE, source: HOSTILE, detail: HOSTILE }];
const brief = (over: Record<string, unknown> = {}) => ({
  test: HOSTILE,
  fidelity: 'full',
  denominator: { observations: 5, failures: 1, runs_in_store: 5 },
  abstained: null,
  target: {
    run_id: HOSTILE,
    commit_sha: HOSTILE,
    timestamp: HOSTILE,
    status: HOSTILE,
    last_pass_commit_sha: HOSTILE,
  },
  hypotheses: [{ id: 'test-defect', for: evidence, against: [] }],
  neutral: evidence,
  not_checked: [{ source: HOSTILE, reason: HOSTILE }],
  disambiguate: [HOSTILE],
  ...over,
});

describe('question (#1965)', () => {
  it('hostile history rows render inert', () => {
    expectInertMarkdown(question(brief()));
    expectInertMarkdown(question(brief({ abstained: { reason: HOSTILE } })));
  });

  it('keeps an ordinary title and bullet', () => {
    const row = {
      signal: 'retry',
      source: 'history',
      detail: 'passed on retry',
    };
    const text = question(
      brief({ test: 'login works', neutral: [row], not_checked: [] }),
    );
    expect(text).toMatch(/^# canary-question: login works$/m);
    expect(text).toContain('- `retry` (history): passed on retry');
  });
});

describe('plainSpaced (#1965)', () => {
  it('keeps every run of spaces, so alignment survives', () => {
    expect(plainSpaced('  a  b   c')).toBe('  a  b   c');
  });

  it('flattens everything else as plain does', () => {
    // The `::` is split as well, wherever it sits (#2053).
    expect(plainSpaced('  a\u001b[2J\n::x  \u202eb')).toBe('  a : :x  b');
  });
});
