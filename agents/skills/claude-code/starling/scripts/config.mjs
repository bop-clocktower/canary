// config -- canary-site.config.json, and the feature map it declares.
//
// A build reads this file, not a test run, so a wrong value is an error that
// names its key; the reporter only warns. Only the contract's fields are
// carried from a declared row: the feed is public, the config may not be.

import fs from 'node:fs';
import path from 'node:path';

import { globToRegExp, isUnsupportedGlob } from '../../../lib/globs.mjs';
import {
  jsonErrorReason,
  systemErrorReason,
} from '../../../lib/hardening/errors.mjs';

/** @throws naming the file, on one that is unreadable or not JSON */
export function readJson(file, what) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (exc) {
    // Either message quotes file bytes or a path; keep a fixed reason (#1965).
    const why =
      exc instanceof SyntaxError
        ? jsonErrorReason(exc)
        : systemErrorReason(exc);
    throw new Error(`cannot read ${what} ${file}: ${why}`);
  }
}

/** Writes `doc` as JSON; returns why it could not, or null. */
export function writeJson(out, doc) {
  try {
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(doc, null, 2) + '\n', 'utf8');
    return null;
  } catch (exc) {
    return `cannot write ${out}: ${systemErrorReason(exc)}`;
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
  const { suite, level = null } =
    typeof row === 'string' ? { suite: row } : (row ?? {});
  if (!text(suite) || (level !== null && !text(level)))
    refuse(`suites[${i}] must be a suite name, or {suite, level}`);
  return { scope, suite, ...(level === null ? {} : { level }) };
}

const KEYS = [
  'scope',
  'suites',
  'features',
  'featureMap',
  'tagGroups',
  'notApplicable',
];

/** A misspelled key would otherwise leave a page blank with no reason given. */
function unknownKeys(raw) {
  const top = Object.keys(raw).filter((k) => !KEYS.includes(k));
  const inSuites = (raw.suites ?? []).flatMap((row, i) =>
    typeof row === 'string'
      ? []
      : Object.keys(row)
          .filter((k) => k !== 'suite' && k !== 'level')
          .map((k) => `suites[${i}].${k}`),
  );
  return [...top, ...inSuites];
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

/**
 * Each key it does not know is named in `notes`.
 * @throws on a config without a full scope -- scope is never inferred (D2).
 */
export function parseConfig(raw, notes = []) {
  const scope = parseScope(raw);
  const config = {
    scope,
    suites:
      listAt(raw, 'suites')?.map((s, i) => parseSuite(s, i, scope)) ?? null,
    features: parseRows(raw, 'features', ['slug', 'name']),
    featureMap: parseFeatureMap(raw.featureMap),
    tagGroups: parseRows(raw, 'tagGroups', ['prefix', 'label']),
    notApplicable: parseRows(raw, 'notApplicable', ['item', 'reason']),
  };
  notes.push(
    ...unknownKeys(raw).map(
      (k) => `canary-site.config.json: ignored unknown key ${k}`,
    ),
  );
  return config;
}

/** @throws on an unreadable or invalid config file */
export const readConfig = (file, notes) =>
  parseConfig(readJson(file, 'config'), notes);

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
