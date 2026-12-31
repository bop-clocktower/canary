/**
 * `.canary/coverage.json` (`canary.coverage-config/1`), the optional
 * manifest. It reads `extends`, `notApplicable`, `journeys`, `noUi` and
 * `ignore`.
 * P2 adds `waivers` and `window` (inputs/waivers.ts). `links` (P4) is
 * tolerated, not read. `verify` and a journey's `critical` are carried as
 * written for `canary verify`, which checks them. Every problem is returned, so the CLI can name
 * them all at once.
 */
import { parseJsonOrNull } from '../../core/fs-glob.js';
import { globError } from '../glob.js';
import { isObj, type Obj } from '../json.js';
import { diskSource, type ConfigSource } from './source.js';
import {
  readWaivers,
  readWindow,
  type Waiver,
  type WindowDays,
} from './waivers.js';

const MANIFEST_SCHEMA = 'canary.coverage-config/1';
const DEFAULT_MANIFEST = '.canary/coverage.json';

export interface JourneyDecl {
  id: string;
  name: string | null;
  ui: boolean | null;
  deployables: string[];
  paths: string[];
  /** As written; only `canary verify` reads it. */
  critical?: unknown;
}

export interface NotApplicable {
  journey: string;
  reason: string;
  issue: string;
}

/**
 * A directory glob to leave out of the unmapped and unclassified counts
 * (committed fixture or example apps, a retired widget). It matches
 * deployable and unclassified ids alike. The reason is required so the
 * report can say why each one is not counted; there are no default ignores.
 */
export interface IgnoreRule {
  path: string;
  reason: string;
}

export interface Manifest {
  path: string;
  extends: string[];
  notApplicable: NotApplicable[];
  journeys: JourneyDecl[];
  noUi: string[];
  ignore: IgnoreRule[];
  waivers: Waiver[];
  /** Window overrides in days; see `windows()`. */
  window: WindowDays;
  /** The file `journeys` points to, when it does. */
  journeysFrom?: string;
  /** As written; only `canary verify` reads it. */
  verify?: unknown;
}

export interface ManifestResult {
  manifest: Manifest | null;
  errors: string[];
}

const isStrings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((s) => typeof s === 'string');
const filled = (v: unknown): v is string =>
  typeof v === 'string' && v.trim() !== '';

/**
 * `config` is the path the user named (`--config`). It and `journeys.from`
 * resolve against `root` when relative and are used as-is when absolute
 * (`resolve`, not `join`, which would nest an absolute path under root).
 * The default manifest
 * being absent means "no manifest"; a named one being absent is an error,
 * or a typo would print a believable empty report and exit 0.
 */
export const loadManifest = (root: string, config?: string): ManifestResult =>
  readManifest(diskSource(root), config);

export function readManifest(
  source: ConfigSource,
  config?: string,
): ManifestResult {
  const rel = config ?? DEFAULT_MANIFEST;
  const text = source.read(rel);
  if (text === null) {
    return config === undefined
      ? { manifest: null, errors: [] }
      : { manifest: null, errors: [`${rel}: not found`] };
  }
  const raw = parseJsonOrNull(text);
  if (!isObj(raw))
    return { manifest: null, errors: [`${rel}: not a JSON object`] };
  const errors: string[] = [];
  if (raw.schema !== MANIFEST_SCHEMA) {
    errors.push(`${rel}: "schema" must be "${MANIFEST_SCHEMA}"`);
  }
  const manifest: Manifest = {
    path: rel,
    extends: stringList(raw, 'extends', rel, errors),
    notApplicable: readNotApplicable(raw.notApplicable, rel, errors),
    journeys: readJourneys(source, raw.journeys, rel, errors),
    noUi: stringList(raw, 'noUi', rel, errors),
    ignore: readIgnore(raw.ignore, rel, errors),
    waivers: readWaivers(raw.waivers, rel, errors),
    window: readWindow(raw.window, rel, errors),
  };
  const from = pointsTo(raw.journeys);
  if (from !== null) manifest.journeysFrom = from;
  if (raw.verify !== undefined) manifest.verify = raw.verify;
  return errors.length > 0 ? { manifest: null, errors } : { manifest, errors };
}

function stringList(
  raw: Obj,
  key: string,
  rel: string,
  errors: string[],
): string[] {
  const v = raw[key];
  if (v === undefined) return [];
  if (isStrings(v)) return v;
  errors.push(`${rel}: "${key}" must be an array of strings`);
  return [];
}

function readNotApplicable(
  v: unknown,
  rel: string,
  errors: string[],
): NotApplicable[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) {
    errors.push(`${rel}: "notApplicable" must be an array`);
    return [];
  }
  const out: NotApplicable[] = [];
  v.forEach((e: unknown, i) => {
    const entry: Obj = isObj(e) ? e : {};
    const missing = (['journey', 'reason', 'issue'] as const).filter(
      (k) => !filled(entry[k]),
    );
    if (missing.length > 0) {
      errors.push(
        `${rel}: notApplicable[${i}]: ${missing.map((k) => `"${k}"`).join(', ')} required`,
      );
    } else {
      out.push({
        journey: String(entry.journey),
        reason: String(entry.reason),
        issue: String(entry.issue),
      });
    }
  });
  return out;
}

function readIgnore(v: unknown, rel: string, errors: string[]): IgnoreRule[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) {
    errors.push(`${rel}: "ignore" must be an array`);
    return [];
  }
  const out: IgnoreRule[] = [];
  v.forEach((e: unknown, i) => {
    const entry: Obj = isObj(e) ? e : {};
    const { path, reason } = entry;
    if (!filled(path)) {
      errors.push(`${rel}: ignore[${i}]: "path" and "reason" required`);
    } else if (!filled(reason)) {
      errors.push(`${rel}: ignore[${i}] ("${path}"): "reason" required`);
    } else if (globsValid([path], `${rel}: ignore[${i}].path`, errors)) {
      out.push({ path, reason });
    }
  });
  return out;
}

/** The file in `"journeys": { "from": "<file>" }`, or null. */
const pointsTo = (journeys: unknown): string | null =>
  isObj(journeys) && typeof journeys.from === 'string' ? journeys.from : null;

function readJourneys(
  source: ConfigSource,
  v: unknown,
  rel: string,
  errors: string[],
): JourneyDecl[] {
  if (v === undefined) return [];
  const from = pointsTo(v);
  if (from !== null) return fromFile(source, from, errors);
  if (!Array.isArray(v)) {
    errors.push(`${rel}: "journeys" must be an array or { "from": "<file>" }`);
    return [];
  }
  return decls(v, rel, errors);
}

function fromFile(
  source: ConfigSource,
  from: string,
  errors: string[],
): JourneyDecl[] {
  const raw = parseJsonOrNull(source.read(from));
  const list = Array.isArray(raw)
    ? raw
    : isObj(raw) && Array.isArray(raw.journeys)
      ? raw.journeys
      : null;
  if (list === null) {
    errors.push(
      `journeys.from ${from}: expected a JSON array of journeys or { "journeys": [...] } (missing, not JSON, or another shape)`,
    );
    return [];
  }
  return decls(list, from, errors);
}

function decls(list: unknown[], rel: string, errors: string[]): JourneyDecl[] {
  const out: JourneyDecl[] = [];
  list.forEach((e: unknown, i) => {
    const d = decl(e);
    if (d === null) {
      errors.push(
        `${rel}: journeys[${i}] needs a string "id"; "ui" must be a boolean and "deployables"/"paths" arrays of strings`,
      );
    } else if (globsValid(d.paths, `${rel}: journeys[${i}].paths`, errors))
      out.push(d);
  });
  return out;
}

/** Push one error per glob outside the dialect; true when all are valid. */
function globsValid(
  globs: readonly string[],
  where: string,
  errors: string[],
  check: (glob: string) => string | null = globError,
): boolean {
  const bad = globs.flatMap((g) => {
    const why = check(g);
    return why === null ? [] : [`${where}: unsupported glob "${g}" (${why})`];
  });
  errors.push(...bad);
  return bad.length === 0;
}

function decl(e: unknown): JourneyDecl | null {
  if (!isObj(e)) return null;
  const { id, name, ui, deployables = [], paths = [] } = e;
  if (!filled(id) || !isStrings(deployables) || !isStrings(paths)) return null;
  if (ui !== undefined && typeof ui !== 'boolean') return null;
  return {
    id,
    name: typeof name === 'string' ? name : null,
    ui: typeof ui === 'boolean' ? ui : null,
    deployables,
    paths,
    ...(e.critical === undefined ? {} : { critical: e.critical }),
  };
}
