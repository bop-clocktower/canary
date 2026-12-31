/**
 * `canary check [path]` (proof-first slice 3): one command that fails a PR on
 * new test problems, and only on those. No network and no model.
 *
 * Exit codes:
 *   - 0: no new finding. Older and baselined ones are counted.
 *   - 1: a new finding.
 *   - 2: a usage error, or a baseline file that can't be read.
 *   - 3 (EXIT_ABSTAINED): a detector did not finish or read no tests. Never a
 *     pass.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Command } from 'commander';

import {
  block,
  CliExitError,
  jsonIndent2,
  normalizeUsageExit,
  text,
} from '../cli-common.js';
import type { MainDeps } from '../main-deps.js';
import { openBaseline } from './baselines.js';
import { isolation } from './isolation.js';
import { checkJson, renderCheck } from './render.js';
import { removedTests } from './removed-tests/detector.js';
import { exitCodeOf, runCheck } from './run.js';
import { timeDep } from './time-dep.js';
import type { Detector, OpenBaseline } from './types.js';
import { vacuity } from './vacuity.js';

type Deps = Pick<MainDeps, 'out' | 'err' | 'cwd'>;

interface CheckOpts {
  base?: string;
  only?: string;
  baseline?: string[];
  json?: boolean;
}

const DETECTORS: readonly Detector[] = [
  vacuity,
  isolation,
  timeDep,
  removedTests,
];
const NAMES = DETECTORS.map((d) => d.name).join(', ');

const EXIT_HELP =
  '\nExit codes:\n' +
  '  0  no new finding\n' +
  '  1  a new finding\n' +
  "  2  usage error, or a baseline file that can't be read\n" +
  '  3  something could not be checked: never a pass\n';

function usage(deps: Deps, message: string): never {
  deps.err(`check: ${text(message)}`);
  throw new CliExitError(2);
}

function chosenDetectors(only: string | undefined, deps: Deps): Detector[] {
  if (only === undefined) return [...DETECTORS];
  const names = only.split(',').map((n) => n.trim());
  const unknown = names.find((n) => !DETECTORS.some((d) => d.name === n));
  if (unknown !== undefined) {
    usage(deps, `--only: no check named '${unknown}'. Choose from: ${NAMES}`);
  }
  return DETECTORS.filter((d) => names.includes(d.name));
}

function openBaselines(files: string[], deps: Deps): OpenBaseline[] {
  const tools = DETECTORS.flatMap((d) => d.baselineTool ?? []);
  return files.map((file) => {
    if (file === '') usage(deps, '--baseline needs a file path, got none');
    const opened = openBaseline(resolve(deps.cwd(), file), tools);
    return 'error' in opened ? usage(deps, opened.error) : opened.baseline;
  });
}

function runCommand(path: string, opts: CheckOpts, deps: Deps): void {
  const { base } = opts;
  // An empty value is an unset CI variable: never quietly "no base".
  if (base === '') usage(deps, '--base needs a commit or branch, got none');
  // It reaches git as an argument; a leading '-' would be read as an option.
  if (base?.startsWith('-')) usage(deps, `--base '${base}' is not a ref`);
  const cwd = resolve(deps.cwd());
  const target = resolve(cwd, path);
  if (path === '' || !existsSync(target)) {
    usage(deps, `path not found: '${path}'`);
  }
  const detectors = chosenDetectors(opts.only, deps);
  const baselines = openBaselines(opts.baseline ?? [], deps);
  const report = runCheck({ path: target, cwd, detectors, baselines, base });
  deps.out(
    opts.json === true
      ? jsonIndent2(checkJson(report))
      : block(renderCheck(report)),
  );
  const code = exitCodeOf(report);
  if (code !== 0) throw new CliExitError(code);
}

export function buildCheckCommand(deps: Deps): Command {
  return new Command('check')
    .description('Fail a PR on new test problems. Older ones are only counted.')
    .argument('[path]', 'test file or folder to scan', '.')
    .option('--base <ref>', 'fail only on files changed since <ref>')
    .option('--only <names>', `run only these checks: ${NAMES}`)
    .option(
      '--baseline <file>',
      'known findings to pass; can be given more than once',
      (file: string, files: string[] = []) => [...files, file],
    )
    .option('--json', 'print the report as JSON')
    .addHelpText('after', EXIT_HELP)
    .exitOverride(normalizeUsageExit)
    .action((path: string, opts: CheckOpts) => runCommand(path, opts, deps));
}
