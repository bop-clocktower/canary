/**
 * The three ci-ready checks backed by `.canary/test-inventory.json` (#957):
 * coverage-depth, assertion-quality and critical-paths.
 *
 * Pure: the CLI reads the two JSON files and hands their text in. Every input
 * that cannot be scored becomes a named reason, and every zero denominator is a
 * `skip` -- an inventory listing no tests, or a critical-area scope no test
 * touches, has verified nothing and must not read as a pass.
 *
 * Depth is the static tier from `test-inventory.ts` (0 no assertion, 1 weak
 * only, 2 shaped). "Area depth" is the best depth among tests whose file
 * imports the area, matched on extension-stripped path suffix.
 */
import { mapAgeCaveat } from './map-age.js';
import {
  INVENTORY_SCHEMA_VERSION,
  type InventoryFile,
  type TestInventory,
} from './test-inventory.js';

const INVENTORY = '.canary/test-inventory.json';
const CRITICAL_AREAS = '.canary/critical-areas.json';
const TOP_AREAS = 5;

type CheckVerdict = 'pass' | 'warn' | 'fail' | 'skip';

/**
 * One scored check. Structurally identical to `CiCheck` in `ci-ready.ts`, and
 * declared here rather than imported so the dependency runs one way only
 * (ci-ready -> inventory-checks); importing it back is a cycle check-deps rejects.
 */
export interface InventoryCheck {
  name: string;
  verdict: CheckVerdict;
  reason: string;
  /** `CheckMeasure` in `ci-ready.ts`, restated here for the same reason. */
  measure: {
    value: number;
    unit: 'ratio' | 'count' | 'ms';
    denominator: number;
  } | null;
  /** `CiCheck.subjects` in `ci-ready.ts`: the paths `measure.value` counts. */
  subjects?: string[];
}

type CiCheck = InventoryCheck;

/** How many depth-0 areas the prose reason names; `subjects` lists them all. */
const MAX_NAMED = 10;

export interface CriticalArea {
  path: string;
  risk_score: number;
}

export type InventoryInput =
  { ok: true; inventory: TestInventory } | { ok: false; reason: string };

/** `generated` is the file's own stamp, unchecked: see `mapAgeCaveat`. */
export type CriticalAreasInput =
  | { ok: true; areas: CriticalArea[]; generated?: unknown }
  | { ok: false; reason: string };

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Parse the inventory file's text; `null` means the file does not exist. */
export function parseInventory(text: string | null): InventoryInput {
  if (text === null) {
    return {
      ok: false,
      reason: `no ${INVENTORY}: run \`canary inventory\` to produce it`,
    };
  }
  const data = parseJson(text) as Partial<TestInventory> | undefined;
  if (data === undefined || data === null || typeof data !== 'object') {
    return { ok: false, reason: `${INVENTORY} is not valid JSON` };
  }
  const problem = shapeProblem(data);
  if (problem !== null) return { ok: false, reason: problem };
  return { ok: true, inventory: data as TestInventory };
}

/** A files entry is scorable only with both of its arrays. */
function isMalformedFile(f: Partial<InventoryFile> | null): boolean {
  return !Array.isArray(f?.tests) || !Array.isArray(f?.targets);
}

/**
 * Why a parsed object is not a scorable v1 inventory, or null when it is. Split
 * from `parseInventory` to keep each function under the perf complexity rule.
 */
function shapeProblem(data: Partial<TestInventory>): string | null {
  if (data.schema_version !== INVENTORY_SCHEMA_VERSION) {
    return `${INVENTORY} has unsupported schema_version ${String(data.schema_version)} (this canary reads ${INVENTORY_SCHEMA_VERSION}); re-run \`canary inventory\``;
  }
  if (!Array.isArray(data.files)) return `${INVENTORY} has no files list`;
  // The schema is documented for hand-written inventories too, so an entry
  // without its arrays must abstain with a reason rather than crash scoring.
  const malformed = data.files.findIndex(isMalformedFile);
  if (malformed === -1) return null;
  return `${INVENTORY} has a malformed files entry at index ${malformed} (needs tests and targets arrays)`;
}

/** Parse critical-areas.json's text; `null` means the file does not exist. */
export function parseCriticalAreas(text: string | null): CriticalAreasInput {
  if (text === null) return { ok: false, reason: `no ${CRITICAL_AREAS}` };
  const data = parseJson(text) as
    { areas?: unknown; generated?: unknown } | undefined;
  if (!data || !Array.isArray(data.areas)) {
    return { ok: false, reason: `${CRITICAL_AREAS} has no areas list` };
  }
  const areas = (data.areas as Partial<CriticalArea>[])
    .filter((a) => typeof a.path === 'string')
    .map((a) => ({ path: a.path!, risk_score: Number(a.risk_score ?? 0) }));
  return { ok: true, areas, generated: data.generated };
}

const stripExt = (p: string): string => p.replace(/\.[^./]+$/, '');

function matches(areaPath: string, target: string): boolean {
  const key = stripExt(areaPath);
  return (
    key === target || key.endsWith(`/${target}`) || target.endsWith(`/${key}`)
  );
}

function filesFor(inv: TestInventory, areaPath: string): InventoryFile[] {
  return inv.files.filter((f) => f.targets.some((t) => matches(areaPath, t)));
}

function areaDepth(inv: TestInventory, areaPath: string): number {
  let best = 0;
  for (const f of filesFor(inv, areaPath))
    for (const t of f.tests) best = Math.max(best, t.depth);
  return best;
}

const skip = (name: string, reason: string): CiCheck => ({
  name,
  verdict: 'skip',
  reason,
  measure: null,
});

/** Critical-area paths when there are any, otherwise every imported target. */
function coverageScope(
  inv: TestInventory,
  areas: CriticalAreasInput,
): { paths: string[]; label: string } {
  if (areas.ok && areas.areas.length > 0) {
    return { paths: areas.areas.map((a) => a.path), label: 'critical area(s)' };
  }
  const targets = new Set(inv.files.flatMap((f) => f.targets));
  return { paths: [...targets], label: 'suite-wide import target(s)' };
}

function scoreCoverageDepth(
  inv: TestInventory,
  areas: CriticalAreasInput,
): CiCheck {
  const name = 'coverage-depth';
  const { paths, label } = coverageScope(inv, areas);
  if (paths.length === 0) {
    return skip(
      name,
      `no test imports first-party code, so there is no ${label} to score`,
    );
  }
  const depths = paths.map((p) => areaDepth(inv, p));
  const zero = paths.filter((_, i) => depths[i] === 0);
  const at0 = zero.length;
  const at1 = depths.filter((d) => d === 1).length;
  const verdict: CheckVerdict = at0 > 0 ? 'fail' : at1 > 0 ? 'warn' : 'pass';
  const check: CiCheck = {
    name,
    verdict,
    reason: `${paths.length} ${label}: ${at0} at depth 0${namedAreas(zero)}, ${at1} at depth 1, ${paths.length - at0 - at1} at depth 2`,
    measure: { value: at0, unit: 'count', denominator: paths.length },
  };
  // A failing count nobody can act on is the #1751 shape: name the areas.
  // Depth is direct imports only, so an area reached through a testkit or a
  // subprocess reads 0 here even when its measured coverage is high.
  if (at0 > 0) check.subjects = zero;
  return check;
}

/** ` (a, b, c)` -- at most {@link MAX_NAMED}, then `and N more`. */
function namedAreas(paths: string[]): string {
  if (paths.length === 0) return '';
  const shown = paths.slice(0, MAX_NAMED).join(', ');
  const rest = paths.length - MAX_NAMED;
  return ` (${shown}${rest > 0 ? ` and ${rest} more` : ''})`;
}

function scopedTests(inv: TestInventory, areas: CriticalAreasInput) {
  if (!(areas.ok && areas.areas.length > 0)) {
    return { tests: inv.files.flatMap((f) => f.tests), label: 'suite-wide' };
  }
  const files = new Set(areas.areas.flatMap((a) => filesFor(inv, a.path)));
  return {
    tests: [...files].flatMap((f) => f.tests),
    label: 'in critical areas',
  };
}

function scoreAssertionQuality(
  inv: TestInventory,
  areas: CriticalAreasInput,
): CiCheck {
  const name = 'assertion-quality';
  const { tests, label } = scopedTests(inv, areas);
  if (tests.length === 0) {
    return skip(
      name,
      `no test imports any critical area, so 0 tests ${label} to score`,
    );
  }
  const weak = tests.filter((t) => t.depth <= 1).length;
  const verdict: CheckVerdict =
    weak === 0 ? 'pass' : weak * 2 > tests.length ? 'fail' : 'warn';
  return {
    name,
    verdict,
    reason: `${weak} of ${tests.length} test(s) ${label} at depth <= 1 (no shaped assertion)`,
    measure: { value: weak, unit: 'count', denominator: tests.length },
  };
}

function scoreCriticalPaths(
  inv: TestInventory,
  areas: CriticalAreasInput,
  now: Date,
): CiCheck {
  const name = 'critical-paths';
  if (!areas.ok) return skip(name, areas.reason);
  if (areas.areas.length === 0)
    return skip(name, `${CRITICAL_AREAS} lists no areas`);
  const top = [...areas.areas]
    .sort((a, b) => b.risk_score - a.risk_score)
    .slice(0, TOP_AREAS);
  const uncovered = top.filter((a) => areaDepth(inv, a.path) < 1);
  // An old list cannot support a pass: what is risky now may not be on it.
  const caveat = mapAgeCaveat(areas.generated, now);
  const clean = uncovered.length === 0 && caveat === null;
  const verdict: CheckVerdict =
    uncovered.length > 1 ? 'fail' : clean ? 'pass' : 'warn';
  const names = uncovered.map((a) => a.path).join(', ');
  return {
    name,
    verdict,
    reason: `${uncovered.length} of the top ${top.length} area(s) uncovered${names ? `: ${names}` : ''}${caveat ? `; ${caveat}` : ''}`,
    measure: {
      value: uncovered.length,
      unit: 'count',
      denominator: top.length,
    },
  };
}

/** coverage-depth, assertion-quality, critical-paths -- in that order. */
export function scoreInventoryChecks(
  inventory: InventoryInput,
  areas: CriticalAreasInput,
  now: Date,
): CiCheck[] {
  const names = ['coverage-depth', 'assertion-quality', 'critical-paths'];
  if (!inventory.ok) return names.map((n) => skip(n, inventory.reason));
  const inv = inventory.inventory;
  if (inv.files.every((f) => f.tests.length === 0)) {
    const reason = `${INVENTORY} lists 0 tests, so there is nothing to score (abstained)`;
    return names.map((n) => skip(n, reason));
  }
  return [
    scoreCoverageDepth(inv, areas),
    scoreAssertionQuality(inv, areas),
    scoreCriticalPaths(inv, areas, now),
  ];
}
