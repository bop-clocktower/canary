/**
 * What `canary verify` would run, and why. Nothing here starts a test.
 *
 * With `--base`, the bar is read from the commit the branch left the base at
 * (ADR 0060), and a base that can't be read is never an answer.
 */
import { lstatSync } from 'node:fs';
import { join, posix } from 'node:path';

import { changesSince, scopeOf } from '../check/changes.js';
import { commitSource, diskSource } from '../coverage-map/inputs/source.js';
import { choose, type Change, type Choice } from './choose.js';
import {
  changedFields,
  combineSettings,
  withAddedPaths,
  type ChangedField,
  type Complete,
} from './combine.js';
import {
  readConfig,
  type ConfigRead,
  type Journey,
  type VerifyConfig,
} from './config.js';
import type { Settings } from './settings.js';
import { readTree, type Tree } from './tests.js';

export interface PlannedJourney extends Choice {
  tests: string[];
}

export interface Plan {
  kind: 'plan';
  base: string | null;
  journeys: PlannedJourney[];
  settings: Settings;
  changedFields: ChangedField[];
}

export type Outcome =
  | Plan
  /** The config being changed is wrong: its author can fix it. */
  | { kind: 'bad-config'; errors: string[] }
  /** There is nothing to judge by. */
  | { kind: 'abstain'; reason: string };

const abstain = (reason: string): Outcome => ({ kind: 'abstain', reason });
const bad = (errors: string[]): Outcome => ({ kind: 'bad-config', errors });

const NO_CRITICAL =
  'No journey is marked critical. Add "critical": true to a journey in .canary/coverage.json.';
const NO_VERIFY =
  '.canary/coverage.json: "verify" is missing. It says how to run the tests: "command" and "report" at least.';

const isComplete = (config: VerifyConfig): config is Complete =>
  config.settings !== null;

export function planVerify(root: string, base?: string): Outcome {
  const here = readConfig(diskSource(root));
  return base === undefined
    ? planAll(root, here)
    : planChange(root, base, here);
}

function planAll(root: string, { config, errors }: ConfigRead): Outcome {
  if (errors.length > 0) return bad(errors);
  if (config === null || config.critical.length === 0) {
    return abstain(NO_CRITICAL);
  }
  if (!isComplete(config)) return bad([NO_VERIFY]);
  const tree = readTree(root);
  const problems = tree.problems(config);
  if (problems.length > 0) return bad(problems);
  const { journeys, critical, settings } = config;
  const bar = { journeys, critical, unrelated: settings.unrelated };
  return {
    kind: 'plan',
    base: null,
    journeys: withTests(choose(bar, null), tree, [journeys]),
    settings,
    changedFields: [],
  };
}

function planChange(root: string, ref: string, here: ConfigRead): Outcome {
  const { problem, paths, since } = changesSince(ref, root);
  if (since === null) return abstain(`Can't compare with ${ref}: ${problem}.`);
  if (here.errors.length > 0) return bad(here.errors);

  const { top, inside } = scopeOf(root);
  const base = readConfig(commitSource(top, inside, since.start));
  const no = unusableBase(ref, base);
  if (no !== null) return abstain(no);
  const [was, now] = [base.config as Complete, here.config];
  if (now === null || !isComplete(now)) return bad([NO_VERIFY]);

  const tree = readTree(root);
  const problems = tree.problems(now);
  if (problems.length > 0) return bad(problems);

  const change: Change = {
    files: paths.map(
      (p) =>
        posix.relative(`/${inside}`, `/${p}`) +
        (isFolder(join(top, p)) ? '/' : ''),
    ),
    configFiles: [...was.files, ...now.files],
  };
  const { journeys, critical } = was;
  const bar = { journeys, critical, unrelated: was.settings.unrelated };
  // Placed under both: a path the PR adds to one journey must not take a test
  // away from another.
  const lists = [journeys, withAddedPaths(was, now)];
  return {
    kind: 'plan',
    base: ref,
    journeys: withTests(choose(bar, change), tree, lists),
    settings: combineSettings(was.settings, now.settings),
    changedFields: changedFields(was, now),
  };
}

/** Git lists files, so a folder is a submodule or another repository. */
const isFolder = (path: string): boolean =>
  lstatSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;

/** Why the base's config can't set the bar, or null when it can. */
function unusableBase(
  ref: string,
  { config, errors }: ConfigRead,
): string | null {
  const from = `this branch started from (${ref})`;
  const at = `The config ${from}`;
  if (errors.length > 0) return `${at} can't be used: ${errors.join('; ')}`;
  if (config === null) {
    return `The commit ${from} has no .canary/coverage.json that can be read. If this PR adds it, it counts once it is merged. If it is already merged, this checkout may be a partial clone: fetch without --filter.`;
  }
  if (config.critical.length === 0) {
    return `${at} marks no journey critical. A journey counts once it is merged.`;
  }
  if (!isComplete(config)) {
    return `${at} has no "verify" block. It counts once it is merged.`;
  }
  return null;
}

function withTests(
  choices: readonly Choice[],
  tree: Tree,
  lists: readonly Journey[][],
): PlannedJourney[] {
  const found = lists.map((journeys) => tree.testsOf(journeys));
  return choices.map((c) => {
    const files = found.flatMap((tests) => tests.get(c.journey.id) ?? []);
    return { ...c, tests: [...new Set(files)].sort() };
  });
}
