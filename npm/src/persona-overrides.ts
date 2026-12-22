'use strict';

/**
 * Doctor's `engine:persona-overrides` row (#2033): an overlay persona that
 * replaces a core persona, or moves the core fallback, without declaring it
 * (#1976). The engine applies the rule in `ts/src/core/persona-overlay.ts`
 * when it merges registries; the two runtimes ship separately, so the rule is
 * restated here and `persona-override-parity.test.js` holds the two together.
 *
 * Rule: a `personas` entry whose id, trimmed and lower-cased, is a core id
 * needs `"overrides": true` (declarations are per id, so one declared entry
 * covers its duplicates); a string `fallback` that is not the core fallback
 * (case-insensitively) needs `"overridesFallback": true` at the top level.
 * Undeclared, the engine keeps core and warns, so this row warns too: a
 * persona is advice, not a gate. Unlike the engine, which first drops an
 * entry missing a persona field, any entry with a string id counts here: an
 * author who named a core id meant to replace it, and core is kept either way.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { CheckResult } from './doctor-types.js';
import { text } from './inert.js';

const ID = 'engine:persona-overrides';

/** The core vocabulary: lower-cased ids and the fallback as shipped. */
export interface CorePersonas {
  ids: ReadonlySet<string>;
  fallback: string;
}

/** One undeclared change, with the id as the overlay wrote it (trimmed). */
interface Refusal {
  kind: 'persona' | 'fallback';
  id: string;
}

const lower = (id: string): string => id.trim().toLowerCase();
const quoted = (value: string): string => `'${text(value)}'`;
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Where the shipped registry can live: the engine's source data in a checkout,
 * and `dist/engine/data` in the published package (build-engine stages the
 * engine's `dist/data` there). A checkout tries the repo first, since its
 * staged copy is gitignored and goes stale between builds (as core-skills).
 */
function defaultFiles(): string[] {
  const pkg = path.resolve(__dirname, '..');
  const repo = path.dirname(pkg);
  const rel = ['data', 'personas', 'registry.json'];
  const inRepo = path.join(repo, 'ts', 'src', ...rel);
  const inPkg = path.join(pkg, 'dist', 'engine', ...rel);
  return fs.existsSync(path.join(repo, '.git'))
    ? [inRepo, inPkg]
    : [inPkg, inRepo];
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
  } catch {
    return null;
  }
}

/** The core personas from the first readable registry, or null: cannot verify. */
export function corePersonas(
  files: string[] = defaultFiles(),
): CorePersonas | null {
  for (const file of files) {
    const raw = readJson(file);
    if (!isRecord(raw) || typeof raw.fallback !== 'string') continue;
    if (!Array.isArray(raw.personas)) continue;
    const ids = new Set<string>();
    for (const p of raw.personas as unknown[]) {
      if (isRecord(p) && typeof p.id === 'string') ids.add(lower(p.id));
    }
    if (ids.size > 0) return { ids, fallback: raw.fallback };
  }
  return null;
}

/** The ids in a `personas` array whose entry says `"overrides": true`. */
function declared(entries: unknown[]): Set<string> {
  const out = new Set<string>();
  for (const e of entries) {
    if (isRecord(e) && typeof e.id === 'string' && e.overrides === true) {
      out.add(lower(e.id));
    }
  }
  return out;
}

/** Every undeclared core replacement, then any undeclared fallback change. */
export function refusedOverrides(
  file: Record<string, unknown>,
  core: CorePersonas,
): Refusal[] {
  const refused: Refusal[] = [];
  const entries = Array.isArray(file.personas) ? file.personas : [];
  const ok = declared(entries);
  for (const e of entries) {
    if (!isRecord(e) || typeof e.id !== 'string') continue;
    const want = lower(e.id);
    if (core.ids.has(want) && !ok.has(want)) {
      refused.push({ kind: 'persona', id: e.id.trim() });
    }
  }
  const fb = file.fallback;
  const moved = typeof fb === 'string' && lower(fb) !== lower(core.fallback);
  if (moved && file.overridesFallback !== true) {
    refused.push({ kind: 'fallback', id: fb });
  }
  return refused;
}

/** What {@link checkPersonaOverrides} reads; a slice of doctor's deps. */
export interface PersonaOverrideDeps {
  homeDir: string;
  /** Null = the core registry is unreadable. Defaults to the shipped one. */
  corePersonas?: CorePersonas | null;
}

/** What the overlays' persona files say, read once. */
interface Scan {
  overlays: number;
  files: number;
  refusals: string[];
  unreadable: string[];
}

/**
 * The overlay clones on disk, which is what the engine merges (`listOverlays`
 * reads directories, not the registry). Inlined rather than imported from
 * core-skills, whose extra import edge put this file over the coupling limit.
 */
function overlayNames(root: string): string[] {
  try {
    return fs
      .readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
  } catch {
    return [];
  }
}

function scan(homeDir: string, core: CorePersonas): Scan {
  const root = path.join(homeDir, '.canary', 'overlays');
  const names = overlayNames(root);
  const out: Scan = {
    overlays: names.length,
    files: 0,
    refusals: [],
    unreadable: [],
  };
  for (const name of names) {
    const file = path.join(root, name, '.canary', 'personas.json');
    if (!fs.existsSync(file)) continue;
    out.files += 1;
    const who = `overlay ${quoted(name)}`;
    const raw = readJson(file);
    if (!isRecord(raw)) {
      out.unreadable.push(who);
      continue;
    }
    for (const r of refusedOverrides(raw, core)) {
      out.refusals.push(
        r.kind === 'persona'
          ? `${who} replaces core persona ${quoted(r.id)}`
          : `${who} moves the fallback to ${quoted(r.id)}`,
      );
    }
  }
  return out;
}

const REMEDY =
  'The engine kept core for each. To replace a core persona on purpose, add ' +
  '"overrides": true to its entry in the overlay\'s .canary/personas.json; to ' +
  'move the fallback, add "overridesFallback": true at the top of the file. ' +
  'Otherwise rename the persona or drop the fallback.';

/**
 * Every undeclared overlay persona override (#2033). Undeclared -> `warn`,
 * matching the runtime, which keeps core and carries on. A personas.json that
 * is not a JSON object cannot be checked -> `skip`, never a pass, unless a
 * readable one already warns. No persona files -> `pass` with the count.
 */
export function checkPersonaOverrides(deps: PersonaOverrideDeps): CheckResult {
  const core =
    deps.corePersonas === undefined ? corePersonas() : deps.corePersonas;
  if (core === null) {
    return {
      id: ID,
      status: 'skip',
      label:
        'persona overrides: cannot verify; the core persona registry is unreadable',
      remedy:
        'Reinstall canary: data/personas/registry.json is missing from this install.',
    };
  }
  const s = scan(deps.homeDir, core);
  const counted = `${s.files} personas.json in ${s.overlays} overlay(s)`;
  const unreadable = s.unreadable.length
    ? `; cannot verify ${s.unreadable.join(', ')}: personas.json is not a JSON object`
    : '';
  if (s.refusals.length > 0) {
    return {
      id: ID,
      status: 'warn',
      label: `undeclared overlay persona overrides (${s.refusals.length}): ${s.refusals.join(', ')}${unreadable}`,
      remedy: REMEDY,
    };
  }
  if (unreadable) {
    return {
      id: ID,
      status: 'skip',
      label: `persona overrides${unreadable}`,
      remedy:
        'Fix the JSON so doctor and the engine can read it; the engine skips the file.',
    };
  }
  return {
    id: ID,
    status: 'pass',
    label:
      s.files === 0
        ? `no overlay personas: ${counted}`
        : `overlay personas: no undeclared core override in ${counted}`,
  };
}
