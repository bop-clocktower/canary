/**
 * The parts of `.canary/coverage.json` that `canary verify` uses, read from
 * one place: the files on disk, or the commit a PR started from. Every
 * problem is returned, so the command can name them all at once.
 */
import { posix } from 'node:path';

import { mergeJourneys } from '../coverage-map/inputs/journeys.js';
import {
  readManifest,
  type Manifest,
} from '../coverage-map/inputs/manifest.js';
import type { ConfigSource } from '../coverage-map/inputs/source.js';
import {
  readTemplates,
  resolveExtends,
} from '../coverage-map/inputs/templates.js';
import type { Journey } from '../coverage-map/types.js';
import { readSettings, type Settings } from './settings.js';

export type { Journey };

export interface VerifyConfig {
  path: string;
  journeys: Journey[];
  /** The critical ones, in config order. */
  critical: Journey[];
  /** Null when there is no `verify` block. */
  settings: Settings | null;
  /** The config itself and every file it points to. */
  files: string[];
}

/** No config and no errors means there is no config file. */
export interface ConfigRead {
  config: VerifyConfig | null;
  errors: string[];
}

export function readConfig(source: ConfigSource): ConfigRead {
  const { manifest, errors } = readManifest(source);
  if (manifest === null) return { config: null, errors };

  const templates = readTemplates(source);
  const extended = new Set(manifest.extends);
  const broken = templates.errors.filter((e) => extended.has(e.id));
  const ext = resolveExtends(
    manifest.extends.filter((id) => !broken.some((e) => e.id === id)),
    templates.templates,
  );
  const merged = mergeJourneys({ extended: ext.used, manifest, features: [] });
  const found = [
    ...broken.map((e) => e.error),
    ...ext.errors,
    ...merged.errors,
  ];
  const critical = readCritical(manifest, merged.journeys, found);
  const settings = readSettings(manifest.verify, (problem) =>
    found.push(`${manifest.path}: ${problem}`),
  );
  if (found.length > 0) return { config: null, errors: found };

  const from = manifest.journeysFrom;
  const files = [
    manifest.path,
    ...(from === undefined ? [] : [posix.normalize(from)]),
    ...ext.used.map((t) => t.source),
  ];
  const { path } = manifest;
  return {
    config: { path, journeys: merged.journeys, critical, settings, files },
    errors: [],
  };
}

function readCritical(
  manifest: Manifest,
  journeys: readonly Journey[],
  errors: string[],
): Journey[] {
  const ids = new Set<string>();
  for (const { id, critical } of manifest.journeys) {
    if (critical === true) ids.add(id);
    else if (critical !== undefined && critical !== false) {
      errors.push(
        `${manifest.path}: journey "${id}": "critical" must be true or false`,
      );
    }
  }
  const marked = journeys.filter((j) => ids.has(j.id));
  for (const j of marked.filter((m) => m.excluded !== null)) {
    errors.push(
      `${manifest.path}: journey "${j.id}" is both critical and notApplicable; keep one`,
    );
  }
  return marked;
}
