'use strict';

/**
 * `overlay lint` checks on a skill's *name* (#1973). The loader keys a skill
 * on its declared name (`name:`, else the directory), so a name one fold away
 * from a core skill reads as that skill to a person but not to the loader:
 * `Canary-Cassandra`, `savant`, or `canary-sаvant` with a Cyrillic `а`. Each is
 * a warning, never an error: the name is legal, just easy to misread, and it
 * becomes an exact collision once a planned core rename lands.
 *
 * Planned names come in as data ({@link plannedCoreNames}), so the check can
 * flag tomorrow's collisions today: #1862 P2 drops the `canary-` prefix from
 * every core `name:`, and #1912 gives the merged quarantine skill the public
 * id `quarantine`.
 */

import { visible } from './inert.js';

/** A finding in `overlay lint`'s shape (see overlay-lint.ts). */
interface NameFinding {
  skill: string;
  level: 'warning';
  message: string;
}

const PREFIX = 'canary-';

/**
 * Planned core ids that are not a prefix drop: `[id, issue, ids it absorbs]`.
 * #1912 merges katana and unquarantine into one skill with the public id
 * `quarantine`, keeping the old ids as deprecated aliases for one minor.
 */
const PLANNED_IDS: ReadonlyArray<[string, string, string[]]> = [
  ['quarantine', '#1912', ['canary-katana', 'canary-unquarantine']],
];

/** Old core name -> the planned id that absorbs it. */
const REPLACED_BY: ReadonlyMap<string, string> = new Map(
  PLANNED_IDS.flatMap(([id, , olds]) =>
    olds.map((o): [string, string] => [o, id]),
  ),
);

/**
 * Cyrillic and Greek letters that render like ASCII in common fonts. Kept
 * tiny on purpose: any non-ASCII name already warns, this only names the core
 * skill a lookalike imitates.
 */
const CONFUSABLES: Readonly<Record<string, string>> = {
  '\u0430': 'a', // Cyrillic а
  '\u0441': 'c', // Cyrillic с
  '\u0501': 'd', // Cyrillic ԁ
  '\u0435': 'e', // Cyrillic е
  '\u0456': 'i', // Cyrillic і
  '\u0458': 'j', // Cyrillic ј
  '\u043e': 'o', // Cyrillic о
  '\u0440': 'p', // Cyrillic р
  '\u0455': 's', // Cyrillic ѕ
  '\u0445': 'x', // Cyrillic х
  '\u0443': 'y', // Cyrillic у
  '\u03b1': 'a', // Greek α
  '\u03b9': 'i', // Greek ι
  '\u03ba': 'k', // Greek κ
  '\u03bf': 'o', // Greek ο
  '\u03bd': 'v', // Greek ν
};

/** Case-, width- and prefix-folded form; lookalikes mapped to ASCII. */
function skeleton(name: string): string {
  const mapped = [...name.normalize('NFKC').toLowerCase()]
    .map((c) => CONFUSABLES[c] ?? c)
    .join('');
  return mapped.startsWith(PREFIX) ? mapped.slice(PREFIX.length) : mapped;
}

const isAscii = (name: string): boolean => /^[\x20-\x7e]*$/.test(name);

/** `U+0430, U+03BF` for each distinct non-ASCII character in *name*. */
function nonAsciiCodes(name: string): string[] {
  const codes = [...name]
    .filter((c) => !isAscii(c))
    .map((c) => {
      const hex = (c.codePointAt(0) ?? 0).toString(16).toUpperCase();
      return `U+${hex.padStart(4, '0')}`;
    });
  return [...new Set(codes)];
}

/** The first of *refs* that *name* folds onto without being equal to it. */
function foldMatch(name: string, refs: Iterable<string>): string | null {
  const key = skeleton(name);
  for (const ref of refs) {
    if (ref !== name && skeleton(ref) === key) return ref;
  }
  return null;
}

/**
 * Core names that planned renames will add, each mapped to its issue: the
 * bare form of every `canary-<x>` bundled name (#1862 P2) that #1912 does
 * not absorb, plus the ids in
 * {@link PLANNED_IDS}. Pass a different map to `lintOverlay` once a rename
 * lands or a new one is planned.
 */
export function plannedCoreNames(
  bundled: ReadonlySet<string> | null,
): Map<string, string> {
  const planned = new Map<string, string>();
  for (const name of bundled ?? []) {
    if (name.startsWith(PREFIX) && !REPLACED_BY.has(name)) {
      planned.set(name.slice(PREFIX.length), '#1862');
    }
  }
  for (const [id, issue] of PLANNED_IDS) planned.set(id, issue);
  return planned;
}

/** The planned core name *name* equals or folds onto, if any. */
function plannedMatch(
  name: string,
  bundled: ReadonlySet<string>,
  planned: ReadonlyMap<string, string>,
): string | null {
  const future = [...planned.keys()].filter((n) => !bundled.has(n));
  if (future.includes(name)) return name;
  const folded = foldMatch(name, future);
  if (folded !== null) return folded;
  const renamed = REPLACED_BY.get(name);
  return renamed !== undefined && planned.has(renamed) ? renamed : null;
}

/**
 * An exact bundled name is the core-override check's business (#1972), but a
 * planned rename will move the core skill out from under the override, which
 * then runs beside the renamed skill instead of replacing it.
 */
function overrideOutlived(name: string, target: string, issue: string): string {
  return (
    `name ${visible(name)} replaces the bundled skill \`${name}\`, which ` +
    `is planned to become \`${target}\` (${issue}); this overlay skill will ` +
    `stop overriding it then, so follow the rename`
  );
}

/** The near-miss warning against a current or planned core name, if any. */
function coreNearMiss(
  name: string,
  bundled: ReadonlySet<string>,
  planned: ReadonlyMap<string, string>,
): string | null {
  const hit = plannedMatch(name, bundled, planned);
  const issue = hit === null ? '' : planned.get(hit)!;
  if (bundled.has(name)) {
    return hit === null ? null : overrideOutlived(name, hit, issue);
  }
  const shown = visible(name);
  const core = foldMatch(name, bundled);
  if (core === null) {
    if (hit === null) return null;
    return (
      `name ${shown} matches the planned core name \`${hit}\` (${issue}); ` +
      `rename it before that lands, or it will collide with the bundled skill`
    );
  }
  const how = isAscii(name)
    ? `is a near-miss of the bundled skill \`${core}\` (case or the \`${PREFIX}\` prefix)`
    : `looks like the bundled skill \`${core}\``;
  const later =
    hit === null
      ? ''
      : `, and matches the core name \`${hit}\` planned by ${issue}`;
  return `name ${shown} ${how}${later}; rename it, or use \`${core}\` and declare \`overrides: ${core}\``;
}

/**
 * Name warnings for one skill: its directory differs from `name:`, the name
 * is not ASCII, or it folds onto a core skill name (current or planned).
 * *bundled* null means the core list is unreadable; lint already reports
 * that, so only the core comparison is skipped.
 */
export function skillNameFindings(
  directory: string,
  name: string,
  bundled: ReadonlySet<string> | null,
  planned: ReadonlyMap<string, string>,
): NameFinding[] {
  const out: NameFinding[] = [];
  const warn = (message: string): void => {
    out.push({ skill: directory, level: 'warning', message });
  };
  if (directory !== name) {
    warn(
      `directory ${visible(directory)} declares name ${visible(name)}; ` +
        `the loader, \`overlay list --conflicts\` and doctor know it by the name`,
    );
  }
  const codes = nonAsciiCodes(name);
  if (codes.length > 0) {
    warn(
      `name ${visible(name)} has non-ASCII character(s) ${codes.join(', ')}; ` +
        `it can pass for an ASCII skill name, so keep skill names ASCII`,
    );
  }
  const near = coreNearMiss(name, bundled ?? new Set(), planned);
  if (near !== null) warn(near);
  return out;
}

/** Two directories of one overlay declare one name: the loader keeps one. */
export function duplicateNameFinding(
  directory: string,
  name: string,
  firstDirectory: string,
): NameFinding {
  return {
    skill: directory,
    level: 'warning',
    message:
      `name ${visible(name)} is also declared by directory ` +
      `${visible(firstDirectory)}; the loader keeps only one of them`,
  };
}
