'use strict';

/**
 * The bundled ("core") skill names, and the core-override policy as
 * `overlay lint` and `doctor` apply it (#1972, ADR 0055). The engine applies
 * the same rule in `ts/src/core/core-override.ts` for `skills run`,
 * `skills list` and `migrate`; the two runtimes ship separately, so the rule
 * is restated here rather than imported. Keep the two in step.
 *
 * Rule: a layered skill whose `name:` equals a bundled skill's name must
 * declare `overrides: <that name>`. An `overrides:` naming another skill is
 * not a declaration for this one.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { CheckResult } from './doctor-types.js';
import {
  declaredSkillName,
  parseFrontmatter,
  scalarField,
} from './skill-frontmatter.js';

/**
 * Where the bundled tier can live: `<pkg>/agents/skills` in the published
 * package (staged by build-engine, #757) and `<repo>/agents/skills` in a
 * checkout. A checkout tries the repo first, because its staged copy is
 * gitignored and goes stale between builds (#1588, same order as katana's
 * ledger reader).
 */
function defaultRoots(): string[] {
  const pkg = path.resolve(__dirname, '..');
  const repo = path.dirname(pkg);
  return fs.existsSync(path.join(repo, '.git')) ? [repo, pkg] : [pkg, repo];
}

/** Directory entries (names) under `dir`, or [] when it is absent/unreadable. */
export function subdirs(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  } catch {
    return [];
  }
}

/**
 * *start* and each parent up to and including the first one holding `.git`
 * (or the filesystem root). Mirrors `SkillRegistry.ancestorsToGitRoot` in
 * the engine, so doctor scans every local tier discovery would load.
 */
function ancestorsToGitRoot(start: string): string[] {
  const out: string[] = [];
  let current = path.resolve(start);
  for (;;) {
    out.push(current);
    const parent = path.dirname(current);
    if (fs.existsSync(path.join(current, '.git')) || parent === current) {
      return out;
    }
    current = parent;
  }
}

/**
 * `[skillsDir, sourceLabel]` for every layered tier a consuming repo can
 * carry: each tracked overlay (`overlay:<n>`), `global`, then `local` for cwd
 * and every ancestor up to the git root. Shared with doctor's
 * `engine:skill-requirements` scan.
 */
export function layeredSkillRoots(
  homeDir: string,
  cwd: string,
): Array<[string, string]> {
  const roots: Array<[string, string]> = [];
  const overlays = path.join(homeDir, '.canary', 'overlays');
  for (const ov of subdirs(overlays)) {
    roots.push([path.join(overlays, ov, '.canary', 'skills'), `overlay:${ov}`]);
  }
  roots.push([path.join(homeDir, '.canary', 'skills'), 'global']);
  for (const dir of ancestorsToGitRoot(cwd)) {
    roots.push([path.join(dir, '.canary', 'skills'), 'local']);
  }
  return roots;
}

/** A SKILL.md's frontmatter, or null when it cannot be read. */
export function readSkillFrontmatter(
  skillMd: string,
): ReturnType<typeof parseFrontmatter> | null {
  try {
    return parseFrontmatter(fs.readFileSync(skillMd, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Every readable skill under *skillsDir*, by directory, with the name the
 * loader knows it by (#1973). Unreadable SKILL.md files are left out, as the
 * loader leaves them out.
 */
export function declaredSkills(
  skillsDir: string,
): Array<{ name: string; directory: string }> {
  const skills: Array<{ name: string; directory: string }> = [];
  for (const directory of subdirs(skillsDir).sort()) {
    const parsed = readSkillFrontmatter(
      path.join(skillsDir, directory, 'SKILL.md'),
    );
    if (parsed === null) continue;
    skills.push({
      name: declaredSkillName(parsed.frontmatter, directory),
      directory,
    });
  }
  return skills;
}

/**
 * The names of the bundled skills (`name:` or, absent that, the directory
 * name), from the first root that holds any. Null when none does: the caller
 * cannot verify anything, and must say so rather than report a clean result.
 */
export function bundledSkillNames(
  roots: string[] = defaultRoots(),
): Set<string> | null {
  for (const root of roots) {
    const dir = path.join(root, 'agents', 'skills', 'claude-code');
    const names = new Set<string>();
    for (const d of subdirs(dir)) {
      const parsed = readSkillFrontmatter(path.join(dir, d, 'SKILL.md'));
      if (parsed !== null) names.add(declaredSkillName(parsed.frontmatter, d));
    }
    if (names.size > 0) return names;
  }
  return null;
}

/**
 * The diagnostic for a missing or empty bundled tier; worded as in the engine
 * (`ts/src/core/core-override.ts`) so every surface says the same thing.
 */
export const BUNDLED_UNAVAILABLE =
  'bundled skill list unavailable, so the core-override check could not run';

/** One layered skill that shares its name with a bundled skill. */
export interface CoreOverride {
  name: string;
  /** `overlay:<n>` | `global` | `local`. */
  source: string;
  declared: boolean;
}

/** The skill's name and whether it declared `overrides:` for that name. */
export function overrideDeclaration(
  fm: Record<string, string | string[]>,
  dirName: string,
): { name: string; declared: boolean } {
  const name = declaredSkillName(fm, dirName);
  return { name, declared: scalarField(fm, 'overrides') === name };
}

/** The message for a missing declaration; shared by lint and doctor. */
export function missingOverrideMessage(name: string): string {
  return (
    `replaces the bundled skill \`${name}\` without declaring ` +
    `\`overrides: ${name}\`; \`canary skills run\` will refuse it`
  );
}

/**
 * Every layered skill under *roots* (`[skillsDir, sourceLabel]` pairs) whose
 * name is a bundled name, with whether it declared the override, plus how
 * many layered skills were compared at all (the row's denominator).
 */
export function scanCoreOverrides(
  roots: Array<[string, string]>,
  bundled: ReadonlySet<string>,
): { scanned: number; overrides: CoreOverride[] } {
  const overrides: CoreOverride[] = [];
  let scanned = 0;
  for (const [skillsDir, source] of roots) {
    for (const dirName of subdirs(skillsDir)) {
      const parsed = readSkillFrontmatter(
        path.join(skillsDir, dirName, 'SKILL.md'),
      );
      if (parsed === null) continue;
      scanned += 1;
      const { name, declared } = overrideDeclaration(
        parsed.frontmatter,
        dirName,
      );
      if (bundled.has(name)) overrides.push({ name, source, declared });
    }
  }
  return { scanned, overrides };
}

/** What {@link checkCoreOverrides} reads; a slice of doctor's engine-check deps. */
export interface CoreOverrideDeps {
  /** Resolved by the caller (doctor passes its own defaults). */
  homeDir: string;
  cwd: string;
  /** Null = the bundled tier is unreadable. Defaults to the shipped tier. */
  bundledNames?: ReadonlySet<string> | null;
}

/**
 * Every layered skill that replaces a bundled one (#1972, ADR 0055). A
 * declared override is listed as a `warn`, so a substituted gate is visible
 * in the health report; an undeclared one is a `fail`, since `skills run`
 * refuses it. Unreadable bundled tier -> `skip`: nothing was compared.
 */
export function checkCoreOverrides(deps: CoreOverrideDeps): CheckResult {
  const id = 'engine:core-overrides';
  const bundled =
    deps.bundledNames === undefined ? bundledSkillNames() : deps.bundledNames;
  if (bundled === null) {
    return {
      id,
      status: 'skip',
      label: `core overrides abstained: 0 compared; ${BUNDLED_UNAVAILABLE}`,
      remedy:
        'Reinstall canary, or run from a checkout: the bundled skills ' +
        '(agents/skills/claude-code) are missing from this install.',
    };
  }
  const roots = layeredSkillRoots(deps.homeDir, deps.cwd);
  const { scanned, overrides } = scanCoreOverrides(roots, bundled);
  const where = (o: { source: string; name: string }) =>
    `${o.source}/${o.name}`;
  const undeclared = overrides.filter((o) => !o.declared);
  if (undeclared.length > 0) {
    return {
      id,
      status: 'fail',
      label: `undeclared core overrides: ${undeclared.map(where).join(', ')}`,
      remedy: undeclared
        .map((o) => `${where(o)} ${missingOverrideMessage(o.name)}`)
        .join('; '),
    };
  }
  if (overrides.length > 0) {
    return {
      id,
      status: 'warn',
      label: `core overrides declared: ${overrides.map(where).join(', ')}`,
    };
  }
  return {
    id,
    status: 'pass',
    label: `no core overrides: ${scanned} layered skill(s) in ${roots.length} folder(s) compared with ${bundled.size} bundled`,
  };
}
