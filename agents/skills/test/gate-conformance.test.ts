/**
 * Gate-abstention conformance suite -- SKILL layer (#508, no-silent-abstention
 * D5).
 *
 * The engine registry lives in `ts/test/gate-conformance.test.ts` and the npm
 * registry in `npm/scripts/__tests__/gate-conformance.test.js`; this file is the
 * skill half. It cannot live with either: skill CLIs are deliberately
 * self-contained `.mjs` entry points that import no engine code, so they honour
 * the doctrine by CONVENTION (a hand-written `ABSTAINED_LINE` matching
 * `gateOutcome`'s wording) rather than by calling the helper. This registry is
 * the mechanism that holds them to that convention -- without it, "by
 * convention" means "by nobody".
 *
 * Each row collapses a CLI's denominator to zero and asserts the loud outcome,
 * plus the absence of the success copy it used to print.
 *
 * Skill CLIs are ADVISORY by default (D3): they exit 0 unless `--strict` is
 * passed. Under `--strict` they carry an exit-code contract, so a collapsed
 * denominator inherits EXIT_ABSTAINED (3) -- distinct from 1, which means
 * "found something real".
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, it, expect, vi, afterEach } from 'vitest';

import { main as blackhawkMain } from '../claude-code/blackhawk/scripts/cli.mjs';
import { main as savantMain } from '../claude-code/savant/scripts/cli.mjs';
import { main as katanaMain } from '../claude-code/katana/scripts/cli.mjs';
import { main as cassandraMain } from '../claude-code/cassandra/scripts/cli.mjs';
import { main as screechMain } from '../claude-code/screech/scripts/cli.mjs';
import { main as misfitMain } from '../claude-code/misfit/scripts/cli.mjs';
import { main as sweepMain } from '../claude-code/sweep/scripts/cli.mjs';
import { main as signalMain } from '../claude-code/signal/scripts/cli.mjs';
import { main as starlingMain } from '../claude-code/starling/scripts/cli.mjs';
import { main as bardaMain } from '../claude-code/barda/scripts/cli.mjs';
import { main as unquarantineMain } from '../claude-code/unquarantine/scripts/cli.mjs';
import { main as cryMainAny } from '../claude-code/cry/scripts/cli.mjs';
import { main as devPipelineMain } from '../claude-code/dev-pipeline/scripts/cli.mjs';
import { main as ivyMain } from '../claude-code/ivy/scripts/cli.mjs';
import { main as hawkDoveMain } from '../claude-code/hawk-dove/scripts/cli.mjs';
import { main as shadowMain } from '../claude-code/shadow/scripts/cli.mjs';
import { main as failFastMain } from '../claude-code/fail-fast/scripts/cli.mjs';
import { main as reporterMain } from '../claude-code/test-reporter/scripts/cli.mjs';

// Only a confirmed `run` returns a Promise; these argv never confirm.
const cryMain = (argv: string[]) => cryMainAny(argv) as number;

/** Exit code reserved CLI-wide for "abstained" (D4, mirrors gate-result.ts). */
const EXIT_ABSTAINED = 3;

const tmps: string[] = [];
function tmp(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canary-skill-conf-'));
  tmps.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  while (tmps.length) {
    fs.rmSync(tmps.pop()!, { recursive: true, force: true });
  }
});

/** Run a skill `main`, capturing everything it logs. */
function run(
  main: (argv: string[]) => number,
  argv: string[],
): { code: number; stdout: string } {
  const out: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => {
    out.push(a.join(' '));
  });
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => {
    out.push(a.join(' '));
  });
  const code = main(argv);
  return { code, stdout: out.join('\n') };
}

interface SkillGateRow {
  command: string;
  /** Success copy that must NEVER appear on a zero denominator. */
  forbid: string[];
  /**
   * The CLI's own abstention copy, which MUST appear. Optional: rows whose
   * abstention is the generic "abstained" line need nothing more (#1739).
   */
  require?: string[];
  /** Build the zero-denominator fixture and run the real CLI (advisory). */
  run: (base: string) => { code: number; stdout: string };
  /**
   * The exit code of `run`. Advisory skills exit 0 (D3) unless they have no
   * `--strict` to carry the contract, in which case the default run itself
   * exits 3: canary-hawk-dove's `report` (#618), below its label floor;
   * canary-dev-pipeline (#666) and canary-ivy (#615), where nothing analysed
   * abstains with exit 3 while findings never fail a run. One definition for
   * every such skill: set `advisoryCode` and omit `strict`.
   */
  advisoryCode?: number;
  /** The same fixture under `--strict`, which must inherit exit 3. */
  strict?: (base: string) => { code: number; stdout: string };
}

const ROWS: SkillGateRow[] = [
  {
    // No --strict: the report's abstention exit is its default (#618). No
    // ledger means no label was read, so nothing was verified.
    command: 'canary-hawk-dove report (no ledger)',
    forbid: ['at floor'],
    require: ['no ledger at'],
    advisoryCode: EXIT_ABSTAINED,
    run: (base) => run(hawkDoveMain, ['report', '--repo', base]),
  },
  {
    // A ledger with findings but not one label: the denominator is labels.
    command: 'canary-hawk-dove report (findings, zero labels)',
    forbid: ['at floor'],
    require: ['no labels in the ledger'],
    advisoryCode: EXIT_ABSTAINED,
    run: (base) => {
      fs.writeFileSync(
        path.join(base, 's.json'),
        JSON.stringify({ findings: [{ file: 'a.ts', rule: 'r', anchor: '' }] }),
      );
      run(hawkDoveMain, [
        'record',
        '--repo',
        base,
        '--gate',
        'savant',
        '--from',
        's.json',
      ]);
      return run(hawkDoveMain, ['report', '--repo', base]);
    },
  },
  {
    command: 'canary-blackhawk (zero scanned files)',
    forbid: ['No temporal-dependency findings'],
    run: (base) => run(blackhawkMain, [base]),
    strict: (base) => run(blackhawkMain, [base, '--strict']),
  },
  {
    command: 'canary-savant (zero scanned files)',
    forbid: ['No order-dependence'],
    run: (base) => run(savantMain, [base]),
    strict: (base) => run(savantMain, [base, '--strict']),
  },
  {
    command: 'canary-cassandra (zero tests read)',
    forbid: ['Advisory by default'],
    run: (base) => run(cassandraMain, [base]),
    strict: (base) => run(cassandraMain, [base, '--strict']),
  },
  {
    command: 'canary-katana (empty diff)',
    forbid: ['0 deletion(s) captured'],
    run: (base) =>
      run(katanaMain, ['--repo', base, '--diff-file', emptyDiff(base)]),
    strict: (base) =>
      run(katanaMain, [
        '--repo',
        base,
        '--diff-file',
        emptyDiff(base),
        '--strict',
      ]),
  },
  {
    // #1325: a scanned diff and a valid map, but the map carries no
    // `generated` stamp, so katana cannot tell how much has changed since it
    // was written. Clock-free on purpose: "undated" holds at any wall time.
    command: 'canary-katana (undated critical-areas map)',
    // A dated map's summary says how old it is; an undated one never may.
    forbid: ['day(s) old (limit'],
    require: [
      'Cannot verify critical-areas map freshness',
      'from a map of unknown age',
    ],
    run: (base) => run(katanaMain, undatedMapArgs(base)),
    strict: (base) => run(katanaMain, [...undatedMapArgs(base), '--strict']),
  },
  {
    // The store exists and parses; it simply holds no run for the branch. That
    // is the shape that matters here -- a missing store is an error (exit 1),
    // but a real store with zero rows for `main` is the one an operator would
    // otherwise read as "main is fine".
    command: 'canary-screech (no run recorded for the branch)',
    forbid: ['is green'],
    run: (base) => run(screechMain, ['--history', emptyStore(base)]),
    strict: (base) =>
      run(screechMain, ['--history', emptyStore(base), '--strict']),
  },
  {
    // Results parse and hold real flows; the ledger is simply empty, so no
    // fault was ever injected. "0 flows shattered" over zero exercised flows is
    // the reassuring shape -- the denominator, not the numerator, is what
    // collapsed.
    command: 'canary-misfit (no fault injected into any flow)',
    forbid: ['graceful'],
    run: (base) => run(misfitMain, misfitArgv(base)),
    strict: (base) => run(misfitMain, [...misfitArgv(base), '--strict']),
  },
  {
    // A directory with no axe JSON in it. The tempting read is "no findings,
    // so the site is accessible"; in fact nothing was post-processed at all.
    command: 'canary-sweep (no axe result document read)',
    forbid: ['0 violations across'],
    run: (base) => run(sweepMain, ['--results', base]),
    strict: (base) => run(sweepMain, ['--results', base, '--strict']),
  },
  {
    // An empty store: zero runs in the window. The tempting read is "a
    // quiet week, nothing caught" -- which undersells QA. In fact the
    // digest measured nothing at all (#609).
    command: 'canary-signal (zero runs in the digest window)',
    forbid: ['What testing caught'],
    run: (base) => run(signalMain, ['--history', emptyStore(base)]),
    strict: (base) =>
      run(signalMain, ['--history', emptyStore(base), '--strict']),
  },
  {
    // An empty history: a feed with zero runs. The tempting read is "all
    // suites quiet"; in fact nothing was measured (#1151, D14).
    command: 'canary-starling (zero runs in the feed)',
    forbid: [': 0 run(s)'],
    run: (base) => run(starlingMain, starlingArgs(base)),
    strict: (base) => run(starlingMain, [...starlingArgs(base), '--strict']),
  },
  {
    // A repo with no quarantine ledger: zero rows read. The tempting read is
    // "nothing is quarantined, nothing to release"; in fact no row was checked
    // against any tracker (#1455). The scan is off so the row stays offline.
    command: 'canary-unquarantine (zero ledger rows read)',
    forbid: ['nothing to release'],
    run: (base) => run(unquarantineMain, ['--repo', base, '--no-scan']),
    strict: (base) =>
      run(unquarantineMain, ['--repo', base, '--no-scan', '--strict']),
  },
  {
    // A migration over a directory with no test files: zero markers found, but
    // in zero files read. The tempting read is "nothing left to migrate".
    command: 'canary-unquarantine migrate (no test files read)',
    forbid: ['Nothing to migrate'],
    run: (base) => run(unquarantineMain, ['migrate', '--repo', base]),
    strict: (base) =>
      run(unquarantineMain, ['migrate', '--repo', base, '--strict']),
  },
  {
    command: 'canary-barda (zero runs in the feed)',
    forbid: ['7 panels,'],
    run: (base) => run(bardaMain, bardaArgs(base)),
    strict: (base) => run(bardaMain, [...bardaArgs(base), '--strict']),
  },
  {
    // Left out of #1778 because the old row shape could not say "the default
    // run itself exits 3". ivy has no --strict either: no test file, no
    // coverage and an empty history store is no input at all.
    command: 'canary-ivy (no test file, no coverage, empty history)',
    forbid: ['**Status:** assessed'],
    require: ['not assessed: no test file found'],
    advisoryCode: EXIT_ABSTAINED,
    run: (base) => {
      const history = path.join(base, 'history.jsonl');
      fs.writeFileSync(history, '');
      return run(ivyMain, [base, '--history', history]);
    },
  },
  {
    // No --strict: the skill is never a gate, so the abstention exit is the
    // default (#666). Outside a repository with no path, nothing is analysed.
    command: 'canary-dev-pipeline (no repository, no path)',
    forbid: ['Checked', 'No finding'],
    require: ['not a git repository'],
    advisoryCode: EXIT_ABSTAINED,
    run: (base) => run(devPipelineMain, ['--repo', base]),
  },
  {
    command: 'canary-dev-pipeline (paths that select no file)',
    forbid: ['Checked', 'No finding'],
    require: ['the given paths select no file'],
    advisoryCode: EXIT_ABSTAINED,
    run: (base) => run(devPipelineMain, ['--repo', base, `${base}/missing`]),
  },
  {
    // No --strict: shadow is a parity gate (exit 1 on a divergence), so the
    // abstention exit is its default. Zero cases compared is no parity
    // verdict, never the zero-count pass it printed with exit 0 (#1936).
    command: 'canary-shadow (empty cases list)',
    forbid: ['0 ok, 0 accepted, 0 DIVERGE'],
    require: ['0 cases'],
    advisoryCode: EXIT_ABSTAINED,
    run: (base) => runShadowZeroCases(base),
  },
  {
    // No --strict: the digest's exit code IS its contract (1 on a failure),
    // so the abstention exit is its default. Zero tests listed is no run at
    // all, never the "0 failing tests" pass it printed with exit 0 (#1934).
    command: 'canary-fail-fast --results (zero tests)',
    forbid: ['0 failing tests'],
    require: ['0 of 0 tests executed'],
    advisoryCode: EXIT_ABSTAINED,
    run: (base) =>
      run(failFastMain, ['--results', playwrightResults(base, [])]),
  },
  {
    // Every test skipped: listed 1, executed 0. The denominator is tests
    // executed, not tests listed (#1934).
    command: 'canary-fail-fast --results (every test skipped)',
    forbid: ['0 failing tests'],
    require: ['0 of 1 test executed'],
    advisoryCode: EXIT_ABSTAINED,
    run: (base) =>
      run(failFastMain, ['--results', playwrightResults(base, ['skipped'])]),
  },
  {
    // No test is known to have run, so none is known to have passed (#2074).
    command: 'canary-fail-fast --results (every test of unknown status)',
    forbid: ['0 failing tests'],
    require: ['0 of 1 test executed'],
    advisoryCode: EXIT_ABSTAINED,
    run: (base) =>
      run(failFastMain, ['--results', playwrightResults(base, ['unknown'])]),
  },
  {
    // The reporter printed no success copy; its false pass was exit 0, which
    // advisoryCode now pins. The JSON goes to a file so stdout stays quiet.
    command: 'canary-test-reporter (zero tests)',
    forbid: [],
    require: ['0 of 0 tests executed'],
    advisoryCode: EXIT_ABSTAINED,
    run: (base) => run(reporterMain, reporterArgs(base, [])),
  },
  {
    command: 'canary-test-reporter (every test skipped)',
    forbid: [],
    require: ['0 of 1 test executed'],
    advisoryCode: EXIT_ABSTAINED,
    run: (base) => run(reporterMain, reporterArgs(base, ['skipped'])),
  },
  {
    command: 'canary-test-reporter (every test of unknown status)',
    forbid: [],
    require: ['0 of 1 test executed'],
    advisoryCode: EXIT_ABSTAINED,
    run: (base) => run(reporterMain, reporterArgs(base, ['unknown'])),
  },
  {
    // flows.json parses and validates but declares no flow, so the matrix
    // holds zero scenarios. The tempting read is "nothing to attack, the
    // flows are safe"; in fact nothing was scheduled at all (#608, SC24).
    command: 'canary-cry matrix (zero scenarios)',
    forbid: ['scenario(s) over'],
    run: (base) => run(cryMain, ['matrix', '--flows', emptyFlows(base)]),
    strict: (base) =>
      run(cryMain, ['matrix', '--flows', emptyFlows(base), '--strict']),
  },
  {
    // The same empty matrix on the live path (#608 P2): a run that would
    // drive nothing must not print a manifest an operator could confirm.
    command: 'canary-cry run --live (zero scenarios)',
    forbid: ['manifest-sha'],
    run: (base) => run(cryMain, cryRunArgs(base)),
    strict: (base) => run(cryMain, [...cryRunArgs(base), '--strict']),
  },
  {
    // A confirmed run that abstained before any scenario (the target was
    // unreachable): report must not read as a clean sweep (#608 P5).
    command: 'canary-cry report (zero scenarios ran)',
    forbid: ['## 1.', 'status: ok'],
    run: (base) => run(cryMain, cryReportArgs(base)),
    strict: (base) => run(cryMain, [...cryReportArgs(base), '--strict']),
  },
];

/** A Playwright results file holding one test per given status (#1934). */
function playwrightResults(base: string, statuses: string[]): string {
  const tests = statuses.map((status) => ({
    title: `t-${status}`,
    status,
    results: [{ status }],
  }));
  const specs = [{ title: 'spec', tests }];
  const suites = tests.length ? [{ title: 'root', specs }] : [];
  const file = path.join(base, 'results.json');
  fs.writeFileSync(file, JSON.stringify({ suites }));
  return file;
}

/** canary-test-reporter argv over those results, JSON to a file. */
function reporterArgs(base: string, statuses: string[]): string[] {
  const results = playwrightResults(base, statuses);
  return ['--results', results, '--json-out', path.join(base, 'report.json')];
}

/** `report` over a findings.json whose run abstained with zero scenarios. */
function cryReportArgs(base: string): string[] {
  const id = '20261125T143333Z-0123abcd';
  const dir = path.join(base, 'runs', id);
  fs.mkdirSync(dir, { recursive: true });
  const doc = {
    format: 'canary.cry-findings/1',
    run: { id, target: 'local', amplitude: 'whisper', seed: 0 },
    status: 'abstained',
    reason: 'target unreachable (ECONNREFUSED)',
    counts: { corrupted: 0, symptom: 0, clean: 0, abstain: 0 },
    stop: null,
    rounds: [],
    scenarios: [],
    fingerprints: [],
    blockedEgress: [],
  };
  fs.writeFileSync(path.join(dir, 'findings.json'), JSON.stringify(doc));
  return ['report', id, '--flows', path.join(base, 'flows.json')];
}

/** A valid profile plus a results file whose flows no fault ever touched. */
function misfitArgv(base: string): string[] {
  const profile = path.join(base, 'profile.json');
  const faults = [{ id: 'a', kind: 'abort' }];
  fs.writeFileSync(
    profile,
    JSON.stringify({ schema_version: 1, seed: 1, faults }),
    'utf-8',
  );

  const results = path.join(base, 'results.json');
  const attempt = { status: 'passed', duration: 5 };
  const spec = { id: 's0', title: 'a flow', tests: [{ results: [attempt] }] };
  const suite = { file: 'a.spec.ts', specs: [spec] };
  fs.writeFileSync(results, JSON.stringify({ suites: [suite] }), 'utf-8');

  return ['--profile', profile, '--results', results];
}

/** A parseable history store holding no run for the default branch. */
function emptyStore(base: string): string {
  const file = path.join(base, 'history-v2.jsonl');
  fs.writeFileSync(file, '', 'utf-8');
  return file;
}

/** A valid feed with zero runs, and a fresh out dir per call. */
function bardaArgs(base: string): string[] {
  const feed = path.join(base, 'site.json');
  fs.writeFileSync(
    feed,
    JSON.stringify({
      contract: 'canary.site/1',
      generated_at: '2026-10-06T00:00:00Z',
      scopes: [{ id: 'canary', env: 'ci' }],
      suites: null,
      runs: [],
      flaky: [],
      assessments: [],
      register: [],
    }),
  );
  return ['--feed', feed, '--out', fs.mkdtempSync(path.join(base, 'site-'))];
}

/** A minimal starling invocation over an empty store: zero runs in the feed. */
function starlingArgs(base: string): string[] {
  const config = path.join(base, 'canary-site.config.json');
  fs.writeFileSync(
    config,
    JSON.stringify({ scope: { id: 'canary', env: 'ci' } }),
  );
  // emptyStore writes '', which the ledger parser refuses; a ledger with no
  // entries is its own file.
  const ledger = path.join(base, 'quarantine.json');
  fs.writeFileSync(ledger, JSON.stringify({ entries: [] }));
  return [
    '--config',
    config,
    '--history',
    emptyStore(base),
    '--ledger',
    ledger,
    '--out',
    path.join(base, 'site.json'),
  ];
}

/** An existing but empty diff file: `loadDiff` succeeds and returns nothing. */
function emptyDiff(base: string): string {
  const file = path.join(base, 'empty.diff');
  fs.writeFileSync(file, '', 'utf-8');
  return file;
}

/** katana argv over a one-line diff and a map with no `generated` stamp. */
function undatedMapArgs(base: string): string[] {
  const diff = path.join(base, 'change.diff');
  fs.writeFileSync(
    diff,
    'diff --git a/README.md b/README.md\n--- a/README.md\n+++ b/README.md\n' +
      '@@ -1,1 +1,1 @@\n-a\n+b\n',
    'utf-8',
  );
  const map = path.join(base, 'critical-areas.json');
  fs.writeFileSync(
    map,
    JSON.stringify({ areas: [{ path: 'src/billing.ts', risk_score: 0.9 }] }),
    'utf-8',
  );
  return [
    '--repo',
    base,
    '--diff-file',
    diff,
    '--no-write',
    '--critical-areas',
    map,
  ];
}

/**
 * shadow over a cases file with an empty `cases` list. shadow reports through
 * process.stdout.write rather than console.log, so its writes are captured too.
 */
function runShadowZeroCases(base: string): { code: number; stdout: string } {
  const file = path.join(base, 'cases.json');
  const cmd = ['node', '-e', ''];
  fs.writeFileSync(
    file,
    JSON.stringify({ baseline: cmd, candidate: cmd, cases: [] }),
  );
  const writes: string[] = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk: any) => {
    writes.push(String(chunk));
    return true;
  });
  const res = run(shadowMain, ['--cases', file]);
  return { code: res.code, stdout: res.stdout + writes.join('') };
}

/** A valid flows.json that declares no flow: zero scenarios to schedule. */
function emptyFlows(base: string): string {
  const file = path.join(base, 'flows.json');
  fs.writeFileSync(file, JSON.stringify({ version: 1, flows: [] }));
  return file;
}

/** `run --live` over an empty flows file and a non-prod target with no accounts. */
function cryRunArgs(base: string): string[] {
  const targets = path.join(base, 'targets.json');
  const target = {
    baseURL: 'http://localhost:3000',
    environment: 'local',
    hosts: ['localhost'],
  };
  fs.writeFileSync(
    targets,
    JSON.stringify({ version: 1, prodHosts: [], targets: { local: target } }),
  );
  return [
    'run',
    '--live',
    'local',
    '--flows',
    emptyFlows(base),
    '--targets',
    targets,
  ];
}

describe('gate conformance registry -- skill layer (#508)', () => {
  for (const row of ROWS) {
    it(`${row.command} is loud on a zero denominator`, () => {
      const res = row.run(tmp());
      expect(res.stdout.toLowerCase()).toContain('abstained');
      for (const text of row.forbid) {
        expect(res.stdout).not.toContain(text);
      }
      for (const text of row.require ?? []) {
        expect(res.stdout).toContain(text);
      }
      // Advisory by default: the line is loud, the exit is not (D3).
      expect(res.code).toBe(row.advisoryCode ?? 0);
    });

    const strict = row.strict;
    if (strict) {
      it(`${row.command} inherits exit 3 under --strict`, () => {
        const res = strict(tmp());
        expect(res.code).toBe(EXIT_ABSTAINED);
      });
    }
  }
});
