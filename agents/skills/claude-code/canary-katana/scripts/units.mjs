// units -- suites that are not test files, found where they are parked (#1323).
//
// A Postman collection or a Maestro flow is quarantined by moving it into a
// folder its runner does not read -- `deferred/` or `pending/` by default. The
// runner never sees it, so nothing reports the skip. This finds every such
// unit so `--check` can hold it to a ledger row like any static skip.
//
// Both the folder AND the content decide: a folder name alone would sweep up
// fixture directories that happen to be called `pending/`. A Postman
// collection is JSON whose `info.schema` names getpostman.com or that has
// `info._postman_id`; a Maestro flow is YAML with a top-level `appId` in its
// first document (the config section, before `---`). The YAML is read for two
// top-level keys only, so no parser is needed.

import fs from 'node:fs';

import { repoFiles } from './testindex.mjs';

export const DEFAULT_QUARANTINE_DIRS = ['deferred', 'pending'];

const JSON_EXT = /\.json$/;
const YAML_EXT = /\.ya?ml$/;
const NAME_SUFFIX = /(?:\.postman_collection\.json|\.json|\.ya?ml)$/;

const isRecord = (v) =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v) => (typeof v === 'string' ? v.trim() : '');

/** The file name with its suite suffix removed: the name of last resort. */
const fileName = (rel) => rel.split('/').pop().replace(NAME_SUFFIX, '');

function parseJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** A Postman collection's name, or null when `raw` is not one. */
function postmanName(raw) {
  const doc = parseJson(raw);
  const info = isRecord(doc) && isRecord(doc.info) ? doc.info : null;
  if (!info) return null;
  const schema = typeof info.schema === 'string' ? info.schema : '';
  if (!schema.includes('getpostman.com') && !('_postman_id' in info))
    return null;
  return { name: text(info.name) };
}

/** A top-level scalar `key:` of a YAML document, unquoted, comment dropped. */
function topLevel(doc, key) {
  const m = new RegExp(`^${key}[ \\t]*:(.*)$`, 'm').exec(doc);
  if (!m) return null;
  const value = m[1].replace(/\s+#.*$/, '').trim();
  return value.replace(/^(['"])(.*)\1$/, '$2');
}

/** A Maestro flow's name, or null when `raw` has no top-level `appId`. */
function maestroName(raw) {
  const docs = raw.split(/^---[ \t]*\r?$/m);
  const first = docs.find((d) => d.trim() !== '') ?? '';
  if (topLevel(first, 'appId') === null) return null;
  return { name: topLevel(first, 'name') ?? '' };
}

/**
 * `{unit, name}` when `raw` (the text of `rel`) is a Postman collection or a
 * Maestro flow, else null. The name is the suite's own, or the file's.
 */
export function unitOf(rel, raw) {
  const kind = JSON_EXT.test(rel)
    ? ['collection', postmanName]
    : YAML_EXT.test(rel)
      ? ['flow', maestroName]
      : null;
  const found = kind && kind[1](raw);
  if (!found) return null;
  return { unit: kind[0], name: found.name || fileName(rel) };
}

/** The first directory of `rel` named as a quarantine folder, or null. */
function quarantineFolder(rel, dirs) {
  return (
    rel
      .split('/')
      .slice(0, -1)
      .find((seg) => dirs.includes(seg)) ?? null
  );
}

/** A file's text, or null: unreadable is skipped, not fatal. */
export const readText = (abs) => {
  try {
    return fs.readFileSync(abs, 'utf8');
  } catch {
    return null; // unreadable is skipped, as testindex does (#395)
  }
};

/**
 * Every unit parked under a quarantine folder in `repo`, as a skip-shaped
 * `{file, test, unit, marker}` whose `marker` names the folder.
 */
export function scanUnits(repo, dirs = DEFAULT_QUARANTINE_DIRS) {
  const keep = (rel) =>
    (JSON_EXT.test(rel) || YAML_EXT.test(rel)) &&
    quarantineFolder(rel, dirs) !== null;
  const units = [];
  for (const [rel, abs] of repoFiles(repo, keep)) {
    const raw = readText(abs);
    const found = raw === null ? null : unitOf(rel, raw);
    if (!found) continue;
    const marker = `${quarantineFolder(rel, dirs)}/`;
    units.push({ file: rel, test: found.name, unit: found.unit, marker });
  }
  return { units };
}
