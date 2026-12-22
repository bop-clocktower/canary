/**
 * The deployable marker table (wildcat "Deployable discovery"). It is data,
 * `markers.json` next to this module, so a new framework is a data edit.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DEPLOYABLE_KINDS, type DeployableKind } from './types.js';

export const MARKERS_SCHEMA = 'canary.coverage-markers/1';

export interface MarkerRule {
  /**
   * Glob matched against the path relative to the candidate directory. Its
   * directory depth decides which ancestor is the deployable
   * (`internals/webpack/*` names the directory holding `internals/`).
   */
  file: string;
  /** Regex sources (multiline) that must all match the file's text. */
  contains?: string[];
  /**
   * Keys the file, parsed as a JSON object, must all have at the top level.
   * A regex cannot tell `"bin"` from `"directories": {"bin": ...}` (N8);
   * a file that does not parse to an object does not match.
   */
  jsonKeys?: string[];
  /** Paths (file or directory) that must exist in the same directory. */
  withSiblings?: string[];
  /** The deployable is the nearest ancestor holding a package.json. */
  owner?: 'nearest-package';
  /**
   * A directory this rule alone classifies is no deployable when an
   * enclosing directory is one classified by a non-yielding rule. A stub
   * `package.json` under an app (a Playwright folder, a `{"type":"module"}`
   * file) is part of the app, so it must not take the app's tests (N2). A
   * library (`main` or `exports`) matches a non-yielding rule of the same
   * kind as well, so it stays its own deployable even under a firm root
   * (T1). The folded directory is listed, never dropped.
   */
  yieldsToEnclosing?: boolean;
}

export interface MarkerKind {
  kind: DeployableKind;
  rules: MarkerRule[];
}

export interface MarkerTable {
  kinds: MarkerKind[];
  /** File names that mark a directory no rule recognised (`unclassified`). */
  candidates: string[];
}

/** src/coverage-map under vitest; dist/coverage-map at runtime (copy-data). */
export function defaultMarkersPath(): string {
  return join(dirname(fileURLToPath(import.meta.url)), 'markers.json');
}

export function loadMarkers(path: string = defaultMarkersPath()): MarkerTable {
  const raw = JSON.parse(
    readFileSync(path, 'utf-8'),
  ) as Partial<MarkerTable> & {
    schema?: unknown;
  };
  if (raw.schema !== MARKERS_SCHEMA) {
    throw new Error(`${path}: "schema" must be ${MARKERS_SCHEMA}`);
  }
  const kinds = raw.kinds ?? [];
  const known: readonly string[] = DEPLOYABLE_KINDS;
  const unknown = kinds.filter((k) => !known.includes(k.kind));
  if (unknown.length > 0) {
    throw new Error(
      `${path}: unknown kind ${unknown.map((k) => String(k.kind)).join(', ')}`,
    );
  }
  // A rule's directory depth is its slash count (discover.ts), which `**`
  // makes meaningless: the owner would be the wrong ancestor.
  const spanning = kinds.flatMap((k) =>
    k.rules.filter((r) => r.file.includes('**')).map((r) => r.file),
  );
  if (spanning.length > 0) {
    throw new Error(
      `${path}: marker file ${spanning.map((f) => `"${f}"`).join(', ')} uses **; a marker names a fixed depth`,
    );
  }
  return { kinds, candidates: raw.candidates ?? [] };
}
