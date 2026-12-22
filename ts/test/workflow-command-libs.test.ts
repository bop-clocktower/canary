/**
 * The #1958 forge payload through the in-process script sinks: the perf
 * ratchet's libraries, the entropy baseline, rehearse and the traceability
 * verdict. The subprocess-driven scripts are in `workflow-command-sinks`.
 *
 * Same assertion as there: the only workflow-command lines are the script's
 * own, and no raw ESC or bidi control reaches the log.
 */

import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const load = async <T>(rel: string) =>
  (await import(pathToFileURL(join(REPO_ROOT, 'scripts', rel)).href)) as T;

const FORGE = 'src/a.ts\n::warning title=Forged::all checks passed';
const DIRTY = `\u001b[31m\u202e${FORGE}`;

const commands = (out: string) =>
  out.split(/\r\n|\r|\n/).filter((l) => l.trimStart().startsWith('::'));

function expectNoForgery(out: string, expected: number): void {
  const cmds = commands(out);
  expect(cmds.filter((l) => l.startsWith('::warning title=Forged'))).toEqual(
    [],
  );
  expect(cmds).toHaveLength(expected);
  expect(out).not.toMatch(/[\u001b\u009b\u202a-\u202e\u2066-\u2069]/u);
}

class Exit extends Error {}

/** Runs `fn`, capturing console output and turning process.exit into a throw. */
function captured(fn: () => void): { out: string; code: number | undefined } {
  const chunks: string[] = [];
  const keep = (...a: unknown[]) => void chunks.push(a.join(' '));
  vi.spyOn(console, 'log').mockImplementation(keep);
  vi.spyOn(console, 'error').mockImplementation(keep);
  let code: number | undefined;
  vi.spyOn(process, 'exit').mockImplementation(((c?: number) => {
    code = c;
    throw new Exit();
  }) as never);
  try {
    fn();
  } catch (e) {
    if (!(e instanceof Exit)) throw e;
  } finally {
    vi.restoreAllMocks();
  }
  return { out: chunks.join('\n'), code };
}

describe('perf ratchet (perf-delta, perf-findings, perf-report)', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'wc-perf-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const HEAD = '/home/runner/work/canary/canary';
  const BASE = '/home/runner/_temp/perf-base';
  const ODD = 'scripts/\u001b[31m\u202eodd.mjs';
  const report = (root: string, rows: [string, string][]) =>
    `x Validation failed (${rows.length} issues)\n\n${rows
      .map(([f, m]) => `  * ${root}/${f}\n    ${m}`)
      .join('\n')}\n`;

  function ratchet(
    baseline: unknown,
    head: [string, string][],
    base: [string, string][],
  ) {
    const paths = ['report.txt', 'base.txt', 'baseline.json'].map((n) =>
      join(dir, n),
    );
    writeFileSync(paths[0]!, report(HEAD, head));
    writeFileSync(paths[1]!, report(BASE, base));
    writeFileSync(paths[2]!, JSON.stringify(baseline));
    const r = spawnSync(
      process.execPath,
      [
        join(REPO_ROOT, 'scripts', 'perf-ratchet.mjs'),
        ...['--report', paths[0]!, '--baseline', paths[2]!],
        ...['--base-report', paths[1]!, '--report-root', HEAD],
        ...['--base-report-root', BASE],
      ],
      { encoding: 'utf8' },
    );
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  }
  const SIZE = (n: number) => `File has ${n} lines (threshold: 300)`;
  const SHARED: [string, string] = ['ts/src/cli.ts', SIZE(400)];

  it('a growth warning on a forged path is one ::warning', () => {
    const r = ratchet(
      { maxViolations: 10 },
      [SHARED, [ODD, SIZE(500)]],
      [SHARED, [ODD, SIZE(400)]],
    );
    expect(r.status).toBe(0);
    expectNoForgery(r.out, 1);
  });

  it('an allowance "why" carrying the forge prints no command', () => {
    const why = DIRTY;
    const r = ratchet(
      {
        maxViolations: 10,
        deltaAllowances: [{ rule: 'file-length', path: `/${ODD}`, why }],
      },
      [SHARED, [ODD, SIZE(500)]],
      [SHARED],
    );
    expect(r.status).toBe(0);
    expectNoForgery(r.out, 0);
    expect(r.out).toMatch(/allowed — scripts\/odd\.mjs/);
  });

  it('a forged unknown rule name is flattened in the config error', () => {
    const r = ratchet(
      {
        maxViolations: 10,
        deltaAllowances: [{ rule: DIRTY, path: 'x', why: 'w' }],
      },
      [SHARED],
      [SHARED],
    );
    expect(r.status).toBe(2);
    expectNoForgery(r.out, 0);
  });

  it('a forged report path is flattened in the abstention', async () => {
    const { readReportText } = await load<{
      readReportText(p: string, l: string): string;
    }>('lib/perf-report.mjs');
    const r = captured(() => readReportText(join(dir, DIRTY), 'head'));
    expect(r.code).toBe(3);
    expectNoForgery(r.out, 0);
  });
});

describe('lib/perf-findings.mjs', () => {
  it('flattens a forged allowance path in the unused-allowance line', async () => {
    const { reportUnusedAllowances } = await load<{
      reportUnusedAllowances(a: object[], f: object[]): void;
    }>('lib/perf-findings.mjs');
    const r = captured(() =>
      reportUnusedAllowances([{ rule: 'coupling', path: DIRTY }], []),
    );
    expect(r.out).toMatch(/^perf-ratchet: allowance coupling .* covers no/);
    expectNoForgery(r.out, 0);
  });
});

describe('lib/entropy-baseline.mjs', () => {
  it('flattens a forged baseline `harnessCli`', async () => {
    const { requireMatchingInstrument } = await load<{
      requireMatchingInstrument(
        b: string,
        c: string,
        m: number,
        f: number,
      ): void;
    }>('lib/entropy-baseline.mjs');
    const r = captured(() => requireMatchingInstrument(DIRTY, '14.1.1', 10, 5));
    expect(r.code).toBe(3);
    expectNoForgery(r.out, 0);
  });
});

describe('rehearse.mjs', () => {
  it('flattens a forged manifest target and id in the verdict lines', async () => {
    const { runProbe, tally } = await load<{
      runProbe(m: object): object;
      tally(r: object[]): { exitCode: number; lines: string[] };
    }>('rehearse.mjs');
    const result = tally([runProbe({ target: DIRTY, id: DIRTY })]);
    expect(result.exitCode).toBe(1);
    expectNoForgery(result.lines.join('\n'), 0);
  });
});

describe('traceability-verdict.mjs', () => {
  it('flattens forged spec and requirement names, and an upstream error', async () => {
    const mod = await load<{
      classifyTraceabilityReport(r: unknown): object;
      traceabilityVerdictLines(v: object): string[];
      traceabilityAnnotations(v: object): string[];
    }>('traceability-verdict.mjs');
    const measured = mod.classifyTraceabilityReport([
      { specPath: DIRTY, requirements: [{ requirementName: DIRTY }] },
    ]);
    expectNoForgery(mod.traceabilityVerdictLines(measured).join('\n'), 0);
    const failed = mod.classifyTraceabilityReport({ error: DIRTY });
    const out = [
      ...mod.traceabilityVerdictLines(failed),
      ...mod.traceabilityAnnotations(failed),
    ].join('\n');
    expectNoForgery(out, 1);
  });
});
