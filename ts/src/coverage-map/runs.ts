/**
 * `canary.run/1` files as a journey source (wildcat D7, ADR 0052): a
 * result's `features` names its journeys, and its level (the result's,
 * else the run's) names its depth. Absent `features` (null) and
 * `features: []` stay different: the suite said nothing, or said "none".
 * P1 reads only what placement needs; P2 grades results.
 */
import { resolve } from 'node:path';

import { parseJsonOrNull, readTextOrNull } from '../core/fs-glob.js';

export interface RunResult {
  file: string;
  title: string;
  features: string[] | null;
  level: string | null;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null =>
  typeof v === 'string' && v !== '' ? v : null;

/** `paths` are absolute or relative to `root`; errors name them as given. */
export function readRuns(
  root: string,
  paths: readonly string[],
): { results: RunResult[]; errors: string[] } {
  const results: RunResult[] = [];
  const errors: string[] = [];
  for (const p of paths) {
    const raw = parseJsonOrNull(readTextOrNull(resolve(root, p)));
    if (!isObj(raw) || raw.contract !== 'canary.run/1') {
      errors.push(`${p}: not a canary.run/1 file`);
      continue;
    }
    const runLevel = isObj(raw.run) ? text(raw.run.level) : null;
    for (const r of Array.isArray(raw.results) ? raw.results : []) {
      const res = result(r, runLevel);
      if (res !== null) results.push(res);
    }
  }
  return { results, errors };
}

function result(r: unknown, runLevel: string | null): RunResult | null {
  if (!isObj(r)) return null;
  const file = text(r.file);
  if (file === null) return null;
  const features = Array.isArray(r.features)
    ? r.features.filter((f): f is string => typeof f === 'string' && f !== '')
    : null;
  return {
    file,
    title: text(r.title) ?? '',
    features,
    level: text(r.level) ?? runLevel,
  };
}

/** Every feature any result names, once, sorted. */
export function suiteFeatures(results: readonly RunResult[]): string[] {
  return [...new Set(results.flatMap((r) => r.features ?? []))].sort();
}
