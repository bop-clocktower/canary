/**
 * `canary coverage-map` (wildcat, #1857): is every journey covered at every
 * depth? P1 ships `report` at the `files` static level; `baseline`,
 * `check` and `gaps` arrive in P3 and P5. Tier-0: no model, no network,
 * no secrets.
 *
 * Paths: an absolute path is always used as-is. A relative `--root` and
 * `--runs` resolve against the working directory; a relative `--config`
 * and a manifest's `journeys.from` resolve against `--root`.
 *
 * Exit codes:
 *   - 0: the map was printed.
 *   - 2: the manifest, an extended template or a `--runs` file is
 *     invalid, or the `--config` file does not exist (each problem is named
 *     on stderr). An invalid template nothing extends is a stderr warning.
 *   - 3 (EXIT_ABSTAINED): the root does not exist, or there are no journeys
 *     and no deployables to map (exempt `package` and ignored deployables do
 *     not count, so a lone root package.json abstains). Nothing was mapped,
 *     and that is not a pass. The decision and summary line come from
 *     `gateOutcome`; the next line says why and gives the first fix step.
 *     With `--json`, stdout carries `{ schema, static, checked: 0,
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
import { MissingRootError, buildFromRoot, type BuildResult } from './build.js';
import {
  PREVIEW_SCHEMA,
  checkedOf,
  denominator,
  toJson,
  type Denominator,
} from './report/denominator.js';
import { renderMarkdown } from './report/render.js';

type Deps = Pick<MainDeps, 'out' | 'err' | 'cwd'>;

interface ReportOpts {
  root?: string;
  config?: string;
  runs?: string[];
  json?: boolean;
}

/** Why the denominator collapsed, and the first fix step. */
interface Why {
  reason: string;
  firstStep: string;
}

/** A missing root read nothing, so every count is zero. */
const NOTHING_READ: Denominator = {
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
  d: Denominator,
  opts: ReportOpts,
  deps: Deps,
): CliExitError | null {
  const outcome = gateOutcome({ checked, findings: [] }, 'gate');
  if (!outcome.abstained) return null;
  const say = opts.json === true ? deps.err : deps.out;
  say(outcome.summaryLine);
  say(`${why.reason}. First step: ${why.firstStep}.`);
  if (opts.json === true) {
    deps.out(
      jsonIndent2({
        schema: PREVIEW_SCHEMA,
        static: 'files',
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
  const d = denominator(built.map, built.runs);
  const why = nothingToMap(root, built.map, d);
  const abstained = abstention(checkedOf(built.map), why, d, opts, deps);
  if (abstained !== null) throw abstained;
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
  const runs = (opts.runs ?? []).map((p) => resolve(deps.cwd(), p));
  try {
    return buildFromRoot(
      root,
      opts.config === undefined ? { runs } : { runs, config: opts.config },
    );
  } catch (e) {
    if (!(e instanceof MissingRootError)) throw e;
    // A missing root verified zero items, and gateOutcome always abstains
    // on zero, so the error is never null here.
    throw abstention(
      0,
      {
        reason: `Root does not exist or is not a directory: ${root}`,
        firstStep: 'point --root at an existing directory',
      },
      NOTHING_READ,
      opts,
      deps,
    )!;
  }
}

/** Why a map with nothing to map abstains, with every count behind it. */
function nothingToMap(
  root: string,
  map: NonNullable<BuildResult['map']>,
  d: Denominator,
): Why {
  const exempt = map.deployables.filter(
    (x) => x.exempt && x.ignored === null,
  ).length;
  return {
    reason: `Nothing to map under ${root} (0 journeys; 0 deployables to map: ${map.files} files listed, ${d.skippedTracked} tracked files skipped in dependency directories; ${exempt} exempt, ${d.ignored} ignored, ${d.unclassified} unclassified; ${d.testFiles} test files)`,
    firstStep:
      'declare journeys in .canary/coverage.json, or point --root at the repository root',
  };
}

export function buildCoverageMapCommand(deps: Deps): Command {
  const command = new Command('coverage-map');
  command.description(
    'Journeys x depths: is every journey covered at every depth? (P1: report at the files level)',
  );
  command
    .command('report')
    .description(
      'Print the map: deployables (mapped, unmapped, unclassified), journeys x depths at the files level, endpoints, unplaced tests and template suggestions.',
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
    .option('--json', `Print ${PREVIEW_SCHEMA} JSON instead of Markdown.`)
    .exitOverride(normalizeUsageExit)
    .action((opts: ReportOpts) => {
      runReport(opts, deps);
    });
  return command;
}
