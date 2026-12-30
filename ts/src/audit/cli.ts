/**
 * `canary audit <folder>` (proof-first slice 2): where CI time goes. Wait and
 * machine time, tests more than one job ran, and what the test time ran
 * against. It reads downloaded files only: no network, no model, no secrets.
 *
 * Exit codes:
 *   - 0: the audit was printed. Repeats are evidence, not a failure.
 *   - 2: a folder doesn't exist, or a job list can't be read.
 *   - 3 (EXIT_ABSTAINED): no test result was read in the folder, or in the
 *     `--compare` folder. Job times are still printed, and the report says
 *     repeats were not measured. With `--json` the payload carries
 *     `abstained: true`, the reason and the first step, and the notice goes
 *     to stderr.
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
import { isDir } from '../core/fs-glob.js';
import { gateOutcome } from '../core/gate-result.js';
import type { MainDeps } from '../main-deps.js';
import { readRunSet } from './folder.js';
import { renderAudit } from './render.js';
import { buildAudit, testsRan, type Audit } from './report.js';
import { AuditInputError, type RunSet } from './types.js';

type Deps = Pick<MainDeps, 'out' | 'err' | 'cwd'>;

interface AuditOpts {
  compare?: string;
  json?: boolean;
}

/** One folder the user named, read. */
interface Side {
  folder: string;
  set: RunSet;
}

const FIRST_STEP =
  'put canary.run/1 or JUnit files in <folder>/<CI run>/<job>/';

function readSide(folder: string, deps: Deps): Side {
  const root = resolve(deps.cwd(), folder);
  try {
    if (!isDir(root)) throw new AuditInputError(`${folder}: not a folder`);
    return { folder, set: readRunSet(root) };
  } catch (e) {
    if (!(e instanceof AuditInputError)) throw e;
    deps.err(`audit: ${text(e.message)}`);
    throw new CliExitError(2);
  }
}

function printJson(audit: Audit, reason: string | null, deps: Deps): void {
  const why =
    reason === null
      ? { abstained: false }
      : { abstained: true, reason, firstStep: FIRST_STEP };
  deps.out(jsonIndent2({ ...audit, ...why }));
}

function runAudit(folder: string, opts: AuditOpts, deps: Deps): void {
  const now = readSide(folder, deps);
  const before =
    opts.compare === undefined ? null : readSide(opts.compare, deps);
  const audit = buildAudit(now.set, before?.set ?? null);

  const sides = before === null ? [now] : [now, before];
  const empty = sides.filter((s) => testsRan(s.set) === 0);
  const checked = Math.min(...sides.map((s) => testsRan(s.set)));
  const outcome = gateOutcome({ checked, findings: [] }, 'gate');
  const reason = outcome.abstained
    ? `Nothing was measured in ${empty.map((s) => s.folder).join(' or ')}: no test result was read`
    : null;

  if (opts.json === true) printJson(audit, reason, deps);
  else deps.out(block(renderAudit(audit)));
  if (reason === null) return;
  const say = opts.json === true ? deps.err : deps.out;
  say(outcome.summaryLine);
  say(`${text(reason)}. First step: ${FIRST_STEP}.`);
  throw new CliExitError(outcome.exitCode);
}

export function buildAuditCommand(deps: Deps): Command {
  return new Command('audit')
    .description('Show where CI time goes and which tests ran more than once.')
    .argument('<folder>', 'one folder per CI run, one per job inside it')
    .option('--compare <folder>', 'an earlier set of CI runs to compare with')
    .option('--json', 'print the audit as JSON')
    .exitOverride(normalizeUsageExit)
    .action((folder: string, opts: AuditOpts) => runAudit(folder, opts, deps));
}
