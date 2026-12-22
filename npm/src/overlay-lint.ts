'use strict';

/**
 * `canary overlay lint` — validate an overlay against the authoring contract
 * (#332). Overlay quality otherwise depends on each author's discipline;
 * downstream audits found frontmatter chaos, dead `cli:` paths, and invalid
 * doctor manifests that nothing caught mechanically.
 *
 * Checks (per skill under `<overlay>/.canary/skills/<name>/SKILL.md`):
 *   1. frontmatter floor — `name` and `description` present and non-empty
 *      (modeled on harness's `skill validate`), plus any frontmatter parse
 *      diagnostic (e.g. an unterminated flow list) reported as an error —
 *      a declared list must never silently read as empty (#501);
 *   2. `deploy_to` values that are not shapes canary emits (or `all`) are a
 *      WARNING, not an error — shapes are extensible and `migrate` matches
 *      `deploy_to` against the consuming repo's resolved `canary_shape` by
 *      plain string comparison, so a custom shape is legitimate (#501);
 *   3. `cli:` script paths exist inside the skill dir (no escape);
 *   3b. a skill named like a bundled skill declares `overrides: <name>`
 *       (#1972), or `canary skills run` refuses it -- an error here too;
 *   3c. name warnings (#1973, skill-name-lint.ts): the directory differs
 *       from `name:`, the name is not ASCII, it folds onto a current or
 *       planned core name, or two directories declare the same name;
 * plus one overlay-level check:
 *   4. `.canary/doctor.json` (if present) passes manifest validation — reuses
 *      `loadManifest` so the lint and `canary doctor` never disagree.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  BUNDLED_UNAVAILABLE,
  bundledSkillNames,
  missingOverrideMessage,
  overrideDeclaration,
} from './core-skills.js';
import { loadManifest } from './doctor-manifest.js';
import {
  declaredSkillName,
  type Frontmatter,
  listField,
  parseFrontmatter,
  scalarField,
} from './skill-frontmatter.js';
import {
  duplicateNameFinding,
  plannedCoreNames,
  skillNameFindings,
} from './skill-name-lint.js';
import { TEST_SHAPES, type TestShape } from './test-shapes.js';

/**
 * The shapes canary itself can emit, plus the `all` sentinel. Derived from
 * `TEST_SHAPES` — the engine's single shape list, which the classifier and
 * probes are typed against — so a shape canary emits can never be reported as
 * a typo here (#1206: this used to be a hand-kept five-name copy that called
 * `mobile` a typo). Not a closed set: `migrate` matches `deploy_to` against
 * the consuming repo's resolved `canary_shape` by plain string comparison, so
 * downstream overlays may use custom shapes. Lint warns (never errors) on a
 * value outside this set (#501).
 */
const VALID_DEPLOY_TARGETS: ReadonlySet<string> = new Set<TestShape | 'all'>([
  ...TEST_SHAPES,
  'all',
]);

export interface LintFinding {
  /** Skill name, or `(overlay)` for an overlay-level finding. */
  skill: string;
  level: 'error' | 'warning';
  message: string;
}

export interface LintResult {
  overlay: string;
  skillsChecked: number;
  findings: LintFinding[];
}

/** True when `cli` resolves to a real file inside `skillDir` (no escape). */
function cliFinding(
  skill: string,
  skillDir: string,
  cli: string,
): LintFinding | null {
  const resolvedDir = path.resolve(skillDir);
  const target = path.resolve(resolvedDir, cli);
  if (target !== resolvedDir && !target.startsWith(resolvedDir + path.sep)) {
    return {
      skill,
      level: 'error',
      message: `cli: path "${cli}" escapes the skill directory`,
    };
  }
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
    return {
      skill,
      level: 'error',
      message: `cli: path "${cli}" is missing (no file at ${path.relative(skillDir, target)})`,
    };
  }
  return null;
}

/**
 * Checks 0–2: parse diagnostics (a declared-but-unreadable list is a loud
 * error, never a silent empty), the name/description floor, and deploy_to
 * values — unknown targets warn, since shapes are extensible (#501).
 */
function frontmatterFindings(
  skill: string,
  fm: Frontmatter,
  parseErrors: string[],
): LintFinding[] {
  const findings: LintFinding[] = parseErrors.map((m) => ({
    skill,
    level: 'error' as const,
    message: `frontmatter parse error: ${m}`,
  }));
  for (const field of ['name', 'description'] as const) {
    if (!scalarField(fm, field)) {
      findings.push({
        skill,
        level: 'error',
        message:
          field === 'name'
            ? 'frontmatter is missing `name`'
            : 'frontmatter is missing a non-empty `description`',
      });
    }
  }
  for (const target of listField(fm, 'deploy_to')) {
    if (!VALID_DEPLOY_TARGETS.has(target)) {
      findings.push({
        skill,
        level: 'warning',
        message: `deploy_to value "${target}" is not a shape canary emits (${[...VALID_DEPLOY_TARGETS].join(', ')}); fine if it matches a consuming repo's custom canary_shape, otherwise a typo`,
      });
    }
  }
  return findings;
}

/** Check 3b: an undeclared replacement of a bundled skill (#1972). */
function coreOverrideFinding(
  skill: string,
  fm: Frontmatter,
  bundled: ReadonlySet<string>,
): LintFinding | null {
  const decl = overrideDeclaration(fm, skill);
  if (!bundled.has(decl.name) || decl.declared) return null;
  return { skill, level: 'error', message: missingOverrideMessage(decl.name) };
}

/** What lint compares a skill's name against (#1972, #1973). */
interface CoreNames {
  bundled: ReadonlySet<string> | null;
  planned: ReadonlyMap<string, string>;
}

/** A skill's findings, and its loader name (null when unreadable). */
function lintSkill(
  name: string,
  skillDir: string,
  core: CoreNames,
): { findings: LintFinding[]; declared: string | null } {
  let text: string;
  try {
    text = fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8');
  } catch {
    const unreadable: LintFinding = {
      skill: name,
      level: 'error',
      message: 'SKILL.md is unreadable',
    };
    return { findings: [unreadable], declared: null };
  }
  const { frontmatter: fm, errors } = parseFrontmatter(text);
  const findings = frontmatterFindings(name, fm, errors);
  const declared = declaredSkillName(fm, name);
  findings.push(
    ...skillNameFindings(name, declared, core.bundled, core.planned),
  );

  // 3. cli path (entry is a module ref, not a filesystem path — not checked here).
  const cli = scalarField(fm, 'cli');
  if (cli) {
    const f = cliFinding(name, skillDir, cli);
    if (f) findings.push(f);
  }
  const bundled = core.bundled;
  const override =
    bundled === null ? null : coreOverrideFinding(name, fm, bundled);
  if (override) findings.push(override);
  return { findings, declared };
}

/**
 * Lint an overlay clone at `overlayPath`. Returns every finding; the caller
 * decides how to render/exit. Never throws on a malformed overlay — a missing
 * skills dir is itself an error finding.
 */
export function lintOverlay(
  overlayPath: string,
  bundled: ReadonlySet<string> | null = bundledSkillNames(),
  planned: ReadonlyMap<string, string> = plannedCoreNames(bundled),
): LintResult {
  const findings: LintFinding[] = [];
  /** Declared name -> the first directory that declared it. */
  const declaredBy = new Map<string, string>();
  if (bundled === null) {
    // Cannot verify is a finding, not a skip (#1972).
    findings.push({
      skill: '(overlay)',
      level: 'warning',
      message: BUNDLED_UNAVAILABLE,
    });
  }
  const skillsDir = path.join(overlayPath, '.canary', 'skills');

  let skillNames: string[] = [];
  try {
    skillNames = fs
      .readdirSync(skillsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
  } catch {
    findings.push({
      skill: '(overlay)',
      level: 'error',
      message: `no .canary/skills directory at ${skillsDir}`,
    });
  }

  for (const name of skillNames) {
    const skillDir = path.join(skillsDir, name);
    if (!fs.existsSync(path.join(skillDir, 'SKILL.md'))) {
      findings.push({
        skill: name,
        level: 'warning',
        message: 'directory has no SKILL.md (not a skill)',
      });
      continue;
    }
    const skill = lintSkill(name, skillDir, { bundled, planned });
    findings.push(...skill.findings);
    if (skill.declared === null) continue; // the loader skips it too
    const first = declaredBy.get(skill.declared);
    if (first === undefined) declaredBy.set(skill.declared, name);
    else findings.push(duplicateNameFinding(name, skill.declared, first));
  }

  // 4. Overlay-level doctor.json validation (reuse loadManifest).
  const manifestPath = path.join(overlayPath, '.canary', 'doctor.json');
  if (fs.existsSync(manifestPath)) {
    const load = loadManifest(overlayPath);
    if (!load.ok) {
      findings.push({
        skill: '(overlay)',
        level: 'error',
        message: `.canary/doctor.json is invalid: ${load.failure.remedy ?? load.failure.label}`,
      });
    }
  }

  return { overlay: overlayPath, skillsChecked: skillNames.length, findings };
}
