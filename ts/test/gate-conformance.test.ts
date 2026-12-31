/**
 * Gate-abstention conformance suite (#508, no-silent-abstention D5).
 *
 * The ROWS table below IS the canonical registry of gates and advisory
 * commands. Every command swept onto the gate-result helper gets a row
 * whose fixture collapses its denominator to zero and whose expectation
 * proves the loud outcome -- the #495 negative-testing discipline applied
 * to every gate. A new gate is not done until it has a row here.
 *
 * This file holds the ENGINE rows. The other layers keep their own registries,
 * because each runs in a different module system / process model:
 *   - npm (doctor, overlay lint) -> npm/scripts/__tests__/gate-conformance.test.js
 *     (CommonJS, node:test);
 *   - skill CLIs -> agents/skills/test/gate-conformance.test.ts (subprocess).
 *
 * Wave 1 seeded the engine layer (migrate --check, migrate dry-run); Wave 2
 * added guardian; Wave 3 added the npm registry above. Waves 4-5 add the long
 * tail and the workflow rows.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { createAnalyzeCommand } from '../src/analysis/cli.js';
import { CliExitError } from '../src/cli-common.js';
import { EXIT_ABSTAINED } from '../src/core/gate-result.js';
import { HarnessMigrator } from '../src/core/migrator.js';
import { FakeBranchProtectionClient } from '../src/guardian/hard-gate.js';
import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';
import { invokeGuardian } from './guardian-cli-testkit.js';

interface GateRow {
  /** Human-readable command line, for the test name and review diffs. */
  command: string;
  layer: 'engine' | 'npm' | 'skill' | 'workflow';
  kind: 'gate' | 'advisory';
  /** gate rows exit EXIT_ABSTAINED; advisory rows warn and exit 0. */
  expect: 'exit3' | 'warnLine';
  /** Success copy that must NEVER appear on a zero denominator. */
  forbid: string[];
  /** Build the zero-denominator fixture and run the REAL CLI. */
  run: (base: string) => Promise<{ code: number; stdout: string }>;
}

/** A directory that exists but holds no collectible test file (Wave 4a). */
function emptyTestDir(base: string): string {
  const dir = join(base, 'no-tests');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'README.md'), '# not a test\n', 'utf-8');
  return dir;
}

/** A well-formed permission-matrix model with zero cells (#1937). */
function emptyMatrix(base: string): string {
  const model = join(base, 'matrix.yaml');
  writeFileSync(model, 'roles: [admin]\ntenants: [a]\nendpoints: {}\n');
  return model;
}

/** Harness project whose shape cannot be detected (migrator.test.ts:690). */
function unknownShapeProject(base: string): {
  project: string;
  home: string;
} {
  const project = join(base, 'proj');
  const home = join(base, 'home');
  mkdirSync(project, { recursive: true });
  mkdirSync(home, { recursive: true });
  writeFileSync(
    join(project, 'harness.config.json'),
    JSON.stringify({ language: 'unknown-lang', layers: [] }),
    'utf-8',
  );
  mkdirSync(join(project, '.harness'));
  return { project, home };
}

const ROWS: GateRow[] = [
  {
    command: 'migrate --check',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['In sync', 'Migration complete'],
    // #503/#510: unknown shape + empty overlay -> zero skills matched.
    run: (base) => {
      const { project, home } = unknownShapeProject(base);
      const overlay = join(base, 'empty-overlay');
      mkdirSync(join(overlay, '.canary', 'skills'), { recursive: true });
      return invokeCanary(
        ['migrate', '--path', project, '--check', '--from', overlay],
        { deps: { home: () => home } },
      );
    },
  },
  {
    command: 'migrate (dry run)',
    layer: 'engine',
    kind: 'advisory',
    expect: 'warnLine',
    forbid: ['Migration complete'],
    // #504: pre-apply so the dry run has nothing left to migrate.
    run: (base) => {
      const project = join(base, 'proj');
      const home = join(base, 'home');
      mkdirSync(project, { recursive: true });
      mkdirSync(home, { recursive: true });
      writeFileSync(
        join(project, 'harness.config.json'),
        JSON.stringify({ language: 'python', layers: [] }),
        'utf-8',
      );
      mkdirSync(join(project, '.harness'));
      new HarnessMigrator(home).migrate(project, { dryRun: false });
      return invokeCanary(['migrate', '--path', project], {
        deps: { home: () => home },
      });
    },
  },
  {
    command: 'guardian pr-check (empty diff)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['no test-coverage gaps', 'nothing to verify'],
    // #456 permanent negative fixture (spec SC4): the guardian silently
    // no-opped for weeks; an empty diff must never render as a pass again.
    run: (base) =>
      invokeGuardian(['pr-check', '--diff', '-'], { input: '', cwd: base }),
  },
  {
    command: 'guardian harden-gate --apply (zero observed checks)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['already required', 'Finish the flip'],
    run: () =>
      invokeGuardian(
        ['harden-gate', '--repo', 'o/r', '--apply', '--token', 'x'],
        {
          deps: {
            buildBranchProtectionClient: () =>
              new FakeBranchProtectionClient({
                contexts: ['build'],
                observed: [],
              }),
          },
        },
      ),
  },
  {
    command: 'guardian analyze (zero-endpoint diff)',
    layer: 'engine',
    kind: 'advisory',
    expect: 'warnLine',
    forbid: ['"abstained": false'],
    run: (base) =>
      invokeGuardian(['analyze', 'abc1234', '--json'], { cwd: base }),
  },
  {
    command: 'guardian validate-coverage (zero file entries)',
    layer: 'engine',
    kind: 'advisory',
    expect: 'warnLine',
    forbid: ['valid coverage-json document'],
    run: async (base) => {
      const path = join(base, 'coverage.json');
      writeFileSync(path, JSON.stringify({ files: {} }), 'utf-8');
      return invokeGuardian(['validate-coverage', path]);
    },
  },

  // --- Wave 4a: the engine long tail ---------------------------------------
  {
    command: 'check (directory matching zero test files)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['No new findings'],
    run: (base) => invokeCanary(['check', emptyTestDir(base)]),
  },
  {
    command: 'verify --list (no journey marked critical)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['Not needed for this change', 'would run'],
    run: (base) =>
      invokeCanary(['verify', '--list'], { cwd: emptyTestDir(base) }),
  },
  {
    command: 'verify (no journey marked critical)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['Not needed for this change', 'proved'],
    run: (base) => invokeCanary(['verify'], { cwd: emptyTestDir(base) }),
  },
  {
    command: 'review-test (directory matching zero test files)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['No issues found'],
    run: (base) => invokeCanary(['review-test', emptyTestDir(base)]),
  },
  {
    command: 'flake-check (directory matching zero test files)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['No flakiness patterns detected'],
    run: (base) => invokeCanary(['flake-check', emptyTestDir(base)]),
  },
  // #704: the same two commands, a DIFFERENT zero. The rows above collapse the
  // COLLECTOR (a directory matching nothing); these collapse the READ -- a path
  // that collects fine and then cannot be opened. That one used to escape the
  // handler as a raw ENOENT stack, which is exit 1 ("I found findings") over a
  // run that inspected nothing at all.
  {
    command: 'review-test (a path that cannot be read)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['No issues found'],
    run: (base) => invokeCanary(['review-test', join(base, 'gone.test.ts')]),
  },
  {
    command: 'flake-check (a path that cannot be read)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['No flakiness patterns detected'],
    run: (base) => invokeCanary(['flake-check', join(base, 'gone.test.ts')]),
  },
  {
    command: 'analyze flaky (zero runs recorded)',
    layer: 'engine',
    kind: 'advisory',
    expect: 'warnLine',
    forbid: ['No tests above'],
    run: (base) => invokeCanary(['analyze', 'flaky'], { cwd: base }),
  },
  {
    command: 'analyze regression-candidates (zero runs recorded)',
    layer: 'engine',
    kind: 'advisory',
    expect: 'warnLine',
    forbid: [],
    run: (base) =>
      invokeCanary(['analyze', 'regression-candidates'], { cwd: base }),
  },
  {
    command: 'analyze area-health (row set is hardcoded empty)',
    layer: 'engine',
    kind: 'advisory',
    expect: 'warnLine',
    forbid: [],
    run: (base) => invokeCanary(['analyze', 'area-health'], { cwd: base }),
  },
  {
    command: 'history flaky (zero runs recorded)',
    layer: 'engine',
    kind: 'advisory',
    expect: 'warnLine',
    forbid: ['No tests above'],
    run: (base) => invokeCanary(['history', 'flaky'], { cwd: base }),
  },
  // --- review-round gaps: surfaces #515's audit table never listed ---------
  {
    command: 'history timeline (zero runs recorded)',
    layer: 'engine',
    kind: 'advisory',
    expect: 'warnLine',
    forbid: ['No history found for'],
    run: (base) =>
      invokeCanary(['history', 'timeline', 'some-test'], { cwd: base }),
  },
  // #610: TWO rows for one command, on purpose. The reader returns [] for a
  // missing file AND for an empty one, so only the command's own existence
  // check keeps a typo'd path from reading as "the store is empty".
  {
    command: 'history gaps (store path does not exist)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['passed', 'store is empty'],
    run: (base) =>
      invokeCanary(['history', 'gaps', '--path', join(base, 'missing.jsonl')]),
  },
  {
    command: 'history gaps (store exists with zero runs)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['passed', 'store not found'],
    run: (base) => {
      const path = join(base, 'empty.jsonl');
      writeFileSync(path, '', 'utf-8');
      return invokeCanary(['history', 'gaps', '--path', path]);
    },
  },
  {
    // #1940: the store URL is unreachable on purpose. Zero runs must abstain
    // before any connection is tried.
    command: 'history push (history file with zero runs)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['Pushed run', 'would push run', 'No runs found'],
    run: (base) => {
      const path = join(base, 'history-v2.jsonl');
      writeFileSync(path, '', 'utf-8');
      return invokeCanary([
        'history',
        'push',
        path,
        '--db-url',
        'postgres://x@127.0.0.1:1/db',
      ]);
    },
  },
  {
    command: 'guardian author-plan (empty diff)',
    layer: 'engine',
    kind: 'advisory',
    expect: 'warnLine',
    // `"abstained": false` must never appear -- the #456 class was exactly
    // "examined nothing, therefore do not block".
    forbid: ['"abstained": false'],
    run: (base) =>
      invokeGuardian(['author-plan', '--diff', '-'], { input: '', cwd: base }),
  },
  // --- skill-surface integrity (#452 / #487) -------------------------------
  // TWO rows for one command, on purpose: `skills verify` carries two
  // independent denominators, and a single row would let one of them collapse
  // unnoticed behind the other's healthy number.
  {
    command: 'skills verify (tree with zero skill surfaces)',
    layer: 'engine',
    kind: 'advisory',
    expect: 'warnLine',
    forbid: ['surface declaration(s) passed'],
    run: (base) => {
      const empty = join(base, 'no-skills');
      mkdirSync(join(empty, 'agents', 'skills'), { recursive: true });
      return invokeCanary(['skills', 'verify', '--root', empty]);
    },
  },
  {
    command: 'skills verify (every documented example unverifiable)',
    layer: 'engine',
    kind: 'advisory',
    expect: 'warnLine',
    forbid: ['documented example(s) passed'],
    // A surface EXISTS here, so only the examples denominator collapses -- the
    // case a single combined denominator would hide.
    //
    // The skill is deliberately PROSE (no `cli:`) as of #707. A code-bearing
    // skill whose documented commands are all unrunnable now raises
    // `no-executable-example`, and a finding outranks abstention -- so a
    // `cli:` fixture here would exercise the finding path and stop testing
    // the abstention this row exists for.
    run: (base) => {
      const root = join(base, 'illustrative');
      const dir = join(root, 'agents', 'skills', 'cc', 'canary-x');
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, 'SKILL.md'),
        '---\nname: canary-x\n---\n\n' +
          '```bash\ncanary skills run canary-x -- <path>\n```\n',
        'utf-8',
      );
      // A runnable CLI must EXIST, or the abstention would come from "no built
      // CLI to spawn" and this row would pass even with example classification
      // completely broken -- an abstention proving the wrong thing.
      const bin = join(root, 'fake-canary.js');
      writeFileSync(bin, 'process.exit(0);\n', 'utf-8');
      return invokeCanary([
        'skills',
        'verify',
        '--root',
        root,
        '--canary-bin',
        bin,
      ]);
    },
  },
  {
    command: 'history record (results file carrying zero test results)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    // The script this command replaced exited 1 here, which a caller reads as
    // "the recorder is broken" rather than "the suite reported nothing"; and
    // appending the run anyway would write a 0/0 record every later report
    // divides by. #538.
    forbid: ['Recorded'],
    run: (base) => {
      const report = join(base, 'vitest-empty.json');
      writeFileSync(
        report,
        JSON.stringify({ startTime: 1, testResults: [] }),
        'utf-8',
      );
      return invokeCanary(['history', 'record', report, '--suite', 'api'], {
        cwd: base,
      });
    },
  },
  {
    command: 'history summary (zero runs -- the fabricated 0.0% average)',
    layer: 'engine',
    kind: 'advisory',
    expect: 'warnLine',
    forbid: ['0.0%'],
    run: (base) => invokeCanary(['history', 'summary', 'api'], { cwd: base }),
  },
  {
    // No Jira credentials: nothing was posted, moved or even looked up (#1413).
    // Runs the real updater; with no credentials it stops before any request.
    command: 'ticket-update (no Jira credentials)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['Comment posted', 'Transitioned'],
    run: (base) =>
      invokeCanary(['ticket-update', '--ticket', 'PROJ-1'], { cwd: base }),
  },
  {
    // No ticket: there was nothing to post to or move (#1552).
    command: 'ticket-update (no ticket linkage)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['Comment posted', 'Transitioned'],
    run: (base) => invokeCanary(['ticket-update'], { cwd: base }),
  },
  {
    // A GitHub ticket has no Jira step, so nothing was asked for (#1552).
    command: 'ticket-update (--transition-only on a GitHub ticket)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['Comment posted', 'Transitioned'],
    run: (base) =>
      invokeCanary(['ticket-update', '--ticket', '#12', '--transition-only'], {
        cwd: base,
      }),
  },
  // --- test-signal quality: the #605/#612/#477 chain ------------------------
  //
  // Three rows, not one, because these commands have three DIFFERENT zeros and
  // a registry that only exercised the easy one would ratify the others.
  //
  // `vacuity-check` is classified `gate` HERE and described as advisory in its
  // own docs, and the two are consistent because they are about different
  // things. This registry measures exactly one axis -- what a ZERO DENOMINATOR
  // does -- and on that axis vacuity-check has the gate contract: exit 3, never
  // a tick. Its FINDINGS are advisory and exit 0, which is the sense the skill
  // means. The split is deliberate for a detector whose whole subject is
  // false-green: "I found weak tests" is a backlog a repo absorbs over time,
  // "I verified nothing" is a broken instrument, and only one of those may ever
  // be quiet. Writing it down here because a future reader comparing the row to
  // the SKILL.md will otherwise read a contradiction and 'fix' it.
  {
    command: 'vacuity-check (directory matching zero test files)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['No issues found', 'No vacuous tests'],
    run: (base) => invokeCanary(['vacuity-check', emptyTestDir(base)]),
  },
  {
    // Every one of the five checks has its input missing, so every check skips.
    // A readiness score built from zero checks is not a score: it must abstain
    // loudly rather than read as "ready".
    command: 'ci-ready (root holding none of its five inputs)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['CI ready', 'All checks passed'],
    run: (base) => invokeCanary(['ci-ready', '--root', base]),
  },
  {
    command: 'vacuity-check (files matched, but they held zero tests)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['No issues found', 'No vacuous tests'],
    // The zero a file-count guard cannot see. The collector matched a file, so
    // the file-level denominator is healthy and only the TEST count collapsed --
    // which is the number the verdict is actually about.
    run: (base) => {
      const dir = join(base, 'fixtures-only');
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, 'helpers.test.ts'),
        'export const fixture = 1;\n',
        'utf-8',
      );
      return invokeCanary(['vacuity-check', dir]);
    },
  },
  {
    command: 'promote-check (a file with no test declarations)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    // A promotion gate has two ways to be wrong on an empty verdict, and the
    // dangerous one is LOOSE: 'PROMOTE' over a file nothing could be read from
    // would walk an unreviewed draft into the committed suite.
    forbid: ['PROMOTE', 'BLOCK'],
    run: (base) => {
      const dir = join(base, 'generated');
      mkdirSync(dir, { recursive: true });
      const path = join(dir, 'gen.test.ts');
      writeFileSync(path, 'export const fixture = 1;\n', 'utf-8');
      return invokeCanary(['promote-check', path]);
    },
  },
  {
    // #884: gh returned no runs, so neither flake signature was checked. A
    // "0 candidates" here would be the unverified zero the command exists
    // to refuse.
    command: 'analyze gh-flaky (gh run list returned zero runs)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['0 candidates', 'Verified against'],
    run: async () => {
      const out: string[] = [];
      const cmd = createAnalyzeCommand({
        out: (s) => out.push(s),
        err: () => undefined,
        runGh: () => ({ returncode: 0, stdout: '[]', stderr: '' }),
      });
      let code = 0;
      try {
        await cmd.parseAsync(['gh-flaky', '--repo', 'o/r'], { from: 'user' });
      } catch (e) {
        if (!(e instanceof CliExitError)) throw e;
        code = e.code;
      }
      return { code, stdout: out.join('\n') };
    },
  },
  {
    // #1465: a vendor build's number cannot prove a backport either way, so
    // the only runtime given is skipped and nothing was judged.
    command: 'php floor (only runtime is a vendor build)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['passed'],
    run: () =>
      invokeCanary(['php', 'floor', '--php-version', '8.3.6-1ubuntu2.14']),
  },
  {
    // #1465: composer audit is silent on a missing lockfile; canary refuses
    // to read that silence as clean.
    command: 'php audit (no composer.lock)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['passed'],
    run: (base) => invokeCanary(['php', 'audit', '--dir', base]),
  },
  {
    // #1465 review: composer's exit says "vulnerable" but the parser found
    // nothing -- a drifted output shape must not read as a clean audit.
    command: 'php audit (exit bit 1, zero advisories parsed)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['passed'],
    run: (base) => {
      writeFileSync(
        join(base, 'composer.lock'),
        JSON.stringify({ packages: [{ name: 'acme/a' }] }),
        'utf-8',
      );
      return invokeCanary(['php', 'audit', '--dir', base], {
        deps: {
          runSubprocess: () => ({
            status: 1,
            stdout: JSON.stringify({ advisories: { 'acme/a': {} } }),
            stderr: '',
          }),
        },
      });
    },
  },
  {
    command: 'critical-areas',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['Wrote '],
    // #1529: not a git repository -> zero files to rank, and nothing written.
    run: (base) => invokeCanary(['critical-areas', '--root', base]),
  },
  {
    // Proof-first slice 2: a CI run whose job has a time and no results. The
    // job's time is real, so it's printed, but no test was read, and "no
    // repeats" would be a count of nothing.
    command: 'audit (a job list and no results)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['No test ran in more than one job'],
    run: (base) => {
      mkdirSync(join(base, 'run-1'), { recursive: true });
      const job = {
        id: 1,
        name: 'Unit tests',
        conclusion: 'success',
        created_at: '2026-01-01T00:00:00Z',
        started_at: '2026-01-01T00:00:05Z',
        completed_at: '2026-01-01T00:01:00Z',
      };
      writeFileSync(
        join(base, 'run-1', 'jobs.json'),
        JSON.stringify({ total_count: 1, jobs: [job] }),
        'utf-8',
      );
      return invokeCanary(['audit', base]);
    },
  },
  {
    // The other side of `--compare` can be the empty one.
    command: 'audit --compare (the earlier folder is empty)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['shorter', 'longer'],
    run: (base) => {
      mkdirSync(join(base, 'old'), { recursive: true });
      mkdirSync(join(base, 'new', 'run-1', 'unit'), { recursive: true });
      writeFileSync(
        join(base, 'new', 'run-1', 'unit', 'a.xml'),
        '<testsuite><testcase classname="a.test.ts" name="a" time="1"/></testsuite>',
        'utf-8',
      );
      return invokeCanary([
        'audit',
        join(base, 'new'),
        '--compare',
        join(base, 'old'),
      ]);
    },
  },
  {
    // #1857: a root holding no marker and no manifest, so 0 journeys and 0
    // deployables to map. Nothing was mapped; a printed map would be a count
    // of nothing.
    command: 'coverage-map report (root holding no marker)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['# Coverage map'],
    run: (base) => invokeCanary(['coverage-map', 'report', '--root', base]),
  },
  {
    // #1857: a DIFFERENT zero. The only marker is a root package.json, an
    // exempt `package` deployable, so the deployable count is 1 while the
    // count the map can owe coverage for is 0.
    command: 'coverage-map report (only marker is a root package.json)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['# Coverage map'],
    run: (base) => {
      writeFileSync(
        join(base, 'package.json'),
        '{"name": "acme-lib"}',
        'utf-8',
      );
      return invokeCanary(['coverage-map', 'report', '--root', base]);
    },
  },
  {
    // wildcat P2: a DIFFERENT zero. There is a deployable to map, so the
    // map is not empty, but the one named results file holds no results,
    // and no --runs file or default history store holds any either (rows
    // from those would grade cells, so they would not abstain). A printed
    // map would read as "results considered".
    command: 'coverage-map report (named results file holds 0 results)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['# Coverage map'],
    run: (base) => {
      mkdirSync(join(base, 'apps', 'web'), { recursive: true });
      writeFileSync(
        join(base, 'apps', 'web', 'next.config.mjs'),
        'export default {};\n',
        'utf-8',
      );
      writeFileSync(
        join(base, 'apps', 'web', 'package.json'),
        '{"name": "acme-web"}',
        'utf-8',
      );
      const empty = join(base, 'vitest.json');
      writeFileSync(empty, '{"numTotalTests": 0, "testResults": []}', 'utf-8');
      return invokeCanary([
        'coverage-map',
        'report',
        '--root',
        base,
        '--results',
        empty,
      ]);
    },
  },
  {
    // #1937: roles and tenants are non-empty but `endpoints: {}`, so the grid
    // has 0 cells. A zero-test suite would read as a complete matrix.
    command: 'permission-matrix (model declares no endpoints)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['Wrote '],
    run: (base) =>
      invokeCanary([
        'permission-matrix',
        emptyMatrix(base),
        '--out',
        join(base, 'pm.spec.ts'),
      ]),
  },
  {
    command: 'permission-matrix --json (model declares no endpoints)',
    layer: 'engine',
    kind: 'gate',
    expect: 'exit3',
    forbid: ['Wrote '],
    run: (base) =>
      invokeCanary(['permission-matrix', emptyMatrix(base), '--json']),
  },
  {
    // #855: no source holds a record, so the pack lists six controls and no
    // evidence. It is still written, but an "evidence: N" line here would be a
    // count of nothing.
    command: 'evidence export (root holding none of its four sources)',
    layer: 'engine',
    kind: 'advisory',
    expect: 'warnLine',
    forbid: ['evidence: '],
    run: (base) =>
      invokeCanary([
        'evidence',
        'export',
        '--since',
        '2026-01-01',
        '--root',
        base,
      ]),
  },
];

describe('gate conformance registry (#508)', () => {
  for (const row of ROWS) {
    it(`${row.command} [${row.layer}/${row.kind}] is loud on a zero denominator`, async () => {
      const base = mkTmp();
      try {
        const res = await row.run(base);
        expect(res.stdout.toLowerCase()).toContain('abstained');
        for (const text of row.forbid) {
          expect(res.stdout).not.toContain(text);
        }
        if (row.expect === 'exit3') {
          expect(res.code).toBe(EXIT_ABSTAINED);
        } else {
          expect(res.code).toBe(0);
        }
      } finally {
        rmTmp(base);
      }
    });
  }
});
