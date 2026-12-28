/**
 * CI log lines that open with a value from the branch (#2053).
 *
 * ADR 0051's `plain` keeps `::` and `##[`, so a value that starts its own log
 * line, or that a wrap moves to the start of one, could still be read by the
 * runner as a workflow command. Each case plants `:::error::`, `##[error]` and
 * an ESC or zero-width character that `plain` deletes (so `:\u200b:` rejoins
 * into `::`) at the start of the one field the sink prints first on a line,
 * then reads the real output: no line may start, after leading whitespace,
 * with `::` or `##[` other than the script's own annotation.
 *
 * The #1958 forge payload (a newline inside the value) is
 * workflow-command-sinks / workflow-command-libs; this file is the line-start
 * half that payload never exercised.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { renderReport } from '../src/analysis/batwoman/render.js';
import type { ClosureHeader } from '../src/analysis/batwoman/verdict.js';
import { resolvePersona } from '../src/core/persona.js';
import { FIXTURE_REGISTRY, HEADER, MIXED, v } from './batwoman-testkit.js';
import { runCapture } from './subprocess-testkit.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const load = async <T>(rel: string) =>
  (await import(pathToFileURL(join(REPO_ROOT, 'scripts', rel)).href)) as T;

/** Values that open with a runner command once `plain` has run. */
const LEADS = [
  ':::error::forged',
  '##[error]forged',
  ':\u200b:error::forged',
  '#\u001b[0m#[error]forged',
];

/** Lines the runner would read as a command, its own annotations excluded. */
const forged = (out: string) =>
  out
    .split(/\r\n|\r|\n/)
    .map((l) => l.trimStart())
    .filter((l) => /^(?:::|##\[)/.test(l))
    .filter((l) => !/^::(?:error|warning|notice) title=/.test(l));

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'runner-prefix-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('arch-verdict.mjs', () => {
  it.each(LEADS)(
    'a violation file or detail %j opens no command',
    async (lead) => {
      const mod = await load<{
        classifyArchReport(r: unknown): object;
        archVerdictLines(v: object): string[];
      }>('arch-verdict.mjs');
      const v = mod.classifyArchReport({
        passed: false,
        newViolations: [{ file: lead, detail: 'x' }, { detail: lead }],
        regressions: [],
        totalViolations: 2,
      });
      const out = mod.archVerdictLines(v).join('\n');
      expect(out).toContain('forged');
      expect(forged(out)).toEqual([]);
    },
  );
});

describe('traceability-verdict.mjs', () => {
  it.each(LEADS)('an untraced spec path %j opens no command', async (lead) => {
    const mod = await load<{
      classifyTraceabilityReport(r: unknown): object;
      traceabilityVerdictLines(v: object): string[];
    }>('traceability-verdict.mjs');
    const v = mod.classifyTraceabilityReport([
      { specPath: lead, requirements: [{ requirementName: 'r' }] },
    ]);
    const out = mod.traceabilityVerdictLines(v).join('\n');
    expect(out).toContain('forged');
    expect(forged(out)).toEqual([]);
  });
});

describe('harness-report-summary.mjs', () => {
  it.each(LEADS)(
    'a check name, status or severity %j opens no command',
    (lead) => {
      const path = join(dir, 'report.json');
      writeFileSync(
        path,
        JSON.stringify({
          checks: [
            {
              name: lead,
              status: lead,
              durationMs: 1,
              issues: [{ severity: lead, message: 'm' }],
            },
          ],
          summary: { passed: 0, failed: 1, warnings: 0, skipped: 0 },
          exitCode: 1,
        }),
      );
      const r = runCapture(
        'node',
        [join(REPO_ROOT, 'scripts', 'harness-report-summary.mjs'), path],
        { env: { ...process.env, GITHUB_STEP_SUMMARY: '' } },
      );
      expect(r.output).toContain('forged');
      expect(forged(r.output)).toEqual([]);
    },
  );
});

describe('batwoman report (batwoman.yml runs on push to main)', () => {
  const render = (header: Partial<ClosureHeader>) =>
    renderReport({
      header: { ...HEADER, ...header },
      repo: 'canary',
      verdicts: MIXED,
      persona: resolvePersona({ explicit: null, registry: FIXTURE_REGISTRY }),
    });

  it.each(LEADS)(
    'a merge subject that wraps %j onto its own line opens no command',
    (lead) => {
      // Every padding from 0 to 40 words, so some wrap point lands the lead
      // at the start of a continuation line, wherever WIDTH is set.
      const outs = Array.from({ length: 41 }, (_, n) =>
        render({ mergeSubject: `fix: ${'w '.repeat(n)}${lead}` }),
      );
      const all = outs.join('\n');
      expect(outs.every((o) => o.includes('forged'))).toBe(true);
      // Denominator: the lead did reach the start of a line at least once.
      expect(all).toMatch(/^ +[:#]/m);
      expect(forged(all)).toEqual([]);
    },
  );

  it.each(LEADS)('a changed-file path %j opens no command', (lead) => {
    const verdicts = [
      v(lead, 'not-exercised', `${'w '.repeat(30)}${lead}`, lead),
      v(`docs/${lead}`, 'no-probe'),
      v(lead, 'not-applicable'),
    ];
    const out = renderReport({
      header: HEADER,
      repo: 'canary',
      verdicts,
      persona: resolvePersona({ explicit: null, registry: FIXTURE_REGISTRY }),
    });
    expect(out).toContain('forged');
    expect(forged(out)).toEqual([]);
  });

  it('an ordinary subject still prints verbatim', () => {
    const out = render({ mergeSubject: 'fix(x): a: b # c' });
    expect(out).toContain('fix(x): a: b # c');
  });
});
