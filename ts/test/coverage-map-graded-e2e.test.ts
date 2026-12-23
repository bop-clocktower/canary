import {
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { CliExitError } from '../src/cli-common.js';
import { buildCoverageMapCommand } from '../src/coverage-map/cli.js';
import { md } from '../src/core/md-code.js';

const FIXTURES = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'coverage-map',
);
const ROOT = join(FIXTURES, 'monorepo');
const GRADED = join(FIXTURES, 'monorepo-graded');
const CONFIG = join(GRADED, 'coverage.json');
const VITEST = join(GRADED, 'vitest.json');
const ISSUE = 'https://github.com/acme/app/issues/123';
const NOW_AT = '2026-12-22T00:00:00Z';
const NOW = ['--now', NOW_AT];
const tmps: string[] = [];
afterEach(() => {
  for (const t of tmps.splice(0)) rmSync(t, { recursive: true, force: true });
});
const tmpDir = (): string => {
  const t = mkdtempSync(join(tmpdir(), 'cm-e2e-'));
  tmps.push(t);
  return t;
};

async function report(
  args: string[],
): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const cmd = buildCoverageMapCommand({
    out: (s) => out.push(s),
    err: (s) => err.push(s),
    cwd: () => ROOT,
  });
  let code = 0;
  try {
    await cmd.parseAsync(['report', '--root', ROOT, ...args], {
      from: 'user',
    });
  } catch (e) {
    if (!(e instanceof CliExitError)) throw e;
    code = e.code;
  }
  return { code, out: out.join('\n'), err: err.join('\n') };
}

type Cells = Record<string, Record<string, unknown>>;
async function cells(args: string[]): Promise<Record<string, Cells>> {
  const r = await report([...args, '--json']);
  const json = JSON.parse(r.out) as {
    journeys: { id: string; cells: Cells }[];
  };
  return Object.fromEntries(json.journeys.map((j) => [j.id, j.cells]));
}

/** The graded config with extra keys, written to a temp file. */
function config(extra: Record<string, unknown>): string {
  const base = JSON.parse(readFileSync(CONFIG, 'utf-8')) as Record<
    string,
    unknown
  >;
  const path = join(tmpDir(), 'coverage.json');
  writeFileSync(path, JSON.stringify({ ...base, ...extra }));
  return path;
}

const GRADE = ['--config', CONFIG, '--results', VITEST, ...NOW];

describe('coverage-map report on the graded fixture (wildcat P2)', () => {
  it('C2: ui_e2e is gap and the headline prints both numbers', async () => {
    const r = await report(GRADE);
    expect(r.code).toBe(0);
    expect(r.out).toContain(
      '**0 of 2 journeys covered at every depth** (0 of 2 at every automated depth, manual left out)',
    );
    expect(r.out).toContain(
      '- Results read: 2 (0 from 0 --runs file(s); 2 from 1 source(s)); on placed test files: 2; unjoinable paths: 0',
    );
    expect(r.out).not.toContain('Runs read');
    expect(r.out).toMatch(
      /\| admin-member-lookup \| covered \(1 fresh\) · files \(1\) \| gap \| gap \| unknown \(no catalog adapter\) \| gap \| gap \|/,
    );
  });

  it('C2: ui_e2e reads waived (issue) once a waiver is declared', async () => {
    const waivers = ['api', 'ui_e2e', 'manual', 'perf', 'a11y'].map(
      (depth) => ({
        journey: 'admin-member-lookup',
        depth,
        reason: 'Staff login needs an SSO broker not yet in test',
        issue: ISSUE,
      }),
    );
    const r = await report([
      '--config',
      config({ waivers }),
      '--results',
      VITEST,
      ...NOW,
    ]);
    expect(r.out).toContain(`waived (${md(ISSUE)})`);
    expect(r.out).toContain('**1 of 2 journeys covered at every depth**');
  });

  it('C5: a failing result keeps the cell covered with a failure marker; every cell carries four counts', async () => {
    const c = await cells(GRADE);
    expect(c['member-points']?.unit).toMatchObject({
      state: 'covered',
      marker: 'failure',
      tests: 1,
      fresh: 1,
      failing: 1,
      blocked: 0,
    });
    for (const cell of Object.values(c).flatMap((j) => Object.values(j)))
      expect(Object.keys(cell)).toEqual(
        expect.arrayContaining(['tests', 'fresh', 'failing', 'blocked']),
      );
  });

  it('C5: a cell whose results all skipped reads skipped', async () => {
    const skipped = join(tmpDir(), 'vitest.json');
    const all = JSON.parse(readFileSync(VITEST, 'utf-8')) as {
      testResults: { assertionResults: { status: string }[] }[];
    };
    for (const f of all.testResults)
      for (const a of f.assertionResults) a.status = 'skipped';
    writeFileSync(skipped, JSON.stringify(all));
    const c = await cells(['--config', CONFIG, '--results', skipped, ...NOW]);
    expect(c['admin-member-lookup']?.unit).toMatchObject({
      state: 'skipped',
      fresh: 0,
    });
  });

  it('C6: past its window a depth reads stale with its last run', async () => {
    const c = await cells([
      '--config',
      CONFIG,
      '--results',
      VITEST,
      '--now',
      '2027-01-10T00:00:00Z',
    ]);
    expect(c['admin-member-lookup']?.unit).toMatchObject({
      state: 'stale',
      lastRun: '2026-12-20',
    });
  });

  it('C6: a --now in the past ignores results dated after it', async () => {
    const before = ['--now', '2026-12-19T00:00:00Z'];
    const c = await cells(['--config', CONFIG, '--results', VITEST, ...before]);
    expect(c['member-points']?.unit).toMatchObject({
      state: 'unknown',
      fresh: 0,
      failing: 0,
    });
    expect(c['member-points']?.unit).not.toHaveProperty('marker');
  });

  it('C6: a JUnit report with no timestamp is never fresh, however new its file', async () => {
    // A cached report keeps a new mtime; dating by it once made this covered.
    const junit = join(tmpDir(), 'junit.xml');
    writeFileSync(
      junit,
      '<testsuites><testsuite name="acme" tests="1"><testcase classname="format" name="formats points" file="console/admin/app/utils/format.test.js"/></testsuite></testsuites>',
    );
    // Pin the file mtime to --now: dating by mtime would make it fresh.
    const at = new Date(NOW_AT);
    utimesSync(junit, at, at);
    const r = await report(['--config', CONFIG, '--results', junit, ...NOW]);
    const c = await cells(['--config', CONFIG, '--results', junit, ...NOW]);
    expect(c['admin-member-lookup']?.unit).toMatchObject({
      state: 'stale',
      fresh: 0,
    });
    expect(r.out).toContain(
      `1 with no timestamp, so never fresh: ${relative(ROOT, junit)} (1 row(s))`,
    );
  });

  it('C6: a source that cannot be read makes the cell unknown and names it', async () => {
    // Outside --root, so named relative to the working directory (ROOT here).
    const missing = join(GRADED, 'no-such-report.json');
    const c = await cells(['--config', CONFIG, '--results', missing, ...NOW]);
    expect(c['admin-member-lookup']?.unit).toMatchObject({
      state: 'unknown',
      source:
        'results not read: ../monorepo-graded/no-such-report.json (not found)',
    });
  });

  it('C7: na only for ui:false; a waiver without an issue fails validation', async () => {
    const noUi = config({
      journeys: [
        {
          id: 'admin-member-lookup',
          ui: false,
          deployables: ['console/admin'],
        },
      ],
    });
    const c = await cells(['--config', noUi, '--results', VITEST, ...NOW]);
    expect([
      c['admin-member-lookup']?.ui_e2e?.state,
      c['admin-member-lookup']?.a11y?.state,
    ]).toEqual(['na', 'na']);
    expect(c['admin-member-lookup']?.api?.state).toBe('gap');
    const bad = config({
      waivers: [
        { journey: 'admin-member-lookup', depth: 'ui_e2e', reason: 'SSO' },
      ],
    });
    const r = await report(['--config', bad, ...NOW]);
    expect(r.code).toBe(2);
    expect(r.err).toContain('waivers[0]: "issue" required');
  });

  it('C7: ui_e2e and a11y on a ui: true journey are never na', async () => {
    // ui omitted defaults to true; tests or none, results or none, never na.
    const omitted = config({
      journeys: [{ id: 'admin-member-lookup', deployables: ['console/admin'] }],
    });
    const runs = [
      GRADE,
      ['--config', CONFIG, ...NOW],
      ['--config', omitted, '--results', VITEST, ...NOW],
    ];
    const states: string[] = [];
    for (const args of runs)
      for (const j of Object.values(await cells(args)))
        states.push(String(j.ui_e2e?.state), String(j.a11y?.state));
    expect(states).toHaveLength(10);
    expect(states).not.toContain('na');
    expect(new Set(states)).toEqual(new Set(['gap']));
  });

  it('C15: manual reads unknown (no catalog adapter), never gap', async () => {
    const c = await cells(GRADE);
    for (const j of Object.values(c))
      expect(j.manual).toMatchObject({
        state: 'unknown',
        source: 'no catalog adapter',
      });
  });
});
