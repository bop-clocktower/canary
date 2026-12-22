/**
 * #2015 (phase 3 of #1966): terminal renderers neutralise each field read from
 * the repository, so a newline inside one cannot forge a line of canary's own
 * output, and `--json` documents are ASCII-escaped like every other. Each
 * test plants HOSTILE (or a path-safe variant of it) where the value is read.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildAdoptionCommand } from '../src/adoption/adoption-cli.js';
import {
  renderAbstention,
  renderGapReport,
} from '../src/analysis/clocktower/render.js';
import { renderMutationReport } from '../src/guardian/mutation-report.js';
import type { MutationReport } from '../src/guardian/mutation.js';
import { defaultMainDeps, type MainDeps } from '../src/main-deps.js';
import { invokeCanary } from './canary-cli-testkit.js';
import { FORGED, HOSTILE, expectInert } from './hostile-text-testkit.js';

// HOSTILE without its `/`, so it can name a file.
const PATH_SAFE = `e\u001b[2J\u202ev\u200bi\u009b2Jl\n${FORGED}`;

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'cli-2015-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const write = (rel: string, body: unknown): string => {
  const path = join(root, rel);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, typeof body === 'string' ? body : JSON.stringify(body));
  return path;
};

describe('clocktower renderers (#2015)', () => {
  it('print the store path and an abstention reason inert', () => {
    expectInert(
      renderGapReport({ runs: 1, tests: 1, consumers: [] }, { path: HOSTILE }),
    );
    expectInert(renderAbstention(HOSTILE, ['screech-range']));
  });
});

describe('adoption renderText (#2015)', () => {
  it('prints a hostile gate, branch and record file inert', async () => {
    write('.harness/analyses/canary-pr-guardian-pr-5.json', {
      source: 'canary-pr-guardian',
      ref: 'pr-5',
      gate: HOSTILE,
      tier: 1,
      abstained: false,
      degradedNotice: null,
      analyzedAt: '2026-09-01T00:00:00+00:00',
      summary: { total: 1, unaddressed: 0, suppressed: 0 },
    });
    write(`.harness/analyses/canary-pr-guardian-${PATH_SAFE}.json`, '{');
    const out: string[] = [];
    const deps: MainDeps = {
      ...defaultMainDeps(),
      out: (s) => out.push(s),
      err: () => undefined,
      cwd: () => root,
      runSubprocess: (_cmd, args) =>
        args[0] === 'log'
          ? { status: 0, stdout: 'feat: a (#5)', stderr: '' }
          : { status: 1, stdout: '', stderr: '' },
    };
    const cmd = buildAdoptionCommand(deps);
    cmd.exitOverride();
    await cmd.parseAsync(['--branch', HOSTILE], { from: 'user' });
    const text = out.join('\n');
    expect(text).toContain('Gate: evil');
    expectInert(text);
  });
});

describe('guardian renderMutationReport (#2015)', () => {
  const finding = {
    path: HOSTILE,
    line: 3,
    mutator: HOSTILE,
    replacement: HOSTILE,
    status: 'survived' as const,
    coveredBy: [HOSTILE],
  };
  const report = (over: Partial<MutationReport>): MutationReport => ({
    verdict: 'survivors',
    generated: 1,
    sampled: 1,
    untested: 0,
    killed: 0,
    survived: 1,
    noCoverage: 0,
    timeout: 0,
    findings: [finding],
    suppressed: [{ finding, reason: HOSTILE }],
    excludedTests: [HOSTILE],
    ...over,
  });

  it('prints every mutant, file and test field on its own line', () => {
    expectInert(renderMutationReport(report({})));
    expectInert(
      renderMutationReport(
        report({ verdict: 'abstained', abstainReason: HOSTILE }),
      ),
    );
  });
});

describe('vacuity-check --baseline FIXED lines (#2015)', () => {
  it('shows a stored anchor newline as \\x0a, never as a new line', async () => {
    write(
      't/a.test.ts',
      "import { expect, it } from 'vitest';\n" +
        "it('x', () => { const a = 1; expect(a).toBe(a); });\n",
    );
    const baseline = write('vac.json', {
      schemaVersion: 1,
      tool: 'canary vacuity-check',
      findings: [
        { file: 't/gone.test.ts', rule: 'R', anchor: HOSTILE, count: 1 },
      ],
    });
    const res = await invokeCanary(
      ['vacuity-check', 't', '--baseline', baseline],
      { cwd: root },
    );
    const all = `${res.stdout}\n${res.stderr}`;
    expect(all).toContain('FIXED');
    expect(all).toContain(`\\x0a${FORGED}`);
    for (const line of all.split('\n'))
      expect(line.trimStart().startsWith(FORGED)).toBe(false);
  });
});

describe('ci-ready (#2015)', () => {
  async function ready(): Promise<void> {
    write(
      'tests/cart.test.ts',
      "import { add } from '../src/cart.js';\nit('adds', () => {\n  expect(add(1)).toBe(1);\n});\n",
    );
    expect((await invokeCanary(['inventory', '--root', root])).code).toBe(0);
    write('.canary/critical-areas.json', {
      areas: [{ path: HOSTILE, risk_score: 9 }],
    });
  }

  it('prints an area named by the repository inert', async () => {
    await ready();
    const res = await invokeCanary(['ci-ready', '--root', root]);
    expect(res.stdout).toContain('critical-paths');
    expectInert(res.stdout);
  });

  it('--json is all ASCII and JSON.parse round-trips the area', async () => {
    await ready();
    const res = await invokeCanary(['ci-ready', '--root', root, '--json']);
    expect([...res.stdout].filter((c) => c.charCodeAt(0) > 0x7e)).toEqual([]);
    const report = JSON.parse(res.stdout) as {
      checks: { name: string; reason: string }[];
    };
    const critical = report.checks.find((c) => c.name === 'critical-paths');
    expect(critical?.reason).toContain(HOSTILE);
  });
});

describe('briefing and gen-data sinks (#2015)', () => {
  it('briefing prints a hostile --diff path and config warning inert', async () => {
    const res = await invokeCanary(
      [
        'briefing',
        '--diff',
        join(root, HOSTILE),
        '--config',
        join(root, PATH_SAFE),
      ],
      { cwd: root },
    );
    const all = `${res.stdout}\n${res.stderr}`;
    expect(all).toContain('Abstained:');
    expectInert(all);
  });

  it('gen-data prints a hostile schema path inert when it abstains', async () => {
    const schema = write(`${PATH_SAFE}.schema.json`, {
      type: 'object',
      properties: { a: {} },
    });
    const res = await invokeCanary([
      'gen-data',
      '--schema',
      schema,
      '--framework',
      'vitest',
      '--out',
      join(root, 'out'),
    ]);
    expect(res.stdout).toContain('Abstained: 0/1 fields resolved');
    expectInert(res.stdout);
  });
});
