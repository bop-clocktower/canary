/**
 * Manifest `waivers` and `window` (wildcat D4, criterion 7). A waiver
 * lowers one cell's bar in the open: it needs `reason` and `issue`, must
 * name a journey that exists, and cannot waive an `na` cell or an excluded
 * journey. `window` sets days per depth ("30d"); unset depths use 14.
 */
import { isObj, type Obj } from '../json.js';
import { DEPTHS, applies, type Depth, type Journey } from '../types.js';

export interface Waiver {
  journey: string;
  depth: Depth;
  reason: string;
  issue: string;
}

/** Window overrides from the manifest, in days. */
export type WindowDays = Partial<Record<Depth, number>>;

const DEFAULT_DAYS = 14;
const DAYS = /^([1-9]\d{0,3})d$/;
const DEPTH_LIST = DEPTHS.join(', ');
const REQUIRED = ['journey', 'depth', 'reason', 'issue'] as const;

const filled = (v: unknown): v is string =>
  typeof v === 'string' && v.trim() !== '';
const isDepth = (v: unknown): v is Depth =>
  (DEPTHS as readonly unknown[]).includes(v);

export function readWaivers(
  v: unknown,
  rel: string,
  errors: string[],
): Waiver[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) {
    errors.push(`${rel}: "waivers" must be an array`);
    return [];
  }
  return v.flatMap((e: unknown, i) =>
    waiverAt(e, `${rel}: waivers[${i}]`, errors),
  );
}

function waiverAt(e: unknown, where: string, errors: string[]): Waiver[] {
  const entry: Obj = isObj(e) ? e : {};
  const missing = REQUIRED.filter((k) => !filled(entry[k]));
  if (missing.length > 0) {
    const keys = missing.map((k) => `"${k}"`).join(', ');
    errors.push(`${where}: ${keys} required`);
    return [];
  }
  if (!isDepth(entry.depth)) {
    errors.push(`${where}: "depth" must be one of ${DEPTH_LIST}`);
    return [];
  }
  const { journey, depth, reason, issue } = entry;
  return [
    {
      journey: String(journey),
      depth,
      reason: String(reason),
      issue: String(issue),
    },
  ];
}

export function readWindow(
  v: unknown,
  rel: string,
  errors: string[],
): WindowDays {
  if (v === undefined) return {};
  if (!isObj(v)) {
    errors.push(
      `${rel}: "window" must be an object of depth to days, e.g. { "manual": "30d" }`,
    );
    return {};
  }
  const out: WindowDays = {};
  for (const [k, d] of Object.entries(v)) {
    const why = windowProblem(k, d);
    if (why === null) out[k as Depth] = Number(String(d).slice(0, -1));
    else errors.push(`${rel}: window.${k}: ${why}`);
  }
  return out;
}

function windowProblem(key: string, days: unknown): string | null {
  if (!isDepth(key)) return `not a depth (${DEPTH_LIST})`;
  return typeof days === 'string' && DAYS.test(days)
    ? null
    : 'must be "<days>d" with 1 to 9999 days, e.g. "30d"';
}

/** Days per depth: the manifest's override, else 14. */
export const windows = (overrides: WindowDays): Record<Depth, number> =>
  Object.fromEntries(
    DEPTHS.map((d) => [d, overrides[d] ?? DEFAULT_DAYS]),
  ) as Record<Depth, number>;

/** Waivers that cannot apply, checked against the merged journeys. */
export function waiverErrors(
  waivers: readonly Waiver[],
  journeys: readonly Journey[],
  manifestPath: string,
): string[] {
  const byId = new Map(journeys.map((j) => [j.id, j]));
  const seen = new Set<string>();
  return waivers.flatMap((w, i) => {
    const cell = `${w.journey}\u0000${w.depth}`;
    const why = waiverProblem(w, byId.get(w.journey), seen.has(cell));
    seen.add(cell);
    const where = `${manifestPath}: waivers[${i}] (${w.journey} ${w.depth})`;
    return why === null ? [] : [`${where}: ${why}`];
  });
}

function waiverProblem(
  w: Waiver,
  j: Journey | undefined,
  repeat: boolean,
): string | null {
  if (j === undefined) return 'names no journey';
  if (j.excluded !== null)
    return 'the journey is excluded (notApplicable); a waiver cannot apply';
  if (!applies(w.depth, j.ui))
    return `${w.depth} is na for a journey declared "ui": false; remove the waiver`;
  return repeat ? 'a second waiver for the same cell' : null;
}
