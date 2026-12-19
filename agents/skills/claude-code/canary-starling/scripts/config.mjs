// config -- canary-site.config.json, and the feature map it declares.
//
// A build reads this file, not a test run, so a wrong value is an error that
// names its key; the reporter only warns. Only the contract's fields are
// carried from a declared row: the feed is public, the config may not be.

import fs from 'node:fs';

import { globToRegExp, isUnsupportedGlob } from '../../../lib/globs.mjs';

/** @throws naming the file, on one that is unreadable or not JSON */
export function readJson(file, what) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (exc) {
    throw new Error(`cannot read ${what} ${file}: ${exc.message}`);
  }
}

const text = (v) => typeof v === 'string' && v.trim().length > 0;

const refuse = (what) => {
  throw new Error(`canary-site.config.json: ${what}`);
};

function parseScope(raw) {
  for (const f of ['id', 'env'])
    if (!text(raw?.scope?.[f])) refuse(`scope.${f} is required`);
  return { id: raw.scope.id, env: raw.scope.env };
}

/** The list at `key`, or null when none is declared (D12: null is not []). */
function listAt(raw, key) {
  if (raw[key] === undefined || raw[key] === null) return null;
  if (!Array.isArray(raw[key])) refuse(`${key} must be a list`);
  return raw[key];
}

function parseSuite(row, i, scope) {
  const { suite, level } =
    typeof row === 'string' ? { suite: row } : (row ?? {});
  if (!text(suite) || (level !== undefined && !text(level)))
    refuse(`suites[${i}] must be a suite name, or {suite, level}`);
  return { scope, suite, ...(level === undefined ? {} : { level }) };
}

/** The rows at `key`, each with exactly `fields`, all of them text. */
function parseRows(raw, key, fields) {
  const rows = listAt(raw, key);
  if (!rows) return null;
  return rows.map((row, i) =>
    Object.fromEntries(
      fields.map((f) => {
        if (!text(row?.[f])) refuse(`${key}[${i}].${f} must be text`);
        return [f, row[f]];
      }),
    ),
  );
}

/** glob -> slug or slugs, as ordered [pattern, slugs] pairs. */
function parseFeatureMap(map = {}) {
  if (map === null || typeof map !== 'object' || Array.isArray(map))
    refuse('featureMap must be an object of glob to slug or [slugs]');
  return Object.entries(map).map(([glob, value]) => {
    const at = `featureMap[${JSON.stringify(glob)}]`;
    if (isUnsupportedGlob(glob))
      refuse(`${at} uses unsupported {a,b} or [ab] syntax; list each path`);
    const slugs = typeof value === 'string' ? [value] : value;
    if (!Array.isArray(slugs) || !slugs.every(text))
      refuse(`${at} must be a slug or a list of slugs`);
    return [globToRegExp(glob), [...new Set(slugs)]];
  });
}

/** @throws on a config without a full scope -- scope is never inferred (D2). */
export function parseConfig(raw) {
  const scope = parseScope(raw);
  return {
    scope,
    suites:
      listAt(raw, 'suites')?.map((s, i) => parseSuite(s, i, scope)) ?? null,
    features: parseRows(raw, 'features', ['slug', 'name']),
    featureMap: parseFeatureMap(raw.featureMap),
    tagGroups: parseRows(raw, 'tagGroups', ['prefix', 'label']),
    notApplicable: parseRows(raw, 'notApplicable', ['item', 'reason']),
  };
}

/** @throws on an unreadable or invalid config file */
export const readConfig = (file) => parseConfig(readJson(file, 'config'));

/**
 * `run` with features from the first matching glob, only on results that have
 * no `features` key: what a suite says about its own test wins, `[]` included.
 */
export function fillFeatures(run, featureMap) {
  if (!run.results || featureMap.length === 0) return run;
  const results = run.results.map((r) => {
    if (r.features !== undefined) return r;
    const hit = featureMap.find(([pattern]) => pattern.test(r.file));
    return hit ? { ...r, features: hit[1] } : r;
  });
  return { ...run, results };
}
