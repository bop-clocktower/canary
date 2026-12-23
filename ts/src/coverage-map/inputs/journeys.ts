/**
 * One journey list from three sources, in order (wildcat D7, D12): template
 * journeys from `extends`, the manifest's journeys (merged by id), then
 * features the suite names that nothing declared (`undeclared`).
 *
 * A template journey's bar can be lowered only through `notApplicable`
 * (reason + issue): `noUi` or a contradicting `ui` on one is an error.
 */
import type { JourneyDecl, Manifest } from './manifest.js';
import type { Template } from './templates.js';
import type { Journey, JourneySource } from '../types.js';

export interface JourneyInputs {
  extended: readonly Template[];
  manifest: Manifest | null;
  features: readonly string[];
}

type Book = Map<string, Journey>;

function union<T>(a: readonly T[], b: readonly T[]): T[] {
  return [...new Set([...a, ...b])];
}

function blank(
  id: string,
  name: string,
  ui: boolean,
  source: JourneySource,
): Journey {
  return {
    id,
    name,
    ui,
    deployables: [],
    paths: [],
    sources: [source],
    template: null,
    undeclared: false,
    excluded: null,
  };
}

export function mergeJourneys(inp: JourneyInputs): {
  journeys: Journey[];
  errors: string[];
} {
  const book: Book = new Map();
  const errors: string[] = [];
  addTemplates(inp.extended, book, errors);
  if (inp.manifest !== null) {
    addDeclared(inp.manifest, book, errors);
    applyNotApplicable(inp.manifest, book, errors);
    applyNoUi(inp.manifest, book, errors);
  }
  addSuite(inp.features, book);
  return { journeys: [...book.values()], errors };
}

function addTemplates(
  templates: readonly Template[],
  book: Book,
  errors: string[],
): void {
  for (const t of templates) {
    for (const tj of t.journeys) {
      const seen = book.get(tj.id);
      if (seen)
        errors.push(
          `extends: journey "${tj.id}" is in both ${String(seen.template)} and ${t.id}`,
        );
      else
        book.set(tj.id, {
          ...blank(tj.id, tj.name, tj.ui, 'template'),
          template: t.id,
        });
    }
  }
}

function addDeclared(m: Manifest, book: Book, errors: string[]): void {
  const seen = new Set<string>();
  for (const d of m.journeys) {
    if (seen.has(d.id)) {
      errors.push(`${m.path}: journey "${d.id}" is declared twice`);
      continue;
    }
    seen.add(d.id);
    const base = declaredBase(d, book);
    if (overridesTemplateUi(d, base)) {
      errors.push(
        `${m.path}: journey "${d.id}" takes "ui" from template ${base.template}; drop it with notApplicable instead`,
      );
      continue;
    }
    book.set(d.id, {
      ...base,
      deployables: union(base.deployables, d.deployables),
      paths: union(base.paths, d.paths),
      sources: union<JourneySource>(base.sources, ['manifest']),
    });
  }
}

/** The journey a declaration merges into: the template's, or a new one. */
function declaredBase(d: JourneyDecl, book: Book): Journey {
  return (
    book.get(d.id) ?? blank(d.id, d.name ?? d.id, d.ui ?? true, 'manifest')
  );
}

/** A declared `ui` that contradicts the template journey it merges into. */
function overridesTemplateUi(d: JourneyDecl, base: Journey): boolean {
  return base.template !== null && d.ui !== null && d.ui !== base.ui;
}

function applyNotApplicable(m: Manifest, book: Book, errors: string[]): void {
  m.notApplicable.forEach((na, i) => {
    const slash = na.journey.lastIndexOf('/');
    const template = slash < 0 ? null : na.journey.slice(0, slash);
    const j = book.get(na.journey.slice(slash + 1));
    if (
      j === undefined ||
      j.template === null ||
      (template !== null && template !== j.template)
    ) {
      errors.push(
        `${m.path}: notApplicable[${i}]: "${na.journey}" is not a journey from an extended template`,
      );
      return;
    }
    j.excluded = { reason: na.reason, issue: na.issue };
  });
}

function applyNoUi(m: Manifest, book: Book, errors: string[]): void {
  for (const id of m.noUi) {
    const j = book.get(id);
    if (j === undefined) errors.push(`noUi: "${id}" is not a declared journey`);
    else if (j.template !== null) {
      errors.push(
        `noUi: "${id}" comes from template ${j.template}; drop it with notApplicable instead`,
      );
    } else j.ui = false;
  }
}

function addSuite(features: readonly string[], book: Book): void {
  for (const f of features) {
    const j = book.get(f);
    if (j) j.sources = union<JourneySource>(j.sources, ['suite']);
    else book.set(f, { ...blank(f, f, true, 'suite'), undeclared: true });
  }
}

/**
 * A declared deployable must be a discovered id, exactly: `./apps/web` or
 * `apps/web/` never equals `apps/web`, so the journey would silently own
 * nothing and its tests would read as unplaced with no hint why.
 */
export function unknownDeployables(
  journeys: readonly Journey[],
  discovered: readonly string[],
  manifestPath: string,
): string[] {
  const known = new Set(discovered);
  const list = [...discovered].sort().join(', ');
  return journeys.flatMap((j) =>
    j.deployables
      .filter((d) => !known.has(d))
      .map(
        (d) =>
          `${manifestPath}: journey "${j.id}" names deployable "${d}", which is not a discovered deployable (discovered: ${list || 'none'})`,
      ),
  );
}

/**
 * Journey paths that name a listed directory (#1988). Such a path matches
 * no file, so it would read as "matched 0 files". Checked against the
 * tree, not by spelling, so a file with no extension (`apps/web/Dockerfile`,
 * `scripts/smoke`) is accepted.
 */
export function directoryPaths(
  journeys: readonly Journey[],
  files: readonly string[],
  manifestPath: string,
): string[] {
  const dirs = new Set(files.flatMap(parentsOf));
  return journeys.flatMap((j) =>
    j.paths
      .filter((p) => dirs.has(p))
      .map(
        (p) =>
          `${manifestPath}: journey "${j.id}" path "${p}" is a directory, which matches no file; use "${p}/**" for every file under it`,
      ),
  );
}

/** Every directory above `file`: `a/b/c.ts` gives `a` and `a/b`. */
function parentsOf(file: string): string[] {
  const segs = file.split('/');
  return segs.slice(1).map((_, i) => segs.slice(0, i + 1).join('/'));
}
