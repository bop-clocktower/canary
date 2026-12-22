/**
 * The core-override policy (#1972, ADR 0055).
 *
 * Every tier above bundled may replace a skill under its own name. That is
 * by design (docs/specs/skill-discovery.md), but a replacement of a BUNDLED
 * name used to be silent, and for a `cli:` gate the replacement's exit code
 * became the gate's verdict. A layered skill whose `name:` equals a bundled
 * skill's name must now declare `overrides: <that name>`:
 *
 *   - undeclared -> {@link coreOverrideRefusal} is its discovery error, so
 *     `skills run` refuses it (exit 2) and `migrate` will not vendor it;
 *   - declared   -> it runs, and {@link coreOverrideNotice} names it on stderr.
 *
 * The declaration has to name the skill itself. An `overrides:` naming some
 * other skill is not a declaration for this one, so a copied-and-renamed
 * SKILL.md cannot carry a stale permission along with it.
 */

/**
 * The diagnostic when the bundled tier is missing or holds zero skills. The
 * policy then compared nothing: an abstention, never "nothing shadows core".
 */
export const BUNDLED_UNAVAILABLE =
  'bundled skill list unavailable, so the core-override check could not run';

/** The fields the policy reads; a structural slice of `SkillInfo`. */
export interface LayeredSkill {
  name: string;
  path: string;
  source: string;
  overrides: string | null;
}

/** True when *skill* is a layered copy that takes a bundled skill's name. */
export function shadowsBundled(
  skill: LayeredSkill,
  bundledNames: ReadonlySet<string>,
): boolean {
  return skill.source !== 'bundled' && bundledNames.has(skill.name);
}

/** True when *skill* declared, by its own name, that it overrides core. */
export function declaresOverride(skill: LayeredSkill): boolean {
  return skill.overrides === skill.name;
}

/**
 * The one-line refusal for an undeclared core override, or null when the
 * skill is not one. Names the file, the tier and the missing key, which is
 * everything the author needs to either rename the skill or declare it.
 */
export function coreOverrideRefusal(
  skill: LayeredSkill,
  bundledNames: ReadonlySet<string> | null,
): string | null {
  if (bundledNames === null) {
    // Fail closed for callers that act on the answer (`migrate`).
    return skill.source === 'bundled'
      ? null
      : `refusing ${skill.source} copy ${skill.path}: ${BUNDLED_UNAVAILABLE}`;
  }
  if (!shadowsBundled(skill, bundledNames) || declaresOverride(skill)) {
    return null;
  }
  return (
    `refusing ${skill.source} copy ${skill.path}: it replaces the bundled ` +
    `skill but does not declare \`overrides: ${skill.name}\` in its frontmatter`
  );
}

/** The stderr line a declared override prints every time it runs. */
export function coreOverrideNotice(skill: LayeredSkill): string {
  return `${skill.name}: running ${skill.source} copy ${skill.path}, overriding the bundled skill`;
}
