/**
 * Position-independent runner-prefix defang (#2053 review).
 *
 * runner-prefix-sinks plants a prefix where a value opens its line. This file
 * plants it in values printed MID-line (an issue message after its severity,
 * a requirement name after its spec, a perf path after `allowed —`), so no
 * call site has to be reasoned about by position: every externally sourced
 * value goes through `logLine`, and no `::` pair or `##[` survives anywhere
 * in a line the script did not mean as an annotation.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runCapture } from './subprocess-testkit.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const script = (rel: string) => join(REPO_ROOT, 'scripts', rel);

const MID = [
  ':::error::forged',
  '##[error]forged',
  ':\u200b:error::forged',
  '#\u001b[0m#[error]forged',
];

/** Pairs left anywhere in a line that is not the script's own annotation. */
const pairs = (out: string) =>
  out
    .split(/\r\n|\r|\n/)
    .filter((l) => !/^::(?:error|warning|notice)[ :]/.test(l))
    .filter((l) => /::|##\[/.test(l));

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'runner-midline-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('arch-verdict.mjs', () => {
  it.each(MID)('the mode an unexplained failure quotes %j', (mid) => {
    const path = join(dir, 'arch.json');
    writeFileSync(
      path,
      JSON.stringify({
        passed: false,
        mode: `m ${mid}`,
        newViolations: [],
        regressions: [],
        preExisting: [],
        thresholdViolations: [{ id: 'a' }],
        totalViolations: 1,
      }),
    );
    const r = runCapture('node', [script('arch-verdict.mjs'), path]);
    expect(r.output).toMatch(/UNEXPLAINED FAILURE.*forged/);
    expect(pairs(r.output)).toEqual([]);
  });
});

// A value the scripts expect to be a number or a mode, carrying a line break:
// printed raw it opens a line of its own, which `pairs` would excuse as the
// script's own annotation. So these look for the forged word at line start.
const BREAK = 'a\n::error::PWN ##[error]PWN';
// JSON.parse quotes only a short file whole.
const SHORT = 'a\n::PWN::';
const forgedLines = (out: string) =>
  out.split(/\r\n|\r|\n/).filter((l) => /^::(?:error::)?PWN/.test(l));

describe('report values outside the message fields', () => {
  const write = (name: string, body: unknown) => {
    const path = join(dir, name);
    writeFileSync(path, typeof body === 'string' ? body : JSON.stringify(body));
    return path;
  };
  const run = (name: string, args: string[], env: NodeJS.ProcessEnv = {}) =>
    runCapture('node', [script(name), ...args], {
      env: { ...process.env, GITHUB_STEP_SUMMARY: '', ...env },
    });
  const clean = { passed: true, newViolations: [], regressions: [] };
  const inert = (out: string) => {
    expect(out).toContain('PWN');
    expect(forgedLines(out)).toEqual([]);
    expect(pairs(out)).toEqual([]);
  };

  it('arch-verdict: the mode on the clean line', () => {
    const path = write('arch.json', { ...clean, mode: BREAK });
    inert(run('arch-verdict.mjs', [path]).output);
  });

  it.each(['metric', 'from', 'to'])('arch-verdict: a regression %s', (key) => {
    const row = { metric: 'm', from: 1, to: 2, [key]: BREAK };
    const path = write('arch.json', { ...clean, regressions: [row] });
    inert(run('arch-verdict.mjs', [path]).output);
  });

  it('arch-verdict: a regression with no metric field', () => {
    const regressions = [{ category: BREAK }];
    const path = write('arch.json', { ...clean, regressions });
    inert(run('arch-verdict.mjs', [path]).output);
  });

  it.each([
    ['too old', `10.${BREAK}`],
    ['unreadable', BREAK],
  ])('arch-verdict: a CLI version that is %s', (_name, version) => {
    const regressions = [{ metric: 'm', from: 1, to: 2 }];
    const path = write('arch.json', { ...clean, regressions });
    const env = { HARNESS_CLI_VERSION: version };
    inert(run('arch-verdict.mjs', [path], env).output);
  });

  it('arch-verdict: a parse error that quotes the file', () => {
    inert(run('arch-verdict.mjs', [write('arch.json', SHORT)]).output);
  });

  const report = {
    checks: [{ name: 'arch', status: 'pass', issues: [], durationMs: 1 }],
    summary: { passed: 1, failed: 0, warnings: 0, skipped: 0 },
    exitCode: 0,
  };
  it.each<[string, object]>([
    ['durationMs', { checks: [{ ...report.checks[0], durationMs: BREAK }] }],
    ['exitCode', { exitCode: BREAK }],
    ...['passed', 'failed', 'warnings', 'skipped'].map(
      (k): [string, object] => [
        `summary.${k}`,
        { summary: { ...report.summary, [k]: BREAK } },
      ],
    ),
  ])('harness-report-summary: %s', (_name, patch) => {
    const path = write('report.json', { ...report, ...patch });
    inert(run('harness-report-summary.mjs', [path]).output);
  });

  it('harness-report-summary: an arch parse error that quotes the file', () => {
    const args = [write('report.json', report), '--arch'];
    const r = run('harness-report-summary.mjs', [
      ...args,
      write('arch.json', SHORT),
    ]);
    expect(r.status).toBe(3);
    inert(r.output);
  });
});

describe('harness-report-summary.mjs', () => {
  it.each(MID)('an issue message, file and check name %j', (mid) => {
    const path = join(dir, 'report.json');
    writeFileSync(
      path,
      JSON.stringify({
        checks: [
          {
            name: `x ${mid}`,
            status: 'fail',
            durationMs: 1,
            issues: [{ severity: 'error', message: `m ${mid}`, file: mid }],
          },
        ],
        summary: { passed: 0, failed: 1, warnings: 0, skipped: 0 },
        exitCode: 1,
      }),
    );
    const r = runCapture('node', [script('harness-report-summary.mjs'), path], {
      env: { ...process.env, GITHUB_STEP_SUMMARY: '' },
    });
    expect(r.output).toContain('forged');
    expect(pairs(r.output)).toEqual([]);
  });
});

describe('traceability-verdict.mjs', () => {
  it.each(MID)('an untraced requirement name %j', async (mid) => {
    const mod = (await import(
      pathToFileURL(script('traceability-verdict.mjs')).href
    )) as {
      classifyTraceabilityReport(r: unknown): object;
      traceabilityVerdictLines(v: object): string[];
    };
    const v = mod.classifyTraceabilityReport([
      { specPath: 's.md', requirements: [{ requirementName: `r ${mid}` }] },
    ]);
    const out = mod.traceabilityVerdictLines(v).join('\n');
    expect(out).toContain('forged');
    expect(pairs(out)).toEqual([]);
  });
});

describe('perf-ratchet (perf-delta.mjs)', () => {
  const HEAD = '/home/runner/work/canary/canary';
  const BASE = '/home/runner/_temp/perf-base';
  const SIZE = (n: number) => `File has ${n} lines (threshold: 300)`;
  const report = (root: string, rows: [string, string][]) =>
    `x Validation failed (${rows.length} issues)\n\n${rows
      .map(([f, m]) => `  * ${root}/${f}\n    ${m}`)
      .join('\n')}\n`;

  function ratchet(baseline: unknown, head: [string, string][]) {
    const shared: [string, string] = ['ts/src/cli.ts', SIZE(400)];
    const files = { report: report(HEAD, [shared, ...head]) };
    const p = (n: string) => join(dir, n);
    writeFileSync(p('report.txt'), files.report);
    writeFileSync(p('base.txt'), report(BASE, [shared]));
    writeFileSync(p('baseline.json'), JSON.stringify(baseline));
    const r = spawnSync(
      process.execPath,
      [
        script('perf-ratchet.mjs'),
        ...['--report', p('report.txt'), '--baseline', p('baseline.json')],
        ...['--base-report', p('base.txt'), '--report-root', HEAD],
        ...['--base-report-root', BASE],
      ],
      { encoding: 'utf8' },
    );
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  }

  it.each(MID)('a blocking finding path %j', (mid) => {
    const r = ratchet({ maxViolations: 10 }, [[`x${mid}.mjs`, SIZE(500)]]);
    expect(r.status).toBe(1);
    expect(r.out).toContain('forged');
    expect(pairs(r.out)).toEqual([]);
  });

  it.each(MID)('an allowed finding path and allowance why %j', (mid) => {
    const path = `x${mid}.mjs`;
    const r = ratchet(
      {
        maxViolations: 10,
        deltaAllowances: [{ rule: 'file-length', path: `/${path}`, why: mid }],
      },
      [[path, SIZE(500)]],
    );
    expect(r.status).toBe(0);
    expect(r.out).toContain('allowed —');
    expect(pairs(r.out)).toEqual([]);
  });
});
