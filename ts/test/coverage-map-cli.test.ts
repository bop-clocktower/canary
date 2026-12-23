import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { CliExitError } from '../src/cli-common.js';
import { EXIT_ABSTAINED } from '../src/core/gate-result.js';
import { buildCoverageMapCommand } from '../src/coverage-map/cli.js';
import { DEFAULT_HISTORY } from '../src/coverage-map/results/collect.js';
import { NdjsonHistoryStore } from '../src/history/ndjson-store.js';

const FIXTURE = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'coverage-map',
  'monorepo',
);
/**
 * The zero-denominator notice: gateOutcome's summary line, then why the
 * denominator collapsed and the first fix step (AGENTS.md new-gate checklist).
 */
const SUMMARY =
  '\u{26A0} Abstained \u{2014} verified zero items; this is not a pass.';
const ABSTAINED = new RegExp(
  `^${SUMMARY}\\nNothing to map under .* \\(0 journeys; 0 deployables to map: \\d+ files listed, \\d+ tracked files skipped in dependency directories; \\d+ exempt, \\d+ ignored, \\d+ unclassified; \\d+ test files\\)\\. First step: declare journeys in \\.canary/coverage\\.json, or point --root at the repository root\\.$`,
  'u',
);
const goneNotice = (root: string): string =>
  `${SUMMARY}\nRoot does not exist or is not a directory: ${root}. First step: point --root at an existing directory.`;
let tmp = '';
afterEach(() => {
  if (tmp !== '') rmSync(tmp, { recursive: true, force: true });
  tmp = '';
});

async function report(
  args: string[],
): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const cmd = buildCoverageMapCommand({
    out: (s) => out.push(s),
    err: (s) => err.push(s),
    cwd: () => FIXTURE,
  });
  let code = 0;
  try {
    await cmd.parseAsync(['report', ...args], { from: 'user' });
  } catch (e) {
    if (e instanceof CliExitError) code = e.code;
    else throw e;
  }
  return { code, out: out.join('\n'), err: err.join('\n') };
}

describe('canary coverage-map report', () => {
  it('lists console/admin as an unmapped mfe with no configuration (criterion 1)', async () => {
    const r = await report(['--root', FIXTURE]);
    expect(r.code).toBe(0);
    expect(r.out).toContain('| console/admin | mfe | **unmapped** |');
    expect(r.out).toContain(
      'Unmapped deployables (3): apps/api, apps/web, console/admin.',
    );
  });

  it('prints the deployable count and the unclassified row (criterion 3)', async () => {
    const r = await report(['--root', FIXTURE]);
    expect(r.out).toContain(
      '- Deployables: 5 (0 mapped; 3 unmapped; 2 exempt (package); 0 ignored)',
    );
    expect(r.out).toContain(
      'Unclassified (1): tools/legacy-widget (webpack.config.js).',
    );
  });

  it('lists unplaced items, resolving --runs against the working directory (criterion 4)', async () => {
    const r = await report([
      '--root',
      FIXTURE,
      '--runs',
      'runs/web-e2e.run.json',
    ]);
    expect(r.code).toBe(0);
    expect(r.out).toContain('## Unplaced (5)');
    expect(r.out).toContain(
      '- console/admin/app/utils/format.test.js: no journey',
    );
  });

  it('warns on stderr about a --runs file with results: [] (N10)', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'cm-cli-'));
    const run = join(tmp, 'empty.run.json');
    writeFileSync(
      run,
      JSON.stringify({ contract: 'canary.run/1', results: [] }),
    );
    const r = await report(['--root', FIXTURE, '--runs', run]);
    expect(r.code).toBe(0);
    expect(r.err).toBe(
      `coverage-map: warning: ${run}: results is []; the run contributed 0 results to the map`,
    );
  });

  it('prints the runs and results read in the header and JSON (N10)', async () => {
    const args = ['--root', FIXTURE, '--runs', 'runs/web-e2e.run.json'];
    expect((await report(args)).out).toContain(
      '- Results read: 2 (2 from 1 --runs file(s); 0 from 0 source(s))',
    );
    const json = JSON.parse((await report([...args, '--json'])).out) as {
      denominator: { runsRead: number; resultsRead: number };
    };
    expect(json.denominator).toMatchObject({ runsRead: 1, resultsRead: 2 });
  });

  it('prints canary.coverage/1 with --json', async () => {
    const r = await report(['--root', FIXTURE, '--json']);
    const json = JSON.parse(r.out) as {
      schema: string;
      deployables: { id: string; mapped: boolean; kind: string }[];
    };
    expect(json.schema).toBe('canary.coverage/1');
    expect(
      json.deployables.find((d) => d.id === 'console/admin'),
    ).toMatchObject({ kind: 'mfe', mapped: false });
  });

  it('carries checked and abstained in --json, counting journeys and deployables to map', async () => {
    const r = await report(['--root', FIXTURE, '--json']);
    const json = JSON.parse(r.out) as { checked: number; abstained: boolean };
    // 0 journeys + 3 deployables to map (apps/api, apps/web, console/admin).
    expect(json.checked).toBe(3);
    expect(json.abstained).toBe(false);
  });

  it('abstains with exit 3, never a pass, when there is nothing to map', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'cm-cli-'));
    const r = await report(['--root', tmp]);
    expect(r.code).toBe(EXIT_ABSTAINED);
    expect(r.out).toMatch(ABSTAINED);
  });

  it('abstains when the only marker is a root package.json, an exempt package', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'cm-cli-'));
    writeFileSync(join(tmp, 'package.json'), '{"name": "acme-lib"}');
    const r = await report(['--root', tmp]);
    expect(r.code).toBe(EXIT_ABSTAINED);
    expect(r.out).toMatch(ABSTAINED);
    expect(r.out).toContain('1 exempt, 0 ignored');
    expect(r.out).not.toContain('# Coverage map');
  });

  it('abstains when every deployable is ignored by the manifest', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'cm-cli-'));
    mkdirSync(join(tmp, 'apps', 'web'), { recursive: true });
    writeFileSync(join(tmp, 'apps', 'web', 'next.config.mjs'), '');
    mkdirSync(join(tmp, '.canary'));
    writeFileSync(
      join(tmp, '.canary', 'coverage.json'),
      JSON.stringify({
        schema: 'canary.coverage-config/1',
        ignore: [{ path: 'apps/**', reason: 'Demo apps' }],
      }),
    );
    const r = await report(['--root', tmp]);
    expect(r.code).toBe(EXIT_ABSTAINED);
    expect(r.out).toContain('0 exempt, 1 ignored');
  });

  it('maps, not abstains, once one deployable is neither exempt nor ignored (control)', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'cm-cli-'));
    writeFileSync(join(tmp, 'package.json'), '{"name": "acme-lib"}');
    mkdirSync(join(tmp, 'apps', 'web'), { recursive: true });
    writeFileSync(join(tmp, 'apps', 'web', 'next.config.mjs'), '');
    const r = await report(['--root', tmp]);
    expect(r.code).toBe(0);
    expect(r.out).toContain('| apps/web | web | **unmapped** |');
  });

  it('abstains with exit 3 and names the root when it does not exist', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'cm-cli-'));
    const missing = join(tmp, 'no-such-root');
    const r = await report(['--root', missing]);
    expect(r.code).toBe(EXIT_ABSTAINED);
    expect(r.out).toBe(goneNotice(missing));
  });

  it('with --json, abstains with {abstained: true, reason, checked: 0} on stdout and exit 3 (N4)', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'cm-cli-'));
    writeFileSync(join(tmp, 'package.json'), '{"name": "acme-lib"}');
    const empty = await report(['--root', tmp, '--json']);
    expect(empty.code).toBe(EXIT_ABSTAINED);
    const json = JSON.parse(empty.out) as Record<string, unknown> & {
      denominator: Record<string, number>;
    };
    expect(json).not.toHaveProperty('static');
    expect(json).toMatchObject({
      schema: 'canary.coverage/1',
      checked: 0,
      abstained: true,
      firstStep:
        'declare journeys in .canary/coverage.json, or point --root at the repository root',
    });
    expect(json.reason).toMatch(
      /^Nothing to map under .* \(0 journeys; 0 deployables to map: 1 files listed, 0 tracked files skipped in dependency directories; 1 exempt, 0 ignored, 0 unclassified; 0 test files\)$/,
    );
    expect(json.denominator).toMatchObject({
      journeys: 0,
      deployables: 1,
      unmapped: 0,
    });
    // The human notice stays on stderr, in the gateOutcome wording.
    expect(empty.err).toMatch(ABSTAINED);
  });

  it('with --json, a missing root prints the same JSON shape with a zero denominator (N4)', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'cm-cli-'));
    const missing = join(tmp, 'no-such-root');
    const gone = await report(['--root', missing, '--json']);
    expect(gone.code).toBe(EXIT_ABSTAINED);
    const json = JSON.parse(gone.out) as Record<string, unknown> & {
      denominator: Record<string, number>;
    };
    expect(json).toMatchObject({
      checked: 0,
      abstained: true,
      reason: `Root does not exist or is not a directory: ${missing}`,
      firstStep: 'point --root at an existing directory',
    });
    const fields = Object.keys(
      (
        JSON.parse((await report(['--root', FIXTURE, '--json'])).out) as {
          denominator: Record<string, number>;
        }
      ).denominator,
    );
    expect(Object.keys(json.denominator)).toEqual(fields);
    // Every count is zero; the ungraded unmapped-endpoint count stays null.
    expect(json.denominator).toEqual(
      Object.fromEntries(
        fields.map((k) => [k, k === 'unmappedEndpoints' ? null : 0]),
      ),
    );
    expect(gone.err).toBe(goneNotice(missing));
  });

  it('exits 2 and names the entry when notApplicable lacks a reason (criterion 18)', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'cm-cli-'));
    mkdirSync(join(tmp, '.canary'));
    writeFileSync(
      join(tmp, '.canary', 'coverage.json'),
      JSON.stringify({
        schema: 'canary.coverage-config/1',
        notApplicable: [
          {
            journey: 'acme:member-app/login',
            issue: 'https://github.com/acme/app/issues/1',
          },
        ],
      }),
    );
    const r = await report(['--root', tmp]);
    expect(r.code).toBe(2);
    expect(r.err).toBe(
      'coverage-map: .canary/coverage.json: notApplicable[0]: "reason" required',
    );
  });

  it('maps the working directory when --root is not given', async () => {
    const r = await report([]);
    expect(r.code).toBe(0);
    expect(r.out).toContain(
      '- Deployables: 5 (0 mapped; 3 unmapped; 2 exempt (package); 0 ignored)',
    );
  });

  it('reads the manifest --config names instead of .canary/coverage.json', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'cm-cli-'));
    mkdirSync(join(tmp, 'ops'));
    writeFileSync(
      join(tmp, 'ops', 'coverage.json'),
      JSON.stringify({
        schema: 'canary.coverage-config/1',
        journeys: [{ id: 'login' }, { id: 'checkout' }],
      }),
    );
    const plain = await report(['--root', tmp]);
    expect(plain.code).toBe(EXIT_ABSTAINED);
    const r = await report([
      '--root',
      tmp,
      '--config',
      'ops/coverage.json',
      '--json',
    ]);
    expect(r.code).toBe(0);
    const json = JSON.parse(r.out) as { journeys: { id: string }[] };
    expect(json.journeys.map((j) => j.id).sort()).toEqual([
      'checkout',
      'login',
    ]);
  });

  it('exits 2 and names the file when --config names a manifest that does not exist', async () => {
    const r = await report(['--root', FIXTURE, '--config', 'no-such.json']);
    expect(r.code).toBe(2);
    expect(r.err).toBe('coverage-map: no-such.json: not found');
    expect(r.out).toBe('');
  });

  describe('an invalid template (S7)', () => {
    function rootWithBrokenTemplate(extendsIt: boolean): string {
      tmp = mkdtempSync(join(tmpdir(), 'cm-cli-'));
      mkdirSync(join(tmp, '.canary', 'coverage-templates', 'acme'), {
        recursive: true,
      });
      writeFileSync(
        join(tmp, '.canary', 'coverage-templates', 'acme', 'broken.json'),
        JSON.stringify({
          schema: 'canary.coverage-template/1',
          id: 'acme:broken',
        }),
      );
      writeFileSync(
        join(tmp, '.canary', 'coverage.json'),
        JSON.stringify({
          schema: 'canary.coverage-config/1',
          extends: extendsIt ? ['acme:broken'] : [],
          journeys: [{ id: 'login' }],
        }),
      );
      return tmp;
    }
    const problem =
      '.canary/coverage-templates/acme/broken.json: "journeys" must be a non-empty array of { "id", "name", "ui" }';

    it('is a warning on stderr, not a failure, when nothing extends it', async () => {
      const r = await report(['--root', rootWithBrokenTemplate(false)]);
      expect(r.code).toBe(0);
      expect(r.err).toBe(
        `coverage-map: warning: ${problem} (not extended, so skipped)`,
      );
      expect(r.out).toContain('login');
    });

    it('still fails with exit 2 when the manifest extends it', async () => {
      const r = await report(['--root', rootWithBrokenTemplate(true)]);
      expect(r.code).toBe(2);
      expect(r.err).toContain(`coverage-map: ${problem}`);
      expect(r.out).toBe('');
    });
  });

  it('names the tracked files it skipped when nothing is left to map (#1988)', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'cm-cli-'));
    mkdirSync(join(tmp, 'node_modules', 'x'), { recursive: true });
    writeFileSync(join(tmp, 'node_modules', 'x', 'package.json'), '{}');
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
    );
    execFileSync('git', ['init', '-q'], { cwd: tmp, env });
    execFileSync('git', ['add', '-f', '.'], { cwd: tmp, env });
    const r = await report(['--root', tmp]);
    expect(r.code).toBe(EXIT_ABSTAINED);
    expect(r.out).toContain(
      '0 files listed, 1 tracked files skipped in dependency directories;',
    );
  });

  it('exits 2 on a --now that is not a date-time', async () => {
    const r = await report(['--root', FIXTURE, '--now', 'yesterday']);
    expect(r.code).toBe(2);
    expect(r.err).toBe(
      'coverage-map: --now must be an ISO date-time, e.g. 2026-12-22T00:00:00Z (got "yesterday")',
    );
  });

  it('escapes control characters in a bad --now it echoes (#1966)', async () => {
    const r = await report(['--root', FIXTURE, '--now', '\u001b[31mred']);
    expect(r.code).toBe(2);
    expect(r.err).toBe(
      'coverage-map: --now must be an ISO date-time, e.g. 2026-12-22T00:00:00Z (got "\\u001b[31mred")',
    );
  });

  it('names a --results file it cannot read and still prints (C6)', async () => {
    const r = await report([
      '--root',
      FIXTURE,
      '--results',
      'missing.json',
      '--json',
    ]);
    expect(r.code).toBe(0);
    const json = JSON.parse(r.out) as {
      grading: {
        results: { sources: { path: string; error: string | null }[] };
      };
    };
    expect(json.grading.results.sources).toEqual([
      expect.objectContaining({ path: 'missing.json', error: 'not found' }),
    ]);
  });

  it('prints no absolute path for a result source under the root (JSON)', async () => {
    const config = join(FIXTURE, '..', 'monorepo-graded', 'coverage.json');
    const missing = join(FIXTURE, 'reports', 'missing.json');
    const args = ['--config', config, '--results', missing, '--json'];
    const r = await report(['--root', FIXTURE, ...args]);
    expect(r.code).toBe(0);
    const json = JSON.parse(r.out) as {
      grading: { results: { sources: { path: string }[] } };
      journeys: { cells: Record<string, { source?: string }> }[];
    };
    expect(json.grading.results.sources.map((s) => s.path)).toEqual([
      'reports/missing.json',
    ]);
    const named = json.journeys.flatMap((j) =>
      Object.values(j.cells).flatMap((c) => c.source ?? []),
    );
    expect(named).toContain(
      'results not read: reports/missing.json (not found)',
    );
    expect(r.out).not.toContain(FIXTURE);
  });

  it('grades against --now: the 2026-12-20 run is stale by 2027-01-10 (C6)', async () => {
    const runs = ['--runs', 'runs/web-e2e.run.json'];
    const fresh = await report([
      '--root',
      FIXTURE,
      ...runs,
      '--now',
      '2026-12-22T00:00:00Z',
    ]);
    expect(fresh.out).toContain('covered (1 fresh) · files (1)');
    const late = await report([
      '--root',
      FIXTURE,
      ...runs,
      '--now',
      '2027-01-10T00:00:00Z',
    ]);
    expect(late.out).toContain('stale (last run 2026-12-20) · files (1)');
  });

  it('abstains (exit 3) when every named result source read cleanly with 0 rows (T3)', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'cm-cli-'));
    const empty = join(tmp, 'vitest.json');
    writeFileSync(empty, JSON.stringify({ numTotalTests: 0, testResults: [] }));
    const r = await report(['--root', FIXTURE, '--results', empty]);
    expect(r.code).toBe(EXIT_ABSTAINED);
    expect(r.out).toBe(
      `${SUMMARY}\nThe named result sources read 0 result rows (${relative(FIXTURE, empty)}) and no --runs file or default history store held any, so no cell was graded. First step: point --results at the report your test run wrote, or run the suite first.`,
    );
  });

  it('prints a named source path with a newline in it on one line (#2015)', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'cm-cli-'));
    const empty = join(tmp, 'evil\n# owned.json');
    writeFileSync(empty, JSON.stringify({ numTotalTests: 0, testResults: [] }));
    const r = await report(['--root', FIXTURE, '--results', empty]);
    expect(r.code).toBe(EXIT_ABSTAINED);
    const lines = r.out.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines.some((l) => l.startsWith('# owned'))).toBe(false);
    expect(lines[1]).toContain('owned.json) and no --runs file');
  });

  it('does not abstain on an empty named source when --runs results graded cells', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'cm-cli-'));
    const empty = join(tmp, 'vitest.json');
    writeFileSync(empty, JSON.stringify({ numTotalTests: 0, testResults: [] }));
    const runs = ['--runs', 'runs/web-e2e.run.json'];
    const now = ['--now', '2026-12-22T00:00:00Z'];
    const r = await report([
      '--root',
      FIXTURE,
      '--results',
      empty,
      ...runs,
      ...now,
    ]);
    expect(r.code).toBe(0);
    expect(r.out).toContain('covered (1 fresh) · files (1)');
  });

  it('does not abstain on an empty named source when the default history store graded cells', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'cm-cli-'));
    const files: Record<string, string> = {
      'apps/web/next.config.mjs': 'export default {};\n',
      'apps/web/package.json': '{"name": "acme-web"}',
      'apps/web/lib/a.test.ts':
        "import { it } from 'vitest';\nit('a', () => {});",
      '.canary/coverage.json': JSON.stringify({
        schema: 'canary.coverage-config/1',
        journeys: [{ id: 'points', name: 'Points', deployables: ['apps/web'] }],
      }),
      'empty.json': JSON.stringify({ numTotalTests: 0, testResults: [] }),
    };
    for (const [rel, body] of Object.entries(files)) {
      mkdirSync(dirname(join(tmp, rel)), { recursive: true });
      writeFileSync(join(tmp, rel), body);
    }
    const ids = { run_id: 'r1', suite: 'unit', repo: 'acme/app' };
    new NdjsonHistoryStore(join(tmp, DEFAULT_HISTORY)).pushRun(
      {
        ...ids,
        branch: 'main',
        commit_sha: 'abc1234',
        timestamp: '2026-12-20T08:00:00+00:00',
        total: 1,
        passed: 1,
        failed: 0,
        flaky: 0,
        skipped: 0,
      },
      [
        {
          ...ids,
          test_name: 'a',
          test_file: 'apps/web/lib/a.test.ts',
          status: 'passed',
        },
      ],
    );
    const now = ['--now', '2026-12-22T00:00:00Z'];
    const r = await report([
      '--root',
      tmp,
      '--results',
      join(tmp, 'empty.json'),
      ...now,
    ]);
    expect(r.code).toBe(0);
    expect(r.out).toContain('| points | covered (1 fresh)');
  });

  it('does not abstain when a named source could not be read: its cells read unknown (C6)', async () => {
    const config = join(FIXTURE, '..', 'monorepo-graded', 'coverage.json');
    const r = await report([
      '--root',
      FIXTURE,
      '--config',
      config,
      '--results',
      'missing.json',
      '--json',
    ]);
    expect(r.code).toBe(0);
    const json = JSON.parse(r.out) as {
      journeys: {
        id: string;
        cells: Record<
          string,
          { state: string; tests: number; source?: string }
        >;
      }[];
    };
    const withTests = json.journeys.flatMap((j) =>
      Object.entries(j.cells)
        .filter(([d, c]) => d !== 'manual' && c.tests > 0)
        .map(([d, c]) => [j.id, d, c.state, c.source]),
    );
    // Both journeys have a placed unit test; neither ran, so each names the source.
    expect(withTests).toEqual([
      [
        'admin-member-lookup',
        'unit',
        'unknown',
        'results not read: missing.json (not found)',
      ],
      [
        'member-points',
        'unit',
        'unknown',
        'results not read: missing.json (not found)',
      ],
    ]);
  });
});
