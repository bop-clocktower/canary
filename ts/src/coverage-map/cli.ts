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
 *     With `--json` the notice goes to stderr and stdout stays empty; a
 *     printed payload carries `checked` and `abstained: false`.
 */
import { resolve } from 'node:path';
import { Command } from 'commander';

import {
  CliExitError,
  jsonIndent2,
  normalizeUsageExit,
} from '../cli-common.js';
import { gateOutcome } from '../core/gate-result.js';
import type { MainDeps } from '../main-deps.js';
import { MissingRootError, buildFromRoot, type BuildResult } from './build.js';
import {
  PREVIEW_SCHEMA,
  checkedOf,
  denominator,
  renderMarkdown,
  toJson,
} from './render.js';

type Deps = Pick<MainDeps, 'out' | 'err' | 'cwd'>;

interface ReportOpts {
  root?: string;
  config?: string;
  runs?: string[];
  json?: boolean;
}

/**
 * The decision comes from `gateOutcome`, never re-derived here. On an
 * abstention this prints its summary line, then why the denominator
 * collapsed and the first fix step, and returns the exit-3 error to throw.
 * A clean outcome prints no pass line: nothing is graded at this level, so
 * the map itself is the result.
 */
function abstention(
  checked: number,
  why: string,
  say: (s: string) => void,
): CliExitError | null {
  const outcome = gateOutcome({ checked, findings: [] }, 'gate');
  if (!outcome.abstained) return null;
  say(outcome.summaryLine);
  say(why);
  return new CliExitError(outcome.exitCode);
}

function runReport(opts: ReportOpts, deps: Deps): void {
  const root = resolve(opts.root ?? deps.cwd());
  const runs = (opts.runs ?? []).map((p) => resolve(deps.cwd(), p));
  // With --json, stdout is reserved for the payload: an abstention leaves it
  // empty and says why on stderr (the repo's JSON abstain convention).
  const abstain = opts.json === true ? deps.err : deps.out;
  let built: BuildResult;
  try {
    built = buildFromRoot(
      root,
      opts.config === undefined ? { runs } : { runs, config: opts.config },
    );
  } catch (e) {
    if (!(e instanceof MissingRootError)) throw e;
    // A missing root verified zero items, and gateOutcome always abstains
    // on zero, so the error is never null here.
    throw abstention(
      0,
      `Root does not exist or is not a directory: ${root}. First step: point --root at an existing directory.`,
      abstain,
    )!;
  }
  if (built.map === null) {
    for (const e of built.errors) deps.err(`coverage-map: ${e}`);
    throw new CliExitError(2);
  }
  for (const w of built.warnings) deps.err(`coverage-map: warning: ${w}`);
  const d = denominator(built.map);
  const exempt = built.map.deployables.filter(
    (x) => x.exempt && x.ignored === null,
  ).length;
  const abstained = abstention(
    checkedOf(built.map),
    `Nothing to map under ${root} (0 journeys; 0 deployables to map: ${built.map.files} files listed; ${exempt} exempt, ${d.ignored} ignored, ${d.unclassified} unclassified; ${d.testFiles} test files). First step: declare journeys in .canary/coverage.json, or point --root at the repository root.`,
    abstain,
  );
  if (abstained !== null) throw abstained;
  deps.out(
    opts.json === true
      ? jsonIndent2(toJson(built.map))
      : renderMarkdown(built.map),
  );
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
