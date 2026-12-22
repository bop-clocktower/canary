/**
 * Journey templates (wildcat D12). P1 loads them from the repo:
 * `.canary/coverage-templates/<ns>/<name>.json` is template `<ns>:<name>`.
 * Overlay-shipped templates arrive in P6. A template is suggested for a
 * matching deployable and never applied on its own: auto-applying would
 * bring the declared-list blind spot back.
 *
 * A template `depths` key is accepted and not applied in P1: every depth is
 * graded under the UI rule alone (see the P1 plan's uncertainties).
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { parseJsonOrNull, readTextOrNull } from '../core/fs-glob.js';
import { globError, matchesAny } from './glob.js';
import {
  DEPLOYABLE_KINDS,
  type Deployable,
  type DeployableKind,
} from './types.js';

export const TEMPLATE_SCHEMA = 'canary.coverage-template/1';
export const TEMPLATES_DIR = '.canary/coverage-templates';

export interface TemplateJourney {
  id: string;
  name: string;
  ui: boolean;
}

export interface Template {
  id: string;
  source: string;
  match: { kinds: DeployableKind[]; paths: string[] };
  journeys: TemplateJourney[];
}

export interface Suggestion {
  deployable: string;
  kind: DeployableKind;
  template: string;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function entries(dir: string, dirs: boolean): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) =>
        dirs ? e.isDirectory() : e.isFile() && e.name.endsWith('.json'),
      )
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
}

/**
 * A template that failed to load. `id` is the one its path implies
 * (`<ns>:<name>`), so a caller can ask "is this one extended?" without
 * parsing `error`, which names the source file for people.
 */
export interface TemplateError {
  id: string;
  error: string;
}

export function loadTemplates(root: string): {
  templates: Template[];
  errors: TemplateError[];
} {
  const base = join(root, TEMPLATES_DIR);
  const templates: Template[] = [];
  const errors: TemplateError[] = [];
  for (const ns of entries(base, true)) {
    for (const file of entries(join(base, ns), false)) {
      const source = `${TEMPLATES_DIR}/${ns}/${file}`;
      const id = `${ns}:${file.slice(0, -'.json'.length)}`;
      const raw = parseJsonOrNull(readTextOrNull(join(base, ns, file)));
      const t = parseTemplate(raw, id, source);
      if (typeof t === 'string') errors.push({ id, error: t });
      else templates.push(t);
    }
  }
  return { templates, errors };
}

function parseTemplate(
  raw: unknown,
  id: string,
  source: string,
): Template | string {
  if (!isObj(raw) || raw.schema !== TEMPLATE_SCHEMA) {
    return `${source}: "schema" must be "${TEMPLATE_SCHEMA}"`;
  }
  if (raw.id !== id)
    return `${source}: "id" must be "${id}" (its namespace directory and file name)`;
  const journeys = Array.isArray(raw.journeys)
    ? raw.journeys.map(templateJourney)
    : [];
  if (journeys.length === 0 || journeys.some((j) => j === null)) {
    return `${source}: "journeys" must be a non-empty array of { "id", "name", "ui" }`;
  }
  const match = parseMatch(raw.match);
  if (match === null)
    return `${source}: "match" takes "kinds" (deployable kinds) and "paths" (globs)`;
  const bad = match.paths.flatMap((g) => {
    const why = globError(g);
    return why === null ? [] : [`unsupported glob "${g}" (${why})`];
  });
  // Checked at load: a glob outside the dialect would match nothing, and a
  // template that silently matches nothing never gets suggested.
  if (bad.length > 0)
    return `${source}: template "${id}": match.paths: ${bad.join('; ')}`;
  return {
    id,
    source,
    match,
    journeys: journeys.filter((j): j is TemplateJourney => j !== null),
  };
}

function parseMatch(v: unknown): Template['match'] | null {
  const m: Obj = isObj(v) ? v : {};
  const kinds: unknown[] = Array.isArray(m.kinds) ? m.kinds : [];
  const paths: unknown[] = Array.isArray(m.paths) ? m.paths : [];
  const known: readonly unknown[] = DEPLOYABLE_KINDS;
  if (
    !kinds.every((k) => known.includes(k)) ||
    !paths.every((p) => typeof p === 'string')
  ) {
    return null;
  }
  return { kinds: kinds as DeployableKind[], paths: paths as string[] };
}

function templateJourney(e: unknown): TemplateJourney | null {
  if (!isObj(e)) return null;
  const { id, name, ui } = e;
  if (
    typeof id !== 'string' ||
    id === '' ||
    typeof name !== 'string' ||
    typeof ui !== 'boolean'
  ) {
    return null;
  }
  return { id, name, ui };
}

export function resolveExtends(
  ids: readonly string[],
  templates: readonly Template[],
): { used: Template[]; errors: string[] } {
  const byId = new Map(templates.map((t) => [t.id, t]));
  const used: Template[] = [];
  const errors: string[] = [];
  for (const id of ids) {
    const t = byId.get(id);
    if (t) used.push(t);
    else
      errors.push(
        `extends: template "${id}" not found under ${TEMPLATES_DIR}/`,
      );
  }
  return { used, errors };
}

/** True when the template names a criterion and the deployable meets each one. */
export function matchesTemplate(d: Deployable, t: Template): boolean {
  const { kinds, paths } = t.match;
  if (kinds.length === 0 && paths.length === 0) return false;
  return (
    (kinds.length === 0 || kinds.includes(d.kind)) &&
    (paths.length === 0 || matchesAny(d.id, paths))
  );
}

/** D12: suggest, never apply. One row per deployable and template not extended. */
export function suggestTemplates(
  deployables: readonly Deployable[],
  templates: readonly Template[],
  extended: readonly string[],
): Suggestion[] {
  const skip = new Set(extended);
  return deployables.flatMap((d) =>
    templates
      .filter((t) => !skip.has(t.id) && matchesTemplate(d, t))
      .map((t) => ({ deployable: d.id, kind: d.kind, template: t.id })),
  );
}
