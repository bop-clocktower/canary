/**
 * Reading `.canary/skills/.deploy-manifest.json`: what canary itself wrote into
 * a repo, which is the only way to tell an untouched deployed file from one a
 * person edited.
 */

import { lstatSync, readFileSync } from 'node:fs';

import { ensureAscii } from '../util/ensure-ascii.js';
import { jsonErrorReason, systemErrorReason } from './hardening/errors.js';
import { plain } from './hardening/text.js';

type ManifestEntry = { name: string; hash: string };
export type Manifest = Record<string, ManifestEntry>;

/**
 * Provenance for one installed workflow (#459), keyed by the file name under
 * `.github/workflows/`.
 *
 * `version` is the load-bearing field. Workflow install NEVER overwrites a
 * differing file, so without a recorded version a corrected template could
 * never be pushed to a repo that already adopted a broken one: the report
 * could only say "these differ". With it, the report can distinguish "you have
 * v1, the overlay ships v2, and you have not touched it" (safe to take with
 * `--force`) from "you edited this yourself". #369 is the concrete case -- a
 * shipped guardian template whose gate silently no-ops.
 */
type WorkflowManifestEntry = {
  skill: string;
  template: string;
  version: string;
  hash: string;
};
type WorkflowManifest = Record<string, WorkflowManifestEntry>;

/** The whole manifest document: skill provenance plus workflow provenance. */
export type ManifestDoc = { skills: Manifest; workflows: WorkflowManifest };

/** The path bound for a message, wide enough to keep a deep path whole. */
const PATH_MAX = 1000;

/** The manifest is there, but its records cannot be used. */
export class DeployManifestError extends Error {
  constructor(path: string, problem: string) {
    super(
      `${plain(path, PATH_MAX)} ${problem}. It records which deployed files ` +
        'canary wrote, so without it an outdated skill looks like a local edit. ' +
        'Nothing was written. Restore the file from version control. If you ' +
        'delete it instead, every deployed skill that differs from the overlay ' +
        'counts as a local edit.',
    );
    this.name = 'DeployManifestError';
  }
}

/** Unreadable input is exit 2 (ADR 0009); any other failed migrate is 1. */
export function migrateErrorExit(e: unknown): number {
  return e instanceof DeployManifestError ? 2 : 1;
}

/**
 * Read both sections. Only a MISSING file is empty (#2084): one that exists but
 * does not hold the records throws, because a caller that went on would report
 * stale skills as local edits and then overwrite the records it could not read.
 */
export function readManifestDoc(path: string): ManifestDoc {
  let raw: string;
  try {
    raw = readFileSync(path, 'utf-8');
  } catch (e) {
    const { code } = e as NodeJS.ErrnoException;
    // ENOENT is also what a link to nothing gives, and that is not missing.
    if (code === 'ENOENT' && isLink(path)) {
      throw new DeployManifestError(
        path,
        'is a link to a file that does not exist',
      );
    }
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return { skills: {}, workflows: {} };
    }
    const why = `exists but could not be read: ${systemErrorReason(e)}`;
    throw new DeployManifestError(path, why);
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    throw new DeployManifestError(path, `is ${jsonErrorReason(e)}`);
  }
  if (!isObject(data))
    throw new DeployManifestError(path, 'is not a JSON object');
  return {
    skills: section<Manifest>(data, 'skills', path),
    workflows: section<WorkflowManifest>(data, 'workflows', path),
  };
}

/**
 * The document as canary writes it. `workflows` is omitted when empty, so a
 * skills-only manifest keeps its historical bytes.
 */
export function manifestText(doc: ManifestDoc): string {
  const payload: Record<string, unknown> = {
    schemaVersion: 1,
    skills: doc.skills,
  };
  if (Object.keys(doc.workflows).length > 0)
    payload['workflows'] = doc.workflows;
  return ensureAscii(JSON.stringify(payload, null, 2)) + '\n';
}

/**
 * One section; an absent one is empty, since canary omits empty workflows. An
 * entry without its hash is damage too: it would read as a local edit.
 */
function section<T>(
  data: Record<string, unknown>,
  key: string,
  path: string,
): T {
  const value = data[key] === undefined ? {} : data[key];
  if (!isObject(value))
    throw new DeployManifestError(
      path,
      `is damaged: "${key}" is not an object`,
    );
  const bad = Object.keys(value).find((name) => !hasHash(value[name]));
  if (bad === undefined) return value as T;
  throw new DeployManifestError(
    path,
    `is damaged: the "${key}" entry "${plain(bad)}" has no hash`,
  );
}

function hasHash(entry: unknown): boolean {
  if (!isObject(entry)) return false;
  return typeof entry['hash'] === 'string' && entry['hash'] !== '';
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isLink(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
}
