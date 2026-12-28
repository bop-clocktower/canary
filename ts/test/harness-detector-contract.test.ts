/**
 * Contract: harness autopilot's canary review detectors resolve against the
 * skill ids this plugin actually exposes (Refs #1950, #1862).
 *
 * Harness wires four canary detectors into autopilot's REVIEW and
 * FINAL_REVIEW stages, but only the ones it finds in the installed skill
 * catalog. A detector it cannot find is skipped without a word: that is
 * harness's documented forward-wired contract. So if a canary rename moved an
 * exposed id off the names harness looks for, every review would quietly run
 * 0/4 detectors and nothing on either side would go red. This test makes that
 * canary's failure to catch, without waiting on the harness repo.
 *
 * How Claude Code builds a plugin skill id (observed with Claude Code
 * 2.1.353 by loading fixture plugins through `claude -p --plugin-dir <dir>
 * --output-format stream-json --verbose` and reading the `skills` array of the
 * `system/init` event):
 *
 * - A `skills` entry that points AT a skill folder (one holding SKILL.md)
 *   exposes `<plugin>:<frontmatter name>`, falling back to the folder name
 *   when SKILL.md has no `name:`.
 * - A `skills` entry that points at a PARENT folder, or the plugin's default
 *   top-level `skills/` folder, exposes `<plugin>:<folder name>` and ignores
 *   `name:`.
 *
 * That second rule is the #1862 trap. With its bare folders (`cassandra/`,
 * `name: canary-cassandra`) the per-folder registration still exposes
 * `canary:canary-cassandra`, but switching plugin.json to the parent folder
 * would expose `canary:cassandra`, which harness reduces to `cassandra` and
 * never matches.
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

// ---------------------------------------------------------------------------
// VENDORED FROM HARNESS. Do not edit by hand; refresh it when harness changes
// these lines.
//   repo:   github.com/Intense-Visions/harness-engineering (public)
//   commit: 2ca84aea22add1f7359b2738617456e9eb467f02
//   files:  packages/core/src/hooks/skill-availability.ts   (bareSkillName)
//           packages/core/src/hooks/canary-review-hooks.ts  (CANARY_REVIEW_DETECTORS,
//                                                            CANARY_SKILL_PROBE_FORMS)
// ---------------------------------------------------------------------------
function bareSkillName(entry: string): string {
  const lastColon = entry.lastIndexOf(':');
  return lastColon === -1 ? entry : entry.slice(lastColon + 1);
}

const CANARY_REVIEW_DETECTORS = [
  'canary-savant',
  'canary-blackhawk',
  'canary-katana',
  'canary-cassandra',
] as const;

const CANARY_SKILL_PREFIX = 'canary:';
const CANARY_SKILL_PROBE_FORMS: readonly ((skill: string) => string)[] = [
  (skill) => skill,
  (skill) => `${CANARY_SKILL_PREFIX}${skill}`,
  (skill) => `${CANARY_SKILL_PREFIX}skills:claude-code:${skill}:${skill}`,
];
// ---------------------------------------------------------------------------
// END VENDORED
// ---------------------------------------------------------------------------

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MANIFEST = '.claude-plugin/plugin.json';

function frontmatterName(skillMd: string): string | undefined {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(skillMd);
  if (match?.[1] === undefined) return undefined;
  const data = load(match[1]) as { name?: unknown } | null;
  return typeof data?.name === 'string' ? data.name : undefined;
}

const hasSkillMd = (dir: string) => existsSync(join(dir, 'SKILL.md'));

/** Each child folder of `dir` that holds a SKILL.md, by folder name. */
function folderIds(plugin: string, dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && hasSkillMd(join(dir, e.name)))
    .map((e) => `${plugin}:${e.name}`);
}

/**
 * The ids one manifest `skills` entry contributes: a folder holding SKILL.md
 * is one skill, any other existing folder is a parent of skill folders.
 */
function entryIds(plugin: string, defaultDir: string, dir: string): string[] {
  if (!hasSkillMd(dir)) return existsSync(dir) ? folderIds(plugin, dir) : [];
  const underDefault = !relative(defaultDir, dir).startsWith('..');
  const md = readFileSync(join(dir, 'SKILL.md'), 'utf-8');
  // Observed: a `name:` already qualified with this plugin is not
  // qualified twice (`canary:canary-x` stays `canary:canary-x`).
  const name = underDefault
    ? undefined
    : frontmatterName(md)?.replace(new RegExp(`^${plugin}:`), '');
  return [`${plugin}:${name ?? basename(dir)}`];
}

/** The skill ids Claude Code exposes for the plugin rooted at `root`. */
function exposedSkillIds(root: string): string[] {
  const manifest = JSON.parse(readFileSync(join(root, MANIFEST), 'utf-8'));
  const plugin: string = manifest.name;
  const defaultDir = join(root, 'skills');
  const ids = new Set<string>(
    existsSync(defaultDir) ? folderIds(plugin, defaultDir) : [],
  );
  const entries: string[] = [manifest.skills ?? []].flat();
  for (const entry of entries) {
    for (const id of entryIds(plugin, defaultDir, join(root, entry))) {
      ids.add(id);
    }
  }
  return [...ids];
}

/**
 * The detectors harness would skip, by both of its availability shapes: an
 * enumerable catalog collapsed through `bareSkillName`, and a predicate
 * probed with `CANARY_SKILL_PROBE_FORMS`. A detector counts as resolved only
 * when both shapes find it.
 */
function unresolvedDetectors(exposed: readonly string[]): string[] {
  const bare = new Set(exposed.map(bareSkillName));
  const exact = new Set(exposed);
  return CANARY_REVIEW_DETECTORS.filter(
    (skill) =>
      !bare.has(skill) ||
      !CANARY_SKILL_PROBE_FORMS.some((form) => exact.has(form(skill))),
  );
}

/** Copy the manifest and every registered SKILL.md into a scratch plugin. */
function copyPluginSkeleton(): string {
  const root = mkdtempSync(join(tmpdir(), 'canary-detector-contract-'));
  const manifest = JSON.parse(readFileSync(join(REPO_ROOT, MANIFEST), 'utf-8'));
  mkdirSync(join(root, dirname(MANIFEST)), { recursive: true });
  writeFileSync(join(root, MANIFEST), JSON.stringify(manifest));
  for (const entry of [manifest.skills ?? []].flat() as string[]) {
    const src = join(REPO_ROOT, entry, 'SKILL.md');
    mkdirSync(join(root, entry), { recursive: true });
    writeFileSync(join(root, entry, 'SKILL.md'), readFileSync(src, 'utf-8'));
  }
  return root;
}

/** The registered folder whose SKILL.md declares `name: <skill>`. */
function folderNamed(root: string, skill: string): string {
  const manifest = JSON.parse(readFileSync(join(root, MANIFEST), 'utf-8'));
  const entry = (manifest.skills as string[]).find(
    (e) =>
      frontmatterName(readFileSync(join(root, e, 'SKILL.md'), 'utf-8')) ===
      skill,
  );
  if (!entry) throw new Error(`no registered skill declares name: ${skill}`);
  return join(root, entry);
}

describe('harness autopilot canary-review detector contract', () => {
  it('exposes a non-empty skill catalog (a zero denominator is no pass)', () => {
    const manifest = JSON.parse(
      readFileSync(join(REPO_ROOT, MANIFEST), 'utf-8'),
    );
    expect(manifest.skills.length).toBeGreaterThan(0);
    expect(exposedSkillIds(REPO_ROOT)).toHaveLength(manifest.skills.length);
  });

  it.each(CANARY_REVIEW_DETECTORS)('%s resolves to an exposed id', (skill) => {
    expect(unresolvedDetectors(exposedSkillIds(REPO_ROOT))).not.toContain(
      skill,
    );
  });

  it('an unmodified copy of the plugin still resolves all four', () => {
    expect(unresolvedDetectors(exposedSkillIds(copyPluginSkeleton()))).toEqual(
      [],
    );
  });

  it('negative control: renaming one detector name: makes it unresolved', () => {
    const root = copyPluginSkeleton();
    const dir = folderNamed(root, 'canary-cassandra');
    const md = readFileSync(join(dir, 'SKILL.md'), 'utf-8');
    writeFileSync(
      join(dir, 'SKILL.md'),
      md.replace(/^name: canary-cassandra$/m, 'name: canary-cassandra-renamed'),
    );
    expect(unresolvedDetectors(exposedSkillIds(root))).toEqual([
      'canary-cassandra',
    ]);
  });

  it('registering the parent folder exposes folder names, not name:', () => {
    const root = copyPluginSkeleton();
    const dir = folderNamed(root, 'canary-cassandra');
    // #1862's layout: a bare folder that keeps `name: canary-cassandra`.
    renameSync(dir, join(dirname(dir), 'cassandra'));
    const manifestPath = join(root, MANIFEST);
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
    const parent = relative(root, dirname(dir)).split(sep).join('/');
    manifest.skills = [`./${parent}`];
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const exposed = exposedSkillIds(root);
    expect(exposed).toContain('canary:cassandra');
    expect(exposed).not.toContain('canary:canary-cassandra');
    expect(unresolvedDetectors(exposed)).toContain('canary-cassandra');
  });
});
