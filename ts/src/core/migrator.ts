/**
 * Canary Migrator -- detects harness-scaffolded test-suite projects and migrates
 * them to Canary's layout without touching existing test files.
 *
 * Python->TS nuances:
 *   - `_PYTHON_DEP_PATTERNS` are `re.MULTILINE | re.IGNORECASE` `^`-anchored
 *     patterns. Python `re.MULTILINE` anchors `^` on `\n` ONLY, whereas JS `^`
 *     under the `m` flag also breaks on `\r`, U+2028 and U+2029. To preserve the
 *     Python behaviour, these do NOT use the `m` flag: the `^` is expressed as
 *     `(?:^|(?<=\n))` (start-of-string OR immediately after a `\n`), and
 *     `re.IGNORECASE` maps to the `i` flag. The remaining regexes
 *     (`_PW_UI_FIXTURE_RE`, `_PACKAGE_SCRIPT_PATTERNS`) contain no `^`/`$`
 *     anchors, so `re.MULTILINE` there is a no-op and is dropped. None of these
 *     regexes carry the `g` flag, so `.test()` is not stateful.
 *   - Skill directories are copied with `cpSync(..., {recursive:true,
 *     verbatimSymlinks:true})` (shutil.copytree(symlinks=True)) and removed
 *     with `rmSync(..., {recursive:true, force:true})` (shutil.rmtree). Neither
 *     end may run through a symlink (see `placeSkillDir`). The deploy manifest
 *     is written (no-follow, `writeFileNoFollow`) as
 *     `JSON.stringify(..., 2) + "\n"` run through {@link ensureAscii} to match
 *     `json.dumps(indent=2)` (ensure_ascii defaults to True). Python text-mode
 *     writes `\n` verbatim on POSIX; the no-follow writer does the same. The manifest
 *     is round-tripped only by this module, so the file content is an internal
 *     contract, not a cross-runtime one.
 *   - `_hash_skill_dir` hashes the sorted `(relative-posix-path, bytes)` pairs of
 *     every file under a skill dir. Hashes are only ever compared between two
 *     invocations of THIS function (overlay vs. deployed, or vs. the recorded
 *     manifest hash), so the sort must merely be internally consistent; sorting
 *     by relative-posix-path string matches Python's Path ordering for the flat /
 *     shallow ASCII skill trees in play.
 *   - Human-facing markdown keeps the exact glyphs Python emitted (checkmark
 *     U+2705, warning sign U+26A0, em-dash U+2014); they are written as `\u{...}`
 *     escapes so this source stays ASCII while the emitted bytes are identical.
 *   - `Path.home()` (the `~/.canary/skills` overlay tier) is an injectable
 *     constructor argument (defaults to `os.homedir()`), the same test seam the
 *     skill-registry port uses -- Python patches `Path.home()` in its tests.
 *   - Python truthiness (`""`/`None`/`{}`/`[]` falsy) via {@link isTruthy}.
 */

import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { homedir } from 'node:os';
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path';

import { readJsonWithWarning } from './config-validation.js';
import { uncertainDetectionMessage } from './detection.js';
import {
  CONFIG_PROBES,
  inferPlaywrightTestType,
  NESTED_CONFIG_MAX_DEPTH,
  ProbeResult,
} from './config-probes.js';
import { probeFramework, ProbeTier } from './framework-probes.js';
import {
  WORKSPACE_SKIP_DIRS,
  comparePathParts,
  globDirs,
  globFiles,
  isDir,
  isFile,
  parseJsonOrNull,
  readTextOrNull,
} from './fs-glob.js';
import {
  detectWorkspace,
  WorkspaceFinding,
  WorkspaceInfo,
  workspaceGlobs,
} from './workspace-detect.js';
import { FrameworkRegistry } from './framework-registry.js';
import { EXIT_ABSTAINED, gateOutcome, GateResult } from './gate-result.js';
import {
  isSymlink,
  refuseEscapingLinks,
  refuseSymlinkBelow,
  Scaffolder,
  scaffoldableFrameworks,
  TEMPLATES,
  SymlinkRefusedError,
  writeFileNoFollow,
} from './scaffolder.js';
import { SkillInfo, SkillRegistry } from './skill-registry.js';
import { ensureAscii } from '../util/ensure-ascii.js';

// ---------------------------------------------------------------------------
// Python-compatibility helpers (copied locally per-module, matching reporter.ts)
// ---------------------------------------------------------------------------

/** Python-truthiness (`null`/`undefined`/`false`/`0`/`""`/`[]`/`{}` falsy). */
function isTruthy(value: unknown): boolean {
  if (value === null || value === undefined || value === false) return false;
  if (value === 0 || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value).length > 0;
  return Boolean(value);
}

// Non-ASCII glyphs kept out of the source text as escapes, emitted verbatim.
const CHECK = '\u{2705}'; // white heavy check mark
const WARN = '\u{26A0}'; // warning sign
const EMDASH = '\u{2014}'; // em dash

// ---------------------------------------------------------------------------
// Deploy manifest
// ---------------------------------------------------------------------------

// Records the content hash of each skill at deploy time so the freshness gate
// can tell an untouched deployment (safe to refresh) from a hand-edited one.
// Lives beside the deployed skills; never a deployable skill itself (leading dot
// -> skipped by the skill scanner).
export const DEPLOY_MANIFEST_NAME = '.deploy-manifest.json';

type ManifestEntry = { name: string; hash: string };
type Manifest = Record<string, ManifestEntry>;

/**
 * Provenance for one installed workflow (#459), keyed by the file name under
 * `.github/workflows/`.
 *
 * `version` is the load-bearing field. Workflow install NEVER overwrites a
 * differing file, so without a recorded version a corrected template could
 * never be pushed to a repo that already adopted a broken one: the report
 * could only say "these differ". With it, the report can distinguish "you have
 * v1, the overlay ships v2, and you have not touched it" (safe to take with
 * `--force`) from "you edited this yourself". #369 is the concrete case -- a
 * shipped guardian template whose gate silently no-ops.
 */
type WorkflowManifestEntry = {
  skill: string;
  template: string;
  version: string;
  hash: string;
};
type WorkflowManifest = Record<string, WorkflowManifestEntry>;

/** The whole manifest document: skill provenance plus workflow provenance. */
type ManifestDoc = { skills: Manifest; workflows: WorkflowManifest };

/**
 * A stable sha256 of every file under *skillDir* (component-sorted rel-path +
 * bytes). Exported so a test can pin it byte-for-byte to Python output:
 * this hash is compared against Python-written .deploy-manifest.json files on
 * the upgrade path, so any drift misclassifies untouched skills.
 */
export function hashSkillDir(skillDir: string): string {
  const h = createHash('sha256');
  const rels = collectRelFiles(skillDir).sort(comparePathParts);
  for (const rel of rels) {
    h.update(Buffer.from(rel, 'utf-8'));
    h.update(NUL);
    try {
      h.update(readFileSync(join(skillDir, rel.split('/').join(sep))));
    } catch {
      // OSError -> Python `pass`; the two NUL separators are still written.
    }
    h.update(NUL);
  }
  return h.digest('hex');
}

const NUL = Buffer.from([0]);

/**
 * Directories that appear inside a deployed skill at runtime but are not part
 * of what the overlay authored.
 *
 * `node_modules` is the one that bites. A skill that declares a runtime
 * dependency instructs the user to `npm install` in its scripts/ dir when the
 * dependency is missing — and doing so changed the skill's hash, so migrate
 * reported it as locally edited and refused to ever update it again. Using a skill and passing the freshness gate were mutually exclusive,
 * and the resulting staleness was silent: `canary overlay update` reports
 * success because deployment is this separate step, which then refuses.
 *
 * The others are the same class — generated or VCS state, never authored skill
 * content. Only `node_modules` has been observed in the wild.
 */
const HASH_IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '__pycache__',
  '.venv',
]);

/**
 * Relative (posix-joined) paths of every file under *dir*, recursively,
 * excluding HASH_IGNORED_DIRS.
 */
function collectRelFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string, prefix: string): void => {
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (HASH_IGNORED_DIRS.has(e.name)) continue;
        walk(join(d, e.name), rel);
      } else if (e.isFile()) out.push(rel);
    }
  };
  walk(dir, '');
  return out;
}

/** An object-valued manifest section, or `{}` when absent/malformed. */
function manifestSection<T>(data: unknown, key: string): T {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    return {} as T;
  }
  const section = (data as Record<string, unknown>)[key];
  if (
    section === null ||
    typeof section !== 'object' ||
    Array.isArray(section)
  ) {
    return {} as T;
  }
  return section as T;
}

/**
 * Read the whole manifest document (skills + workflows). Both sections default
 * to `{}` when the file is absent, unreadable, or malformed -- provenance is
 * best-effort and never blocks a deploy.
 */
function readManifestDoc(targetSkillsDir: string): ManifestDoc {
  const manifestPath = join(targetSkillsDir, DEPLOY_MANIFEST_NAME);
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(manifestPath, 'utf-8'));
  } catch {
    return { skills: {}, workflows: {} };
  }
  return {
    skills: manifestSection<Manifest>(data, 'skills'),
    workflows: manifestSection<WorkflowManifest>(data, 'workflows'),
  };
}

/** Where deployed skills live, relative to the target root. */
const SKILLS_REL = ['.canary', 'skills'] as const;

/**
 * Write the manifest. Read-modify-write of the whole document, because the
 * skill-deploy phase and the workflow-install phase each own one section and
 * both write this one file. `workflows` is omitted entirely when empty so a
 * skills-only manifest keeps its historical bytes.
 */
function writeManifestDoc(targetRoot: string, doc: ManifestDoc): void {
  // CWE-59: a planted `.canary`, `.canary/skills` or manifest link would put
  // this write outside the target. Refused by name; the open never follows.
  refuseSymlinkBelow(targetRoot, join(...SKILLS_REL, DEPLOY_MANIFEST_NAME));
  const targetSkillsDir = join(targetRoot, ...SKILLS_REL);
  const manifestPath = join(targetSkillsDir, DEPLOY_MANIFEST_NAME);
  mkdirSync(targetSkillsDir, { recursive: true });
  const payload: Record<string, unknown> = {
    schemaVersion: 1,
    skills: doc.skills,
  };
  if (Object.keys(doc.workflows).length > 0)
    payload['workflows'] = doc.workflows;
  const body = ensureAscii(JSON.stringify(payload, null, 2)) + '\n';
  writeFileNoFollow(manifestPath, body);
}

// ---------------------------------------------------------------------------
// Workflow templates (#459)
// ---------------------------------------------------------------------------

/** Frontmatter key: templates this skill installs into `.github/workflows/`. */
const WORKFLOW_DECL_KEY = 'install_workflows';
/** Frontmatter key: the version stamped into the deploy manifest. */
const WORKFLOW_VERSION_KEY = 'workflow_template_version';
/** Default when a skill declares templates but no explicit version. */
const WORKFLOW_DEFAULT_VERSION = '1';

/**
 * An optional `<shape>:` prefix on a declared entry, e.g.
 * `api:templates/guardian-api.yml`. Two or more leading characters are required
 * so a Windows drive letter (`C:\...`) can never be mistaken for a shape -- such
 * a path is refused by {@link resolveTemplatePath} instead.
 */
const _WORKFLOW_ENTRY_RE = /^([A-Za-z][A-Za-z0-9_-]+):(.+)$/;

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** File bytes, or null when unreadable (e.g. the path is a directory). */
function readBytesOrNull(path: string): Buffer | null {
  try {
    return readFileSync(path);
  } catch {
    return null;
  }
}

/**
 * The workflow declaration in a skill's SKILL.md frontmatter.
 *
 * Parsed here rather than on {@link SkillInfo} because these fields are
 * migrator-specific: the registry's job is discovery, and every other consumer
 * of `SkillInfo` would carry two fields it never reads.
 */
function readWorkflowDeclaration(skillMd: string): {
  entries: string[];
  version: string;
} {
  const text = readTextOrNull(skillMd);
  if (text === null) return { entries: [], version: WORKFLOW_DEFAULT_VERSION };
  const fm = SkillRegistry.parseFrontmatter(text);
  const entries = SkillRegistry.parseStrList(fm, WORKFLOW_DECL_KEY);
  const rawVersion = fm[WORKFLOW_VERSION_KEY];
  const version =
    typeof rawVersion === 'string' && rawVersion.trim()
      ? rawVersion.trim()
      : WORKFLOW_DEFAULT_VERSION;
  return { entries, version };
}

/** Split `[<shape>:]<relative-path>` into its shape filter and path. */
function parseWorkflowEntry(entry: string): [string | null, string] {
  const m = _WORKFLOW_ENTRY_RE.exec(entry.trim());
  if (m === null) return [null, entry.trim()];
  return [m[1]!.toLowerCase(), m[2]!.trim()];
}

/**
 * Resolve a declared template path inside *skillDir*, or null when it escapes.
 *
 * An overlay is third-party content, so a declared path is untrusted input: an
 * absolute path or a `..` climb would let an overlay copy an arbitrary file
 * from the machine running `migrate` into the consumer's CI directory.
 */
function resolveTemplatePath(skillDir: string, rel: string): string | null {
  if (!rel || isAbsolute(rel) || /^[A-Za-z]:/.test(rel)) return null;
  const base = realPathIfPresent(resolve(skillDir));
  const full = resolve(base, rel);
  // Containment is judged on the REAL path: `resolve` normalizes `..` but
  // never follows a symlink, so a lexically-contained `templates/x.yml` that
  // is a link to /etc/passwd would otherwise pass and have its target's bytes
  // written into the consumer's `.github/workflows/`. This mirrors
  // `SkillRegistry.resolveCliPath`, which guards the same class the same way.
  const real = realPathIfPresent(full);
  if (real !== base && !real.startsWith(base + sep)) return null;
  // The declared path (resolved against the real skill dir) is returned rather
  // than its own realpath: an intra-skill symlink is legitimate, and
  // `basename(src)` is what names the installed workflow file.
  return full;
}

/**
 * Refuse an overlay whose declarations cannot all be installed (#1008).
 *
 * `basename(src)` names the installed file, so two templates sharing a
 * basename target ONE `.github/workflows/<name>.yml`. The collision key is the
 * resolved SOURCE PATH, not the basename: the same template declared under two
 * shape prefixes is a legal, idempotent no-op, while two *different* sources
 * landing on one filename have no correct answer -- there is no file that is
 * both of them, and silently picking one is a coin flip the consumer cannot
 * see.
 *
 * This runs as a pre-pass, ahead of any write, for two reasons: a dry run and
 * an `--apply` must reach the same verdict, and an abort halfway through the
 * loop would leave a partially installed CI directory.
 *
 * `--force` is deliberately not offered. It overwrites the first variant
 * rather than resolving the ambiguity, so pointing a consumer at it would talk
 * them into clobbering a workflow. Renaming one template is the only fix.
 *
 * Returns the collisions rather than throwing so the caller chooses the
 * response: `migrate` aborts, the `--check` freshness gate reports (#1102).
 */
interface WorkflowCollision {
  /** The single `.github/workflows/` filename both templates target. */
  name: string;
  /** Both declarations, `'<rel>' (<skill>)`, in declaration order. */
  labels: [string, string];
}

function findWorkflowCollisions(
  skills: Array<[SkillInfo, string]>,
  shapes: string[],
): WorkflowCollision[] {
  const claimed = new Map<string, { src: string; label: string }>();
  const collisions: WorkflowCollision[] = [];
  for (const [info, skillDir] of skills) {
    for (const entry of readWorkflowDeclaration(info.path).entries) {
      const [wantShape, rel] = parseWorkflowEntry(entry);
      if (!workflowEntryApplies(wantShape, shapes)) continue;
      const src = resolveTemplatePath(skillDir, rel);
      // An unresolvable or unshipped template installs nothing, so it cannot
      // collide. The install loop still reports it as `invalid`/`missing`.
      if (src === null || !isFile(src)) continue;
      const name = basename(src);
      const label = `'${rel}' (${info.name})`;
      const claimant = claimed.get(name);
      if (claimant === undefined) {
        claimed.set(name, { src, label });
        continue;
      }
      if (claimant.src === src) continue; // same template, declared twice
      collisions.push({ name, labels: [claimant.label, label] });
    }
  }
  return collisions;
}

/** The abort message for *collision*, naming both sources. */
function collisionMessage(c: WorkflowCollision): string {
  return (
    `two different workflow templates both install ` +
    `.github/workflows/${c.name}:\n` +
    `  ${c.labels[0]}\n` +
    `  ${c.labels[1]}\n` +
    `Rename one of them so the installed filenames differ; ` +
    `an installed workflow filename cannot be shared.`
  );
}

/** True when a `[<shape>:]<path>` entry applies to the resolved *shapes*. */
function workflowEntryApplies(
  wantShape: string | null,
  shapes: string[],
): boolean {
  if (wantShape === null || wantShape === 'all') return true;
  return shapes.includes(wantShape);
}

/**
 * *path* with symlinks resolved, or *path* itself when it does not exist --
 * `realpathSync` throws on a missing path, and a declared-but-unshipped
 * template must still reach the `missing` report rather than `invalid`.
 */
function realPathIfPresent(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

/**
 * The ONE way a tier root becomes the `.canary/skills` directory skills are
 * read from, or `null` when it holds none.
 *
 * *root* is either an overlay root or a `.canary/skills` directory itself
 * (decided by name, before anything is read). The overlay root it implies is
 * realpath'd once -- that path is the caller's own choice -- and every
 * component below it, `.canary` then `skills`, is lstat'd and refused by name
 * if it is a link (CWE-59): a linked ancestor would move the whole source
 * tree, and every containment base derived from it, out of the overlay. The
 * returned path is the checked one, so no caller can reach a skills dir that
 * skipped the check.
 */
function resolveOverlaySkillsRoot(root: string): string | null {
  const lexical = resolve(root);
  const isSkillsDir =
    basename(lexical) === 'skills' && basename(dirname(lexical)) === '.canary';
  const overlayRoot = isSkillsDir ? dirname(dirname(lexical)) : lexical;
  let realRoot: string;
  try {
    realRoot = realpathSync(overlayRoot);
  } catch {
    return null;
  }
  refuseSymlinkBelow(realRoot, join(...SKILLS_REL));
  const skillsDir = join(realRoot, ...SKILLS_REL);
  return isDir(skillsDir) ? skillsDir : null;
}

/**
 * CWE-59: a skill directory that is itself a link would make its TARGET the
 * containment base every later check trusts (`refuseEscapingLinks`,
 * `resolveTemplatePath`), so a link to anywhere on the machine running
 * migrate would be vendored into the consumer. Refused in every tier,
 * `~/.canary/skills` included: nothing documents or tests a linked skill dir.
 */
function refuseLinkedSkillDir(skillDir: string): void {
  if (isSymlink(skillDir)) {
    throw new SymlinkRefusedError(
      skillDir,
      `refusing a skill directory that is a symlink: ${skillDir}`,
    );
  }
}

/**
 * Copy *skillDir* to *dest*, replacing whatever is there, all-or-nothing.
 *
 * The copy lands in a dot-prefixed staging sibling first (the skill scanner
 * skips leading-dot entries) and only a complete copy is swapped in. Copying
 * straight onto *dest* meant a copy that failed part-way left a partial tree
 * with no manifest entry for it: its hash matched neither the overlay nor the
 * recorded deploy, so every later run classified an untouched skill as locally
 * edited and refused to refresh it -- after the previous deployment had
 * already been deleted.
 */
function placeSkillDir(
  skillDir: string,
  targetRoot: string,
  dirName: string,
): void {
  // CWE-59, both ends of the copy. The destination: a planted `.canary`,
  // `.canary/skills` or `<skill>` link would aim the rm/copy/rename below at
  // whatever it points to. The source (never a link itself; see
  // refuseLinkedSkillDir): copied from its realpath, and refused
  // if it holds a link leading out of it, which `cpSync` would recreate as an
  // absolute link into the machine that ran migrate. Intra-skill relative
  // links are kept verbatim, so they stay valid inside the copy.
  refuseSymlinkBelow(targetRoot, join(...SKILLS_REL, dirName));
  const source = realpathSync(skillDir);
  refuseEscapingLinks(source);
  const dest = join(targetRoot, ...SKILLS_REL, dirName);
  const staging = join(dirname(dest), `.${basename(dest)}.staging`);
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(dirname(dest), { recursive: true });
  try {
    cpSync(source, staging, { recursive: true, verbatimSymlinks: true });
  } catch (e) {
    rmSync(staging, { recursive: true, force: true });
    throw e;
  }
  rmSync(dest, { recursive: true, force: true });
  renameSync(staging, dest);
}

/**
 * Is the deployed copy of a skill the consumer's rather than the overlay's?
 *
 * True when it differs from the overlay AND from the hash recorded at deploy
 * time -- or carries no recorded provenance at all, since unknown provenance is
 * not permission to overwrite.
 *
 * This is the single definition of `local_edit`. The skill-deploy phase refuses
 * to overwrite on it (#334) and the workflow-install phase withholds on it
 * (#667); sharing one predicate is what keeps the two phases from reporting
 * contradictory things about the same skill in the same run.
 */
function isLocallyEdited(
  overlayHash: string,
  targetHash: string,
  recordedHash: string | undefined,
): boolean {
  if (targetHash === overlayHash) return false;
  return recordedHash === undefined || targetHash !== recordedHash;
}

// ---------------------------------------------------------------------------
// Constants / probes
// ---------------------------------------------------------------------------

// Layer names that mark a skills/docs *overlay* rather than a test suite (#319 C).
const _DOC_SKILL_LAYER_NAMES = new Set([
  'skills',
  'docs',
  'guides',
  'agents',
  'overlays',
  'commands',
  'prompts',
]);

const _TEST_GLOBS = [
  'tests/**/*.py',
  'test/**/*.py',
  'tests/**/*.spec.ts',
  'tests/**/*.test.ts',
  'tests/**/*.spec.js',
  'tests/**/*.test.js',
  'src/**/*.spec.ts',
  'src/**/*.test.ts',
];

// ---------------------------------------------------------------------------
// Workspace ("monorepo") awareness -- #504 (3)
//
// Deliberately narrow: this exists ONLY to answer "does a suite for this
// framework already live in a workspace package?" so the scaffold never
// proposes a duplicate beside one it can see. Making *detection* itself
// workspace-aware (per-package findings, a `monorepo` detection result) is a
// separate, larger change -- #504 (1) -- and is NOT attempted here.
// ---------------------------------------------------------------------------

/** A test suite already present in a workspace package. */
export interface ExistingSuite {
  /** Package directory, relative to the repo root, POSIX-separated. */
  dir: string;
  /** The config filename that identified it (e.g. `playwright.config.ts`). */
  config: string;
  /** Test files found under the package. Zero is legal (config-only suite). */
  test_count: number;
}

/**
 * Suites for *framework* already present in this repo's workspace packages.
 *
 * The repo root is excluded on purpose: a root config is already reported via
 * `skipped_configs`, and listing it here would double-count it and suppress a
 * scaffold that the skip logic handles more precisely.
 */
function findWorkspaceSuites(root: string, framework: string): ExistingSuite[] {
  const globs = workspaceGlobs(root);
  if (globs.length === 0) return [];

  const configNames = CONFIG_PROBES.filter(([, fw]) => fw === framework).map(
    ([filename]) => filename,
  );
  if (configNames.length === 0) return [];

  const dirs = new Set<string>();
  for (const glob of globs) for (const d of globDirs(root, glob)) dirs.add(d);

  const suites: ExistingSuite[] = [];
  for (const dir of [...dirs].sort(comparePathParts)) {
    const config = configNames.find((name) => isFile(join(dir, name)));
    if (config === undefined) continue;
    const tests = new Set<string>();
    for (const pattern of _TEST_GLOBS) {
      for (const f of globFiles(dir, pattern)) tests.add(f);
    }
    suites.push({
      dir: relative(root, dir).split(sep).join('/'),
      config,
      test_count: tests.size,
    });
  }
  return suites;
}

/**
 * The distinct `framework/shape` pairs the workspace packages declare, in the
 * order the (path-sorted) findings first mention them.
 *
 * The scalar resolution collapses more than one pair to `unknown` (see
 * `resolveFromWorkspace`). Reporting that bare `unknown` without also
 * reporting *what* was found is the residue of #504 part 1: the walk observed
 * two real suites and the report claimed nothing matched.
 */
function workspacePairs(ws: WorkspaceInfo): string[] {
  return [...new Set(ws.findings.map((f) => `${f.framework}/${f.shape}`))];
}

/** How many distinct package directories carry at least one finding. */
function packagesWithFindings(ws: WorkspaceInfo): number {
  return new Set(ws.findings.map((f) => f.dir)).size;
}

/** The suites a workspace walk found, rendered as `` `dir/` (framework) ``. */
function namedWorkspaceSuites(ws: WorkspaceInfo, view: MarkdownView): string {
  return ws.findings
    .map((f) => `${view.code(`${f.dir}/`)} (${view.code(f.framework)})`)
    .join(', ');
}

/**
 * The follow-ups for a run that resolved no framework: the uncertain-detection
 * message, plus -- only when the walk actually found suites -- the per-package
 * route, which needs no override at all (#504 part 1).
 */
function unresolvedFrameworkFollowups(
  ws: WorkspaceInfo | null,
  source: string,
): Followup[] {
  // Every name `--framework` accepts (#295). Read from the registry the
  // override is validated against (#1416), not a copy that drifts (#1521).
  const candidates = new FrameworkRegistry()
    .getAllFrameworks()
    .map((f) => f.name);
  const out: Followup[] = [
    (view) =>
      uncertainDetectionMessage('test framework', {
        reason: unresolvedFrameworkReason(ws, source, view),
        candidates,
        overrideHint: '`canary migrate --framework <name>`',
      }),
  ];
  if (ws !== null && ws.findings.length > 0) {
    out.push(
      (view) =>
        `Or re-run \`canary migrate\` from inside a package ${EMDASH} ` +
        `${namedWorkspaceSuites(ws, view)}.`,
    );
  }
  return out;
}

/**
 * The follow-up for a framework canary knows but cannot scaffold. Its name and
 * run command take the view (#2035), like every other value in the report.
 */
function unscaffoldedFollowup(framework: string, cmd: string | null): Followup {
  return (view) =>
    `No scaffold template for ${view.code(framework)} yet ${EMDASH} the ` +
    'layout and skills were migrated, but test config was not ' +
    'scaffolded; set it up manually.' +
    (isTruthy(cmd) ? ` Run its tests via ${view.code(cmd as string)}.` : '');
}

/**
 * Why no single framework resolved, in the terms of what was actually probed.
 *
 * A workspace whose packages disagree is a different failure from a repo where
 * nothing matched, and telling the user "no config file, dependency, or
 * language marker matched" when two package configs *did* match is a claim the
 * run's own evidence contradicts (#504 part 1).
 */
function unresolvedFrameworkReason(
  ws: WorkspaceInfo | null,
  source: string,
  view: MarkdownView,
): string {
  // Disagreeing nested configs are evidence, not absence: name them (#1212).
  // The list holds repository paths, so it is one code span (#2035).
  const mixed = /^nested configs \(mixed: (.*)\)$/.exec(source);
  if (mixed !== null) {
    return (
      `the test configs below the root declare different frameworks ` +
      `(${view.code(mixed[1]!)}), so no single framework applies at the root`
    );
  }
  // Name exactly the probe tiers that ran: a single-package root also walks
  // NESTED_CONFIG_MAX_DEPTH levels down for config files (#1212); a workspace
  // root never does, its packages are probed instead. Dependencies are read
  // from package.json, pyproject.toml and requirements*.txt (#1205).
  const configScope =
    ws === null
      ? `no config file at the root or up to ${NESTED_CONFIG_MAX_DEPTH} ` +
        'directories below it'
      : 'no root-level config file';
  const nothingMatched =
    `${configScope}, package.json script or dependency, ` +
    'Python dependency, or harness.config.json language matched a known ' +
    'framework';
  if (ws === null || ws.findings.length === 0) return nothingMatched;
  const pairs = workspacePairs(ws);
  const n = packagesWithFindings(ws);
  const combos = pairs.length === 1 ? 'combination' : 'combinations';
  return (
    `this workspace's packages declare ${pairs.length} different ` +
    `framework/shape ${combos} across ${n} ` +
    `package${n === 1 ? '' : 's'} (${pairs.map((p) => view.code(p)).join(', ')}), ` +
    'so no single framework applies at the root'
  );
}

/**
 * The shape the workspace packages already resolved for *framework*, when they
 * agree on one. Null when no package declares it, or when they disagree --
 * either way the caller falls back to the root-only probe rather than picking
 * a winner out of a tie (#504).
 */
function workspaceShapeForFramework(
  ws: WorkspaceInfo | null,
  framework: string,
): string | null {
  if (ws === null) return null;
  const shapes = new Set(
    ws.findings.filter((f) => f.framework === framework).map((f) => f.shape),
  );
  return shapes.size === 1 ? [...shapes][0]! : null;
}

/**
 * The shape implied by an explicit `--framework` override (#504 (2)).
 *
 * Reuses the probe table so the override resolves exactly the shape a matching
 * config file would have, including the playwright api-vs-UI refinement.
 * Returns null for a framework no probe knows, so the caller keeps whatever
 * shape detection produced rather than overwriting it with a guess.
 */
function shapeForFrameworkOverride(
  framework: string,
  root: string,
): string | null {
  // Pest has no probe row of its own: it is a refinement of phpunit's.
  const probed = framework === 'pest' ? 'phpunit' : framework;
  for (const [, candidateFramework, shape] of CONFIG_PROBES) {
    if (candidateFramework !== probed) continue;
    if (candidateFramework === 'playwright' && shape === 'e2e_ui') {
      return inferPlaywrightTestType(root);
    }
    return shape;
  }
  return null;
}

/**
 * The scalar shape a run resolves, honoring a `--framework` override.
 *
 * #504 (2): the override must resolve the shape too. Without this, shape stays
 * 'unknown' and every shape-keyed behavior downstream (overlay-skill matching,
 * `<shape>:`-prefixed workflow templates) silently no-ops, so the override
 * only half-works. An explicit `canary_shape` is a stronger statement of
 * intent than the framework name, so it still wins.
 *
 * Shared by `migrate` and `checkFreshness`: the gate must examine exactly the
 * skill set `migrate` deploys, so the two cannot resolve the override apart.
 */
function effectiveShape(
  ctx: MigrationContext,
  framework: string | null,
  projectRoot: string,
): string {
  const explicitShape = String(ctx.harness_config['canary_shape'] ?? '')
    .trim()
    .toLowerCase();
  if (!isTruthy(framework) || explicitShape !== '') return ctx.detected_shape;
  // A workspace package that already declares this framework has already had
  // its shape refined against its OWN spec files. The root-only refinement
  // cannot see them -- in the reported repo the specs live in
  // `apps/web-e2e/tests/`, so refining at the root reads zero spec files and
  // falls back to the table default (#504).
  return (
    workspaceShapeForFramework(ctx.workspace, framework as string) ??
    shapeForFrameworkOverride(framework as string, projectRoot) ??
    ctx.detected_shape
  );
}

/**
 * Return a human reason when *config* describes a skills/docs overlay (not a
 * migratable test suite), else null. Conservative: fires only when there are no
 * test `entryPoints` AND every declared layer is a docs/skills layer.
 */
function skillsDocsOverlayReason(
  config: Record<string, unknown>,
): string | null {
  if (isTruthy(config['entryPoints'])) return null;
  const layersRaw = config['layers'];
  // Python does `config.get("layers") or []` then `for layer in layers`. If
  // `layers` is a truthy non-list (e.g. a dict), Python iterates its keys --
  // none pass the isinstance(dict) check, so `names` ends up empty and the
  // result is unchanged from []. Casting a non-array to `unknown[]` and using
  // for-of would instead THROW (not iterable), crashing detect()/migrate() on a
  // malformed config Python tolerated. Only a real array yields entries.
  const layers = Array.isArray(layersRaw) ? layersRaw : [];
  const names = new Set<string>();
  for (const layer of layers) {
    if (layer !== null && typeof layer === 'object' && !Array.isArray(layer)) {
      const raw = (layer as Record<string, unknown>)['name'];
      const name = (isTruthy(raw) ? String(raw) : '').toLowerCase();
      names.add(name);
    }
  }
  names.delete('');
  const subsetOfDocSkill = [...names].every((n) =>
    _DOC_SKILL_LAYER_NAMES.has(n),
  );
  if (names.size === 0 || !subsetOfDocSkill) return null;
  const sortedNames = [...names].sort().join(', ');
  return (
    'harness.config.json and .harness/ are present, but this looks like a ' +
    'skills/docs overlay (no test entryPoints; layers are only ' +
    `${sortedNames}), not a test suite. \`canary migrate\` ` +
    'scaffolds a test suite and has nothing to migrate here.'
  );
}

/**
 * The deduplicated, sorted union of the root shape and every package's shape.
 *
 * `unknown` is excluded: it is the absence of a shape, and carrying it into a
 * union that drives deployment would let "we could not tell" masquerade as a
 * detected shape. An empty array therefore means nothing was detected (#504).
 */
function unionShapes(rootShape: string, ws: WorkspaceInfo | null): string[] {
  const shapes = new Set<string>();
  if (rootShape !== 'unknown' && rootShape !== '') shapes.add(rootShape);
  for (const f of ws?.findings ?? []) {
    if (f.shape !== 'unknown' && f.shape !== '') shapes.add(f.shape);
  }
  return [...shapes].sort();
}

// ---------------------------------------------------------------------------
// Data model
// ---------------------------------------------------------------------------

export interface MigrationContextInit {
  project_root: string;
  is_harness_project: boolean;
  harness_config?: Record<string, unknown>;
  detected_framework?: string | null;
  detected_shape?: string;
  detection_source?: string;
  detection_confidence?: string;
  config_warnings?: string[];
  not_test_project_reason?: string | null;
  workspace?: WorkspaceInfo | null;
  shapes?: string[];
}

export class MigrationContext {
  project_root: string;
  is_harness_project: boolean;
  harness_config: Record<string, unknown>;
  detected_framework: string | null;
  detected_shape: string;
  detection_source: string;
  /** "config" | "content" | "language" | "none" */
  detection_confidence: string;
  config_warnings: string[];
  not_test_project_reason: string | null;
  /**
   * Declared workspace topology, or null for a single-package repo.
   *
   * Null is the back-compatibility guarantee -- a repo that declares no
   * workspace never enters the plural path (#504 part 1).
   */
  workspace: WorkspaceInfo | null;
  /**
   * Every shape detected anywhere, deduplicated and sorted.
   *
   * Populated but not yet read: plural deployment is Milestone 2. Landing the
   * data first keeps this change reviewable as "detection got richer, nothing
   * else moved" (#504 part 1).
   */
  shapes: string[];

  constructor(init: MigrationContextInit) {
    this.project_root = init.project_root;
    this.is_harness_project = init.is_harness_project;
    this.harness_config = init.harness_config ?? {};
    this.detected_framework = init.detected_framework ?? null;
    this.detected_shape = init.detected_shape ?? 'unknown';
    this.detection_source = init.detection_source ?? 'none';
    this.detection_confidence = init.detection_confidence ?? 'none';
    this.config_warnings = init.config_warnings ?? [];
    this.not_test_project_reason = init.not_test_project_reason ?? null;
    this.workspace = init.workspace ?? null;
    this.shapes = init.shapes ?? [];
  }
}

export class SkillDeployResult {
  skill_name: string;
  /** "copied" | "updated" | "skipped" | "dry_run" */
  status: string;
  note: string;

  constructor(skill_name: string, status: string, note = '') {
    this.skill_name = skill_name;
    this.status = status;
    this.note = note;
  }
}

/**
 * The outcome of installing one declared workflow template (#459).
 *
 * `status` is one of:
 *   - `installed` -- the target had no such workflow; it was written
 *   - `skipped`   -- byte-identical to the template; nothing to do
 *   - `outdated`  -- differs, but is unmodified since canary installed it, so
 *                    the overlay simply moved on (a template fix is waiting)
 *   - `conflict`  -- differs and was edited locally / has unknown provenance
 *   - `updated`   -- differed and `--force` replaced it
 *   - `dry_run`   -- what an `--apply` run would have done
 *   - `missing`   -- the overlay declares a template it does not ship
 *   - `invalid`   -- the declared path escapes the skill directory (refused)
 *   - `withheld`  -- the declaring skill was skipped as locally edited, so its
 *                    templates were not installed either (#667)
 *   - `collision` -- two different overlay templates claim this one filename,
 *                    so neither is installed (#1008). Only `--check` produces
 *                    it; `migrate` aborts instead (#1102)
 *
 * `outdated`, `conflict`, `withheld`, and `collision` are REPORTS. None ever
 * writes. `collision` is the only one that reaches the freshness verdict --
 * see {@link FreshnessReport.collisions} for why.
 */
export class WorkflowInstallResult {
  /** File name under `.github/workflows/`. */
  workflow: string;
  skill_name: string;
  status: string;
  detail: string;

  constructor(
    workflow: string,
    skill_name: string,
    status: string,
    detail = '',
  ) {
    this.workflow = workflow;
    this.skill_name = skill_name;
    this.status = status;
    this.detail = detail;
  }

  to_dict(): Record<string, unknown> {
    return {
      workflow: this.workflow,
      skill_name: this.skill_name,
      status: this.status,
      detail: this.detail,
    };
  }
}

export class SkillFreshnessResult {
  skill_name: string;
  dir_name: string;
  /** "current" | "stale" | "missing" | "local_edit" | "refused" (#1972) */
  status: string;
  detail: string;

  constructor(
    skill_name: string,
    dir_name: string,
    status: string,
    detail = '',
  ) {
    this.skill_name = skill_name;
    this.dir_name = dir_name;
    this.status = status;
    this.detail = detail;
  }
}

export class FreshnessReport {
  shape: string;
  overlay_path: string | null;
  results: SkillFreshnessResult[];
  /**
   * What a workflow install WOULD do (#459) -- informational only.
   *
   * Deliberately excluded from `has_drift` / `has_local_edits` / `exit_code`:
   * the freshness gate speaks for overlay-owned skills, and a consumer's
   * `.github/workflows/` is not overlay-owned. Failing CI because someone
   * hand-tuned their own workflow, or has not adopted one at all, would be
   * nagging about something canary has no claim over.
   */
  workflows: WorkflowInstallResult[];
  /**
   * Every shape the gate actually resolved -- the set `migrate` deploys for
   * (#504 part 1). The scalar `shape` above stays, because the `--check --json`
   * payload is documented and consumers read it; `shapes` is additive.
   *
   * A mixed monorepo collapses `shape` to `unknown` while `shapes` still names
   * both, so the two disagree by design rather than by accident.
   */
  shapes: string[];

  constructor(
    shape: string,
    overlay_path: string | null = null,
    results: SkillFreshnessResult[] = [],
    workflows: WorkflowInstallResult[] = [],
    shapes: string[] = [],
  ) {
    this.shape = shape;
    this.overlay_path = overlay_path;
    this.results = results;
    this.workflows = workflows;
    this.shapes = shapes;
  }

  get stale(): SkillFreshnessResult[] {
    return this.results.filter(
      (r) => r.status === 'stale' || r.status === 'missing',
    );
  }

  get local_edits(): SkillFreshnessResult[] {
    return this.results.filter((r) => r.status === 'local_edit');
  }

  get has_drift(): boolean {
    return this.stale.length > 0;
  }

  /**
   * Overlay skills `migrate` will not vendor: undeclared core overrides
   * (#1972). Never "in sync" -- the overlay ships something the target
   * cannot carry until the overlay declares `overrides:` or renames it.
   */
  get refused(): SkillFreshnessResult[] {
    return this.results.filter((r) => r.status === 'refused');
  }

  get has_local_edits(): boolean {
    return this.local_edits.length > 0;
  }

  /**
   * Workflow rows whose templates cannot all be installed (#1102).
   *
   * This is the ONE workflow status that reaches the verdict, and the
   * exclusion documented on {@link workflows} does not cover it. That
   * exclusion exists so canary never fails a consumer's build over a workflow
   * the consumer owns and edited. A collision is the opposite: two overlay
   * templates claim one filename, which is canary's own defect, and the
   * consumer cannot fix it by editing anything of theirs.
   *
   * Reported rather than thrown, so `--check` stays a read-only gate that
   * returns a verdict instead of an exception. `migrate --dry-run`/`--apply`
   * still abort (#1008).
   */
  get collisions(): WorkflowInstallResult[] {
    return this.workflows.filter((w) => w.status === 'collision');
  }

  get has_collisions(): boolean {
    return this.collisions.length > 0;
  }

  get in_sync(): boolean {
    return (
      !this.has_drift &&
      !this.has_local_edits &&
      !this.has_collisions &&
      this.refused.length === 0
    );
  }

  /**
   * The freshness gate as a {@link GateResult}: denominator = skills
   * verified, findings = drift + local edits. Feeds the shared abstention
   * helper (#508) so "verified zero skills" can never render as a pass.
   */
  private gateResult(): GateResult<SkillFreshnessResult> {
    return {
      checked: this.results.length,
      findings: [...this.stale, ...this.local_edits, ...this.refused],
    };
  }

  /**
   * A gate that verified zero skills has abstained, not passed (#503): the
   * shape matched nothing, so nothing was checked and "in sync" would be a
   * silent false pass -- the #456 class. Reported as its own exit code and
   * flagged in every output surface. Delegates to the shared helper (#508).
   */
  get abstained(): boolean {
    return gateOutcome(this.gateResult(), 'gate').abstained;
  }

  /**
   * 0 in sync, 1 drift or overlay collision, 2 local edits (safety refusal
   * wins), 3 abstained. The abstention path comes from the shared helper; the
   * 1/2 mapping is this surface's own contract (local edits outrank drift).
   *
   * A collision is checked BEFORE abstention on purpose (#1102). Abstention
   * means the gate examined nothing, so "in sync" would be a false pass -- but
   * a collision is a concrete finding, so reporting "abstained" while holding
   * one would understate a defect the gate actually found. No new exit code:
   * consumers already parse 0/1/2/3, and a collision is drift in the overlay.
   */
  exit_code(): number {
    if (this.has_collisions || this.refused.length > 0) return 1;
    if (this.abstained) return EXIT_ABSTAINED;
    if (this.has_local_edits) return 2;
    if (this.has_drift) return 1;
    return 0;
  }

  to_dict(): Record<string, unknown> {
    return {
      shape: this.shape,
      shapes: this.shapes,
      overlay_path: this.overlay_path,
      in_sync: this.in_sync,
      has_drift: this.has_drift,
      has_local_edits: this.has_local_edits,
      checked: this.results.length,
      abstained: this.abstained,
      exit_code: this.exit_code(),
      skills: this.results.map((r) => ({
        skill_name: r.skill_name,
        dir_name: r.dir_name,
        status: r.status,
        detail: r.detail,
      })),
      workflows: this.workflows.map((r) => r.to_dict()),
    };
  }

  to_markdown(view: MarkdownView): string {
    const lines: string[] = [
      '# Overlay Freshness',
      '',
      `**Shape:** ${view.code(this.shape)}`,
      '',
    ];
    // A workspace repo resolves several shapes at once; naming only the scalar
    // would tell a reader `unknown` while the gate checked two shapes (#504).
    if (this.shapes.length > 1) {
      lines.push(
        `**Shapes checked:** ${this.shapes.map((s) => view.code(s)).join(', ')}`,
        '',
      );
    }
    if (this.results.length === 0) {
      lines.push(
        ...zeroSkillAbstention(
          this.shapes,
          'the gate verified zero skills',
          view,
        ),
      );
      lines.push(...workflowMarkdown(this.workflows, false, view));
      return lines.join('\n');
    }

    if (this.in_sync) {
      lines.push(
        `${CHECK} In sync ${EMDASH} every deployed overlay skill is current.`,
        '',
      );
    }

    const stale = this.results.filter((r) => r.status === 'stale');
    const missing = this.results.filter((r) => r.status === 'missing');
    const edits = this.local_edits;

    lines.push(...refusedMarkdown(this.refused, view));
    if (missing.length > 0) {
      lines.push('## Missing (overlay ships, target does not carry)', '');
      lines.push(...missing.map((r) => `- ${view.code(r.skill_name)}`), '');
    }
    if (stale.length > 0) {
      lines.push('## Stale (overlay has a newer version)', '');
      lines.push(
        ...stale.map(
          (r) =>
            `- ${view.code(r.skill_name)} ${EMDASH} ${view.prose(r.detail)}`,
        ),
        '',
      );
    }
    if (edits.length > 0) {
      lines.push(
        `## ${WARN} Local edits (refused ${EMDASH} one-way ownership)`,
        '',
      );
      lines.push(
        ...edits.map(
          (r) =>
            `- ${view.code(r.skill_name)} ${EMDASH} ${view.prose(r.detail)}`,
        ),
        '',
      );
    }

    if (this.has_drift && !this.has_local_edits) {
      lines.push(
        'Run `canary migrate --from <overlay> --apply` to refresh.',
        '',
      );
    } else if (this.has_local_edits) {
      lines.push(
        'Deployed skills are owned by the overlay. Reconcile the local ' +
          'edits above (revert them, or upstream them into the overlay) ' +
          'before the freshness gate can pass.',
        '',
      );
    }
    lines.push(...workflowMarkdown(this.workflows, false, view));
    return lines.join('\n');
  }
}

/**
 * How a report shows repository text (#1966, #2015): `code` makes a value an
 * inert Markdown code span (a fence longer than any backtick run, one line,
 * nothing hidden), `prose` inert running text. Pass core/md-code.ts's
 * `MARKDOWN_VIEW`. Injected rather than imported so this module takes no
 * 16th import, and required, so no caller renders raw text by omission.
 */
export interface MarkdownView {
  code(value: string): string;
  prose(value: string): string;
}

/**
 * A manual follow-up (#2035): canary's own sentence, or a composer that takes
 * the view, so each repository value in it (a package directory, a framework,
 * a nested config path) is rendered when the view is applied, never before.
 */
type Followup = string | ((view: MarkdownView) => string);

/**
 * The view for the data surfaces only: `--json` and the MCP `migrate` tool
 * read `manual_followups` as plain strings, values as-is inside backticks,
 * exactly as before #2035. JSON is data, so whoever renders it neutralises
 * it. Never a Markdown view: `to_markdown` always takes the caller's.
 */
const DATA_VIEW: MarkdownView = { code: (v) => `\`${v}\``, prose: (v) => v };

/** `--apply`'s lines for overlay skills it would not vendor (#1972). */
function refusedDeployLines(
  deployed: SkillDeployResult[],
  view: MarkdownView,
): string[] {
  return deployed
    .filter((d) => d.status === 'refused')
    .map(
      (r) =>
        `- ${view.code(r.skill_name)} ${EMDASH} not deployed: ${view.prose(r.note)}`,
    );
}

/** `--check`'s section for overlay skills it will not vendor (#1972). */
function refusedMarkdown(
  refused: SkillFreshnessResult[],
  view: MarkdownView,
): string[] {
  if (refused.length === 0) return [];
  return [
    '## Refused (undeclared core override, #1972)',
    '',
    ...refused.map(
      (r) => `- ${view.code(r.skill_name)} ${EMDASH} ${view.prose(r.detail)}`,
    ),
    '',
  ];
}

/**
 * The zero-overlay-skill abstention block shared by `--check` (#503) and
 * `--apply` (#1207): the same denominator (overlay skills matching the
 * resolved shapes) and the same verdict, so the two modes can never disagree
 * about one tree. *what* names the surface's own zero ("the gate verified zero
 * skills" / "this apply deployed zero overlay skills").
 */
function zeroSkillAbstention(
  shapes: string[],
  what: string,
  view: MarkdownView,
): string[] {
  const lines = [
    "_No overlay skills match this project's shape._",
    '',
    `${WARN} **Abstained** ${EMDASH} ${what}, so this is not a pass.`,
    '',
  ];
  if (shapes.length === 0) {
    lines.push(
      'The shape could not be detected. Set `canary_shape` in',
      '`.canary/company.json` or pass `--framework <name>`.',
      '',
    );
  } else {
    const covered = shapes.map((s) => view.code(s)).join(', ');
    lines.push(
      `The overlay ships no skills with \`deploy_to\` covering ${covered}.`,
      "Check the overlay's `deploy_to` lists or the resolved `canary_shape`.",
      '',
    );
  }
  return lines;
}

/**
 * Render the workflow-install section shared by both reports.
 *
 * The closing note is not decoration: it is the only place a consumer is told
 * that a reported difference will never be applied behind their back, and how
 * to opt in when they do want the overlay's version.
 */
function workflowMarkdown(
  results: WorkflowInstallResult[],
  dryRun: boolean,
  view: MarkdownView,
): string[] {
  if (results.length === 0) return [];
  const heading = dryRun
    ? '## Workflows (would install into `.github/workflows/`)'
    : '## Workflows (`.github/workflows/`)';
  const lines: string[] = [heading, ''];
  // Every result carries a detail; the status alone would not tell a consumer
  // which file was touched or what to do next.
  for (const r of results) {
    lines.push(`- ${view.code(r.workflow)} ${EMDASH} ${view.prose(r.detail)}`);
  }
  lines.push('');
  if (results.some((r) => r.status === 'conflict' || r.status === 'outdated')) {
    lines.push(
      `${WARN} Your CI is yours: canary never overwrites a workflow that ` +
        'differs from the template. Re-run with `--force` to take the ' +
        "overlay's version.",
      '',
    );
  }
  // #667: a withheld install is the one line that says why a template the
  // overlay declares is absent from the target -- without it, the section
  // simply omits the file and reads as though it were never declared.
  if (results.some((r) => r.status === 'withheld')) {
    lines.push(
      `${WARN} Templates declared by a skill with local edits were withheld: ` +
        'the skill itself was skipped, so its workflows were not installed ' +
        'either. Revert the local edits, or re-run with `--force`.',
      '',
    );
  }
  return lines;
}

export interface MigrationReportInit {
  framework: string;
  shape: string;
  dry_run: boolean;
  detection_source?: string;
  detection_confidence?: string;
  created_files?: string[];
  created_dirs?: string[];
  skipped_configs?: string[];
  preserved_files?: string[];
  would_create?: string[];
  existing_suites?: ExistingSuite[];
  manual_followups?: Followup[];
  deployed_skills?: SkillDeployResult[];
  installed_workflows?: WorkflowInstallResult[];
  config_warnings?: string[];
  workspace?: WorkspaceInfo | null;
  shapes?: string[];
  overlay_path?: string | null;
}

export class MigrationReport {
  framework: string;
  shape: string;
  dry_run: boolean;
  detection_source: string;
  detection_confidence: string;
  created_files: string[];
  created_dirs: string[];
  skipped_configs: string[];
  preserved_files: string[];
  would_create: string[];
  /** Suites already present in workspace packages (#504 (3)). */
  existing_suites: ExistingSuite[];
  private readonly followups: Followup[];
  deployed_skills: SkillDeployResult[];
  installed_workflows: WorkflowInstallResult[];
  config_warnings: string[];
  /** Declared workspace topology, or null for a single-package repo (#504). */
  workspace: WorkspaceInfo | null;
  /** Every detected shape, deduplicated and sorted; unread until Milestone 2. */
  shapes: string[];
  /** The overlay this run deployed from, or null when none was given (#1207). */
  overlay_path: string | null;

  constructor(init: MigrationReportInit) {
    this.framework = init.framework;
    this.shape = init.shape;
    this.dry_run = init.dry_run;
    this.detection_source = init.detection_source ?? '';
    this.detection_confidence = init.detection_confidence ?? '';
    this.created_files = init.created_files ?? [];
    this.created_dirs = init.created_dirs ?? [];
    this.skipped_configs = init.skipped_configs ?? [];
    this.preserved_files = init.preserved_files ?? [];
    this.would_create = init.would_create ?? [];
    this.existing_suites = init.existing_suites ?? [];
    this.followups = init.manual_followups ?? [];
    this.deployed_skills = init.deployed_skills ?? [];
    this.installed_workflows = init.installed_workflows ?? [];
    this.config_warnings = init.config_warnings ?? [];
    this.workspace = init.workspace ?? null;
    this.shapes = init.shapes ?? [];
    this.overlay_path = init.overlay_path ?? null;
  }

  /** The follow-ups as plain strings for `--json` and MCP (#2035). */
  get manual_followups(): string[] {
    return this.followupLines(DATA_VIEW);
  }

  /** Each follow-up composed with *view*: its values rendered only now. */
  private followupLines(view: MarkdownView): string[] {
    return this.followups.map((f) => (typeof f === 'string' ? f : f(view)));
  }

  /**
   * An `--apply` that deployed zero overlay skills from a given overlay has
   * abstained, not succeeded (#1207). Mirrors `--check` (#503) exactly: the
   * denominator is every overlay skill matching the resolved shapes -- copied,
   * refreshed, or skipped as current/locally edited all count, as `--check`
   * counts current and local-edit rows -- so a tree `--check` abstains on is
   * a tree `--apply` abstains on.
   *
   * Scoped to an apply WITH an overlay. A dry run keeps its advisory zero
   * (#504), and an overlay-less apply is the scaffold-only mode, whose
   * success is the config files it writes, not skills. An unknown framework is
   * deliberately not part of the rule: `--check` does not consult it, and a
   * detection miss must not block deployment (#295) -- a repo that deployed
   * skills under `unknown` did adopt.
   */
  get abstained(): boolean {
    if (this.dry_run || this.overlay_path === null) return false;
    return gateOutcome(
      { checked: this.deployed_skills.length, findings: [] },
      'gate',
    ).abstained;
  }

  /**
   * The abstention block, or nothing. Printed whether or not follow-ups exist
   * (#1207): an unknown framework always has follow-ups, and that is exactly
   * the repo where a silent zero-skill apply hid.
   */
  private abstentionLines(view: MarkdownView): string[] {
    if (!this.abstained) return [];
    return [
      '## Status',
      '',
      ...zeroSkillAbstention(
        this.shapes,
        'this apply deployed zero overlay skills',
        view,
      ),
    ];
  }

  /** 0 applied (or dry run), 3 abstained -- the reserved code (ADR 0009). */
  exit_code(): number {
    return this.abstained ? EXIT_ABSTAINED : 0;
  }

  /**
   * What the workspace walk actually covered, stated with its denominator.
   *
   * Emitted only when a workspace was declared, so single-package output is
   * untouched. Saying "0 packages carry a test config" is a different claim
   * from saying nothing at all, which reads as "there was nothing to find"
   * (#504 part 1, criteria 4 and 5).
   */
  private workspaceNotes(view: MarkdownView): string[] {
    const ws = this.workspace;
    if (ws === null) return [];
    const notes: string[] = [];
    if (ws.globs.length > 0 && ws.scanned === 0) {
      const g = ws.globs.length === 1 ? '1 glob' : `${ws.globs.length} globs`;
      notes.push(`Declared ${g}, matched 0 packages.`);
    } else if (ws.scanned > 0 && ws.findings.length === 0) {
      const p = ws.scanned === 1 ? '1 package' : `${ws.scanned} packages`;
      notes.push(`${p} scanned, none carries a recognizable test config.`);
    } else if (ws.findings.length > 0) {
      // The other half of the denominator: what the walk *did* observe. The
      // scalar above collapses disagreeing packages to `unknown`, so without
      // these lines a repo with two real suites reads as a repo with none
      // (#504 part 1).
      const withFindings = packagesWithFindings(ws);
      const p = ws.scanned === 1 ? '1 package' : `${ws.scanned} packages`;
      notes.push(
        `${ws.manager} workspace ${EMDASH} ${p} scanned, ` +
          `${withFindings} carrying a test config.`,
      );
      for (const f of ws.findings) {
        notes.push(
          `${view.code(`${f.dir}/`)} ${EMDASH} ${view.code(f.framework)} / ` +
            `${view.code(f.shape)} (${view.code(f.source)})`,
        );
      }
    }
    for (const dir of ws.unreadable) {
      notes.push(
        `${view.code(`${dir}/`)} could not be read and was not scanned.`,
      );
    }
    return notes;
  }

  /**
   * Why a dry run proposes nothing. Three different situations reach this
   * line and they are not interchangeable: a suite already exists for this
   * framework, the workspace packages disagree so no root framework applies,
   * or the project genuinely carries everything already. Rendering the third
   * sentence for the second case tells a monorepo with no Canary config that
   * it has all of it (#504 parts 1 and 3).
   */
  private nothingToCreateNote(view: MarkdownView): string {
    if (this.existing_suites.length > 0) {
      const names = this.existing_suites.map((s) => view.code(`${s.dir}/`));
      return (
        `_Nothing ${EMDASH} ${names.join(', ')} already ` +
        `carries a ${view.code(this.framework)} suite. To scaffold a second one, ` +
        're-run `canary migrate` from inside that package._'
      );
    }
    const ws = this.workspace;
    if (this.framework === 'unknown' && ws !== null && ws.findings.length > 0) {
      return (
        `_Nothing ${EMDASH} this workspace's packages declare more than ` +
        `one framework: ${namedWorkspaceSuites(ws, view)}. Re-run ` +
        '`canary migrate` from inside a package, or pass ' +
        '`--framework <name>` to pick one._'
      );
    }
    return (
      '_Nothing new ' +
      EMDASH +
      ' project already has all Canary config files._'
    );
  }

  /**
   * The dry run's denominator (#504): config files that would be created,
   * skills that would deploy, workflows that would install. Zero means the
   * dry run has nothing to apply -- an advisory abstention, not a
   * completed migration.
   */
  get would_migrate_count(): number {
    return (
      this.would_create.length +
      this.deployed_skills.filter((r) => r.status === 'dry_run').length +
      this.installed_workflows.filter((r) => r.status === 'dry_run').length
    );
  }

  to_markdown(view: MarkdownView): string {
    const lines: string[] = ['# Canary Migration Report', ''];
    if (this.dry_run) {
      lines.push(
        '> **Dry run** ' +
          EMDASH +
          ' no files were written. Re-run with `--apply` to migrate.',
        '',
      );
    }

    if (this.config_warnings.length > 0) {
      lines.push(`## ${WARN} Config Warnings`, '');
      for (const w of this.config_warnings) lines.push(`- ${view.prose(w)}`);
      lines.push('');
    }

    lines.push(
      `**Framework:** ${view.code(this.framework)}`,
      `**Shape:** ${view.code(this.shape)}`,
    );

    if (
      isTruthy(this.detection_source) &&
      this.detection_source !== 'none' &&
      this.detection_source !== ''
    ) {
      const confidenceLabel =
        (
          {
            config: `high ${EMDASH} dedicated config file`,
            content: `medium ${EMDASH} file content / dependency scan`,
            language: `low ${EMDASH} harness.config.json language fallback`,
            override: `high ${EMDASH} explicit \`--framework\` flag`,
          } as Record<string, string>
        )[this.detection_confidence] ?? view.prose(this.detection_confidence);
      lines.push(
        `**Detected from:** ${view.code(this.detection_source)}`,
        `**Confidence:** ${confidenceLabel}`,
      );
    }

    lines.push('');

    const wsNotes = this.workspaceNotes(view);
    if (wsNotes.length > 0) {
      lines.push('## Workspace', '');
      for (const n of wsNotes) lines.push(`- ${n}`);
      lines.push('');
    }

    // #504 (3): name what was found before saying what would happen, so the
    // empty "Would Create" below reads as a decision rather than a shrug.
    if (this.existing_suites.length > 0) {
      lines.push('## Existing Suites Found', '');
      for (const s of this.existing_suites) {
        const tests =
          s.test_count === 1 ? '1 test file' : `${s.test_count} test files`;
        lines.push(
          `- ${view.code(`${s.dir}/`)} ${EMDASH} ${view.code(s.config)} (${tests})`,
        );
      }
      lines.push('');
    }

    if (this.dry_run) {
      if (this.preserved_files.length > 0) {
        lines.push('## Existing Tests (will be preserved)', '');
        for (const f of this.preserved_files) lines.push(`- ${view.code(f)}`);
        lines.push('');
      }

      lines.push('## Would Create', '');
      if (this.would_create.length > 0) {
        for (const f of this.would_create) lines.push(`- ${view.code(f)}`);
      } else {
        lines.push(this.nothingToCreateNote(view));
      }
      lines.push('');

      if (this.skipped_configs.length > 0) {
        lines.push('## Already Present (will not be touched)', '');
        for (const f of this.skipped_configs) lines.push(`- ${view.code(f)}`);
        lines.push('');
      }
    } else {
      if (this.created_files.length > 0) {
        lines.push('## Created Files', '');
        for (const f of this.created_files) lines.push(`- ${view.code(f)}`);
        lines.push('');
      }

      if (this.created_dirs.length > 0) {
        lines.push('## Created Directories', '');
        for (const d of this.created_dirs)
          lines.push(`- ${view.code(`${d}/`)}`);
        lines.push('');
      }

      if (this.skipped_configs.length > 0) {
        lines.push('## Skipped (already exist)', '');
        for (const f of this.skipped_configs) {
          lines.push(`- ${view.code(f)} ${EMDASH} preserved as-is`);
        }
        lines.push('');
      }

      if (this.preserved_files.length > 0) {
        lines.push('## Existing Tests Preserved', '');
        for (const f of this.preserved_files) lines.push(`- ${view.code(f)}`);
        lines.push('');
      }
    }

    if (this.deployed_skills.length > 0) {
      const copied = this.deployed_skills.filter(
        (r) =>
          r.status === 'copied' ||
          r.status === 'dry_run' ||
          r.status === 'updated',
      );
      const skipped = this.deployed_skills.filter(
        (r) => r.status === 'skipped',
      );
      const section = this.dry_run
        ? '## Skills (would deploy)'
        : '## Skills Deployed';
      lines.push(section, '');
      for (const r of copied) {
        const prefix = r.status === 'dry_run' ? '(dry run) ' : '';
        const verb = r.status === 'updated' ? 'refreshed in' : 'copied to';
        lines.push(
          `- ${view.code(r.skill_name)} ${EMDASH} ${prefix}${verb} \`.canary/skills/\``,
        );
      }
      for (const r of skipped) {
        lines.push(
          `- ${view.code(r.skill_name)} ${EMDASH} skipped (${view.prose(r.note)})`,
        );
      }
      lines.push(...refusedDeployLines(this.deployed_skills, view));
      lines.push('');
    }

    lines.push(
      ...workflowMarkdown(this.installed_workflows, this.dry_run, view),
    );

    lines.push(...this.abstentionLines(view));

    if (this.followups.length > 0) {
      lines.push('## Manual Follow-ups Required', '');
      for (const item of this.followupLines(view)) lines.push(`- ${item}`);
      lines.push('');
    } else if (this.dry_run) {
      // #504 abstention half: a dry run never completed anything. Zero
      // pending work is an advisory abstention (D3) -- gateOutcome is the
      // only summary-line path AND the only decision point (no local
      // n === 0 arithmetic), so the refusal is structural.
      const n = this.would_migrate_count;
      const outcome = gateOutcome({ checked: n, findings: [] }, 'advisory', {
        noun: 'item(s)',
      });
      lines.push('## Status', '');
      if (outcome.abstained) {
        // Zero is zero either way, but *why* differs: an already-complete
        // project and a repo whose suite lives in a package are different
        // situations, and the generic sentence misdescribes the second.
        const why =
          this.existing_suites.length > 0
            ? 'the suite this migration would scaffold already exists in ' +
              `${this.existing_suites.map((s) => view.code(`${s.dir}/`)).join(', ')}. ` +
              'Re-run `canary migrate` from inside that package to migrate it.'
            : 'the project already carries everything this migration would ' +
              'produce. If you expected changes, check `--from <overlay>` and ' +
              'the detected framework/shape above.';
        lines.push(
          outcome.summaryLine,
          '',
          `This dry run would migrate zero item(s) ${EMDASH} ${why}`,
          '',
        );
      } else {
        lines.push(
          `Dry run ${EMDASH} would migrate ${n} item(s). ` +
            'Re-run with `--apply` to write them.',
          '',
        );
      }
    } else if (!this.abstained) {
      lines.push(
        '## Status',
        '',
        'Migration complete. Run `canary recommend "<test description>"` to verify framework detection.',
        '',
      );
    }

    return lines.join('\n');
  }
}

// ---------------------------------------------------------------------------
// Migrator
// ---------------------------------------------------------------------------

export interface MigrateOptions {
  dryRun?: boolean;
  framework?: string | null;
  overlayPath?: string | null;
  /**
   * Overwrite a `.github/workflows/` file that differs from the overlay's
   * template (#459). Off by default -- the differing case is a report.
   */
  force?: boolean;
}

export interface CheckFreshnessOptions {
  overlayPath: string | null;
  framework?: string | null;
}

/** Detects harness test-suite projects and migrates them to Canary's layout. */
export class HarnessMigrator {
  private readonly home: string;

  /**
   * `home` is a TS-only test seam (Python patches `Path.home()`), and so is
   * `agentsSkillsDir`, the bundled tier the core-override check reads (#1972).
   */
  constructor(
    home?: string,
    private readonly agentsSkillsDir?: string,
  ) {
    this.home = home ?? homedir();
  }

  detect(projectRoot: string): MigrationContext {
    const hasConfig = existsSync(join(projectRoot, 'harness.config.json'));
    const hasHarnessDir = isDir(join(projectRoot, '.harness'));
    const isHarness = hasConfig && hasHarnessDir;

    if (!isHarness) {
      return new MigrationContext({
        project_root: projectRoot,
        is_harness_project: false,
      });
    }

    const configWarnings: string[] = [];

    const [rawConfig, warning] = readJsonWithWarning(
      join(projectRoot, 'harness.config.json'),
    );
    if (isTruthy(warning)) configWarnings.push(warning as string);
    let harnessConfig: Record<string, unknown> = isTruthy(rawConfig)
      ? (rawConfig as Record<string, unknown>)
      : {};

    // Merge canary_shape from .canary/company.json so _detectFramework can honor
    // an explicit shape override. A malformed company.json warns but never blocks
    // detection.
    const canaryCompany = join(projectRoot, '.canary', 'company.json');
    const [overlay, warning2] = readJsonWithWarning(canaryCompany);
    if (isTruthy(warning2)) configWarnings.push(warning2 as string);
    if (
      isTruthy(overlay) &&
      Object.prototype.hasOwnProperty.call(overlay, 'canary_shape')
    ) {
      harnessConfig = {
        ...harnessConfig,
        canary_shape: (overlay as Record<string, unknown>)['canary_shape'],
      };
    }

    // #319 C: refuse a skills/docs overlay with a distinct reason.
    const overlayReason = skillsDocsOverlayReason(harnessConfig);
    if (overlayReason) {
      return new MigrationContext({
        project_root: projectRoot,
        is_harness_project: false,
        harness_config: harnessConfig,
        config_warnings: configWarnings,
        not_test_project_reason: overlayReason,
      });
    }

    // Detected once and threaded: `detectFramework` resolves the scalar from it
    // and the context carries it, so the package walk happens a single time.
    const workspace = detectWorkspace(
      projectRoot,
      harnessConfig,
      configWarnings,
    );
    const [framework, shape, source, confidence] = this.detectFramework(
      projectRoot,
      harnessConfig,
      workspace,
    );

    return new MigrationContext({
      project_root: projectRoot,
      is_harness_project: true,
      harness_config: harnessConfig,
      detected_framework: framework,
      detected_shape: shape,
      detection_source: source,
      detection_confidence: confidence,
      config_warnings: configWarnings,
      workspace,
      shapes: unionShapes(shape, workspace),
    });
  }

  /**
   * The usage error for a `--framework` name canary does not know, else null.
   *
   * #1416: an unknown name used to fall back to detection silently. Known
   * means a registry entry -- the test `Scaffolder` applies -- so `phpunit` and
   * `pest` stay valid overrides. Matching is
   * case-insensitive; the message echoes the name as typed.
   */
  unknownFrameworkMessage(framework: string): string | null {
    const reg = new FrameworkRegistry();
    if (reg.findByName(framework.toLowerCase()) !== null) return null;
    const names = reg.getAllFrameworks().map((f) => f.name);
    return `Unknown --framework '${framework}'. Known frameworks: ${names.join(', ')}.`;
  }

  migrate(projectRoot: string, options: MigrateOptions = {}): MigrationReport {
    const dryRun = options.dryRun ?? true;
    const framework = options.framework ?? null;
    const overlayPath = options.overlayPath ?? null;
    const force = options.force ?? false;

    const ctx = this.detect(projectRoot);
    if (!ctx.is_harness_project) {
      if (ctx.not_test_project_reason)
        throw new Error(ctx.not_test_project_reason);
      throw new Error(
        `No harness project detected at ${projectRoot}. ` +
          'Expected harness.config.json and .harness/ directory.',
      );
    }

    const effectiveFramework = isTruthy(framework)
      ? (framework as string)
      : ctx.detected_framework;
    const source = isTruthy(framework) ? 'CLI override' : ctx.detection_source;
    // #504 (2): an override is high-confidence *user intent*, not a config-file
    // find. Reporting it as 'config' rendered "high -- dedicated config file",
    // asserting evidence no probe ever gathered.
    const confidence = isTruthy(framework)
      ? 'override'
      : ctx.detection_confidence;

    const shape = effectiveShape(ctx, framework, projectRoot);
    // The set that actually drives deployment. Re-derived from the *effective*
    // scalar rather than reusing `ctx.shapes`, so a `--framework` override
    // contributes its resolved shape to the union too (#504 parts 1-2).
    const deployShapes = unionShapes(shape, ctx.workspace);
    const followups: Followup[] = [];

    if (effectiveFramework === null) {
      followups.push(
        ...unresolvedFrameworkFollowups(ctx.workspace, ctx.detection_source),
      );
      // Issue #295 point 3: a detection miss must not block skill deployment --
      // nor, for the same reason, the workflow install (#459). The guardian
      // workflow is exactly what an unrecognised repo most needs.
      const deployed = this.deploySkills(
        deployShapes,
        overlayPath,
        projectRoot,
        dryRun,
      );
      return new MigrationReport({
        framework: 'unknown',
        shape,
        dry_run: dryRun,
        detection_source: source,
        detection_confidence: confidence,
        manual_followups: followups,
        config_warnings: ctx.config_warnings,
        workspace: ctx.workspace,
        shapes: deployShapes,
        overlay_path: overlayPath,
        deployed_skills: deployed,
        installed_workflows: this.installWorkflows(
          deployShapes,
          overlayPath,
          projectRoot,
          dryRun,
          force,
        ),
      });
    }

    // A framework canary knows but cannot scaffold gets no config boilerplate.
    // Surface that loudly (which also suppresses the "Migration complete" status).
    const reg = new FrameworkRegistry();
    if (
      reg.findByName(effectiveFramework) !== null &&
      !scaffoldableFrameworks().has(effectiveFramework)
    ) {
      followups.push(
        unscaffoldedFollowup(
          effectiveFramework,
          reg.executionInfo(effectiveFramework)?.execution_command ?? null,
        ),
      );
    }

    const preserved = this.findExistingTests(projectRoot);
    // #504 (3): a workspace repo that already has a suite for this framework
    // must not be offered a second one at the root.
    const existingSuites = findWorkspaceSuites(projectRoot, effectiveFramework);
    const scaffolder = new Scaffolder();
    const deployed = this.deploySkills(
      deployShapes,
      overlayPath,
      projectRoot,
      dryRun,
    );
    // Post-copy install phase: the template bytes already landed under
    // .canary/skills/ with the skill; this puts them where Actions looks.
    const installedWorkflows = this.installWorkflows(
      deployShapes,
      overlayPath,
      projectRoot,
      dryRun,
      force,
    );

    if (dryRun) {
      const tmpl = TEMPLATES[effectiveFramework];
      const files = tmpl?.files ?? {};
      const dirs = tmpl?.dirs ?? [];
      // A suite already exists in a package: propose nothing rather than a
      // duplicate. The suites are named in the report so the zero is legible.
      const wouldCreate =
        existingSuites.length > 0
          ? []
          : [
              ...Object.keys(files).filter(
                (f) => !existsSync(join(projectRoot, f)),
              ),
              ...dirs.filter((d) => !existsSync(join(projectRoot, d))),
            ];
      const alreadyPresent = Object.keys(files).filter((f) =>
        existsSync(join(projectRoot, f)),
      );
      return new MigrationReport({
        framework: effectiveFramework,
        shape,
        dry_run: true,
        detection_source: source,
        detection_confidence: confidence,
        would_create: wouldCreate,
        skipped_configs: alreadyPresent,
        preserved_files: preserved,
        existing_suites: existingSuites,
        manual_followups: followups,
        deployed_skills: deployed,
        installed_workflows: installedWorkflows,
        config_warnings: ctx.config_warnings,
        workspace: ctx.workspace,
        shapes: deployShapes,
      });
    }

    // Same guard on the apply path: what the dry run refuses to propose, an
    // `--apply` run must refuse to write. Skills and workflows still deploy --
    // only the duplicate test-config scaffold is withheld.
    const result =
      existingSuites.length > 0
        ? { created_files: [], created_dirs: [], skipped_files: [] }
        : scaffolder.scaffold(effectiveFramework, String(projectRoot));

    return new MigrationReport({
      framework: effectiveFramework,
      shape,
      dry_run: false,
      detection_source: source,
      detection_confidence: confidence,
      existing_suites: existingSuites,
      created_files: result['created_files'] as string[],
      created_dirs: result['created_dirs'] as string[],
      skipped_configs: result['skipped_files'] as string[],
      preserved_files: preserved,
      manual_followups: followups,
      deployed_skills: deployed,
      installed_workflows: installedWorkflows,
      config_warnings: ctx.config_warnings,
      workspace: ctx.workspace,
      shapes: deployShapes,
      overlay_path: overlayPath,
    });
  }

  // -- private helpers --------------------------------------------------------

  /**
   * Return `[[SkillInfo, skillDir], ...]` for overlay skills whose `deploy_to`
   * matches **any** shape in *shapes* (or the `all` sentinel). Sources:
   * *overlayPath* first, then `~/.canary/skills/`. The first definition of a
   * name, or of a skill directory name, wins.
   *
   * *shapes* is a set, not a scalar, because a monorepo genuinely has several
   * shapes at once (#504 part 1). One pass over the overlay collects the union
   * deduplicated by name, so a skill matching two shapes is collected once and
   * the deploy manifest is read and written exactly once -- which a per-shape
   * loop would not give.
   *
   * An empty *shapes* is the old `unknown`: only `deploy_to: [all]` matches.
   */
  private collectOverlaySkills(
    shapes: string[],
    overlayPath: string | null,
  ): Array<[SkillInfo, string]> {
    const candidateRoots: string[] = [];
    if (overlayPath !== null) candidateRoots.push(overlayPath);
    const homeSkills = join(this.home, '.canary', 'skills');
    if (isDir(homeSkills)) candidateRoots.push(this.home); // registry walks up

    const reg = new SkillRegistry();
    const collected: Array<[SkillInfo, string]> = [];
    const seenNames = new Set<string>();
    const seenDirs = new Set<string>();

    for (const root of candidateRoots) {
      const overlaySkillsDir = resolveOverlaySkillsRoot(root);
      if (overlaySkillsDir === null) continue;
      let entries: string[];
      try {
        entries = readdirSync(overlaySkillsDir).sort();
      } catch {
        entries = [];
      }
      for (const name of entries) {
        const skillDir = join(overlaySkillsDir, name);
        refuseLinkedSkillDir(skillDir);
        if (!isDir(skillDir)) continue;
        const skillMd = join(skillDir, 'SKILL.md');
        if (!existsSync(skillMd)) continue;
        // Parse frontmatter directly to avoid full registry overhead.
        const info = reg.parseNested(skillMd, name, 'overlay');
        if (info === null || seenNames.has(info.name)) continue;
        if (!isTruthy(info.deploy_to)) continue;
        if (
          !shapes.some((s) => info.deploy_to.includes(s)) &&
          !info.deploy_to.includes('all')
        ) {
          continue;
        }
        // Deployment is keyed on the DIRECTORY name, so a later tier reusing
        // it under a different skill name would overwrite the earlier copy
        // as a "safe refresh". First tier wins here too.
        if (seenDirs.has(name)) continue;
        seenNames.add(info.name);
        seenDirs.add(name);
        collected.push([info, skillDir]);
      }
    }

    return collected;
  }

  /**
   * Copy skills from the overlay's `.canary/skills/` matching any of *shapes*.
   * Deployment is strictly one-way -- the overlay owns deployed files (#334).
   */
  deploySkills(
    shapes: string[],
    overlayPath: string | null,
    targetRoot: string,
    dryRun: boolean,
  ): SkillDeployResult[] {
    const results: SkillDeployResult[] = [];
    const skillsToDeploy = this.collectOverlaySkills(shapes, overlayPath);
    const refuse = new SkillRegistry(
      this.home,
      this.agentsSkillsDir,
    ).coreOverrideRefuser();

    const targetSkillsDir = join(targetRoot, '.canary', 'skills');
    const doc = readManifestDoc(targetSkillsDir);
    const manifest = doc.skills;
    let manifestDirty = false;

    for (const [info, skillDir] of skillsToDeploy) {
      // #1972: vendoring an undeclared core override would plant a copy that
      // keeps shadowing the bundled gate after the overlay is gone.
      const refusal = refuse(info);
      if (refusal !== null) {
        results.push(new SkillDeployResult(info.name, 'refused', refusal));
        continue;
      }
      const dirName = basename(skillDir);
      const dest = join(targetSkillsDir, dirName);
      const overlayHash = hashSkillDir(skillDir);

      if (existsSync(dest)) {
        const targetHash = hashSkillDir(dest);
        if (targetHash === overlayHash) {
          results.push(
            new SkillDeployResult(info.name, 'skipped', 'already current'),
          );
          if (manifest[dirName]?.hash !== overlayHash) {
            manifest[dirName] = { name: info.name, hash: overlayHash };
            manifestDirty = true;
          }
          continue;
        }
        if (isLocallyEdited(overlayHash, targetHash, manifest[dirName]?.hash)) {
          // Hand-edited (or unprovenanced) -- one-way ownership refuses to clobber.
          results.push(
            new SkillDeployResult(
              info.name,
              'skipped',
              `local edits ${EMDASH} not overwritten`,
            ),
          );
          continue;
        }
        // Untouched since deploy; overlay moved on -> safe to refresh.
        if (dryRun) {
          results.push(
            new SkillDeployResult(info.name, 'dry_run', 'would update'),
          );
          continue;
        }
        placeSkillDir(skillDir, targetRoot, dirName);
        manifest[dirName] = { name: info.name, hash: overlayHash };
        manifestDirty = true;
        results.push(new SkillDeployResult(info.name, 'updated'));
        continue;
      }

      if (dryRun) {
        results.push(new SkillDeployResult(info.name, 'dry_run'));
        continue;
      }
      placeSkillDir(skillDir, targetRoot, dirName);
      manifest[dirName] = { name: info.name, hash: overlayHash };
      manifestDirty = true;
      results.push(new SkillDeployResult(info.name, 'copied'));
    }

    if (manifestDirty && !dryRun) writeManifestDoc(targetRoot, doc);

    return results;
  }

  /**
   * Would the deploy phase skip this skill as `local_edit` (#667)?
   *
   * Answers for the CURRENT on-disk state, so it holds whether the deploy phase
   * has already run this invocation (apply) or never will (dry run / `--check`)
   * -- the workflow report then says the same thing about a skill as the skill
   * report does.
   */
  private skillWasSkipped(
    skillDir: string,
    targetSkillsDir: string,
    manifest: Manifest,
  ): boolean {
    const dirName = basename(skillDir);
    const dest = join(targetSkillsDir, dirName);
    if (!existsSync(dest)) return false;
    return isLocallyEdited(
      hashSkillDir(skillDir),
      hashSkillDir(dest),
      manifest[dirName]?.hash,
    );
  }

  /**
   * Install the workflow templates the shape-matching overlay skills declare
   * into the target's `.github/workflows/` (#459).
   *
   * This runs AFTER the skill copy and is a distinct phase, not an extension of
   * it: the bytes already arrive (whole skill dirs are copied, templates
   * included) -- what was missing is putting them where GitHub Actions looks.
   *
   * **Ownership deliberately differs from `deploySkills`.** Deployed skills are
   * owned one-way by the overlay (#334); a consumer's CI is NOT. Absent ->
   * write. Byte-identical -> no-op. Different -> report and leave alone, always,
   * whatever the provenance. `force` is the deliberate escape hatch. Clobbering
   * a hand-tuned workflow -- or nagging that it is "stale" via an exit code --
   * would be a worse failure than the partial adoption this fixes.
   *
   * **The skill's own protection extends here (#667).** A skill the deploy
   * phase skips as `local_edit` installs nothing: it is reported `withheld`
   * with the reason and no bytes are written. Otherwise a run could announce
   * "skipped -- local edits, not overwritten" while writing that same skill's
   * files to `.github/workflows/` anyway, which is how a consumer who
   * deliberately de-listed a template got it reinstated on every sync. The
   * de-listing lives in the consumer's SKILL.md, and the install list is read
   * from the OVERLAY copy -- so withholding is also the only way that edit can
   * mean anything.
   *
   * Shape selection reuses the same resolved shape set that drives `deploy_to`
   * matching: skills are gated by {@link collectOverlaySkills}, and an entry may
   * additionally carry a `<shape>:` prefix to pick a variant. A prefixed entry
   * installs when its shape is anywhere in *shapes* (#504 part 1) -- a monorepo
   * carrying both an e2e and a unit package wants both variants, and matching
   * only the scalar would silently install neither once the scalar collapses to
   * `unknown`.
   */
  installWorkflows(
    shapes: string[],
    overlayPath: string | null,
    targetRoot: string,
    dryRun: boolean,
    force = false,
    onCollision: 'throw' | 'report' = 'throw',
  ): WorkflowInstallResult[] {
    const results: WorkflowInstallResult[] = [];
    const skills = this.collectOverlaySkills(shapes, overlayPath);
    const targetSkillsDir = join(targetRoot, '.canary', 'skills');
    const doc = readManifestDoc(targetSkillsDir);
    const workflowsDir = join(targetRoot, '.github', 'workflows');
    let manifestDirty = false;
    // #1008: refuse a colliding overlay before anything is written, so a dry
    // run and an --apply reach the same verdict and no half-installed
    // `.github/workflows/` is left behind.
    //
    // #1102: `--check` is a REPORTING gate, not a preview of apply, so it opts
    // into `report`: a collision becomes a `collision` row instead of throwing
    // an exception out of a read-only command. `migrate --dry-run` keeps
    // `throw`, because it must faithfully preview what `--apply` does.
    const collisions = findWorkflowCollisions(skills, shapes);
    const collided = new Set<string>();
    if (collisions.length > 0) {
      if (onCollision === 'throw')
        throw new Error(collisionMessage(collisions[0]!));
      for (const c of collisions) {
        collided.add(c.name);
        results.push(
          new WorkflowInstallResult(
            c.name,
            // Two skills may be implicated; the detail names both sources.
            '(overlay)',
            'collision',
            collisionMessage(c),
          ),
        );
      }
    }
    // Every basename that survived the pre-pass is backed by exactly one
    // source, so a repeat here is the SAME template declared under a second
    // shape: install it once and say nothing.
    const installed = new Set<string>();
    const refuse = new SkillRegistry(
      this.home,
      this.agentsSkillsDir,
    ).coreOverrideRefuser();

    for (const [info, skillDir] of skills) {
      // #1972: a skill `migrate` will not vendor does not get to vendor its
      // workflows either; `--force` does not lift this, it is not a local edit.
      const refusal = refuse(info);
      if (refusal !== null) {
        results.push(
          new WorkflowInstallResult('(all)', info.name, 'withheld', refusal),
        );
        continue;
      }
      const { entries, version } = readWorkflowDeclaration(info.path);
      // Hashing a skill directory is not free, so only skills that actually
      // declare templates pay for the local-edit lookup.
      const skillWithheld =
        !force &&
        entries.length > 0 &&
        this.skillWasSkipped(skillDir, targetSkillsDir, doc.skills);
      for (const entry of entries) {
        const [wantShape, rel] = parseWorkflowEntry(entry);
        if (!workflowEntryApplies(wantShape, shapes)) continue;

        const src = resolveTemplatePath(skillDir, rel);
        if (src === null) {
          results.push(
            new WorkflowInstallResult(
              basename(rel),
              info.name,
              'invalid',
              `declared template '${rel}' resolves outside the skill directory ` +
                `${EMDASH} refused`,
            ),
          );
          continue;
        }
        if (!isFile(src)) {
          results.push(
            new WorkflowInstallResult(
              basename(rel),
              info.name,
              'missing',
              `the overlay declares '${rel}' but does not ship it`,
            ),
          );
          continue;
        }
        // Report mode only: a colliding filename has no correct content, so it
        // is reported once above and never installed. Without this the loop
        // would still pick the first variant -- the coin flip the collision
        // check exists to prevent.
        if (collided.has(basename(src))) continue;

        const name = basename(src);
        if (installed.has(name)) continue;
        installed.add(name);
        const dest = join(workflowsDir, name);
        const templateBytes = readFileSync(src);
        const templateHash = sha256(templateBytes);
        const record = (): void => {
          doc.workflows[name] = {
            skill: info.name,
            template: rel,
            version,
            hash: templateHash,
          };
          manifestDirty = true;
        };
        const install = (): void => {
          // CWE-59: a planted `.github` / `workflows` / `<name>.yml` link
          // would carry these bytes outside the target. Refused by name.
          refuseSymlinkBelow(targetRoot, join('.github', 'workflows', name));
          mkdirSync(workflowsDir, { recursive: true });
          writeFileNoFollow(dest, templateBytes);
          record();
        };
        const push = (status: string, detail: string): void => {
          results.push(
            new WorkflowInstallResult(name, info.name, status, detail),
          );
        };

        const installedBytes = existsSync(dest) ? readBytesOrNull(dest) : null;
        const alreadyCurrent =
          installedBytes !== null && installedBytes.equals(templateBytes);

        // #667: the declaring skill was skipped as locally edited, so this
        // template is not ours to place. An already-identical file is exempt:
        // it is a no-op, and calling that "withheld" would raise a finding on
        // every scheduled freshness check. Everything else is gated here,
        // ahead of `outdated`, whose remedy ("re-run with --force") would
        // otherwise talk a consumer into the very overwrite the skip refused.
        if (skillWithheld && !alreadyCurrent) {
          push(
            'withheld',
            `.github/workflows/${name} was NOT installed ${EMDASH} its skill ` +
              `'${info.name}' has local edits and was skipped, so its ` +
              'templates were withheld too; re-run with --force to install it ' +
              'anyway',
          );
          continue;
        }

        if (!existsSync(dest)) {
          if (dryRun) {
            push(
              'dry_run',
              `would install .github/workflows/${name} (v${version})`,
            );
            continue;
          }
          install();
          push(
            'installed',
            `installed .github/workflows/${name} (v${version})`,
          );
          continue;
        }

        if (alreadyCurrent) {
          // Back-fill provenance for a hand-placed but identical file so a later
          // template fix can be reported as `outdated` rather than `conflict`.
          if (doc.workflows[name]?.hash !== templateHash) record();
          push('skipped', `.github/workflows/${name} already current`);
          continue;
        }

        if (force) {
          if (dryRun) {
            push(
              'dry_run',
              `would overwrite .github/workflows/${name} with v${version} (--force)`,
            );
            continue;
          }
          install();
          push(
            'updated',
            `overwrote .github/workflows/${name} with v${version} (--force)`,
          );
          continue;
        }

        const recorded = doc.workflows[name];
        const untouched =
          installedBytes !== null &&
          recorded !== undefined &&
          recorded.hash === sha256(installedBytes);
        if (untouched) {
          push(
            'outdated',
            `.github/workflows/${name} is at v${recorded.version}, the overlay ` +
              `ships v${version} ${EMDASH} unmodified since install, so re-run ` +
              'with --force to take the update',
          );
          continue;
        }
        push(
          'conflict',
          `.github/workflows/${name} differs from the overlay template and was ` +
            `left untouched ${EMDASH} your CI is yours; re-run with --force to ` +
            'replace it',
        );
      }
    }

    if (manifestDirty && !dryRun) writeManifestDoc(targetRoot, doc);

    return results;
  }

  /**
   * Compare the overlay's deployable skills against what *projectRoot* carries,
   * without writing anything (#334).
   */
  checkFreshness(
    projectRoot: string,
    options: CheckFreshnessOptions,
  ): FreshnessReport {
    const overlayPath = options.overlayPath;
    const ctx = this.detect(projectRoot);
    if (!ctx.is_harness_project) {
      if (ctx.not_test_project_reason)
        throw new Error(ctx.not_test_project_reason);
      throw new Error(
        `No harness project detected at ${projectRoot}. ` +
          'Expected harness.config.json and .harness/ directory.',
      );
    }

    const shape = effectiveShape(ctx, options.framework ?? null, projectRoot);
    // The gate must examine exactly what `migrate` deploys. Resolving only the
    // scalar here would let `--check` report "in sync" about skills it never
    // looked at in a monorepo -- a deliberate false green in a drift gate
    // (#504 part 1). Re-derived like `migrate`'s deployShapes so a framework
    // override joins the union here too.
    const shapes = unionShapes(shape, ctx.workspace);
    const skills = this.collectOverlaySkills(shapes, overlayPath);
    const targetSkillsDir = join(projectRoot, '.canary', 'skills');
    const manifest = readManifestDoc(targetSkillsDir).skills;

    const refuse = new SkillRegistry(
      this.home,
      this.agentsSkillsDir,
    ).coreOverrideRefuser();
    const results: SkillFreshnessResult[] = [];
    for (const [info, skillDir] of skills) {
      const dirName = basename(skillDir);
      const refusal = refuse(info);
      if (refusal !== null) {
        results.push(
          new SkillFreshnessResult(info.name, dirName, 'refused', refusal),
        );
        continue;
      }
      const dest = join(targetSkillsDir, dirName);
      if (!existsSync(dest)) {
        results.push(
          new SkillFreshnessResult(
            info.name,
            dirName,
            'missing',
            'overlay ships this skill; target does not carry it',
          ),
        );
        continue;
      }
      const overlayHash = hashSkillDir(skillDir);
      const targetHash = hashSkillDir(dest);
      if (targetHash === overlayHash) {
        results.push(new SkillFreshnessResult(info.name, dirName, 'current'));
        continue;
      }
      const recorded = manifest[dirName]?.hash;
      if (recorded !== undefined && targetHash === recorded) {
        results.push(
          new SkillFreshnessResult(
            info.name,
            dirName,
            'stale',
            'overlay has a newer version',
          ),
        );
      } else {
        results.push(
          new SkillFreshnessResult(
            info.name,
            dirName,
            'local_edit',
            'deployed skill has local edits; refusing to overwrite',
          ),
        );
      }
    }

    return new FreshnessReport(
      shape,
      overlayPath !== null ? String(overlayPath) : null,
      results,
      // dryRun = true: `--check` reports what an install WOULD do and never
      // writes. Informational only -- see FreshnessReport.workflows, with the
      // one exception of `collision`, which is an overlay defect (#1102).
      this.installWorkflows(
        shapes,
        overlayPath,
        projectRoot,
        true,
        false,
        'report',
      ),
      shapes,
    );
  }

  private detectFramework(
    root: string,
    config: Record<string, unknown>,
    ws: WorkspaceInfo | null = null,
  ): [string | null, string, string, string] {
    // Explicit override in .canary/company.json ("canary_shape" field) is
    // user intent: it wins over every probe tier's shape, including a total
    // probe miss (#502 — monorepos often have no root framework config).
    // Framework detection still runs so framework-dependent behavior keeps
    // working when a probe does match.
    const rawShape = config['canary_shape'];
    const explicitShape = (rawShape == null ? '' : String(rawShape))
      .trim()
      .toLowerCase();
    const rootProbe = this.probeFramework(root, config, ws);
    // A root miss falls through to the workspace packages -- but only a miss.
    // A root config file still outranks them, unchanged from before (#504).
    const resolved =
      rootProbe[0] === null && ws !== null
        ? (this.resolveFromWorkspace(ws) ?? rootProbe)
        : rootProbe;
    const [framework, shape, source, confidence] = resolved;
    if (!explicitShape) return [framework, shape, source, confidence];
    return framework === null
      ? [null, explicitShape, 'canary_shape (.canary/company.json)', 'explicit']
      : [framework, explicitShape, source, confidence];
  }

  /**
   * The scalar (framework, shape, source) implied by workspace findings.
   *
   * Unanimity is on the (framework, shape) PAIR, not the framework alone --
   * shape drives which overlay skills and workflow templates deploy, so two
   * playwright packages resolving to e2e_ui and api are not unanimous. Applies
   * at N >= 1: `detection_source` reports the package count, so the scalar
   * never pretends a root probe hit (#504 part 1).
   */
  private resolveFromWorkspace(ws: WorkspaceInfo): ProbeResult | null {
    const findings = ws.findings;
    if (findings.length === 0) return null;
    const pairs = new Set(findings.map((f) => `${f.framework}\0${f.shape}`));
    if (pairs.size > 1) {
      return [null, 'unknown', 'workspace (mixed)', 'none'];
    }
    const first = findings[0]!;
    const n = new Set(findings.map((f) => f.dir)).size;
    return [
      first.framework,
      first.shape,
      `workspace (${n} package${n === 1 ? '' : 's'})`,
      first.confidence,
    ];
  }

  /**
   * Probe the root. When workspace packages already carry findings, the root
   * keeps its pre-#1205 evidence (config, `scripts.test`, language): its other
   * scripts usually delegate to one package and its dependencies are tooling
   * hoisted for all of them, so either would mask the suites the packages
   * declare (#504).
   */
  private probeFramework(
    root: string,
    config: Record<string, unknown>,
    ws: WorkspaceInfo | null,
  ): ProbeResult {
    const hasPackageFindings = ws !== null && ws.findings.length > 0;
    const tiers: ProbeTier[] = hasPackageFindings
      ? ['config', 'content', 'language']
      : ['config', 'content', 'scripts', 'dependency', 'language'];
    // The nested walk only where no workspace is declared (#1212): below a
    // workspace root it would find the packages' own configs and report one
    // as a root hit, masking the per-package findings.
    if (ws === null) tiers.splice(2, 0, 'nested-config');
    return probeFramework(root, config, tiers);
  }

  private findExistingTests(root: string): string[] {
    const found: string[] = [];
    for (const pattern of _TEST_GLOBS) {
      // Python sorts Path objects (component-wise); match it so preserved-files
      // report order agrees (see comparePathParts).
      for (const path of globFiles(root, pattern).sort(comparePathParts)) {
        const rel = relative(root, path).split(sep).join('/');
        if (!found.includes(rel)) found.push(rel);
      }
    }
    return found;
  }
}
