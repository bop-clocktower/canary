/**
 * `canary verify` (proof-first slice 4): do the journeys a change can break
 * still work? It runs the project's own test command and believes only what
 * the report shows passed live. `--list` starts nothing.
 *
 * Exit codes:
 *   - 0: every needed journey was proved, none was needed, or `--list`.
 *   - 1: a needed journey failed or was not proved, or the run failed.
 *   - 2: a usage error, a config that can't be used, or a command that can't
 *     be started.
 *   - 3 (EXIT_ABSTAINED): nothing to judge by. Never a pass.
 *   - 128 + n: canary was told to stop by signal n.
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
import { planVerify, type Plan } from './plan.js';
import { planJson, renderPlan } from './render.js';
import {
  notNeededJson,
  renderNotNeeded,
  renderRun,
  runJson,
} from './render-run.js';
import { runPlan } from './run.js';
import { exitCodeOf } from './spawn.js';

type Deps = Pick<MainDeps, 'out' | 'err' | 'cwd' | 'env'>;

interface VerifyOpts {
  base?: string;
  list?: boolean;
  json?: boolean;
}

const EXIT_HELP =
  '\nExit codes:\n' +
  '  0  every needed journey was proved, or none was needed\n' +
  '  1  a needed journey failed or was not proved\n' +
  "  2  usage error, a config that can't be used, or a command that can't start\n" +
  '  3  nothing to judge by: no critical journey, a variable that is not set,\n' +
  '     or a base that gives no answer. Never a pass\n';

function usage(deps: Deps, ...problems: string[]): never {
  for (const problem of problems) deps.err(`verify: ${text(problem)}`);
  throw new CliExitError(2);
}

function checkOptions({ base }: VerifyOpts, deps: Deps): void {
  if (base === '') usage(deps, '--base needs a commit or branch, got none');
  if (base?.startsWith('-')) usage(deps, `--base: '${base}' is not a ref`);
}

function abstain(reason: string, { json }: VerifyOpts, deps: Deps): never {
  deps.out(
    json
      ? jsonIndent2({ status: 'could-not-check', reason })
      : text(`Abstained, so this is not a pass. ${reason}`),
  );
  throw new CliExitError(EXIT_ABSTAINED);
}

async function runCommand(opts: VerifyOpts, deps: Deps): Promise<void> {
  checkOptions(opts, deps);
  const root = deps.cwd();
  const plan = planVerify(root, opts.base);
  if (plan.kind === 'bad-config') usage(deps, ...plan.errors);
  if (plan.kind === 'abstain') abstain(plan.reason, opts, deps);
  if (opts.list) {
    deps.out(opts.json ? jsonIndent2(planJson(plan)) : block(renderPlan(plan)));
    return;
  }
  await runAndReport(plan, root, opts, deps);
}

async function runAndReport(
  plan: Plan,
  root: string,
  opts: VerifyOpts,
  deps: Deps,
): Promise<void> {
  const print = (json: Record<string, unknown>, lines: () => string): void =>
    deps.out(opts.json ? jsonIndent2(json) : block(lines()));
  const outcome = await runPlan(plan, {
    root,
    env: deps.env,
    starting: (files, minutes) =>
      deps.err(
        `Running ${files} test file${files === 1 ? '' : 's'}, for at most ${minutes} minute${minutes === 1 ? '' : 's'}.`,
      ),
  });
  switch (outcome.kind) {
    case 'not-needed':
      return print(notNeededJson(plan), () => renderNotNeeded(plan));
    case 'unset':
      return abstain(
        `Not set, so no test was run: ${outcome.names.join(', ')}.`,
        opts,
        deps,
      );
    case 'cant-start': {
      const [program] = plan.settings.command;
      return usage(deps, `can't start "${program}" (${outcome.why})`);
    }
    case 'interrupted':
      deps.err(`verify: stopped by ${outcome.signal}, so nothing is proved`);
      throw new CliExitError(exitCodeOf(outcome.signal));
    case 'judged':
      print(runJson(plan, outcome), () => renderRun(plan, outcome));
      if (!outcome.proved) throw new CliExitError(1);
  }
}

export function buildVerifyCommand(deps: Deps): Command {
  return new Command('verify')
    .description('Run the tests of the critical journeys a change can break.')
    .option('--base <ref>', 'only journeys affected by the change since <ref>')
    .option('--list', 'print what would run, and run nothing')
    .option('--json', 'print the result as JSON')
    .addHelpText('after', EXIT_HELP)
    .exitOverride(normalizeUsageExit)
    .action((opts: VerifyOpts) => runCommand(opts, deps));
}
