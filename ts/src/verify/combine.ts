/**
 * One config from the base's and the PR's (ADR 0060). What decides the bar
 * comes from the base. A PR can move its tests and change how they are
 * started, and the report says when it did.
 */
import { weakerOf } from '../core/ran-against.js';
import type { Journey, VerifyConfig } from './config.js';
import type { Settings } from './settings.js';

/** Whose version counts when a PR changes a field. */
export type Used = 'base' | 'pr' | 'both' | 'weaker';

export interface ChangedField {
  field: string;
  /** Set for a journey's own field. */
  journey?: string;
  used: Used;
}

/** A config that has a `verify` block. */
export type Complete = VerifyConfig & { settings: Settings };

const USED: Record<keyof Settings, Used> = {
  command: 'pr',
  report: 'pr',
  ranAgainst: 'weaker',
  env: 'both',
  minutes: 'base',
  unrelated: 'base',
};

const union = (a: readonly string[], b: readonly string[]): string[] => [
  ...new Set([...a, ...b]),
];

const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** A label neither side gave, or only one did, is no label. */
function weakerLabel(a: Settings, b: Settings): Settings['ranAgainst'] {
  if (a.ranAgainst === null || b.ranAgainst === null) return null;
  return weakerOf(a.ranAgainst, b.ranAgainst);
}

export const combineSettings = (base: Settings, pr: Settings): Settings => ({
  command: pr.command,
  report: pr.report,
  ranAgainst: weakerLabel(base, pr),
  env: union(base.env, pr.env),
  minutes: base.minutes,
  unrelated: base.unrelated,
});

const idsOf = (journeys: readonly Journey[]): string[] =>
  journeys.map((j) => j.id);

/** A journey that is left out claims no file, so it has no paths here. */
const pathsIn = (journeys: readonly Journey[], id: string): string[] =>
  journeys.find((j) => j.id === id && j.excluded === null)?.paths ?? [];

/** The base's journeys; a critical one also has the paths the PR adds. */
export const withAddedPaths = (base: Complete, pr: Complete): Journey[] => {
  const critical = new Set(idsOf(base.critical));
  return base.journeys.map((j) =>
    critical.has(j.id)
      ? { ...j, paths: union(j.paths, pathsIn(pr.journeys, j.id)) }
      : j,
  );
};

/**
 * The settings `verify` adds, and every journey's `paths`, that the PR changed.
 * A journey that isn't critical counts too: its paths decide which files belong
 * to no journey.
 */
export function changedFields(base: Complete, pr: Complete): ChangedField[] {
  const inBase = new Set(idsOf(base.critical));
  const inPr = new Set(idsOf(pr.critical));
  const marks = union([...inBase], [...inPr])
    .filter((id) => inBase.has(id) !== inPr.has(id))
    .map((journey) => ({ field: 'critical', journey, used: 'base' as const }));
  const ids = union(idsOf(base.journeys), idsOf(pr.journeys));
  const paths = ids
    .filter((id) => !same(pathsIn(base.journeys, id), pathsIn(pr.journeys, id)))
    .map((journey) => {
      const used: Used = inBase.has(journey) ? 'both' : 'base';
      return { field: 'paths', journey, used };
    });
  const settings = (Object.keys(USED) as (keyof Settings)[])
    .filter((key) => !same(base.settings[key], pr.settings[key]))
    .map((key) => ({ field: `verify.${key}`, used: USED[key] }));
  return [...marks, ...paths, ...settings];
}
