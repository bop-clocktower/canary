/**
 * `canary coverage-map` (wildcat, #1857): is every journey covered at every
 * depth? `report` grades the map (P2): results from `--runs`, `--results`
 * and the local history store, the `wired` level from CI; `baseline`,
 * `check` and `gaps` arrive in P3 and P5. Tier-0: no model, no network,
 * no secrets.
 *
 * Paths: an absolute path is always used as-is. A relative `--root` and
 * `--runs` resolve against the working directory; a relative `--config`
 * and a manifest's `journeys.from` resolve against `--root`. `--results`
 * and `--history` resolve against the working directory, like `--runs`.
 *
 * Exit codes:
 *   - 0: the map was printed.
 *   - 2: the manifest, an extended template or a `--runs` file is
 *     invalid, or the `--config` file does not exist (each problem is named
 *     on stderr), or `--now` is not a date-time. An invalid template
 *     nothing extends is a stderr warning.
 *   - 3 (EXIT_ABSTAINED): the root does not exist, or there are no journeys
 *     and no deployables to map (exempt `package` and ignored deployables do
 *     not count, so a lone root package.json abstains). Nothing was mapped,
 *     and that is not a pass. Also when `--results` or `--history` named
 *     sources, every one read cleanly with 0 result rows, and no `--runs`
 *     file or default history store held a row: nothing was graded. The
 *     decision and summary line come from
 *     `gateOutcome`; the next line says why and gives the first fix step.
 *     With `--json`, stdout carries `{ schema, checked: 0,
 *     abstained: true, reason, firstStep, denominator }` (an object payload
 *     has room for the gate fields, AGENTS.md new-gate checklist) and the
 *     notice goes to stderr. A mapped payload carries `abstained: false`.
 */
import { resolve } from 'node:path';
import { Command } from 'commander';

import {
  block,
  CliExitError,
  jsonIndent2,
  normalizeUsageExit,
  text,
} from '../cli-common.js';
import { gateOutcome } from '../core/gate-result.js';
import type { MainDeps } from '../main-deps.js';
import {
  MissingRootError,
  buildFromRoot,
  type BuildOptions,
  type BuildResult,
} from './build.js';
import { checkedOf } from './report/denominator.js';
import {
  COVERAGE_SCHEMA,
  denominatorOf,
  toJson,
  type CoverageDenominator,
} from './report/export.js';
import { renderMarkdown } from './report/render.js';

type Deps = Pick<MainDeps, 'out' | 'err' | 'cwd'>;

interface ReportOpts {
  root?: string;
  config?: string;
  runs?: string[];
  results?: string[];
  history?: string;
  now?: string;
  json?: boolean;
}

/** Why the denominator collapsed, and the first fix step. */
interface Why {
  reason: string;
  firstStep: string;
}

/** A missing root read nothing, so every count is zero. */
const NOTHING_READ: CoverageDenominator = {
  filesListed: 0,
  skippedTracked: 0,
  journeys: 0,
  excludedJourneys: 0,
  undeclaredJourneys: 0,
  deployables: 0,
  folded: 0,
  mapped: 0,
  unmapped: 0,
  exempt: 0,
  ignoredDeployables: 0,
  ignored: 0,
  unclassified: 0,
  ignoredUnclassified: 0,
  endpoints: 0,
  finderFailures: 0,
  testFiles: 0,
  unplaced: 0,
  ignoredTests: 0,
  overlappingPaths: 0,
  unrecognisedLevels: 0,
  manifestGlobs: 0,
  unmatchedGlobs: 0,
  runsRead: 0,
  resultsRead: 0,
  cellsGraded: 0,
  unmappedEndpoints: null,
};

/**
 * The decision comes from `gateOutcome`, never re-derived here. On an
 * abstention this prints its summary line, then why the denominator
 * collapsed and the first fix step, and returns the exit-3 error to throw.
 * With `--json` the same facts go to stdout as the payload (`abstained:
 * true`, the reason, the first step and the denominator), and the notice
 * to stderr. A clean outcome prints no pass line: nothing is graded at this
 * level, so the map itself is the result.
 */
function abstention(
  checked: number,
  why: Why,
  d: CoverageDenominator,
  opts: ReportOpts,
  deps: Deps,
): CliExitError | null {
  const outcome = gateOutcome({ checked, findings: [] }, 'gate');
  if (!outcome.abstained) return null;
  const say = opts.json === true ? deps.err : deps.out;
  say(text(outcome.summaryLine));
  say(`${block(why.reason)}. First step: ${block(why.firstStep)}.`);
  if (opts.json === true) {
    deps.out(
      jsonIndent2({
        schema: COVERAGE_SCHEMA,
        checked,
        abstained: outcome.abstained,
        reason: why.reason,
        firstStep: why.firstStep,
        denominator: d,
      }),
    );
  }
  return new CliExitError(outcome.exitCode);
}

function runReport(opts: ReportOpts, deps: Deps): void {
  const root = resolve(opts.root ?? deps.cwd());
  const built = buildOrAbstain(root, opts, deps);
  if (built.map === null) {
    for (const e of built.errors) deps.err(`coverage-map: ${text(e)}`);
    throw new CliExitError(2);
  }
  for (const w of built.warnings) deps.err(`coverage-map: warning: ${text(w)}`);
  const d = denominatorOf(built.map, built.runs);
  const why = nothingToMap(root, built.map, d);
  const abstained = abstention(checkedOf(built.map), why, d, opts, deps);
  if (abstained !== null) throw abstained;
  const empty = noResults(built.map);
  // checked 0: gateOutcome always abstains on zero, so this is never null.
  if (empty !== null) throw abstention(0, empty, d, opts, deps)!;
  deps.out(
    opts.json === true
      ? jsonIndent2(toJson(built.map, built.runs))
      : block(renderMarkdown(built.map, built.runs)),
  );
}

/**
 * Build the map from `root`. A missing root is thrown as the exit-3
 * abstention; any other failure surfaces as itself.
 */
function buildOrAbstain(
  root: string,
  opts: ReportOpts,
  deps: Deps,
): BuildResult {
  try {
    return buildFromRoot(root, buildOptions(opts, deps));
  } catch (e) {
    if (!(e instanceof MissingRootError)) throw e;
    // A missing root verified zero items, and gateOutcome always abstains
    // on zero, so the error is never null here.
    throw abstention(
      0,
      {
        reason: `Root does not exist or is not a directory: ${text(root)}`,
        firstStep: 'point --root at an existing directory',
      },
      NOTHING_READ,
      opts,
      deps,
    )!;
  }
}

/** Paths the user named resolve against the working directory. */
function buildOptions(opts: ReportOpts, deps: Deps): BuildOptions {
  const abs = (p: string): string => resolve(deps.cwd(), p);
  return {
    runs: (opts.runs ?? []).map(abs),
    results: (opts.results ?? []).map(abs),
    nowMs: nowOf(opts.now, deps),
    cwd: deps.cwd(),
    ...(opts.config === undefined ? {} : { config: opts.config }),
    ...(opts.history === undefined ? {} : { history: abs(opts.history) }),
  };
}

/** `--now`, so a report can be graded as of a fixed time (tests, replays). */
function nowOf(now: string | undefined, deps: Deps): number {
  if (now === undefined) return Date.now();
  const ms = Date.parse(now);
  if (!Number.isNaN(ms)) return ms;
  // jsonIndent2 quotes the value and escapes control characters (#1966).
  deps.err(
    `coverage-map: --now must be an ISO date-time, e.g. 2026-12-22T00:00:00Z (got ${jsonIndent2(now)})`,
  );
  throw new CliExitError(2);
}

/** Why a map with nothing to map abstains, with every count behind it. */
function nothingToMap(
  root: string,
  map: NonNullable<BuildResult['map']>,
  d: CoverageDenominator,
): Why {
  const exempt = map.deployables.filter(
    (x) => x.exempt && x.ignored === null,
  ).length;
  return {
    reason: `Nothing to map under ${text(root)} (0 journeys; 0 deployables to map: ${map.files} files listed, ${d.skippedTracked} tracked files skipped in dependency directories; ${exempt} exempt, ${d.ignored} ignored, ${d.unclassified} unclassified; ${d.testFiles} test files)`,
    firstStep:
      'declare journeys in .canary/coverage.json, or point --root at the repository root',
  };
}

/**
 * Named result sources that all read cleanly with 0 rows, when no other
 * source (`--runs`, the default history store) held a row either: nothing
 * was graded (T3). Rows from those other sources grade cells, so that is
 * not this case; nor is a source that failed: its cells read `unknown` and
 * name it (criterion 6).
 */
function noResults(map: NonNullable<BuildResult['map']>): Why | null {
  const r = map.grading.results;
  const named = r.sources.filter((s) => s.named);
  const total = r.sources.reduce((n, s) => n + s.rows, r.fromRuns);
  if (named.length === 0 || named.some((s) => s.error !== null) || total > 0)
    return null;
  return {
    reason: `The named result sources read 0 result rows (${named.map((s) => text(s.path)).join(', ')}) and no --runs file or default history store held any, so no cell was graded`,
    firstStep:
      'point --results at the report your test run wrote, or run the suite first',
  };
}

export function buildCoverageMapCommand(deps: Deps): Command {
  const command = new Command('coverage-map');
  command.description(
    'Journeys x depths: is every journey covered at every depth?',
  );
  command
    .command('report')
    .description(
      'Print the map: the headline, journeys x depths graded from results (covered, stale, skipped, waived, na, gap, unknown, excluded), deployables, endpoints, unplaced tests and template suggestions.',
    )
    .option('--root <dir>', 'Repository root (default: current directory).')
    .option(
      '--config <path>',
      'Manifest path, relative to --root unless absolute (default: .canary/coverage.json).',
    )
    .option(
      '--runs <files...>',
      'canary.run/1 files whose results name features and levels, relative to the working directory unless absolute.',
    )
    .option(
      '--results <files...>',
      'Vitest or Playwright JSON, or JUnit XML, reports to grade from, relative to the working directory unless absolute.',
    )
    .option(
      '--history <file>',
      'A canary history store (history-v2.jsonl) to read instead of test-results/reports/history-v2.jsonl under --root.',
    )
    .option(
      '--now <iso>',
      'Grade as of this time instead of now (each depth window is measured back from it).',
    )
    .option('--json', `Print ${COVERAGE_SCHEMA} JSON instead of Markdown.`)
    .exitOverride(normalizeUsageExit)
    .action((opts: ReportOpts) => {
      runReport(opts, deps);
    });
  return command;
}
