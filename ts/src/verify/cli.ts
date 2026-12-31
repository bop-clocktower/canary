/**
 * `canary verify` (proof-first slice 4): do the journeys a change can break
 * still work? This phase only answers which ones need proving (`--list`). It
 * starts no test, and uses no network and no model.
 *
 * Exit codes:
 *   - 0: the list was printed.
 *   - 2: a usage error, or a config that can't be used.
 *   - 3 (EXIT_ABSTAINED): nothing to judge by. Never a pass.
 */
import { Command } from 'commander';

import {
  block,
  CliExitError,
  jsonIndent2,
  normalizeUsageExit,
  text,
} from '../cli-common.js';
import { EXIT_ABSTAINED } from '../core/gate-result.js';
import type { MainDeps } from '../main-deps.js';
import { planVerify } from './plan.js';
import { planJson, renderPlan } from './render.js';

type Deps = Pick<MainDeps, 'out' | 'err' | 'cwd'>;

interface VerifyOpts {
  base?: string;
  list?: boolean;
  json?: boolean;
}

const EXIT_HELP =
  '\nExit codes:\n' +
  '  0  the list was printed\n' +
  "  2  usage error, or a config that can't be used\n" +
  '  3  no critical journey, or a base that gives no answer: never a pass\n';

function usage(deps: Deps, ...problems: string[]): never {
  for (const problem of problems) deps.err(`verify: ${text(problem)}`);
  throw new CliExitError(2);
}

function checkOptions({ base, list }: VerifyOpts, deps: Deps): void {
  if (base === '') usage(deps, '--base needs a commit or branch, got none');
  if (base?.startsWith('-')) usage(deps, `--base: '${base}' is not a ref`);
  if (!list) {
    usage(deps, 'it can only list what it would run for now: add --list');
  }
}

function runCommand(opts: VerifyOpts, deps: Deps): void {
  checkOptions(opts, deps);
  const outcome = planVerify(deps.cwd(), opts.base);
  if (outcome.kind === 'bad-config') usage(deps, ...outcome.errors);
  if (outcome.kind === 'abstain') {
    const { reason } = outcome;
    deps.out(
      opts.json
        ? jsonIndent2({ status: 'could-not-check', reason })
        : text(`Abstained, so this is not a pass. ${reason}`),
    );
    throw new CliExitError(EXIT_ABSTAINED);
  }
  deps.out(
    opts.json ? jsonIndent2(planJson(outcome)) : block(renderPlan(outcome)),
  );
}

export function buildVerifyCommand(deps: Deps): Command {
  return new Command('verify')
    .description('List the critical journeys a change needs tested, and why.')
    .option('--base <ref>', 'only journeys affected by the change since <ref>')
    .option('--list', 'print what would run, and run nothing')
    .option('--json', 'print the list as JSON')
    .addHelpText('after', EXIT_HELP)
    .exitOverride(normalizeUsageExit)
    .action((opts: VerifyOpts) => runCommand(opts, deps));
}
