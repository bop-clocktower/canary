# Plan: coverage-map (wildcat) P1: discovery and journeys

**Date:** 2026-12-21 | **Spec:** docs/changes/wildcat/proposal.md (P1 row of
"Implementation Order") | **Issue:** #1857 | **Tasks:** 27 | **Time:** ~115 min
| **Integration Tier:** medium

## Goal

`canary coverage-map report` finds every deployable from framework markers
anywhere in the tree, loads journeys from the suite and the manifest (with
`extends` templates), places each test file on a journey and a depth, lists core
endpoints, and prints the map at the `files` static level with every
denominator.

## Observable Truths (Acceptance Criteria)

Numbered as the spec's success criteria. P1 owns 1, 3, 4, 18 and 19.

1. **(C1)** When `canary coverage-map report` runs with no configuration on the
   fixture `ts/test/fixtures/coverage-map/monorepo`, whose `console/admin` MFE
   is not in `pnpm-workspace.yaml`, the system shall list `console/admin` as an
   `unmapped` deployable of kind `mfe`. (Tasks 7, 18, 20)
2. **(C3)** When discovery runs, the system shall find every directory with a
   framework marker, including ones outside any workspace config, and print the
   deployable count; a directory whose only marker no kind rule recognises shall
   appear as `unclassified`. (Tasks 6, 7, 19, 20)
3. **(C4)** If a test file has no journey or no depth, then the system shall
   count it as `unplaced`, list it, and name the reason; a run result naming a
   file not in the tree is `unplaced` too. (Tasks 13, 17, 18, 20)
4. **(C18)** When the manifest `extends` a template, every template journey
   shall appear; one no test reaches shall show each applicable depth as `gap`.
   If a template journey is `notApplicable` without `reason` and `issue`, then
   validation shall fail (exit 2, entry named); with both, its row shall read
   `excluded` in every cell, never `na`. (Tasks 8, 11, 16, 22)
5. **(C19)** When discovery finds a deployable that matches a template not in
   `extends`, the report shall suggest that template and shall not add its
   journeys. (Tasks 9, 17, 22)
6. The report shall print its denominators (journeys, excluded, undeclared,
   deployables, unmapped, unclassified, endpoints, test files, unplaced). If it
   finds 0 journeys and 0 deployables, then it shall exit 3 (`EXIT_ABSTAINED`)
   and say this is not a pass. (Tasks 19, 20)
7. A level from the suite wins and is normalised through one alias table
   (`integration`, `contract` to `api`; `e2e`, `browser-e2e` to `ui_e2e`;
   `performance` to `perf`; `accessibility` to `a11y`; `component` to `unit`);
   with no level, the runner decides. (Tasks 12, 13)
8. Core endpoint finders list Next.js route handlers and OpenAPI paths for `web`
   and `service` deployables, behind an exported `EndpointFinder` interface; a
   finder that throws is listed as a failure, never dropped. (Tasks 14, 15, 17)
9. The registry carries public id `coverage-map` with codename `wildcat`.
   (Task 24)
10. The `report` path imports no model SDK and no network module, and reads no
    environment variable except to drop `GIT_*` before calling git. (Task 23)

## NFR Targets

Elicitation could not be interactive (this plan was written by a planning
subagent). Defaults applied, and one target taken from the caller's explicit
constraints:

- [Security / Tier-0] If any module under `ts/src/coverage-map/` imports a model
  SDK or a network module, or reads the environment outside `tree.ts`, then the
  suite shall fail. Task 23 (verified by
  `npx vitest run test/coverage-map-tier0.test.ts`).
- Performance, scalability, resilience: skipped (defaults stand). See the
  `[DEFERRABLE]` item on large trees below.

## Uncertainties

- [ASSUMPTION] **Placement unit is the test file.** P1 is the `files` level, so
  criterion 4's "result" is read as "test file". `canary.run/1` results (via
  `--runs`) only supply `features` and `level` for their file; a result naming a
  file missing from the tree is `unplaced` (`not-in-tree`). P2 extends placement
  to individual results. Tasks 13 and 17 change if wrong.
- [ASSUMPTION] **"Unrecognised marker" means a candidate file.** `markers.json`
  carries a `candidates` list (`webpack.config*`, `vite.config.*`, `app.json`,
  `Dockerfile`, `Procfile`, `angular.json`, ...). A directory whose only markers
  are candidates that matched no kind rule is `unclassified`. A bare
  `package.json` with no `main`/`exports` is not a candidate, so a workspace
  root or a test package is not listed. Task 4.
- [ASSUMPTION] **`*.dag.ts` owner.** Many DAG files would otherwise make many
  deployables. The `*.dag.ts` rule carries `owner: "nearest-package"`: the
  deployable is the nearest ancestor with a `package.json`. Task 6.
- [ASSUMPTION] **Template location and shape (P1).** P6 owns overlay template
  loading. P1 reads `.canary/coverage-templates/<ns>/<name>.json` as template
  `<ns>:<name>`, schema `canary.coverage-template/1`, with
  `match: { kinds, paths }` and `journeys: [{ id, name, ui }]`. DECIDED
  2026-12-21: option A.
- [ASSUMPTION] **Template `depths`.** The spec says a template lists "the depths
  that apply", but criterion 7 says `na` only for `ui: false`. P1 grades all six
  depths with the UI rule only and ignores a template `depths` key. More gaps,
  never fewer. Settle in P2.
- [ASSUMPTION] **Journey ids.** Template journeys merge with repo journeys by
  bare `id`. `notApplicable.journey` accepts `<template>/<id>` (as in the spec
  example) or a bare `id`. One id in two extended templates is a validation
  error. Task 11.
- [ASSUMPTION] **`noUi` cannot lower a template journey.** Naming a template
  journey in `noUi`, or a repo `ui` different from the template's, is a
  validation error pointing at `notApplicable`. Task 11.
- [ASSUMPTION] **Deployable fallback.** A test file with no `features` and no
  `paths` match is attributed to the one journey that lists its deployable. If
  two or more do, it is `unplaced` (`ambiguous-deployable`) rather than counted
  for both (no false coverage). DECIDED 2026-12-21: option A.
- [ASSUMPTION] **P1 JSON id.** `canary.coverage/1` is a P2 deliverable, so P1
  `--json` prints `canary.coverage-preview/0` and no headline. Task 19.
- [ASSUMPTION] **Invalid input exits 2** (manifest, template, `--runs` file),
  naming every problem on stderr, like a usage error.
- [ASSUMPTION] **`journeys.from` shape.** The spec points at consumer files
  (`scripts/test-areas.json`) whose shape it does not define. P1 accepts a JSON
  array of journeys or `{ "journeys": [...] }` in the manifest's own shape; any
  other shape is a validation error naming the file. A consumer mapping is P3/P4
  work.
- [ASSUMPTION] **Registry name.** #1773 (PR #1862, open) has not landed: no
  `Codename` column, and shipped names are still folder names. P1 adds the
  column and the row `coverage-map` (reserved, issue 1857, codename `wildcat`).
  DECIDED 2026-12-21 (option B): the public id carries no `canary-` prefix (spec
  D11), even though #1862 proposes `canary-<folder>`.
- [ASSUMPTION] **Endpoint reachability is P3** (criterion 20). P1 lists and
  counts endpoints and says "reachability not graded at this level"; the JSON
  has no `unmappedEndpoints`, so it cannot read as zero.
- [ASSUMPTION] **Tags.** P1 emits `device` (Maestro, Detox, Appium).
  `local`/`deployed` needs the base URL and waits for P2.
- [DEFERRABLE] An unknown suite level (for example `smoke`) falls back to the
  runner rather than `no-depth`. Revisit with P2 result readers.
- [DEFERRABLE] Artillery and Lighthouse CI detection (no stable file pattern
  without config parsing).
- [DEFERRABLE] `waivers`, `window` and `links` are tolerated, not validated, in
  P1 (waiver validation is P3, links P4). P1 never reads a waiver, so no cell
  can read `waived`.
- [DEFERRABLE] Large trees: `git ls-files` plus one regex pass per file per
  rule. No target was given; measure on the first consumer (P3).
- [DEFERRABLE] Exact wording of report lines beyond the asserted fragments.

## Evidence

- Command registry: `ts/src/commands/audit/cli.ts:12-25`; order pinned by
  `ts/test/cli-command-registry.test.ts:31-72` (`EXPECTED_COMMANDS`).
- Sub-app shape: `ts/src/evidence/cli.ts:54-72` (`.command()` +
  `.exitOverride(normalizeUsageExit)`); abstain shape
  `ts/src/inventory/inventory-cli.ts:40-45`.
- `EXIT_ABSTAINED = 3`: `ts/src/core/gate-result.ts:37`.
- Layers bind first-match and every tracked `ts/src/**/*.ts` needs a layer:
  `harness.config.json` `layers`; `ts/test/harness-config-denominator.test.ts`
  (index-based) and AGENTS.md:484-505.
- Build copies only `src/data` to `dist/data`: `ts/scripts/copy-data.mjs`; the
  npm bundle keeps `.json`: `npm/scripts/build-engine.mjs:85-93`.
- Helpers reused: `WORKSPACE_SKIP_DIRS`, `readTextOrNull`, `parseJsonOrNull`
  (`ts/src/core/fs-glob.ts:95,142,173`); `isCollectedTestFile`
  (`ts/src/core/test-files.ts:96`).
- `canary.run/1`: results carry optional `features` (ADR 0052), the run carries
  optional `level`: `agents/skills/lib/contracts/run.v1.schema.json`.
- Root `.gitignore` ignores `.canary/` everywhere, so committed fixture
  manifests need a negation (Task 22).
- Registry parser reads only the first three cells:
  `ts/test/bop-name-registry.test.ts:79-88`, so a fifth column is safe.
- Prettier checks `ts/test/**/*.ts`, fixtures included (`ts/package.json`
  `format:check`); typecheck excludes fixtures (`ts/tsconfig.check.json`).

## Prerequisites

Run once before Task 1 (worktree has no `ts/node_modules`; `.nvmrc` pins
22.23.2):

```bash
cd <worktree>
nvm use || mise use node@22.23.2
git fetch origin && git status --short   # expect clean on feat/coverage-map-p1
(cd ts && npm ci)
```

## Commit protocol (every task that commits)

All paths are relative to the worktree root
`<worktree>`.

1. Format the task's files: `.ts` from `ts/`
   (`cd ts && npx prettier --write <files relative to ts/>`); `.md` from the
   repo root (`npx prettier --write <file>`, never from `ts/`).
2. Leak scan: `node scripts/check_removed_symbols.mjs`. It must exit 0 and print
   a line containing `clean`. Any hit: replace the identifier with an ACME
   placeholder, never add an allow entry.
3. `harness validate`.
4. `git add <the task's files>` then `git commit -m "<message>"` with the
   session attribution trailer. Never `--no-verify`.

Fixtures, tests, code and messages use only ACME placeholders and generic paths
(`apps/web`, `console/admin`). No company, client or product names.

## File Map

```text
MODIFY harness.config.json                      (coverage-map layer; cli allows it)
MODIFY .gitignore                               (re-include fixture .canary/)
MODIFY ts/scripts/copy-data.mjs                 (copy markers.json to dist)
MODIFY npm/scripts/build-engine.mjs             (assert markers.json staged)
MODIFY ts/src/commands/audit/cli.ts             (register coverage-map)
MODIFY ts/test/cli-command-registry.test.ts     (EXPECTED_COMMANDS)
MODIFY docs/naming-registry.md                  (Codename column + row)
MODIFY docs/guides/index.md
MODIFY README.md
MODIFY CHANGELOG.md
MODIFY AGENTS.md
CREATE ts/src/coverage-map/types.ts
CREATE ts/src/coverage-map/glob.ts
CREATE ts/src/coverage-map/tree.ts
CREATE ts/src/coverage-map/markers.json
CREATE ts/src/coverage-map/markers.ts
CREATE ts/src/coverage-map/discover.ts
CREATE ts/src/coverage-map/manifest.ts
CREATE ts/src/coverage-map/templates.ts
CREATE ts/src/coverage-map/runs.ts
CREATE ts/src/coverage-map/journeys.ts
CREATE ts/src/coverage-map/depth.ts
CREATE ts/src/coverage-map/attribute.ts
CREATE ts/src/coverage-map/endpoints.ts
CREATE ts/src/coverage-map/grade.ts
CREATE ts/src/coverage-map/map.ts
CREATE ts/src/coverage-map/build.ts
CREATE ts/src/coverage-map/render.ts
CREATE ts/src/coverage-map/cli.ts
CREATE ts/test/coverage-map-types.test.ts
CREATE ts/test/coverage-map-glob.test.ts
CREATE ts/test/coverage-map-tree.test.ts
CREATE ts/test/coverage-map-markers.test.ts
CREATE ts/test/coverage-map-discover.test.ts
CREATE ts/test/coverage-map-fixture-discovery.test.ts
CREATE ts/test/coverage-map-manifest.test.ts
CREATE ts/test/coverage-map-templates.test.ts
CREATE ts/test/coverage-map-runs.test.ts
CREATE ts/test/coverage-map-journeys.test.ts
CREATE ts/test/coverage-map-depth.test.ts
CREATE ts/test/coverage-map-attribute.test.ts
CREATE ts/test/coverage-map-endpoints.test.ts
CREATE ts/test/coverage-map-grade.test.ts
CREATE ts/test/coverage-map-map.test.ts
CREATE ts/test/coverage-map-build.test.ts
CREATE ts/test/coverage-map-render.test.ts
CREATE ts/test/coverage-map-cli.test.ts
CREATE ts/test/coverage-map-templates-e2e.test.ts
CREATE ts/test/coverage-map-tier0.test.ts
CREATE ts/test/fixtures/coverage-map/monorepo/**   (17 files, Task 7)
CREATE ts/test/fixtures/coverage-map/templated/**  (7 files, Task 22)
CREATE docs/guides/coverage-map.md
```

`.ts` modules are kept under 15 imports each (perf gate) and functions small
(cyclomatic threshold 10). Module dependencies are one-way:

```text
types <- glob <- markers <- discover <- {endpoints, attribute} <- map <- build <- cli
```

## Skeleton

_Not approved interactively: the planning subagent could not pause. Review it
before Task 1; the milestone boundaries are the natural pause points._

1. **M1 Discovery** (Tasks 1-7, ~30 min): layer and vocabulary, glob, tree
   listing, marker table, discovery, the monorepo fixture.
2. **M2 Journeys and attribution** (Tasks 8-13, ~28 min): manifest, templates,
   runs, journey merge, depth, placement.
3. **M3 Map and CLI** (Tasks 14-21, ~35 min): endpoint finders, cells, map,
   build, render, `report`, registration.
4. **M4 Acceptance, guards and docs** (Tasks 22-27, ~22 min): templated fixture
   end to end, Tier-0 guard, naming registry, docs, final gates.

## Tasks

### Task 1: Layer and vocabulary

**Depends on:** none | **Files:** harness.config.json,
ts/src/coverage-map/types.ts, ts/test/coverage-map-types.test.ts | **Owns:**
ts/src/coverage-map/types.ts

1. Write `ts/test/coverage-map-types.test.ts`:

   ```ts
   import { describe, expect, it } from 'vitest';

   import {
     DEPLOYABLE_KINDS,
     DEPTHS,
     DEPTH_GROUPS,
     UI_DEPTHS,
     applies,
   } from '../src/coverage-map/types.js';

   describe('coverage-map vocabulary (wildcat D2, D4)', () => {
     it('uses the six depth ids in dashboard order', () => {
       expect(DEPTHS).toEqual([
         'unit',
         'api',
         'ui_e2e',
         'manual',
         'perf',
         'a11y',
       ]);
     });

     it('splits the depths into two groups covering all six once', () => {
       expect([...DEPTH_GROUPS.works, ...DEPTH_GROUPS.experience]).toEqual(
         DEPTHS,
       );
     });

     it('marks only ui_e2e and a11y as needing a UI', () => {
       expect([...UI_DEPTHS].sort()).toEqual(['a11y', 'ui_e2e']);
     });

     it('drops only the UI depths for a journey declared ui: false', () => {
       expect(DEPTHS.filter((d) => applies(d, true))).toEqual(DEPTHS);
       expect(DEPTHS.filter((d) => applies(d, false))).toEqual([
         'unit',
         'api',
         'manual',
         'perf',
       ]);
     });

     it('lists the six deployable kinds with package last', () => {
       expect(DEPLOYABLE_KINDS).toEqual([
         'web',
         'mobile',
         'mfe',
         'service',
         'cms',
         'package',
       ]);
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-types.test.ts`: fails (module
   missing).
3. Create `ts/src/coverage-map/types.ts`:

   ```ts
   /**
    * coverage-map (wildcat) vocabulary. Spec: docs/changes/wildcat/proposal.md.
    *
    * Depth ids are shared with test-case catalogs and QA dashboards (D2), so
    * other tools read them: never rename one. Device and environment are tags
    * on a result, never depths.
    */

   export const DEPTHS = [
     'unit',
     'api',
     'ui_e2e',
     'manual',
     'perf',
     'a11y',
   ] as const;
   export type Depth = (typeof DEPTHS)[number];

   /** "Does it work?" and "member experience" (D2). */
   export const DEPTH_GROUPS = {
     works: ['unit', 'api', 'ui_e2e', 'manual'],
     experience: ['perf', 'a11y'],
   } as const satisfies Record<string, readonly Depth[]>;

   /** The depths a journey declared `ui: false` reads as `na` (D4). */
   export const UI_DEPTHS: ReadonlySet<Depth> = new Set<Depth>([
     'ui_e2e',
     'a11y',
   ]);

   /** True when `depth` is graded for a journey with this `ui` flag. */
   export function applies(depth: Depth, ui: boolean): boolean {
     return ui || !UI_DEPTHS.has(depth);
   }

   /**
    * Order is precedence: a directory matching two kinds takes the earlier.
    * `package` is last because it applies only when no app marker does.
    */
   export const DEPLOYABLE_KINDS = [
     'web',
     'mobile',
     'mfe',
     'service',
     'cms',
     'package',
   ] as const;
   export type DeployableKind = (typeof DEPLOYABLE_KINDS)[number];

   /** Reads a repo-relative file; null when absent or unreadable. */
   export type ReadFile = (rel: string) => string | null;

   export interface Deployable {
     /** Repo-relative directory with `/` separators; `.` for the root. */
     id: string;
     kind: DeployableKind;
     /** Marker files that classified it, relative to `id`. */
     markers: string[];
   }

   /** A directory whose only markers no kind rule recognised. */
   export interface Unclassified {
     id: string;
     markers: string[];
   }

   export type JourneySource = 'template' | 'manifest' | 'suite';

   export interface Journey {
     id: string;
     name: string;
     ui: boolean;
     deployables: string[];
     /** Globs of the code (and tests) the journey covers. */
     paths: string[];
     sources: JourneySource[];
     /** Template id (`acme:member-app`) when the journey came from `extends`. */
     template: string | null;
     /** Named by a test but declared nowhere. */
     undeclared: boolean;
     /** Set when a template journey is dropped through `notApplicable`. */
     excluded: { reason: string; issue: string } | null;
   }

   export interface Placement {
     file: string;
     journeys: string[];
     depths: Depth[];
     tags: string[];
   }

   export type UnplacedReason =
     'no-journey' | 'no-depth' | 'ambiguous-deployable' | 'not-in-tree';

   export interface Unplaced {
     file: string;
     reason: UnplacedReason;
     title?: string;
   }

   export interface Endpoint {
     deployable: string;
     method: string;
     path: string;
     /** Repo-relative file the endpoint was read from. */
     source: string;
     finder: string;
   }

   export interface FinderFailure {
     deployable: string;
     finder: string;
     error: string;
   }
   ```

4. In `harness.config.json` `layers`, insert after the `critical-areas` entry:

   ```json
   {
     "name": "coverage-map",
     "pattern": "ts/src/coverage-map/**",
     "allowedDependencies": ["core", "util"]
   },
   ```

   and append `"coverage-map"` to the `cli` layer's `allowedDependencies`.

5. Run `cd ts && npx vitest run test/coverage-map-types.test.ts`: passes.
6. `git add harness.config.json ts/src/coverage-map/types.ts ts/test/coverage-map-types.test.ts`
   (the denominator test reads the git index), then
   `cd ts && npx vitest run test/harness-config-denominator.test.ts`: passes.
   Run `harness check-deps`: passes.
7. Commit protocol. Message:
   `feat(coverage-map): wildcat vocabulary and architecture layer (#1857)`

### Task 2: Path globs

**Depends on:** Task 1 | **Files:** ts/src/coverage-map/glob.ts,
ts/test/coverage-map-glob.test.ts

1. Write `ts/test/coverage-map-glob.test.ts`:

   ```ts
   import { describe, expect, it } from 'vitest';

   import { globToRegExp, matchesAny } from '../src/coverage-map/glob.js';

   describe('coverage-map globs', () => {
     it.each([
       ['apps/web/e2e/**', 'apps/web/e2e/login.spec.ts', true],
       ['apps/web/e2e/**', 'apps/web/e2e/a/b.spec.ts', true],
       ['apps/web/e2e/**', 'apps/web/lib/a.test.ts', false],
       ['**/admin', 'console/admin', true],
       ['**/admin', 'admin', true],
       ['**/admin', 'console/admin/app', false],
       ['*.ts', 'a.ts', true],
       ['*.ts', 'src/a.ts', false],
       ['next.config.*', 'next.config.mjs', true],
       ['next.config.*', 'nextXconfig.mjs', false],
       ['webpack.config*', 'webpack.config.prod.js', true],
       ['a?c', 'abc', true],
       ['a?c', 'a/c', false],
       ['app/(group)/route.ts', 'app/(group)/route.ts', true],
     ] as const)('%s vs %s is %s', (glob, path, want) => {
       expect(globToRegExp(glob).test(path)).toBe(want);
     });

     it('matchesAny is false for no globs and true when any matches', () => {
       expect(matchesAny('a.ts', [])).toBe(false);
       expect(matchesAny('a.ts', ['b.ts', '*.ts'])).toBe(true);
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-glob.test.ts`: fails.
3. Create `ts/src/coverage-map/glob.ts`:

   ```ts
   /**
    * Repo-relative globs for journey `paths`, template `match.paths` and marker
    * files: `**` spans directories, `*` and `?` stay within one segment.
    */

   /** Compile `glob` to an anchored RegExp. */
   export function globToRegExp(glob: string): RegExp {
     let re = '';
     for (let i = 0; i < glob.length; i++) {
       const c = glob[i]!;
       if (c === '*' && glob[i + 1] === '*') {
         const slash = glob[i + 2] === '/';
         re += slash ? '(?:.*/)?' : '.*';
         i += slash ? 2 : 1;
       } else if (c === '*') re += '[^/]*';
       else if (c === '?') re += '[^/]';
       else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
     }
     return new RegExp(`^${re}$`);
   }

   /** True when `path` matches at least one glob. */
   export function matchesAny(path: string, globs: readonly string[]): boolean {
     return globs.some((g) => globToRegExp(g).test(path));
   }
   ```

4. Run the test: passes.
5. Commit protocol. Message:
   `feat(coverage-map): repo-relative path globs (#1857)`

### Task 3: Tree listing that honours .gitignore

**Depends on:** Task 1 | **Files:** ts/src/coverage-map/tree.ts,
ts/test/coverage-map-tree.test.ts

1. Write `ts/test/coverage-map-tree.test.ts`:

   ```ts
   import { execFileSync } from 'node:child_process';
   import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
   import { tmpdir } from 'node:os';
   import { dirname, join } from 'node:path';
   import { afterEach, describe, expect, it } from 'vitest';

   import { listTreeFiles } from '../src/coverage-map/tree.js';

   let dir = '';
   afterEach(() => {
     rmSync(dir, { recursive: true, force: true });
   });

   function write(files: Record<string, string>): string {
     dir = mkdtempSync(join(tmpdir(), 'cm-tree-'));
     for (const [rel, body] of Object.entries(files)) {
       mkdirSync(dirname(join(dir, rel)), { recursive: true });
       writeFileSync(join(dir, rel), body);
     }
     return dir;
   }

   function gitInit(root: string): void {
     const env = Object.fromEntries(
       Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
     );
     execFileSync('git', ['init', '-q'], { cwd: root, env });
   }

   describe('listTreeFiles (wildcat D6)', () => {
     it('honours .gitignore in a git checkout and skips build and vendored dirs', () => {
       const root = write({
         '.gitignore': 'ignored/\n',
         'apps/web/next.config.mjs': '',
         'ignored/next.config.mjs': '',
         'node_modules/x/next.config.js': '',
         'vendor/y/next.config.js': '',
         'console/admin/package.json': '{}',
       });
       gitInit(root);
       const tree = listTreeFiles(root);
       expect(tree.gitignore).toBe(true);
       expect(tree.files).toEqual([
         '.gitignore',
         'apps/web/next.config.mjs',
         'console/admin/package.json',
       ]);
     });

     it('falls back to a walk and says .gitignore was not applied', () => {
       const root = write({
         '.gitignore': 'ignored/\n',
         'apps/web/next.config.mjs': '',
         'ignored/next.config.mjs': '',
         'dist/next.config.js': '',
       });
       const tree = listTreeFiles(root, () => ({ status: 128, stdout: '' }));
       expect(tree.gitignore).toBe(false);
       expect(tree.files).toEqual([
         '.gitignore',
         'apps/web/next.config.mjs',
         'ignored/next.config.mjs',
       ]);
     });

     it('ignores a GIT_DIR inherited from a hook', () => {
       const root = write({ 'a/next.config.mjs': '' });
       gitInit(root);
       const saved = process.env.GIT_DIR;
       process.env.GIT_DIR = join(tmpdir(), 'cm-not-a-repo');
       try {
         expect(listTreeFiles(root).files).toEqual(['a/next.config.mjs']);
       } finally {
         if (saved === undefined) delete process.env.GIT_DIR;
         else process.env.GIT_DIR = saved;
       }
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-tree.test.ts`: fails.
3. Create `ts/src/coverage-map/tree.ts`:

   ```ts
   /**
    * The file list discovery reads (wildcat D6): every file in the checkout,
    * honouring `.gitignore`, never a workspace config. Workspace-scoped
    * discovery is how an MFE outside the workspace stayed invisible.
    *
    * git lists the tree (`--cached --others --exclude-standard`). Outside a
    * checkout the walk falls back to the filesystem and says so, because a
    * listing that silently ignored nothing would read as complete.
    */
   import { spawnSync } from 'node:child_process';
   import { existsSync, readdirSync } from 'node:fs';
   import { join } from 'node:path';

   import { WORKSPACE_SKIP_DIRS } from '../core/fs-glob.js';

   export interface TreeListing {
     /** Repo-relative paths with `/` separators, sorted. */
     files: string[];
     /** False when git could not list the tree, so `.gitignore` was not applied. */
     gitignore: boolean;
   }

   export type GitRunner = (
     args: string[],
     cwd: string,
   ) => { status: number | null; stdout: string };

   /** Dependencies, build output and vendored code: never a deployable. */
   const SKIP_DIRS: ReadonlySet<string> = new Set([
     ...WORKSPACE_SKIP_DIRS,
     'vendor',
     'third_party',
     'out',
   ]);

   /**
    * git with every `GIT_*` variable dropped: inside a hook, `GIT_DIR` points
    * at the hook's repository and would list its files instead of `cwd`'s.
    */
   export const gitRunner: GitRunner = (args, cwd) => {
     const env = Object.fromEntries(
       Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
     );
     const res = spawnSync('git', args, {
       cwd,
       env,
       encoding: 'utf-8',
       maxBuffer: Infinity,
     });
     return { status: res.error ? null : res.status, stdout: res.stdout ?? '' };
   };

   export function listTreeFiles(
     root: string,
     run: GitRunner = gitRunner,
   ): TreeListing {
     const res = run(
       ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
       root,
     );
     if (res.status !== 0)
       return { files: walk(root, '').sort(), gitignore: false };
     const files = new Set(
       res.stdout
         .split('\0')
         .filter(
           (f) => f !== '' && !inSkippedDir(f) && existsSync(join(root, f)),
         ),
     );
     return { files: [...files].sort(), gitignore: true };
   }

   function inSkippedDir(rel: string): boolean {
     return rel
       .split('/')
       .slice(0, -1)
       .some((seg) => SKIP_DIRS.has(seg));
   }

   function walk(root: string, rel: string): string[] {
     let entries;
     try {
       entries = readdirSync(join(root, rel), { withFileTypes: true });
     } catch {
       return [];
     }
     const out: string[] = [];
     for (const e of entries) {
       const child = rel === '' ? e.name : `${rel}/${e.name}`;
       if (e.isDirectory() && !SKIP_DIRS.has(e.name))
         out.push(...walk(root, child));
       else if (e.isFile()) out.push(child);
     }
     return out;
   }
   ```

4. Run the test: passes.
5. Commit protocol. Message:
   `feat(coverage-map): list the tree through git, honouring .gitignore (#1857)`

### Task 4: Marker table as data

**Depends on:** Task 1 | **Files:** ts/src/coverage-map/markers.json,
ts/src/coverage-map/markers.ts, ts/test/coverage-map-markers.test.ts

1. Write `ts/test/coverage-map-markers.test.ts`:

   ```ts
   import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
   import { tmpdir } from 'node:os';
   import { dirname, join } from 'node:path';
   import { describe, expect, it } from 'vitest';

   import { loadMarkers } from '../src/coverage-map/markers.js';
   import { DEPLOYABLE_KINDS } from '../src/coverage-map/types.js';

   function refused(body: unknown): () => unknown {
     const path = join(
       mkdtempSync(join(tmpdir(), 'cm-markers-')),
       'markers.json',
     );
     writeFileSync(path, JSON.stringify(body));
     return () => {
       try {
         return loadMarkers(path);
       } finally {
         rmSync(dirname(path), { recursive: true, force: true });
       }
     };
   }

   describe('marker table (markers.json is data)', () => {
     const table = loadMarkers();

     it('lists every kind once, in precedence order, package last', () => {
       expect(table.kinds.map((k) => k.kind)).toEqual([...DEPLOYABLE_KINDS]);
     });

     it('gives every kind a rule, and every pattern compiles', () => {
       for (const k of table.kinds) {
         expect(k.rules.length, k.kind).toBeGreaterThan(0);
         for (const r of k.rules)
           for (const p of r.contains ?? [])
             expect(() => new RegExp(p, 'm')).not.toThrow();
       }
     });

     it('lists candidate markers for unclassified rows', () => {
       expect(table.candidates).toContain('webpack.config*');
     });

     it('refuses a table with the wrong schema', () => {
       expect(refused({ schema: 'x', kinds: [] })).toThrow(/schema/);
     });

     it('refuses an unknown kind', () => {
       expect(
         refused({
           schema: 'canary.coverage-markers/1',
           kinds: [{ kind: 'blimp', rules: [] }],
         }),
       ).toThrow(/unknown kind blimp/);
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-markers.test.ts`: fails.
3. Create `ts/src/coverage-map/markers.json` (spec "Deployable discovery" table;
   `contains` are multiline regex sources that must all match):

   ```json
   {
     "schema": "canary.coverage-markers/1",
     "kinds": [
       {
         "kind": "web",
         "rules": [
           { "file": "next.config.*" },
           { "file": "vite.config.*", "withSiblings": ["index.html"] },
           { "file": "remix.config.*" },
           { "file": "astro.config.*" }
         ]
       },
       {
         "kind": "mobile",
         "rules": [
           { "file": "app.json", "contains": ["\"expo\"\\s*:"] },
           { "file": "app.config.*", "contains": ["\\bexpo\\b"] },
           {
             "file": "package.json",
             "contains": ["\"react-native\"\\s*:"],
             "withSiblings": ["android", "ios"]
           }
         ]
       },
       {
         "kind": "mfe",
         "rules": [
           {
             "file": "webpack.config*",
             "contains": ["ModuleFederationPlugin"]
           },
           {
             "file": "internals/webpack/*",
             "contains": ["ModuleFederationPlugin"]
           }
         ]
       },
       {
         "kind": "service",
         "rules": [
           { "file": "*.dag.ts", "owner": "nearest-package" },
           { "file": "serverless.*" },
           {
             "file": "Dockerfile",
             "contains": ["^EXPOSE\\s", "^(CMD|ENTRYPOINT)\\s"]
           },
           { "file": "vercel.json", "contains": ["\"functions\"\\s*:"] }
         ]
       },
       { "kind": "cms", "rules": [{ "file": "sanity.config.*" }] },
       {
         "kind": "package",
         "rules": [
           { "file": "package.json", "contains": ["\"(main|exports)\"\\s*:"] },
           { "file": "pyproject.toml" },
           { "file": "go.mod" }
         ]
       }
     ],
     "candidates": [
       "webpack.config*",
       "vite.config.*",
       "app.json",
       "Dockerfile",
       "Procfile",
       "angular.json",
       "nuxt.config.*",
       "svelte.config.*",
       "gatsby-config.*",
       "rollup.config.*",
       "manage.py",
       "pom.xml",
       "Cargo.toml",
       "Gemfile",
       "composer.json"
     ]
   }
   ```

4. Create `ts/src/coverage-map/markers.ts`:

   ```ts
   /**
    * The deployable marker table (wildcat "Deployable discovery"). It is data,
    * `markers.json` next to this module, so a new framework is a data edit.
    */
   import { readFileSync } from 'node:fs';
   import { dirname, join } from 'node:path';
   import { fileURLToPath } from 'node:url';

   import { DEPLOYABLE_KINDS, type DeployableKind } from './types.js';

   export const MARKERS_SCHEMA = 'canary.coverage-markers/1';

   export interface MarkerRule {
     /**
      * Glob matched against the path relative to the candidate directory. Its
      * directory depth decides which ancestor is the deployable
      * (`internals/webpack/*` names the directory holding `internals/`).
      */
     file: string;
     /** Regex sources (multiline) that must all match the file's text. */
     contains?: string[];
     /** Paths (file or directory) that must exist in the same directory. */
     withSiblings?: string[];
     /** The deployable is the nearest ancestor holding a package.json. */
     owner?: 'nearest-package';
   }

   export interface MarkerKind {
     kind: DeployableKind;
     rules: MarkerRule[];
   }

   export interface MarkerTable {
     kinds: MarkerKind[];
     /** File names that mark a directory no rule recognised (`unclassified`). */
     candidates: string[];
   }

   /** src/coverage-map under vitest; dist/coverage-map at runtime (copy-data). */
   export function defaultMarkersPath(): string {
     return join(dirname(fileURLToPath(import.meta.url)), 'markers.json');
   }

   export function loadMarkers(
     path: string = defaultMarkersPath(),
   ): MarkerTable {
     const raw = JSON.parse(
       readFileSync(path, 'utf-8'),
     ) as Partial<MarkerTable> & {
       schema?: unknown;
     };
     if (raw.schema !== MARKERS_SCHEMA) {
       throw new Error(`${path}: "schema" must be ${MARKERS_SCHEMA}`);
     }
     const kinds = raw.kinds ?? [];
     const known: readonly string[] = DEPLOYABLE_KINDS;
     const unknown = kinds.filter((k) => !known.includes(k.kind));
     if (unknown.length > 0) {
       throw new Error(
         `${path}: unknown kind ${unknown.map((k) => String(k.kind)).join(', ')}`,
       );
     }
     return { kinds, candidates: raw.candidates ?? [] };
   }
   ```

5. Run the test: passes.
6. Commit protocol. Message:
   `feat(coverage-map): deployable marker table as data (#1857)`

### Task 5: Ship markers.json in the build

**Depends on:** Task 4 | **Files:** ts/scripts/copy-data.mjs,
npm/scripts/build-engine.mjs

1. Run `cd ts && npm run build && test -f dist/coverage-map/markers.json`: fails
   (tsc does not copy `.json` from `src/coverage-map`).
2. In `ts/scripts/copy-data.mjs`, insert before `if (!existsSync(src)) {`:

   ```js
   // coverage-map's marker table (wildcat) sits next to its loader, not under
   // data/: markers.ts resolves `markers.json` relative to its own module. A
   // missing file must fail the build, so there is no existence check here.
   const markersSrc = resolve(tsRoot, 'src', 'coverage-map', 'markers.json');
   const markersDest = resolve(tsRoot, 'dist', 'coverage-map', 'markers.json');
   cpSync(markersSrc, markersDest);
   process.stdout.write(`[copy-data] copied ${markersSrc} -> ${markersDest}\n`);
   ```

3. In `npm/scripts/build-engine.mjs`, after the framework-registry check in
   `buildEngine()` (the
   `if (!existsSync(resolve(engineOut, 'data', 'frameworks', 'registry.json')))`
   block), add:

   ```js
   if (!existsSync(resolve(engineOut, 'coverage-map', 'markers.json'))) {
     throw new Error(
       `coverage-map marker table missing from staged engine at ${engineOut}/coverage-map`,
     );
   }
   ```

4. Run (prints `6`):

   ```bash
   cd ts && npm run build && test -f dist/coverage-map/markers.json \
     && node -e "import('./dist/coverage-map/markers.js').then(m => console.log(m.loadMarkers().kinds.length))"
   ```

5. Commit protocol (format the two `.mjs` with prettier from `ts/` and repo root
   respectively). Message:
   `build(coverage-map): copy the marker table into dist (#1857)`

### Task 6: Marker discovery and ownership

**Depends on:** Tasks 2, 4 | **Files:** ts/src/coverage-map/discover.ts,
ts/test/coverage-map-discover.test.ts | **Criterion:** C3

1. Write `ts/test/coverage-map-discover.test.ts`:

   ```ts
   import { describe, expect, it } from 'vitest';

   import { discover, ownerOf } from '../src/coverage-map/discover.js';
   import { loadMarkers } from '../src/coverage-map/markers.js';

   const TABLE = loadMarkers();
   const MF = "new ModuleFederationPlugin({ name: 'admin' })";

   function run(tree: Record<string, string>) {
     return discover(
       Object.keys(tree).sort(),
       TABLE,
       (rel) => tree[rel] ?? null,
     );
   }

   describe('marker discovery (criterion 3)', () => {
     it('classifies each kind from its marker', () => {
       const found = run({
         'apps/web/next.config.mjs': '',
         'apps/site/vite.config.ts': '',
         'apps/site/index.html': '',
         'apps/app/app.json': '{"expo": {"name": "x"}}',
         'apps/rn/package.json': '{"dependencies": {"react-native": "0.76.0"}}',
         'apps/rn/android/app/build.gradle': '',
         'apps/rn/ios/Podfile': '',
         'console/admin/internals/webpack/webpack.prod.babel.js': MF,
         'services/api/serverless.yml': 'service: acme-api',
         'services/box/Dockerfile':
           'FROM node:22\nEXPOSE 3000\nCMD ["node", "s.js"]\n',
         'services/fn/vercel.json': '{"functions": {}}',
         'studio/sanity.config.ts': '',
         'packages/ui/package.json': '{"exports": "./src/index.ts"}',
         'libs/py/pyproject.toml': '',
       });
       expect(found.deployables.map((d) => [d.id, d.kind])).toEqual([
         ['apps/app', 'mobile'],
         ['apps/rn', 'mobile'],
         ['apps/site', 'web'],
         ['apps/web', 'web'],
         ['console/admin', 'mfe'],
         ['libs/py', 'package'],
         ['packages/ui', 'package'],
         ['services/api', 'service'],
         ['services/box', 'service'],
         ['services/fn', 'service'],
         ['studio', 'cms'],
       ]);
       expect(found.unclassified).toEqual([]);
     });

     it('records the markers relative to the deployable', () => {
       const found = run({
         'console/admin/internals/webpack/webpack.prod.babel.js': MF,
       });
       expect(found.deployables).toEqual([
         {
           id: 'console/admin',
           kind: 'mfe',
           markers: ['internals/webpack/webpack.prod.babel.js'],
         },
       ]);
     });

     it('lists a directory with only an unrecognised marker as unclassified', () => {
       const found = run({
         'tools/legacy/webpack.config.js':
           "module.exports = { entry: './i.js' };",
         'apps/site/vite.config.ts': '',
         'apps/app/app.json': '{"name": "plain"}',
         'tools/ci/Dockerfile': 'FROM alpine\nRUN echo hi\n',
       });
       expect(found.deployables).toEqual([]);
       expect(found.unclassified).toEqual([
         { id: 'apps/app', markers: ['app.json'] },
         { id: 'apps/site', markers: ['vite.config.ts'] },
         { id: 'tools/ci', markers: ['Dockerfile'] },
         { id: 'tools/legacy', markers: ['webpack.config.js'] },
       ]);
     });

     it('makes one service from many DAG files, owned by the nearest package', () => {
       const found = run({
         'services/flows/package.json': '{"name": "flows"}',
         'services/flows/rules/a.dag.ts': '',
         'services/flows/rules/b/b.dag.ts': '',
       });
       expect(found.deployables).toEqual([
         {
           id: 'services/flows',
           kind: 'service',
           markers: ['rules/a.dag.ts', 'rules/b/b.dag.ts'],
         },
       ]);
     });

     it('prefers an app kind over package, and starts a nested deployable', () => {
       const found = run({
         'apps/web/next.config.mjs': '',
         'apps/web/package.json': '{"main": "index.js"}',
         'apps/web/docs/next.config.mjs': '',
       });
       expect(found.deployables.map((d) => [d.id, d.kind, d.markers])).toEqual([
         ['apps/web', 'web', ['next.config.mjs']],
         ['apps/web/docs', 'web', ['next.config.mjs']],
       ]);
     });

     it('classifies a single-app repo root as "."', () => {
       expect(run({ 'next.config.mjs': '' }).deployables).toEqual([
         { id: '.', kind: 'web', markers: ['next.config.mjs'] },
       ]);
     });

     it('finds nothing in a tree with no markers', () => {
       expect(
         run({ 'README.md': '', 'package.json': '{"private": true}' }),
       ).toEqual({
         deployables: [],
         unclassified: [],
       });
     });
   });

   describe('ownerOf', () => {
     const ds = [
       { id: '.', kind: 'web' as const, markers: [] },
       { id: 'apps/web', kind: 'web' as const, markers: [] },
       { id: 'apps/web/docs', kind: 'web' as const, markers: [] },
     ];

     it('picks the deepest deployable holding the file', () => {
       expect(ownerOf('apps/web/docs/a.test.ts', ds)?.id).toBe('apps/web/docs');
       expect(ownerOf('apps/web/a.test.ts', ds)?.id).toBe('apps/web');
       expect(ownerOf('lib/a.test.ts', ds)?.id).toBe('.');
     });

     it('returns null outside every deployable', () => {
       expect(ownerOf('lib/a.test.ts', ds.slice(1))).toBeNull();
       expect(ownerOf('apps/webx/a.ts', ds.slice(1))).toBeNull();
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-discover.test.ts`: fails.
3. Create `ts/src/coverage-map/discover.ts`:

   ```ts
   /**
    * Deployable discovery (wildcat D6): a directory with a framework marker
    * anywhere in the tree is a deployable. Workspace config is never read.
    * A directory whose only markers are candidates no rule recognised is
    * `unclassified`, so an unknown framework is shown rather than dropped.
    */
   import { globToRegExp } from './glob.js';
   import type { MarkerRule, MarkerTable } from './markers.js';
   import type {
     Deployable,
     DeployableKind,
     ReadFile,
     Unclassified,
   } from './types.js';

   export interface Discovery {
     deployables: Deployable[];
     unclassified: Unclassified[];
   }

   interface CompiledRule {
     kind: DeployableKind;
     rank: number;
     rule: MarkerRule;
     re: RegExp;
     depth: number;
   }

   interface Hit {
     dir: string;
     rank: number;
     kind: DeployableKind | null;
     marker: string;
   }

   interface TreeIndex {
     files: ReadonlySet<string>;
     dirs: ReadonlySet<string>;
   }

   /** Rank of a candidate-only hit: below every real kind. */
   const CANDIDATE_RANK = Number.MAX_SAFE_INTEGER;

   /** `rel` inside `dir`, where `.` is the root. */
   export function under(dir: string, rel: string): string {
     return dir === '.' ? rel : `${dir}/${rel}`;
   }

   /** `path` relative to `dir` (which must contain it). */
   export function relativeTo(dir: string, path: string): string {
     return dir === '.' ? path : path.slice(dir.length + 1);
   }

   function parentOf(path: string): string {
     const i = path.lastIndexOf('/');
     return i < 0 ? '.' : path.slice(0, i);
   }

   /** The directory `depth` levels above `file`'s own, or null past the root. */
   function ancestor(file: string, depth: number): string | null {
     let dir = parentOf(file);
     for (let i = 0; i < depth; i++) {
       if (dir === '.') return null;
       dir = parentOf(dir);
     }
     return dir;
   }

   function indexTree(files: readonly string[]): TreeIndex {
     const dirs = new Set<string>();
     for (const f of files) {
       for (let d = parentOf(f); d !== '.' && !dirs.has(d); d = parentOf(d))
         dirs.add(d);
     }
     return { files: new Set(files), dirs };
   }

   function compile(table: MarkerTable): CompiledRule[] {
     return table.kinds.flatMap((k, rank) =>
       k.rules.map((rule) => ({
         kind: k.kind,
         rank,
         rule,
         re: globToRegExp(rule.file),
         depth: rule.file.split('/').length - 1,
       })),
     );
   }

   function nearestPackage(dir: string, index: TreeIndex): string {
     for (let d = dir; ; d = parentOf(d)) {
       if (index.files.has(under(d, 'package.json'))) return d;
       if (d === '.') return dir;
     }
   }

   function hasSiblings(
     rule: MarkerRule,
     dir: string,
     index: TreeIndex,
   ): boolean {
     return (rule.withSiblings ?? []).every(
       (s) => index.files.has(under(dir, s)) || index.dirs.has(under(dir, s)),
     );
   }

   function containsAll(
     patterns: readonly string[],
     file: string,
     read: ReadFile,
   ): boolean {
     if (patterns.length === 0) return true;
     const text = read(file);
     return (
       text !== null && patterns.every((p) => new RegExp(p, 'm').test(text))
     );
   }

   function ruleHit(
     c: CompiledRule,
     file: string,
     index: TreeIndex,
     read: ReadFile,
   ): Hit | null {
     const dir = ancestor(file, c.depth);
     if (dir === null || !c.re.test(relativeTo(dir, file))) return null;
     if (
       !hasSiblings(c.rule, dir, index) ||
       !containsAll(c.rule.contains ?? [], file, read)
     ) {
       return null;
     }
     const owner =
       c.rule.owner === 'nearest-package' ? nearestPackage(dir, index) : dir;
     return {
       dir: owner,
       rank: c.rank,
       kind: c.kind,
       marker: relativeTo(owner, file),
     };
   }

   function candidateHit(
     file: string,
     candidates: readonly RegExp[],
   ): Hit | null {
     const name = file.slice(file.lastIndexOf('/') + 1);
     if (!candidates.some((re) => re.test(name))) return null;
     return {
       dir: parentOf(file),
       rank: CANDIDATE_RANK,
       kind: null,
       marker: name,
     };
   }

   export function discover(
     files: readonly string[],
     table: MarkerTable,
     read: ReadFile,
   ): Discovery {
     const index = indexTree(files);
     const rules = compile(table);
     const candidates = table.candidates.map((c) => globToRegExp(c));
     const byDir = new Map<string, Hit[]>();
     for (const file of files) {
       const hits = rules
         .map((c) => ruleHit(c, file, index, read))
         .filter((h): h is Hit => h !== null);
       const found =
         hits.length > 0
           ? hits
           : [candidateHit(file, candidates)].filter(
               (h): h is Hit => h !== null,
             );
       for (const h of found) {
         const list = byDir.get(h.dir);
         if (list) list.push(h);
         else byDir.set(h.dir, [h]);
       }
     }
     return group(byDir);
   }

   function group(byDir: ReadonlyMap<string, Hit[]>): Discovery {
     const deployables: Deployable[] = [];
     const unclassified: Unclassified[] = [];
     for (const id of [...byDir.keys()].sort()) {
       const hits = byDir.get(id) ?? [];
       const rank = Math.min(...hits.map((h) => h.rank));
       const best = hits.filter((h) => h.rank === rank);
       const markers = [...new Set(best.map((h) => h.marker))].sort();
       const kind = best[0]?.kind ?? null;
       if (kind === null) unclassified.push({ id, markers });
       else deployables.push({ id, kind, markers });
     }
     return { deployables, unclassified };
   }

   const depthOf = (id: string): number =>
     id === '.' ? 0 : id.split('/').length;

   /** The deepest deployable containing `file`; a nested one owns its files. */
   export function ownerOf(
     file: string,
     deployables: readonly Deployable[],
   ): Deployable | null {
     let best: Deployable | null = null;
     for (const d of deployables) {
       if (d.id !== '.' && !file.startsWith(`${d.id}/`)) continue;
       if (best === null || depthOf(d.id) > depthOf(best.id)) best = d;
     }
     return best;
   }
   ```

4. Run the test: passes. Run `harness check-deps`: passes.
5. Commit protocol. Message:
   `feat(coverage-map): discover deployables from markers anywhere in the tree (#1857)`

### Task 7: Monorepo fixture with the console outside the workspace

**Depends on:** Tasks 3, 6 | **Files:**
ts/test/coverage-map-fixture-discovery.test.ts,
ts/test/fixtures/coverage-map/monorepo/\*\* | **Criteria:** C1, C3

1. Write `ts/test/coverage-map-fixture-discovery.test.ts`:

   ```ts
   import { dirname, join } from 'node:path';
   import { fileURLToPath } from 'node:url';
   import { describe, expect, it } from 'vitest';

   import { readTextOrNull } from '../src/core/fs-glob.js';
   import { discover } from '../src/coverage-map/discover.js';
   import { loadMarkers } from '../src/coverage-map/markers.js';
   import { listTreeFiles } from '../src/coverage-map/tree.js';

   const FIXTURE = join(
     dirname(fileURLToPath(import.meta.url)),
     'fixtures',
     'coverage-map',
     'monorepo',
   );

   describe('discovery on a monorepo whose console sits outside the workspace (criteria 1, 3)', () => {
     const tree = listTreeFiles(FIXTURE);
     const found = discover(tree.files, loadMarkers(), (rel) =>
       readTextOrNull(join(FIXTURE, rel)),
     );

     it('reads the tree through git, so .gitignore applies', () => {
       expect(tree.gitignore).toBe(true);
     });

     it('has a workspace config that does not list console/', () => {
       expect(readTextOrNull(join(FIXTURE, 'pnpm-workspace.yaml'))).not.toMatch(
         /console/,
       );
     });

     it('finds every deployable, the console MFE included', () => {
       expect(found.deployables.map((d) => [d.id, d.kind])).toEqual([
         ['apps/api', 'service'],
         ['apps/web', 'web'],
         ['console/admin', 'mfe'],
         ['packages/ui', 'package'],
       ]);
     });

     it('lists the unrecognised webpack directory as unclassified', () => {
       expect(found.unclassified).toEqual([
         { id: 'tools/legacy-widget', markers: ['webpack.config.js'] },
       ]);
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-fixture-discovery.test.ts`:
   fails (fixture missing).
3. Create these files under `ts/test/fixtures/coverage-map/monorepo/` (exact
   contents; directory names must avoid `build`, `dist`, `coverage`, `env`,
   which the repo ignores):
   - `package.json`: `{ "name": "acme-monorepo", "private": true }`
   - `pnpm-workspace.yaml`:

     ```yaml
     packages:
       - 'apps/*'
       - 'packages/*'
     ```

   - `apps/web/package.json`: `{ "name": "@acme/web", "private": true }`
   - `apps/web/next.config.mjs`: `export default {};`
   - `apps/web/app/api/members/route.ts`:

     ```ts
     export async function GET(): Promise<Response> {
       return Response.json([]);
     }
     ```

   - `apps/web/app/(account)/profile/route.ts`:

     ```ts
     export const POST = async (): Promise<Response> =>
       new Response(null, { status: 204 });
     ```

   - `apps/web/lib/points.test.ts`:

     ```ts
     import { describe, expect, it } from 'vitest';

     import { addPoints } from './points.js';

     describe('addPoints', () => {
       it('adds earned points to the balance', () => {
         expect(addPoints(100, 50)).toBe(150);
       });
     });
     ```

   - `apps/web/e2e/login.spec.ts`:

     ```ts
     import { expect, test } from '@playwright/test';

     test('member signs in', async ({ page }) => {
       await page.goto('/login');
       await expect(
         page.getByRole('heading', { name: 'Welcome' }),
       ).toBeVisible();
     });
     ```

   - `apps/api/serverless.yml`: `service: acme-api`
   - `apps/api/openapi.yaml`:

     ```yaml
     openapi: 3.0.3
     info:
       title: ACME API
       version: 1.0.0
     paths:
       /members:
         get:
           responses:
             '200':
               description: ok
         post:
           responses:
             '201':
               description: created
       /members/{id}:
         get:
           responses:
             '200':
               description: ok
     ```

   - `apps/api/handlers/members.test.ts`:

     ```ts
     import request from 'supertest';
     import { describe, expect, it } from 'vitest';

     import { app } from './members.js';

     describe('GET /members', () => {
       it('lists members', async () => {
         const res = await request(app).get('/members');
         expect(res.status).toBe(200);
       });
     });
     ```

   - `packages/ui/package.json`:
     `{ "name": "@acme/ui", "exports": "./src/index.ts" }`
   - `packages/ui/src/button.test.tsx`:

     ```tsx
     import { render } from '@testing-library/react';
     import { axe } from 'jest-axe';
     import { expect, it } from 'vitest';

     import { Button } from './button.js';

     it('has no accessibility violations', async () => {
       const { container } = render(<Button label="Save" />);
       expect(await axe(container)).toHaveNoViolations();
     });
     ```

   - `console/admin/package.json`:
     `{ "name": "acme-admin-console", "private": true }`
   - `console/admin/internals/webpack/webpack.prod.babel.js`:

     ```js
     const { ModuleFederationPlugin } = require('webpack').container;

     module.exports = {
       plugins: [new ModuleFederationPlugin({ name: 'adminConsole' })],
     };
     ```

   - `console/admin/app/utils/format.test.js`:

     ```js
     const { formatPoints } = require('./format');

     test('formats points with a thousands separator', () => {
       expect(formatPoints(1200)).toBe('1,200');
     });
     ```

   - `tools/legacy-widget/webpack.config.js`:
     `module.exports = { entry: './index.js' };`
   - `runs/web-e2e.run.json`:

     ```json
     {
       "contract": "canary.run/1",
       "scope": { "id": "acme-web", "env": "local" },
       "producer": { "name": "fixture", "version": "1.0.0", "channel": "test" },
       "run": {
         "id": "run-1",
         "suite": "web-e2e",
         "branch": "main",
         "commit_sha": null,
         "started_at": "2026-12-20T10:00:00Z",
         "finished_at": "2026-12-20T10:01:00Z",
         "ci_url": null,
         "status": "passed",
         "shard": null,
         "level": "e2e"
       },
       "totals": {
         "passed": 2,
         "failed": 0,
         "flaky": 0,
         "skipped": 0,
         "timed_out": 0,
         "interrupted": 0,
         "total": 2
       },
       "results": [
         {
           "title": "member signs in",
           "file": "apps/web/e2e/login.spec.ts",
           "status": "passed",
           "duration_ms": 900,
           "retries": 0,
           "area": null,
           "tags": [],
           "error": null,
           "features": ["member-login"]
         },
         {
           "title": "member resets a password",
           "file": "apps/web/e2e/reset.spec.ts",
           "status": "passed",
           "duration_ms": 700,
           "retries": 0,
           "area": null,
           "tags": [],
           "error": null
         }
       ],
       "collected": null
     }
     ```

4. Run the test: passes. Run
   `cd ts && npx prettier --check "test/fixtures/coverage-map/**/*.ts"`: clean.
5. `git add ts/test/coverage-map-fixture-discovery.test.ts ts/test/fixtures/coverage-map/monorepo`
   and confirm `git status --short ts/test/fixtures/coverage-map/monorepo` shows
   17 added files (nothing ignored).
6. Commit protocol. Message:
   `test(coverage-map): monorepo fixture, console outside workspace (#1857)`

**Milestone M1 boundary.** Discovery stands on its own here.

### Task 8: Manifest loader and validation

**Depends on:** Task 1 | **Files:** ts/src/coverage-map/manifest.ts,
ts/test/coverage-map-manifest.test.ts | **Criterion:** C18 (validation)

1. Write `ts/test/coverage-map-manifest.test.ts`:

   ```ts
   import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
   import { tmpdir } from 'node:os';
   import { dirname, join } from 'node:path';
   import { afterEach, describe, expect, it } from 'vitest';

   import { loadManifest } from '../src/coverage-map/manifest.js';

   const S = 'canary.coverage-config/1';
   const ISSUE = 'https://github.com/acme/app/issues/1';
   let dir = '';
   afterEach(() => {
     rmSync(dir, { recursive: true, force: true });
   });

   function root(files: Record<string, unknown>): string {
     dir = mkdtempSync(join(tmpdir(), 'cm-manifest-'));
     for (const [rel, body] of Object.entries(files)) {
       mkdirSync(dirname(join(dir, rel)), { recursive: true });
       writeFileSync(
         join(dir, rel),
         typeof body === 'string' ? body : JSON.stringify(body),
       );
     }
     return dir;
   }

   describe('manifest (canary.coverage-config/1)', () => {
     it('reports nothing when there is no manifest', () => {
       expect(loadManifest(root({}))).toEqual({ manifest: null, errors: [] });
     });

     it('reads extends, notApplicable, inline journeys and noUi, tolerating later-phase keys', () => {
       const r = root({
         '.canary/coverage.json': {
           schema: S,
           extends: ['acme:member-app'],
           notApplicable: [
             {
               journey: 'acme:member-app/points-history',
               reason: 'Not shown',
               issue: ISSUE,
             },
           ],
           journeys: [
             { id: 'login', paths: ['apps/web/e2e/**'] },
             {
               id: 'feed-ingest',
               name: 'Partner feed',
               ui: false,
               deployables: ['apps/api'],
             },
           ],
           noUi: ['feed-ingest'],
           waivers: [{}],
           window: { manual: '30d' },
           links: [],
         },
       });
       expect(loadManifest(r)).toEqual({
         errors: [],
         manifest: {
           path: '.canary/coverage.json',
           extends: ['acme:member-app'],
           notApplicable: [
             {
               journey: 'acme:member-app/points-history',
               reason: 'Not shown',
               issue: ISSUE,
             },
           ],
           journeys: [
             {
               id: 'login',
               name: null,
               ui: null,
               deployables: [],
               paths: ['apps/web/e2e/**'],
             },
             {
               id: 'feed-ingest',
               name: 'Partner feed',
               ui: false,
               deployables: ['apps/api'],
               paths: [],
             },
           ],
           noUi: ['feed-ingest'],
         },
       });
     });

     it('fails validation when notApplicable lacks reason or issue (criterion 18)', () => {
       const r = root({
         '.canary/coverage.json': {
           schema: S,
           notApplicable: [
             { journey: 'acme:member-app/points-history', issue: ISSUE },
             { journey: 'acme:member-app/profile', reason: ' ' },
           ],
         },
       });
       expect(loadManifest(r)).toEqual({
         manifest: null,
         errors: [
           '.canary/coverage.json: notApplicable[0]: "reason" required',
           '.canary/coverage.json: notApplicable[1]: "reason", "issue" required',
         ],
       });
     });

     it('reads journeys from another file, as an array or under "journeys"', () => {
       const a = root({
         '.canary/coverage.json': {
           schema: S,
           journeys: { from: 'scripts/areas.json' },
         },
         'scripts/areas.json': [{ id: 'login' }],
       });
       expect(loadManifest(a).manifest?.journeys.map((j) => j.id)).toEqual([
         'login',
       ]);
       const b = root({
         '.canary/coverage.json': {
           schema: S,
           journeys: { from: 'scripts/areas.json' },
         },
         'scripts/areas.json': { journeys: [{ id: 'lookup' }] },
       });
       expect(loadManifest(b).manifest?.journeys.map((j) => j.id)).toEqual([
         'lookup',
       ]);
     });

     it('names the file when journeys.from is missing or another shape', () => {
       const r = root({
         '.canary/coverage.json': {
           schema: S,
           journeys: { from: 'scripts/test-areas.json' },
         },
       });
       expect(loadManifest(r).errors[0]).toMatch(
         /^journeys\.from scripts\/test-areas\.json: /,
       );
     });

     it('refuses a wrong schema, a malformed journey and a non-object manifest', () => {
       const r = root({
         '.canary/coverage.json': {
           schema: 'x',
           journeys: [{ id: 'a', ui: 'no' }],
           extends: 'acme:x',
         },
       });
       expect(loadManifest(r).errors).toEqual([
         '.canary/coverage.json: "schema" must be "canary.coverage-config/1"',
         '.canary/coverage.json: "extends" must be an array of strings',
         '.canary/coverage.json: journeys[0] needs a string "id"; "ui" must be a boolean and "deployables"/"paths" arrays of strings',
       ]);
       expect(
         loadManifest(root({ '.canary/coverage.json': '[1]' })).errors,
       ).toEqual(['.canary/coverage.json: not a JSON object']);
     });

     it('reads a manifest at another path', () => {
       const r = root({ 'cfg/cov.json': { schema: S, extends: ['acme:x'] } });
       expect(loadManifest(r, 'cfg/cov.json').manifest?.extends).toEqual([
         'acme:x',
       ]);
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-manifest.test.ts`: fails.
3. Create `ts/src/coverage-map/manifest.ts`:

   ```ts
   /**
    * `.canary/coverage.json` (`canary.coverage-config/1`), the optional
    * manifest. P1 reads `extends`, `notApplicable`, `journeys` and `noUi`.
    * Keys later phases own (`waivers`, `window`, `links`) are tolerated, not
    * read. Every problem is returned, so the CLI can name them all at once.
    */
   import { join } from 'node:path';

   import { parseJsonOrNull, readTextOrNull } from '../core/fs-glob.js';

   export const MANIFEST_SCHEMA = 'canary.coverage-config/1';
   export const DEFAULT_MANIFEST = '.canary/coverage.json';

   export interface JourneyDecl {
     id: string;
     name: string | null;
     ui: boolean | null;
     deployables: string[];
     paths: string[];
   }

   export interface NotApplicable {
     journey: string;
     reason: string;
     issue: string;
   }

   export interface Manifest {
     path: string;
     extends: string[];
     notApplicable: NotApplicable[];
     journeys: JourneyDecl[];
     noUi: string[];
   }

   export interface ManifestResult {
     manifest: Manifest | null;
     errors: string[];
   }

   type Obj = Record<string, unknown>;
   const isObj = (v: unknown): v is Obj =>
     typeof v === 'object' && v !== null && !Array.isArray(v);
   const isStrings = (v: unknown): v is string[] =>
     Array.isArray(v) && v.every((s) => typeof s === 'string');
   const filled = (v: unknown): v is string =>
     typeof v === 'string' && v.trim() !== '';

   export function loadManifest(
     root: string,
     rel: string = DEFAULT_MANIFEST,
   ): ManifestResult {
     const text = readTextOrNull(join(root, rel));
     if (text === null) return { manifest: null, errors: [] };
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
       journeys: readJourneys(root, raw.journeys, rel, errors),
       noUi: stringList(raw, 'noUi', rel, errors),
     };
     return errors.length > 0
       ? { manifest: null, errors }
       : { manifest, errors };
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

   function readJourneys(
     root: string,
     v: unknown,
     rel: string,
     errors: string[],
   ): JourneyDecl[] {
     if (v === undefined) return [];
     if (isObj(v) && typeof v.from === 'string')
       return fromFile(root, v.from, errors);
     if (!Array.isArray(v)) {
       errors.push(
         `${rel}: "journeys" must be an array or { "from": "<file>" }`,
       );
       return [];
     }
     return decls(v, rel, errors);
   }

   function fromFile(
     root: string,
     from: string,
     errors: string[],
   ): JourneyDecl[] {
     const raw = parseJsonOrNull(readTextOrNull(join(root, from)));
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

   function decls(
     list: unknown[],
     rel: string,
     errors: string[],
   ): JourneyDecl[] {
     const out: JourneyDecl[] = [];
     list.forEach((e: unknown, i) => {
       const d = decl(e);
       if (d === null) {
         errors.push(
           `${rel}: journeys[${i}] needs a string "id"; "ui" must be a boolean and "deployables"/"paths" arrays of strings`,
         );
       } else out.push(d);
     });
     return out;
   }

   function decl(e: unknown): JourneyDecl | null {
     if (!isObj(e)) return null;
     const { id, name, ui, deployables = [], paths = [] } = e;
     if (!filled(id) || !isStrings(deployables) || !isStrings(paths))
       return null;
     if (ui !== undefined && typeof ui !== 'boolean') return null;
     return {
       id,
       name: typeof name === 'string' ? name : null,
       ui: typeof ui === 'boolean' ? ui : null,
       deployables,
       paths,
     };
   }
   ```

4. Run the test: passes.
5. Commit protocol. Message:
   `feat(coverage-map): manifest loader; notApplicable needs reason and issue (#1857)`

### Task 9: Journey templates and suggestions

DECIDED 2026-12-21: option A. (Was a decision checkpoint; options were: A)
repo-local `.canary/coverage-templates/<ns>/<name>.json` now, overlay loading in
P6 (recommended); B) wait for P6 and test `extends` only with in-memory
templates; C) load from `~/.canary/overlays/*/coverage-templates/` now.)

**Depends on:** Tasks 1, 2 | **Files:** ts/src/coverage-map/templates.ts,
ts/test/coverage-map-templates.test.ts | **Criterion:** C19

1. Write `ts/test/coverage-map-templates.test.ts`:

   ```ts
   import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
   import { tmpdir } from 'node:os';
   import { dirname, join } from 'node:path';
   import { afterEach, describe, expect, it } from 'vitest';

   import {
     loadTemplates,
     matchesTemplate,
     resolveExtends,
     suggestTemplates,
     type Template,
   } from '../src/coverage-map/templates.js';

   const S = 'canary.coverage-template/1';
   let dir = '';
   afterEach(() => {
     rmSync(dir, { recursive: true, force: true });
   });

   function root(files: Record<string, unknown>): string {
     dir = mkdtempSync(join(tmpdir(), 'cm-templates-'));
     for (const [rel, body] of Object.entries(files)) {
       mkdirSync(dirname(join(dir, rel)), { recursive: true });
       writeFileSync(join(dir, rel), JSON.stringify(body));
     }
     return dir;
   }

   const MEMBER_APP = {
     schema: S,
     id: 'acme:member-app',
     match: { kinds: ['web', 'mobile'] },
     journeys: [{ id: 'login', name: 'Sign in', ui: true }],
   };
   const ADMIN = {
     schema: S,
     id: 'acme:admin-console',
     match: { kinds: ['mfe'], paths: ['**/admin'] },
     journeys: [{ id: 'member-lookup', name: 'Member lookup', ui: true }],
   };

   describe('journey templates (wildcat D12)', () => {
     it('loads <ns>/<name>.json as template <ns>:<name>', () => {
       const r = root({
         '.canary/coverage-templates/acme/member-app.json': MEMBER_APP,
         '.canary/coverage-templates/acme/admin-console.json': ADMIN,
       });
       const { templates, errors } = loadTemplates(r);
       expect(errors).toEqual([]);
       expect(templates.map((t) => t.id)).toEqual([
         'acme:admin-console',
         'acme:member-app',
       ]);
       expect(templates[1]?.journeys).toEqual([
         { id: 'login', name: 'Sign in', ui: true },
       ]);
     });

     it('refuses an id that does not match its path, and an empty journey list', () => {
       const r = root({
         '.canary/coverage-templates/acme/member-app.json': {
           ...MEMBER_APP,
           id: 'acme:other',
         },
         '.canary/coverage-templates/acme/empty.json': {
           ...ADMIN,
           id: 'acme:empty',
           journeys: [],
         },
       });
       expect(loadTemplates(r).errors).toEqual([
         '.canary/coverage-templates/acme/empty.json: "journeys" must be a non-empty array of { "id", "name", "ui" }',
         '.canary/coverage-templates/acme/member-app.json: "id" must be "acme:member-app" (its namespace directory and file name)',
       ]);
     });

     it('names an extended template that does not exist', () => {
       expect(resolveExtends(['acme:nope'], []).errors).toEqual([
         'extends: template "acme:nope" not found under .canary/coverage-templates/',
       ]);
     });
   });

   describe('template suggestions (criterion 19)', () => {
     const admin: Template = {
       id: 'acme:admin-console',
       source: 'x',
       match: { kinds: ['mfe'], paths: ['**/admin'] },
       journeys: [{ id: 'member-lookup', name: 'Member lookup', ui: true }],
     };
     const mfe = { id: 'console/admin', kind: 'mfe' as const, markers: [] };

     it('matches on every criterion the template names', () => {
       expect(matchesTemplate(mfe, admin)).toBe(true);
       expect(matchesTemplate({ ...mfe, id: 'console/billing' }, admin)).toBe(
         false,
       );
       expect(matchesTemplate({ ...mfe, kind: 'web' }, admin)).toBe(false);
       expect(
         matchesTemplate(mfe, { ...admin, match: { kinds: [], paths: [] } }),
       ).toBe(false);
     });

     it('suggests a matching template that is not extended, and nothing else', () => {
       expect(suggestTemplates([mfe], [admin], [])).toEqual([
         {
           deployable: 'console/admin',
           kind: 'mfe',
           template: 'acme:admin-console',
         },
       ]);
       expect(suggestTemplates([mfe], [admin], ['acme:admin-console'])).toEqual(
         [],
       );
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-templates.test.ts`: fails.
3. Create `ts/src/coverage-map/templates.ts`:

   ```ts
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
   import { matchesAny } from './glob.js';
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

   export function loadTemplates(root: string): {
     templates: Template[];
     errors: string[];
   } {
     const base = join(root, TEMPLATES_DIR);
     const templates: Template[] = [];
     const errors: string[] = [];
     for (const ns of entries(base, true)) {
       for (const file of entries(join(base, ns), false)) {
         const source = `${TEMPLATES_DIR}/${ns}/${file}`;
         const raw = parseJsonOrNull(readTextOrNull(join(base, ns, file)));
         const t = parseTemplate(
           raw,
           `${ns}:${file.slice(0, -'.json'.length)}`,
           source,
         );
         if (typeof t === 'string') errors.push(t);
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
   ```

4. Run the test: passes.
5. Commit protocol. Message:
   `feat(coverage-map): journey templates; suggest, never apply (#1857)`

### Task 10: canary.run/1 as a journey source

**Depends on:** Task 1 | **Files:** ts/src/coverage-map/runs.ts,
ts/test/coverage-map-runs.test.ts

1. Write `ts/test/coverage-map-runs.test.ts`:

   ```ts
   import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
   import { tmpdir } from 'node:os';
   import { join } from 'node:path';
   import { afterEach, beforeEach, describe, expect, it } from 'vitest';

   import { readRuns, suiteFeatures } from '../src/coverage-map/runs.js';

   let dir = '';
   beforeEach(() => {
     dir = mkdtempSync(join(tmpdir(), 'cm-runs-'));
   });
   afterEach(() => {
     rmSync(dir, { recursive: true, force: true });
   });

   function runFile(name: string, body: unknown): string {
     writeFileSync(join(dir, name), JSON.stringify(body));
     return name;
   }

   const RUN = {
     contract: 'canary.run/1',
     run: { level: 'e2e' },
     results: [
       { title: 'a', file: 'e2e/a.spec.ts', features: ['login'] },
       { title: 'b', file: 'e2e/b.spec.ts', level: 'integration' },
       { title: 'c', file: 'e2e/c.spec.ts', features: [] },
       { title: 'no file' },
     ],
   };

   describe('readRuns (ADR 0052 features and level)', () => {
     it('reads features and the result level, falling back to the run level', () => {
       const p = runFile('r.json', RUN);
       expect(readRuns(dir, [p])).toEqual({
         errors: [],
         results: [
           {
             file: 'e2e/a.spec.ts',
             title: 'a',
             features: ['login'],
             level: 'e2e',
           },
           {
             file: 'e2e/b.spec.ts',
             title: 'b',
             features: null,
             level: 'integration',
           },
           { file: 'e2e/c.spec.ts', title: 'c', features: [], level: 'e2e' },
         ],
       });
     });

     it('keeps "no features key" (null) apart from "features: []"', () => {
       const { results } = readRuns(dir, [runFile('r.json', RUN)]);
       expect(results.map((r) => r.features)).toEqual([['login'], null, []]);
     });

     it('names a file that is not canary.run/1', () => {
       const p = runFile('x.json', { contract: 'other' });
       expect(readRuns(dir, [p, 'missing.json']).errors).toEqual([
         'x.json: not a canary.run/1 file',
         'missing.json: not a canary.run/1 file',
       ]);
     });

     it('lists each feature once, sorted', () => {
       expect(
         suiteFeatures([
           { file: 'a', title: '', features: ['b', 'a'], level: null },
           { file: 'b', title: '', features: null, level: null },
           { file: 'c', title: '', features: ['a'], level: null },
         ]),
       ).toEqual(['a', 'b']);
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-runs.test.ts`: fails.
3. Create `ts/src/coverage-map/runs.ts`:

   ```ts
   /**
    * `canary.run/1` files as a journey source (wildcat D7, ADR 0052): a
    * result's `features` names its journeys, and its level (the result's,
    * else the run's) names its depth. Absent `features` (null) and
    * `features: []` stay different: the suite said nothing, or said "none".
    * P1 reads only what placement needs; P2 grades results.
    */
   import { resolve } from 'node:path';

   import { parseJsonOrNull, readTextOrNull } from '../core/fs-glob.js';

   export interface RunResult {
     file: string;
     title: string;
     features: string[] | null;
     level: string | null;
   }

   type Obj = Record<string, unknown>;
   const isObj = (v: unknown): v is Obj =>
     typeof v === 'object' && v !== null && !Array.isArray(v);
   const text = (v: unknown): string | null =>
     typeof v === 'string' && v !== '' ? v : null;

   /** `paths` are absolute or relative to `root`; errors name them as given. */
   export function readRuns(
     root: string,
     paths: readonly string[],
   ): { results: RunResult[]; errors: string[] } {
     const results: RunResult[] = [];
     const errors: string[] = [];
     for (const p of paths) {
       const raw = parseJsonOrNull(readTextOrNull(resolve(root, p)));
       if (!isObj(raw) || raw.contract !== 'canary.run/1') {
         errors.push(`${p}: not a canary.run/1 file`);
         continue;
       }
       const runLevel = isObj(raw.run) ? text(raw.run.level) : null;
       for (const r of Array.isArray(raw.results) ? raw.results : []) {
         const res = result(r, runLevel);
         if (res !== null) results.push(res);
       }
     }
     return { results, errors };
   }

   function result(r: unknown, runLevel: string | null): RunResult | null {
     if (!isObj(r)) return null;
     const file = text(r.file);
     if (file === null) return null;
     const features = Array.isArray(r.features)
       ? r.features.filter(
           (f): f is string => typeof f === 'string' && f !== '',
         )
       : null;
     return {
       file,
       title: text(r.title) ?? '',
       features,
       level: text(r.level) ?? runLevel,
     };
   }

   /** Every feature any result names, once, sorted. */
   export function suiteFeatures(results: readonly RunResult[]): string[] {
     return [...new Set(results.flatMap((r) => r.features ?? []))].sort();
   }
   ```

4. Run the test: passes.
5. Commit protocol. Message:
   `feat(coverage-map): read features and levels from canary.run/1 (#1857)`

### Task 11: Merge journeys from templates, manifest and suite

**Depends on:** Tasks 8, 9 | **Files:** ts/src/coverage-map/journeys.ts,
ts/test/coverage-map-journeys.test.ts | **Criterion:** C18

1. Write `ts/test/coverage-map-journeys.test.ts`:

   ```ts
   import { describe, expect, it } from 'vitest';

   import { mergeJourneys } from '../src/coverage-map/journeys.js';
   import type { Manifest } from '../src/coverage-map/manifest.js';
   import type { Template } from '../src/coverage-map/templates.js';

   const MEMBER_APP: Template = {
     id: 'acme:member-app',
     source: 'x',
     match: { kinds: ['web'], paths: [] },
     journeys: [
       { id: 'login', name: 'Sign in', ui: true },
       { id: 'profile', name: 'Edit profile', ui: true },
       { id: 'points-history', name: 'Points history', ui: true },
     ],
   };
   const ISSUE = 'https://github.com/acme/app/issues/1';

   function manifest(over: Partial<Manifest> = {}): Manifest {
     return {
       path: '.canary/coverage.json',
       extends: ['acme:member-app'],
       notApplicable: [],
       journeys: [],
       noUi: [],
       ...over,
     };
   }

   describe('mergeJourneys (criterion 18)', () => {
     it('adds every template journey as required', () => {
       const { journeys, errors } = mergeJourneys({
         extended: [MEMBER_APP],
         manifest: manifest(),
         features: [],
       });
       expect(errors).toEqual([]);
       expect(journeys.map((j) => [j.id, j.template, j.sources])).toEqual([
         ['login', 'acme:member-app', ['template']],
         ['profile', 'acme:member-app', ['template']],
         ['points-history', 'acme:member-app', ['template']],
       ]);
     });

     it('merges a repo journey with the same id, adding paths and deployables', () => {
       const { journeys } = mergeJourneys({
         extended: [MEMBER_APP],
         manifest: manifest({
           journeys: [
             {
               id: 'login',
               name: null,
               ui: null,
               deployables: ['apps/web'],
               paths: ['apps/web/e2e/**'],
             },
           ],
         }),
         features: [],
       });
       expect(journeys[0]).toMatchObject({
         id: 'login',
         name: 'Sign in',
         deployables: ['apps/web'],
         paths: ['apps/web/e2e/**'],
         sources: ['template', 'manifest'],
       });
     });

     it('marks a notApplicable template journey excluded, by <template>/<id> or bare id', () => {
       const { journeys, errors } = mergeJourneys({
         extended: [MEMBER_APP],
         manifest: manifest({
           notApplicable: [
             {
               journey: 'acme:member-app/points-history',
               reason: 'Not shown',
               issue: ISSUE,
             },
             { journey: 'profile', reason: 'Later', issue: ISSUE },
           ],
         }),
         features: [],
       });
       expect(errors).toEqual([]);
       expect(journeys.map((j) => j.excluded)).toEqual([
         null,
         { reason: 'Later', issue: ISSUE },
         { reason: 'Not shown', issue: ISSUE },
       ]);
     });

     it('refuses notApplicable on a journey no extended template has', () => {
       const { errors } = mergeJourneys({
         extended: [MEMBER_APP],
         manifest: manifest({
           journeys: [
             { id: 'own', name: null, ui: null, deployables: [], paths: [] },
           ],
           notApplicable: [
             { journey: 'own', reason: 'r', issue: ISSUE },
             { journey: 'acme:other/login', reason: 'r', issue: ISSUE },
           ],
         }),
         features: [],
       });
       expect(errors).toEqual([
         '.canary/coverage.json: notApplicable[0]: "own" is not a journey from an extended template',
         '.canary/coverage.json: notApplicable[1]: "acme:other/login" is not a journey from an extended template',
       ]);
     });

     it('applies noUi to a repo journey and refuses it on a template journey', () => {
       const { journeys, errors } = mergeJourneys({
         extended: [MEMBER_APP],
         manifest: manifest({
           journeys: [
             {
               id: 'feed-ingest',
               name: null,
               ui: null,
               deployables: [],
               paths: [],
             },
           ],
           noUi: ['feed-ingest', 'login', 'ghost'],
         }),
         features: [],
       });
       expect(journeys.find((j) => j.id === 'feed-ingest')?.ui).toBe(false);
       expect(errors).toEqual([
         'noUi: "login" comes from template acme:member-app; drop it with notApplicable instead',
         'noUi: "ghost" is not a declared journey',
       ]);
     });

     it('refuses a repo ui that contradicts the template, and a journey declared twice', () => {
       const { errors } = mergeJourneys({
         extended: [MEMBER_APP],
         manifest: manifest({
           journeys: [
             { id: 'login', name: null, ui: false, deployables: [], paths: [] },
             { id: 'x', name: null, ui: null, deployables: [], paths: [] },
             { id: 'x', name: null, ui: null, deployables: [], paths: [] },
           ],
         }),
         features: [],
       });
       expect(errors).toEqual([
         '.canary/coverage.json: journey "login" takes "ui" from template acme:member-app; drop it with notApplicable instead',
         '.canary/coverage.json: journey "x" is declared twice',
       ]);
     });

     it('refuses one journey id in two extended templates', () => {
       const twin: Template = {
         ...MEMBER_APP,
         id: 'acme:twin',
         journeys: [{ id: 'login', name: 'x', ui: true }],
       };
       expect(
         mergeJourneys({
           extended: [MEMBER_APP, twin],
           manifest: null,
           features: [],
         }).errors,
       ).toEqual([
         'extends: journey "login" is in both acme:member-app and acme:twin',
       ]);
     });

     it('shows a journey only the suite names as undeclared', () => {
       const { journeys } = mergeJourneys({
         extended: [MEMBER_APP],
         manifest: null,
         features: ['login', 'checkout'],
       });
       expect(journeys.find((j) => j.id === 'login')?.sources).toEqual([
         'template',
         'suite',
       ]);
       expect(journeys.find((j) => j.id === 'checkout')).toMatchObject({
         undeclared: true,
         ui: true,
         sources: ['suite'],
         template: null,
       });
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-journeys.test.ts`: fails.
3. Create `ts/src/coverage-map/journeys.ts`:

   ```ts
   /**
    * One journey list from three sources, in order (wildcat D7, D12): template
    * journeys from `extends`, the manifest's journeys (merged by id), then
    * features the suite names that nothing declared (`undeclared`).
    *
    * A template journey's bar can be lowered only through `notApplicable`
    * (reason + issue): `noUi` or a contradicting `ui` on one is an error.
    */
   import type { Manifest } from './manifest.js';
   import type { Template } from './templates.js';
   import type { Journey, JourneySource } from './types.js';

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
       const base =
         book.get(d.id) ??
         blank(d.id, d.name ?? d.id, d.ui ?? true, 'manifest');
       if (base.template !== null && d.ui !== null && d.ui !== base.ui) {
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

   function applyNotApplicable(
     m: Manifest,
     book: Book,
     errors: string[],
   ): void {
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
       if (j === undefined)
         errors.push(`noUi: "${id}" is not a declared journey`);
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
   ```

4. Run the test: passes.
5. Commit protocol. Message:
   `feat(coverage-map): merge template, manifest and suite journeys (#1857)`

### Task 12: Depth from the suite level or the runner

**Depends on:** Task 1 | **Files:** ts/src/coverage-map/depth.ts,
ts/test/coverage-map-depth.test.ts

1. Write `ts/test/coverage-map-depth.test.ts`:

   ```ts
   import { describe, expect, it } from 'vitest';

   import {
     isTestEvidence,
     normalizeLevel,
     runnerDepths,
   } from '../src/coverage-map/depth.js';

   describe('level aliases (one table)', () => {
     it.each([
       ['unit', 'unit'],
       ['component', 'unit'],
       ['integration', 'api'],
       ['contract', 'api'],
       ['e2e', 'ui_e2e'],
       ['browser-e2e', 'ui_e2e'],
       ['performance', 'perf'],
       ['accessibility', 'a11y'],
       [' Integration ', 'api'],
       ['manual', 'manual'],
     ] as const)('%s -> %s', (level, depth) => {
       expect(normalizeLevel(level)).toBe(depth);
     });

     it('returns null for an unknown level, prototype keys included', () => {
       expect(normalizeLevel('smoke')).toBeNull();
       expect(normalizeLevel('constructor')).toBeNull();
     });
   });

   describe('runner fallback', () => {
     const pw = "import { test } from '@playwright/test';\n";
     it.each([
       [
         'a/login.spec.ts',
         `${pw}test('x', async ({ page }) => {});`,
         ['ui_e2e'],
         [],
       ],
       [
         'a/api.spec.ts',
         `${pw}test('x', async ({ request }) => {});`,
         ['api'],
         [],
       ],
       ['a/m.test.ts', "import request from 'supertest';", ['api'], []],
       ['cypress/e2e/a.cy.ts', 'cy.visit("/")', ['ui_e2e'], []],
       [
         '.maestro/login.yaml',
         'appId: com.acme.app\n---\n- launchApp',
         ['ui_e2e'],
         ['device'],
       ],
       [
         'e2e/a.test.ts',
         "import { device } from 'detox';",
         ['ui_e2e'],
         ['device'],
       ],
       ['load/members.js', "import http from 'k6/http';", ['perf'], []],
       ['api/acme.postman_collection.json', '{}', ['api'], []],
       ['a/b.test.ts', "import { it } from 'vitest';", ['unit'], []],
       [
         'a/b.test.tsx',
         "import { axe } from 'jest-axe';",
         ['unit', 'a11y'],
         [],
       ],
       ['tests/test_points.py', 'def test_x(): pass', ['unit'], []],
     ] as const)('%s', (file, text, depths, tags) => {
       expect(runnerDepths(file, text)).toEqual({
         depths: [...depths],
         tags: [...tags],
       });
     });

     it('falls through to unit for a Playwright spec using neither page nor request, and finds none for a non-test', () => {
       expect(
         runnerDepths('a/x.spec.ts', `${pw}test('x', async () => {});`),
       ).toEqual({
         depths: ['unit'],
         tags: [],
       });
       expect(runnerDepths('load/notes.md', null)).toEqual({
         depths: [],
         tags: [],
       });
     });
   });

   describe('isTestEvidence', () => {
     it.each([
       ['a/b.test.ts', true],
       ['a/b.spec.js', true],
       ['tests/test_x.py', true],
       ['.maestro/flow.yaml', true],
       ['maestro/flows/a.yml', true],
       ['api/x.postman_collection.json', true],
       ['k6/members.js', true],
       ['scripts/members.k6.ts', true],
       ['src/points.ts', false],
       ['docs/flow.yaml', false],
     ] as const)('%s is %s', (file, want) => {
       expect(isTestEvidence(file)).toBe(want);
     });
   });
   ```

   Note: a `*.spec.ts` with a Playwright import but neither `page` nor `request`
   falls through to the unit rule (it is a collected test file). The second
   assertion pins that, so the fallthrough is a decision, not an accident.

2. Run `cd ts && npx vitest run test/coverage-map-depth.test.ts`: fails.
3. Create `ts/src/coverage-map/depth.ts`:

   ```ts
   /**
    * Depth attribution (wildcat "Depth attribution"): the suite's level wins,
    * normalised through one alias table; with no level, the runner decides.
    * `device` is a tag, never a depth. `local`/`deployed` tags need the base
    * URL and arrive with P2's result readers.
    */
   import { isCollectedTestFile } from '../core/test-files.js';
   import type { Depth } from './types.js';

   const LEVEL_ALIASES: ReadonlyMap<string, Depth> = new Map<string, Depth>([
     ['unit', 'unit'],
     ['component', 'unit'],
     ['api', 'api'],
     ['integration', 'api'],
     ['contract', 'api'],
     ['ui_e2e', 'ui_e2e'],
     ['e2e', 'ui_e2e'],
     ['browser-e2e', 'ui_e2e'],
     ['manual', 'manual'],
     ['perf', 'perf'],
     ['performance', 'perf'],
     ['a11y', 'a11y'],
     ['accessibility', 'a11y'],
   ]);

   export function normalizeLevel(level: string): Depth | null {
     return LEVEL_ALIASES.get(level.trim().toLowerCase()) ?? null;
   }

   export interface DepthEvidence {
     depths: Depth[];
     tags: string[];
   }

   const MAESTRO = /(^|\/)\.?maestro\/.*\.ya?ml$/;
   const NEWMAN = /\.postman_collection\.json$/;
   const K6 = /(^|\/)(k6|load|perf)\/[^/]+\.[cm]?[jt]s$|\.k6\.[cm]?[jt]s$/;
   const A11Y = /@axe-core\/|['"]jest-axe['"]|\bexpectAccessible\b/;
   const USES_PAGE = /\{[^}]*\bpage\b[^}]*\}|\bpage\./;

   const baseName = (file: string): string =>
     file.slice(file.lastIndexOf('/') + 1);
   const imports = (pkg: string): RegExp =>
     new RegExp(`(from\\s+|require\\(\\s*)['"]${pkg}['"]`);
   const PLAYWRIGHT = imports('@?playwright/test');

   /** A collected test file, a Maestro flow, a Newman collection or a k6 script. */
   export function isTestEvidence(file: string): boolean {
     return (
       isCollectedTestFile(baseName(file)) ||
       MAESTRO.test(file) ||
       NEWMAN.test(file) ||
       K6.test(file)
     );
   }

   interface RunnerRule {
     depth: Depth;
     tag: string | null;
     test: (file: string, text: string) => boolean;
   }

   /** First match decides the base depth; a11y evidence is added on top. */
   const RUNNERS: readonly RunnerRule[] = [
     {
       depth: 'ui_e2e',
       tag: 'device',
       test: (f, t) => MAESTRO.test(f) && /^appId:/m.test(t),
     },
     { depth: 'api', tag: null, test: (f) => NEWMAN.test(f) },
     {
       depth: 'perf',
       tag: null,
       test: (_f, t) => imports('k6(/[a-z]+)?').test(t),
     },
     {
       depth: 'ui_e2e',
       tag: 'device',
       test: (_f, t) => imports('(detox|appium|webdriverio)').test(t),
     },
     {
       depth: 'ui_e2e',
       tag: null,
       test: (_f, t) => PLAYWRIGHT.test(t) && USES_PAGE.test(t),
     },
     {
       depth: 'api',
       tag: null,
       test: (_f, t) => PLAYWRIGHT.test(t) && /\brequest\b/.test(t),
     },
     {
       depth: 'ui_e2e',
       tag: null,
       test: (f, t) => /(^|\/)cypress\//.test(f) || /\bcy\.\w+\(/.test(t),
     },
     { depth: 'api', tag: null, test: (_f, t) => imports('supertest').test(t) },
     {
       depth: 'unit',
       tag: null,
       test: (f) => isCollectedTestFile(baseName(f)),
     },
   ];

   /** Depths the runner evidence in `file` supports; empty when none matched. */
   export function runnerDepths(
     file: string,
     text: string | null,
   ): DepthEvidence {
     const t = text ?? '';
     const rule = RUNNERS.find((r) => r.test(file, t));
     if (rule === undefined) return { depths: [], tags: [] };
     const depths: Depth[] = A11Y.test(t) ? [rule.depth, 'a11y'] : [rule.depth];
     return { depths, tags: rule.tag === null ? [] : [rule.tag] };
   }
   ```

4. Run the test: passes. If the `detox` case resolves to `unit` because
   `e2e/a.test.ts` hits the Playwright rule first, it will not (no Playwright
   import); keep rule order as written.
5. Commit protocol. Message:
   `feat(coverage-map): depth from the suite level, else the runner (#1857)`

### Task 13: Place each test file on journeys and depths

DECIDED 2026-12-21: option A. A file listed only through a deployable that two
journeys share is `unplaced` (`ambiguous-deployable`), not counted for both.
Options: A) unplaced (recommended: no false coverage); B) count for every
journey listing the deployable; C) never fall back to deployables (paths and
features only). Option A chosen.

**Depends on:** Tasks 6, 10, 12 | **Files:** ts/src/coverage-map/attribute.ts,
ts/test/coverage-map-attribute.test.ts | **Criterion:** C4

1. Write `ts/test/coverage-map-attribute.test.ts`:

   ```ts
   import { describe, expect, it } from 'vitest';

   import {
     placeFile,
     type PlaceContext,
   } from '../src/coverage-map/attribute.js';
   import type { RunResult } from '../src/coverage-map/runs.js';
   import type { Journey } from '../src/coverage-map/types.js';

   function j(id: string, over: Partial<Journey> = {}): Journey {
     return {
       id,
       name: id,
       ui: true,
       deployables: [],
       paths: [],
       sources: ['manifest'],
       template: null,
       undeclared: false,
       excluded: null,
       ...over,
     };
   }

   function ctx(journeys: Journey[], results: RunResult[] = []): PlaceContext {
     const byFile = new Map<string, RunResult[]>();
     for (const r of results)
       byFile.set(r.file, [...(byFile.get(r.file) ?? []), r]);
     return {
       journeys,
       deployables: [
         { id: 'apps/web', kind: 'web', markers: [] },
         { id: 'console/admin', kind: 'mfe', markers: [] },
       ],
       results: byFile,
     };
   }

   const UNIT = { depths: ['unit' as const], tags: [] };
   const NONE = { depths: [], tags: [] };

   describe('placeFile (criterion 4)', () => {
     it('is unplaced (no-journey) when nothing names a journey', () => {
       expect(placeFile('apps/web/a.test.ts', UNIT, ctx([]))).toEqual({
         file: 'apps/web/a.test.ts',
         reason: 'no-journey',
       });
     });

     it('is unplaced (no-depth) when it has a journey but no depth', () => {
       expect(
         placeFile(
           'apps/web/a.test.ts',
           NONE,
           ctx([j('login', { paths: ['apps/web/**'] })]),
         ),
       ).toEqual({
         file: 'apps/web/a.test.ts',
         reason: 'no-depth',
       });
     });

     it('treats features: [] as the suite saying "no journey"', () => {
       const r = {
         file: 'apps/web/a.test.ts',
         title: 't',
         features: [],
         level: null,
       };
       expect(
         placeFile(
           r.file,
           UNIT,
           ctx([j('login', { paths: ['apps/web/**'] })], [r]),
         ),
       ).toEqual({
         file: r.file,
         reason: 'no-journey',
       });
     });

     it('lets suite features win over paths, and a suite level win over the runner', () => {
       const r = {
         file: 'apps/web/a.test.ts',
         title: 't',
         features: ['checkout'],
         level: 'integration',
       };
       expect(
         placeFile(
           r.file,
           UNIT,
           ctx([j('login', { paths: ['apps/web/**'] })], [r]),
         ),
       ).toEqual({
         file: r.file,
         journeys: ['checkout'],
         depths: ['api'],
         tags: [],
       });
     });

     it('uses journey paths, then the one journey listing the deployable', () => {
       const c = ctx([
         j('login', { paths: ['apps/web/e2e/**'] }),
         j('lookup', { deployables: ['console/admin'] }),
       ]);
       expect(placeFile('apps/web/e2e/a.spec.ts', UNIT, c)).toMatchObject({
         journeys: ['login'],
       });
       expect(placeFile('console/admin/x.test.js', UNIT, c)).toMatchObject({
         journeys: ['lookup'],
       });
     });

     it('is unplaced (ambiguous-deployable) when two journeys list its deployable', () => {
       const c = ctx([
         j('lookup', { deployables: ['console/admin'] }),
         j('adjust', { deployables: ['console/admin'] }),
       ]);
       expect(placeFile('console/admin/x.test.js', UNIT, c)).toEqual({
         file: 'console/admin/x.test.js',
         reason: 'ambiguous-deployable',
       });
     });

     it('ignores excluded journeys when matching paths and deployables', () => {
       const gone = { reason: 'r', issue: 'i' };
       const c = ctx([j('login', { paths: ['apps/web/**'], excluded: gone })]);
       expect(placeFile('apps/web/a.test.ts', UNIT, c)).toEqual({
         file: 'apps/web/a.test.ts',
         reason: 'no-journey',
       });
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-attribute.test.ts`: fails.
3. Create `ts/src/coverage-map/attribute.ts`:

   ```ts
   /**
    * Attribution (wildcat D7): a test file's journeys come from the suite
    * (`features` on its results), then journey `paths`, then the one journey
    * listing the deployable it sits in. Nothing vanishes: a file with no
    * journey or no depth is `unplaced`, with the reason. Two journeys sharing
    * a deployable make a file `ambiguous-deployable`, never coverage for both.
    */
   import { normalizeLevel, type DepthEvidence } from './depth.js';
   import { ownerOf } from './discover.js';
   import { matchesAny } from './glob.js';
   import type { RunResult } from './runs.js';
   import type {
     Deployable,
     Depth,
     Journey,
     Placement,
     Unplaced,
     UnplacedReason,
   } from './types.js';

   export interface PlaceContext {
     journeys: readonly Journey[];
     deployables: readonly Deployable[];
     results: ReadonlyMap<string, readonly RunResult[]>;
   }

   type JourneyPick = { journeys: string[] } | { reason: UnplacedReason };

   export function placeFile(
     file: string,
     evidence: DepthEvidence,
     ctx: PlaceContext,
   ): Placement | Unplaced {
     const results = ctx.results.get(file) ?? [];
     const pick = pickJourneys(file, results, ctx);
     if ('reason' in pick) return { file, reason: pick.reason };
     const depths = suiteDepths(results) ?? evidence.depths;
     if (depths.length === 0) return { file, reason: 'no-depth' };
     return { file, journeys: pick.journeys, depths, tags: evidence.tags };
   }

   function suiteDepths(results: readonly RunResult[]): Depth[] | null {
     const depths = new Set<Depth>();
     for (const r of results) {
       const d = r.level === null ? null : normalizeLevel(r.level);
       if (d !== null) depths.add(d);
     }
     return depths.size === 0 ? null : [...depths];
   }

   function pickJourneys(
     file: string,
     results: readonly RunResult[],
     ctx: PlaceContext,
   ): JourneyPick {
     const said = results.filter((r) => r.features !== null);
     if (said.length > 0) {
       const named = [...new Set(said.flatMap((r) => r.features ?? []))].sort();
       return named.length > 0 ? { journeys: named } : { reason: 'no-journey' };
     }
     const live = ctx.journeys.filter((j) => j.excluded === null);
     const byPath = live
       .filter((j) => matchesAny(file, j.paths))
       .map((j) => j.id);
     if (byPath.length > 0) return { journeys: byPath };
     return byDeployable(file, live, ctx.deployables);
   }

   function byDeployable(
     file: string,
     live: readonly Journey[],
     deployables: readonly Deployable[],
   ): JourneyPick {
     const owner = ownerOf(file, deployables);
     const listing =
       owner === null
         ? []
         : live
             .filter((j) => j.deployables.includes(owner.id))
             .map((j) => j.id);
     if (listing.length === 1) return { journeys: listing };
     return {
       reason: listing.length > 1 ? 'ambiguous-deployable' : 'no-journey',
     };
   }
   ```

4. Run the test: passes. Run `harness check-deps`.
5. Commit protocol. Message:
   `feat(coverage-map): place tests on journeys and depths (#1857)`

**Milestone M2 boundary.**

### Task 14: EndpointFinder interface and Next.js route handlers

**Depends on:** Task 6 | **Files:** ts/src/coverage-map/endpoints.ts,
ts/test/coverage-map-endpoints.test.ts

1. Write `ts/test/coverage-map-endpoints.test.ts`:

   ```ts
   import { describe, expect, it } from 'vitest';

   import {
     CORE_FINDERS,
     nextRouteFinder,
     runFinders,
     type EndpointFinder,
   } from '../src/coverage-map/endpoints.js';
   import type { Deployable } from '../src/coverage-map/types.js';

   const WEB: Deployable = { id: 'apps/web', kind: 'web', markers: [] };
   const PKG: Deployable = { id: 'packages/ui', kind: 'package', markers: [] };

   function reader(tree: Record<string, string>) {
     return (rel: string): string | null => tree[rel] ?? null;
   }

   describe('Next.js route handlers', () => {
     const tree = {
       'apps/web/app/api/members/route.ts':
         'export async function GET() {}\nexport const POST = 1;',
       'apps/web/app/(account)/profile/route.ts': 'export function PUT() {}',
       'apps/web/src/app/@modal/route.ts': 'export default 1;',
       'apps/web/pages/api/health.ts': '',
       'apps/web/pages/api/users/index.ts': '',
       'apps/web/app/page.tsx': '',
     };
     const files = Object.keys(tree).map((f) => f.slice('apps/web/'.length));

     it('lists app-router methods and pages/api routes, dropping route groups and slots', () => {
       const found = nextRouteFinder.find({
         deployable: WEB,
         files,
         read: (rel) => reader(tree)(`apps/web/${rel}`),
       });
       expect(found.map((e) => `${e.method} ${e.path}`).sort()).toEqual([
         '* /',
         '* /api/health',
         '* /api/users',
         'GET /api/members',
         'POST /api/members',
         'PUT /profile',
       ]);
     });
   });

   describe('runFinders', () => {
     it('runs finders only on their kinds, with repo-relative sources, sorted', () => {
       const owned = new Map([
         ['apps/web', ['app/api/members/route.ts']],
         ['packages/ui', ['app/api/x/route.ts']],
       ]);
       const read = reader({
         'apps/web/app/api/members/route.ts': 'export function GET() {}',
       });
       expect(runFinders(CORE_FINDERS, [WEB, PKG], owned, read)).toEqual({
         endpoints: [
           {
             deployable: 'apps/web',
             finder: 'nextjs-routes',
             method: 'GET',
             path: '/api/members',
             source: 'apps/web/app/api/members/route.ts',
           },
         ],
         failures: [],
       });
     });

     it('records a finder that throws instead of dropping it', () => {
       const boom: EndpointFinder = {
         name: 'boom',
         kinds: ['web'],
         find: () => {
           throw new Error('cannot parse rules');
         },
       };
       expect(runFinders([boom], [WEB], new Map(), () => null)).toEqual({
         endpoints: [],
         failures: [
           {
             deployable: 'apps/web',
             finder: 'boom',
             error: 'cannot parse rules',
           },
         ],
       });
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-endpoints.test.ts`: fails.
3. Create `ts/src/coverage-map/endpoints.ts`:

   ```ts
   /**
    * Endpoint finders (wildcat D13). Core lists Next.js route handlers and
    * OpenAPI paths for `web` and `service` deployables; an overlay adds
    * finders for runtimes core does not know through the same
    * `EndpointFinder` shape (overlay registration is P6). P1 lists and counts
    * endpoints; whether a test reaches each is graded in P3. A finder that
    * throws is recorded as a failure, so its endpoints read unknown, not absent.
    */
   import { under } from './discover.js';
   import type {
     Deployable,
     DeployableKind,
     Endpoint,
     FinderFailure,
     ReadFile,
   } from './types.js';

   export interface FinderContext {
     deployable: Deployable;
     /** Files the deployable owns, relative to its directory. */
     files: readonly string[];
     /** Reads a path relative to the deployable's directory. */
     read: ReadFile;
   }

   export type FoundEndpoint = Pick<Endpoint, 'method' | 'path' | 'source'>;

   export interface EndpointFinder {
     name: string;
     kinds: readonly DeployableKind[];
     /** `source` relative to the deployable; may throw. */
     find(ctx: FinderContext): FoundEndpoint[];
   }

   const APP_ROUTE = /^(?:src\/)?app\/(?:(.*)\/)?route\.[cm]?[jt]sx?$/;
   const PAGES_API = /^(?:src\/)?pages\/(api(?:\/.*)?)\.[cm]?[jt]sx?$/;
   const HTTP_EXPORT =
     /export\s+(?:async\s+function|function|const|let)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g;

   /** URL path of an app-router directory: route groups and @slots drop out. */
   function appRoutePath(dir: string | undefined): string {
     const segs = (dir ?? '')
       .split('/')
       .filter((s) => s !== '' && !/^\(.*\)$/.test(s) && !s.startsWith('@'));
     return `/${segs.join('/')}`;
   }

   function appRoute(file: string, read: ReadFile): FoundEndpoint[] {
     const m = APP_ROUTE.exec(file);
     if (m === null) return [];
     const methods = [
       ...new Set(
         [...(read(file) ?? '').matchAll(HTTP_EXPORT)].map((x) => x[1] ?? ''),
       ),
     ];
     return (methods.length > 0 ? methods : ['*']).map((method) => ({
       method,
       path: appRoutePath(m[1]),
       source: file,
     }));
   }

   function pagesRoute(file: string): FoundEndpoint[] {
     const m = PAGES_API.exec(file);
     return m === null
       ? []
       : [
           {
             method: '*',
             path: `/${(m[1] ?? '').replace(/\/index$/, '')}`,
             source: file,
           },
         ];
   }

   export const nextRouteFinder: EndpointFinder = {
     name: 'nextjs-routes',
     kinds: ['web', 'service'],
     find: ({ files, read }) =>
       files.flatMap((f) => [...appRoute(f, read), ...pagesRoute(f)]),
   };

   export const CORE_FINDERS: readonly EndpointFinder[] = [nextRouteFinder];

   const sortKey = (e: Endpoint): string =>
     `${e.deployable} ${e.path} ${e.method}`;

   export function runFinders(
     finders: readonly EndpointFinder[],
     deployables: readonly Deployable[],
     owned: ReadonlyMap<string, readonly string[]>,
     read: ReadFile,
   ): { endpoints: Endpoint[]; failures: FinderFailure[] } {
     const endpoints: Endpoint[] = [];
     const failures: FinderFailure[] = [];
     for (const d of deployables) {
       for (const finder of finders.filter((f) => f.kinds.includes(d.kind))) {
         const ctx: FinderContext = {
           deployable: d,
           files: owned.get(d.id) ?? [],
           read: (rel) => read(under(d.id, rel)),
         };
         try {
           for (const e of finder.find(ctx)) {
             endpoints.push({
               deployable: d.id,
               finder: finder.name,
               method: e.method,
               path: e.path,
               source: under(d.id, e.source),
             });
           }
         } catch (err) {
           failures.push({
             deployable: d.id,
             finder: finder.name,
             error: err instanceof Error ? err.message : String(err),
           });
         }
       }
     }
     endpoints.sort((a, b) =>
       sortKey(a) < sortKey(b) ? -1 : sortKey(a) > sortKey(b) ? 1 : 0,
     );
     return { endpoints, failures };
   }
   ```

4. Run the test: passes.
5. Commit protocol. Message:
   `feat(coverage-map): EndpointFinder interface and Next.js route handlers (#1857)`

### Task 15: OpenAPI endpoint finder

**Depends on:** Task 14 | **Files:** ts/src/coverage-map/endpoints.ts,
ts/test/coverage-map-endpoints.test.ts

1. Append to `ts/test/coverage-map-endpoints.test.ts` (and add `openApiFinder`
   to its import list):

   ```ts
   describe('OpenAPI paths', () => {
     const API: Deployable = { id: 'apps/api', kind: 'service', markers: [] };
     const yaml = [
       'openapi: 3.0.3',
       'paths:',
       '  /members:',
       '    get: {}',
       '    post: {}',
       '    parameters: []',
       '  /members/{id}:',
       '    get: {}',
     ].join('\n');

     it('lists each path and HTTP method from openapi.yaml and openapi.json', () => {
       const tree: Record<string, string> = {
         'apps/api/openapi.yaml': yaml,
         'apps/api/v2/openapi.json': JSON.stringify({
           paths: { '/v2/ping': { head: {} } },
         }),
       };
       const found = openApiFinder.find({
         deployable: API,
         files: ['openapi.yaml', 'v2/openapi.json', 'README.md'],
         read: (rel) => tree[`apps/api/${rel}`] ?? null,
       });
       expect(found).toEqual([
         { method: 'GET', path: '/members', source: 'openapi.yaml' },
         { method: 'POST', path: '/members', source: 'openapi.yaml' },
         { method: 'GET', path: '/members/{id}', source: 'openapi.yaml' },
         { method: 'HEAD', path: '/v2/ping', source: 'v2/openapi.json' },
       ]);
     });

     it('throws, naming the file, for a document without paths or that does not parse', () => {
       const ctx = (text: string) => ({
         deployable: API,
         files: ['openapi.json'],
         read: () => text,
       });
       expect(() => openApiFinder.find(ctx('{"openapi": "3.0.3"}'))).toThrow(
         /^openapi\.json: no "paths" object$/,
       );
       expect(() => openApiFinder.find(ctx('{not json'))).toThrow(
         /^openapi\.json: /,
       );
     });

     it('is a core finder', () => {
       expect(CORE_FINDERS.map((f) => f.name)).toEqual([
         'nextjs-routes',
         'openapi',
       ]);
     });
   });
   ```

2. Run the test file: the new block fails.
3. In `ts/src/coverage-map/endpoints.ts` add
   `import { load as loadYaml } from 'js-yaml';` at the top, replace
   `CORE_FINDERS` with the block below, and add the helpers above it:

   ```ts
   const OPENAPI_FILE = /(^|\/)openapi\.(json|ya?ml)$/;
   const HTTP_METHODS: ReadonlySet<string> = new Set([
     'get',
     'put',
     'post',
     'delete',
     'options',
     'head',
     'patch',
     'trace',
   ]);

   type Obj = Record<string, unknown>;
   const isObj = (v: unknown): v is Obj =>
     typeof v === 'object' && v !== null && !Array.isArray(v);

   function parseSpec(file: string, text: string | null): unknown {
     if (text === null) throw new Error(`${file}: unreadable`);
     try {
       return file.endsWith('.json') ? JSON.parse(text) : loadYaml(text);
     } catch (e) {
       throw new Error(
         `${file}: ${e instanceof Error ? (e.message.split('\n')[0] ?? '') : String(e)}`,
       );
     }
   }

   function openApiPaths(file: string, read: ReadFile): FoundEndpoint[] {
     const doc = parseSpec(file, read(file));
     const paths = isObj(doc) ? doc.paths : undefined;
     if (!isObj(paths)) throw new Error(`${file}: no "paths" object`);
     return Object.entries(paths).flatMap(([path, ops]) =>
       Object.keys(isObj(ops) ? ops : {})
         .filter((k) => HTTP_METHODS.has(k))
         .map((k) => ({ method: k.toUpperCase(), path, source: file })),
     );
   }

   export const openApiFinder: EndpointFinder = {
     name: 'openapi',
     kinds: ['web', 'service'],
     find: ({ files, read }) =>
       files
         .filter((f) => OPENAPI_FILE.test(f))
         .flatMap((f) => openApiPaths(f, read)),
   };

   export const CORE_FINDERS: readonly EndpointFinder[] = [
     nextRouteFinder,
     openApiFinder,
   ];
   ```

4. Run the test file: passes.
5. Commit protocol. Message:
   `feat(coverage-map): list OpenAPI paths as endpoints (#1857)`

### Task 16: Cells at the files level

**Depends on:** Task 1 | **Files:** ts/src/coverage-map/grade.ts,
ts/test/coverage-map-grade.test.ts | **Criterion:** C18 (gap, excluded)

1. Write `ts/test/coverage-map-grade.test.ts`:

   ```ts
   import { describe, expect, it } from 'vitest';

   import { gradeCells } from '../src/coverage-map/grade.js';
   import {
     DEPTHS,
     type Journey,
     type Placement,
   } from '../src/coverage-map/types.js';

   function j(over: Partial<Journey> = {}): Journey {
     return {
       id: 'login',
       name: 'Sign in',
       ui: true,
       deployables: [],
       paths: [],
       sources: ['template'],
       template: 'acme:member-app',
       undeclared: false,
       excluded: null,
       ...over,
     };
   }

   const P: Placement[] = [
     { file: 'a.spec.ts', journeys: ['login'], depths: ['ui_e2e'], tags: [] },
     {
       file: 'b.spec.ts',
       journeys: ['login'],
       depths: ['ui_e2e', 'a11y'],
       tags: [],
     },
     { file: 'c.test.ts', journeys: ['other'], depths: ['unit'], tags: [] },
   ];

   describe('gradeCells at the files level', () => {
     it('reads files (n) where tests exist, gap where none, unknown for manual', () => {
       const cells = gradeCells(j(), P);
       expect(cells.ui_e2e).toEqual({ static: 'files', tests: 2 });
       expect(cells.a11y).toEqual({ static: 'files', tests: 1 });
       expect(cells.unit).toEqual({ static: 'none', tests: 0, state: 'gap' });
       expect(cells.manual).toEqual({
         static: 'none',
         tests: 0,
         state: 'unknown',
         source: 'no catalog adapter',
       });
     });

     it('reads na only for ui_e2e and a11y on a ui: false journey', () => {
       const cells = gradeCells(j({ ui: false }), []);
       expect(DEPTHS.filter((d) => cells[d].state === 'na')).toEqual([
         'ui_e2e',
         'a11y',
       ]);
     });

     it('reads excluded in every cell of a notApplicable journey, never na (criterion 18)', () => {
       const cells = gradeCells(
         j({ ui: false, excluded: { reason: 'r', issue: 'i' } }),
         P,
       );
       expect(DEPTHS.map((d) => cells[d].state)).toEqual(
         Array(6).fill('excluded'),
       );
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-grade.test.ts`: fails.
3. Create `ts/src/coverage-map/grade.ts`:

   ```ts
   /**
    * Cells at the P1 `files` static level. No run history is read, so no cell
    * is `covered`, `stale` or `skipped` yet (P2). A cell with test files has
    * no `state` until P2 grades it; one without reads `gap`. `manual` reads
    * `unknown` without a catalog adapter, never `gap` (criterion 15).
    */
   import {
     DEPTHS,
     applies,
     type Depth,
     type Journey,
     type Placement,
   } from './types.js';

   export type CellState = 'gap' | 'na' | 'excluded' | 'unknown';

   export interface Cell {
     static: 'files' | 'none';
     tests: number;
     state?: CellState;
     source?: string;
   }

   export const NO_ADAPTER = 'no catalog adapter';

   export function gradeCells(
     j: Journey,
     placements: readonly Placement[],
   ): Record<Depth, Cell> {
     const mine = placements.filter((p) => p.journeys.includes(j.id));
     const entries = DEPTHS.map(
       (d) =>
         [
           d,
           cell(j, d, mine.filter((p) => p.depths.includes(d)).length),
         ] as const,
     );
     return Object.fromEntries(entries) as Record<Depth, Cell>;
   }

   function cell(j: Journey, depth: Depth, tests: number): Cell {
     const level = tests > 0 ? 'files' : 'none';
     if (j.excluded !== null)
       return { static: level, tests, state: 'excluded' };
     if (!applies(depth, j.ui)) return { static: level, tests, state: 'na' };
     if (depth === 'manual')
       return {
         static: 'none',
         tests: 0,
         state: 'unknown',
         source: NO_ADAPTER,
       };
     return tests > 0
       ? { static: 'files', tests }
       : { static: 'none', tests: 0, state: 'gap' };
   }
   ```

4. Run the test: passes.
5. Commit protocol. Message:
   `feat(coverage-map): grade cells at the files level (#1857)`

### Task 17: Assemble the map

**Depends on:** Tasks 9, 13, 15, 16 | **Files:** ts/src/coverage-map/map.ts,
ts/test/coverage-map-map.test.ts | **Criteria:** C1, C4, C19

1. Write `ts/test/coverage-map-map.test.ts`:

   ```ts
   import { describe, expect, it } from 'vitest';

   import { discover } from '../src/coverage-map/discover.js';
   import type { EndpointFinder } from '../src/coverage-map/endpoints.js';
   import { buildMap } from '../src/coverage-map/map.js';
   import { loadMarkers } from '../src/coverage-map/markers.js';
   import type { Template } from '../src/coverage-map/templates.js';
   import type { Journey } from '../src/coverage-map/types.js';

   const TREE: Record<string, string> = {
     'apps/web/next.config.mjs': '',
     'apps/web/e2e/login.spec.ts':
       "import { test } from '@playwright/test';\ntest('x', async ({ page }) => {});",
     'console/admin/internals/webpack/w.js': 'ModuleFederationPlugin',
     'console/admin/app/a.test.js': "test('x', () => {});",
     'packages/ui/package.json': '{"exports": "./i.js"}',
   };
   const FILES = Object.keys(TREE).sort();
   const read = (rel: string): string | null => TREE[rel] ?? null;

   function journey(id: string, over: Partial<Journey> = {}): Journey {
     return {
       id,
       name: id,
       ui: true,
       deployables: [],
       paths: [],
       sources: ['manifest'],
       template: null,
       undeclared: false,
       excluded: null,
       ...over,
     };
   }

   const ADMIN: Template = {
     id: 'acme:admin-console',
     source: 'x',
     match: { kinds: ['mfe'], paths: [] },
     journeys: [{ id: 'member-lookup', name: 'Member lookup', ui: true }],
   };
   const BOOM: EndpointFinder = {
     name: 'boom',
     kinds: ['web'],
     find: () => {
       throw new Error('bad');
     },
   };

   function build() {
     return buildMap({
       files: FILES,
       gitignore: true,
       discovery: discover(FILES, loadMarkers(), read),
       journeys: [
         journey('login', { paths: ['apps/web/e2e/**'] }),
         journey('feed-ingest', { ui: false }),
       ],
       results: [
         {
           file: 'apps/web/e2e/gone.spec.ts',
           title: 'gone',
           features: ['login'],
           level: null,
         },
       ],
       templates: [ADMIN],
       extended: [],
       finders: [BOOM],
       read,
     });
   }

   describe('buildMap', () => {
     const map = build();

     it('maps a deployable through a placed test, and lists the rest unmapped (criterion 1)', () => {
       expect(map.deployables.map((d) => [d.id, d.mapped, d.exempt])).toEqual([
         ['apps/web', true, false],
         ['console/admin', false, false],
         ['packages/ui', false, true],
       ]);
     });

     it('maps a deployable a journey lists', () => {
       const m = buildMap({
         files: FILES,
         gitignore: true,
         discovery: discover(FILES, loadMarkers(), read),
         journeys: [journey('lookup', { deployables: ['console/admin'] })],
         results: [],
         templates: [],
         extended: [],
         finders: [],
         read,
       });
       expect(m.deployables.find((d) => d.id === 'console/admin')?.mapped).toBe(
         true,
       );
     });

     it('lists unplaced test files and results not in the tree (criterion 4)', () => {
       expect(map.testFiles).toBe(2);
       expect(map.unplaced).toEqual([
         { file: 'console/admin/app/a.test.js', reason: 'no-journey' },
         {
           file: 'apps/web/e2e/gone.spec.ts',
           title: 'gone',
           reason: 'not-in-tree',
         },
       ]);
     });

     it('grades cells for every journey', () => {
       const login = map.journeys.find((j) => j.id === 'login');
       expect(login?.cells.ui_e2e).toEqual({ static: 'files', tests: 1 });
       expect(
         map.journeys.find((j) => j.id === 'feed-ingest')?.cells.ui_e2e.state,
       ).toBe('na');
     });

     it('records a failed finder and suggests, never applies, a matching template (criterion 19)', () => {
       expect(map.finderFailures).toEqual([
         { deployable: 'apps/web', finder: 'boom', error: 'bad' },
       ]);
       expect(map.suggestions).toEqual([
         {
           deployable: 'console/admin',
           kind: 'mfe',
           template: 'acme:admin-console',
         },
       ]);
       expect(map.journeys.map((j) => j.id)).toEqual(['login', 'feed-ingest']);
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-map.test.ts`: fails.
3. Create `ts/src/coverage-map/map.ts`:

   ```ts
   /**
    * Assemble the P1 map at the `files` static level: deployables (mapped,
    * unmapped, or exempt `package`), journeys x depths cells, endpoints,
    * unplaced items and template suggestions.
    */
   import { placeFile } from './attribute.js';
   import { isTestEvidence, runnerDepths } from './depth.js';
   import { ownerOf, relativeTo, type Discovery } from './discover.js';
   import { runFinders, type EndpointFinder } from './endpoints.js';
   import { gradeCells, type Cell } from './grade.js';
   import type { RunResult } from './runs.js';
   import {
     suggestTemplates,
     type Suggestion,
     type Template,
   } from './templates.js';
   import type {
     Deployable,
     Depth,
     Endpoint,
     FinderFailure,
     Journey,
     Placement,
     ReadFile,
     Unclassified,
     Unplaced,
   } from './types.js';

   export interface JourneyRow extends Journey {
     cells: Record<Depth, Cell>;
   }

   export interface DeployableRow extends Deployable {
     mapped: boolean;
     /** `package` deployables are covered through the journeys that use them. */
     exempt: boolean;
   }

   export interface CoverageMap {
     gitignore: boolean;
     files: number;
     testFiles: number;
     journeys: JourneyRow[];
     deployables: DeployableRow[];
     unclassified: Unclassified[];
     endpoints: Endpoint[];
     finderFailures: FinderFailure[];
     placements: Placement[];
     unplaced: Unplaced[];
     suggestions: Suggestion[];
   }

   export interface MapInputs {
     files: readonly string[];
     gitignore: boolean;
     discovery: Discovery;
     journeys: readonly Journey[];
     results: readonly RunResult[];
     templates: readonly Template[];
     extended: readonly string[];
     finders: readonly EndpointFinder[];
     read: ReadFile;
   }

   export function buildMap(inp: MapInputs): CoverageMap {
     const { deployables, unclassified } = inp.discovery;
     const results = byFile(inp.results);
     const tests = inp.files.filter((f) => isTestEvidence(f) || results.has(f));
     const ctx = { journeys: inp.journeys, deployables, results };
     const placements: Placement[] = [];
     const unplaced: Unplaced[] = [];
     for (const file of tests) {
       const p = placeFile(file, runnerDepths(file, inp.read(file)), ctx);
       if ('reason' in p) unplaced.push(p);
       else placements.push(p);
     }
     unplaced.push(...missing(inp.results, new Set(inp.files)));
     const found = runFinders(
       inp.finders,
       deployables,
       owned(inp.files, deployables),
       inp.read,
     );
     return {
       gitignore: inp.gitignore,
       files: inp.files.length,
       testFiles: tests.length,
       journeys: inp.journeys.map((j) => ({
         ...j,
         cells: gradeCells(j, placements),
       })),
       deployables: deployables.map((d) => ({
         ...d,
         mapped: isMapped(d, inp.journeys, placements, deployables),
         exempt: d.kind === 'package',
       })),
       unclassified,
       endpoints: found.endpoints,
       finderFailures: found.failures,
       placements,
       unplaced,
       suggestions: suggestTemplates(deployables, inp.templates, inp.extended),
     };
   }

   function byFile(results: readonly RunResult[]): Map<string, RunResult[]> {
     const out = new Map<string, RunResult[]>();
     for (const r of results) {
       const list = out.get(r.file);
       if (list) list.push(r);
       else out.set(r.file, [r]);
     }
     return out;
   }

   /** Results naming a file that is not in the tree: unplaced, never dropped. */
   function missing(
     results: readonly RunResult[],
     files: ReadonlySet<string>,
   ): Unplaced[] {
     const seen = new Set<string>();
     const out: Unplaced[] = [];
     for (const r of results) {
       const key = `${r.file}\u0000${r.title}`;
       if (files.has(r.file) || seen.has(key)) continue;
       seen.add(key);
       out.push({ file: r.file, title: r.title, reason: 'not-in-tree' });
     }
     return out;
   }

   function owned(
     files: readonly string[],
     deployables: readonly Deployable[],
   ): Map<string, string[]> {
     const out = new Map<string, string[]>();
     for (const f of files) {
       const o = ownerOf(f, deployables);
       if (o === null) continue;
       const list = out.get(o.id);
       const rel = relativeTo(o.id, f);
       if (list) list.push(rel);
       else out.set(o.id, [rel]);
     }
     return out;
   }

   function isMapped(
     d: Deployable,
     journeys: readonly Journey[],
     placements: readonly Placement[],
     all: readonly Deployable[],
   ): boolean {
     if (
       journeys.some((j) => j.excluded === null && j.deployables.includes(d.id))
     )
       return true;
     return placements.some((p) => ownerOf(p.file, all)?.id === d.id);
   }
   ```

4. Run the test: passes. Run `harness check-deps`.
5. Commit protocol. Message:
   `feat(coverage-map): assemble the files-level map (#1857)`

### Task 18: Build the map from a root

**Depends on:** Tasks 3, 7, 11, 17 | **Files:** ts/src/coverage-map/build.ts,
ts/test/coverage-map-build.test.ts | **Criteria:** C1, C4

1. Write `ts/test/coverage-map-build.test.ts`:

   ```ts
   import { dirname, join } from 'node:path';
   import { fileURLToPath } from 'node:url';
   import { describe, expect, it } from 'vitest';

   import { buildFromRoot } from '../src/coverage-map/build.js';
   import type { CoverageMap } from '../src/coverage-map/map.js';

   const FIXTURE = join(
     dirname(fileURLToPath(import.meta.url)),
     'fixtures',
     'coverage-map',
     'monorepo',
   );

   function built(runs: string[] = []): CoverageMap {
     const r = buildFromRoot(FIXTURE, { runs });
     if (r.map === null) throw new Error(r.errors.join('\n'));
     return r.map;
   }

   const unmapped = (m: CoverageMap): string[] =>
     m.deployables.filter((d) => !d.mapped && !d.exempt).map((d) => d.id);

   describe('buildFromRoot on the monorepo fixture', () => {
     it('lists console/admin unmapped with no configuration (criterion 1)', () => {
       const m = built();
       expect(unmapped(m)).toEqual(['apps/api', 'apps/web', 'console/admin']);
       expect(m.deployables.find((d) => d.id === 'console/admin')?.kind).toBe(
         'mfe',
       );
       expect(m.journeys).toEqual([]);
       expect(m.unplaced.map((u) => [u.file, u.reason])).toEqual([
         ['apps/api/handlers/members.test.ts', 'no-journey'],
         ['apps/web/e2e/login.spec.ts', 'no-journey'],
         ['apps/web/lib/points.test.ts', 'no-journey'],
         ['console/admin/app/utils/format.test.js', 'no-journey'],
         ['packages/ui/src/button.test.tsx', 'no-journey'],
       ]);
     });

     it('takes journeys from suite features and counts what stays unplaced (criterion 4)', () => {
       const m = built(['runs/web-e2e.run.json']);
       expect(m.journeys.map((j) => [j.id, j.undeclared])).toEqual([
         ['member-login', true],
       ]);
       expect(m.journeys[0]?.cells.ui_e2e).toEqual({
         static: 'files',
         tests: 1,
       });
       expect(unmapped(m)).toEqual(['apps/api', 'console/admin']);
       expect(m.unplaced).toHaveLength(5);
       expect(m.unplaced.at(-1)).toEqual({
         file: 'apps/web/e2e/reset.spec.ts',
         title: 'member resets a password',
         reason: 'not-in-tree',
       });
     });

     it('lists the route handlers and the OpenAPI paths', () => {
       expect(
         built().endpoints.map((e) => `${e.deployable} ${e.method} ${e.path}`),
       ).toEqual([
         'apps/api GET /members',
         'apps/api POST /members',
         'apps/api GET /members/{id}',
         'apps/web GET /api/members',
         'apps/web POST /profile',
       ]);
     });

     it('returns every validation error instead of a map', () => {
       expect(buildFromRoot(FIXTURE, { runs: ['nope.json'] })).toEqual({
         map: null,
         errors: ['nope.json: not a canary.run/1 file'],
       });
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-build.test.ts`: fails.
3. Create `ts/src/coverage-map/build.ts`:

   ```ts
   /**
    * Everything `canary coverage-map report` reads, from one root. Validation
    * errors (manifest, templates, runs, journeys) are returned together,
    * never thrown, so the CLI names every one at once.
    */
   import { join } from 'node:path';

   import { readTextOrNull } from '../core/fs-glob.js';
   import { discover } from './discover.js';
   import { CORE_FINDERS } from './endpoints.js';
   import { mergeJourneys } from './journeys.js';
   import { buildMap, type CoverageMap } from './map.js';
   import { loadManifest } from './manifest.js';
   import { loadMarkers } from './markers.js';
   import { readRuns, suiteFeatures } from './runs.js';
   import { loadTemplates, resolveExtends } from './templates.js';
   import { listTreeFiles, type GitRunner } from './tree.js';

   export interface BuildOptions {
     /** Manifest path relative to the root. */
     config?: string;
     /** canary.run/1 files, absolute or relative to the root. */
     runs?: readonly string[];
     git?: GitRunner;
   }

   export type BuildResult =
     { map: CoverageMap; errors: [] } | { map: null; errors: string[] };

   export function buildFromRoot(
     root: string,
     opts: BuildOptions = {},
   ): BuildResult {
     const manifest = loadManifest(root, opts.config);
     const templates = loadTemplates(root);
     const runs = readRuns(root, opts.runs ?? []);
     const extended = manifest.manifest?.extends ?? [];
     const ext = resolveExtends(extended, templates.templates);
     const merged = mergeJourneys({
       extended: ext.used,
       manifest: manifest.manifest,
       features: suiteFeatures(runs.results),
     });
     const errors = [
       ...manifest.errors,
       ...templates.errors,
       ...runs.errors,
       ...ext.errors,
       ...merged.errors,
     ];
     if (errors.length > 0) return { map: null, errors };
     const tree = listTreeFiles(root, opts.git);
     const read = (rel: string): string | null =>
       readTextOrNull(join(root, rel));
     const map = buildMap({
       files: tree.files,
       gitignore: tree.gitignore,
       discovery: discover(tree.files, loadMarkers(), read),
       journeys: merged.journeys,
       results: runs.results,
       templates: templates.templates,
       extended,
       finders: CORE_FINDERS,
       read,
     });
     return { map, errors: [] };
   }
   ```

4. Run the test: passes.
5. Commit protocol. Message:
   `feat(coverage-map): build the map from a repository root (#1857)`

### Task 19: Render Markdown and preview JSON with denominators

**Depends on:** Task 18 | **Files:** ts/src/coverage-map/render.ts,
ts/test/coverage-map-render.test.ts | **Criteria:** C3 (count printed), truth 6

1. Write `ts/test/coverage-map-render.test.ts`:

   ```ts
   import { dirname, join } from 'node:path';
   import { fileURLToPath } from 'node:url';
   import { describe, expect, it } from 'vitest';

   import { buildFromRoot } from '../src/coverage-map/build.js';
   import {
     PREVIEW_SCHEMA,
     renderMarkdown,
     toJson,
   } from '../src/coverage-map/render.js';

   const FIXTURE = join(
     dirname(fileURLToPath(import.meta.url)),
     'fixtures',
     'coverage-map',
     'monorepo',
   );
   const r = buildFromRoot(FIXTURE, { runs: ['runs/web-e2e.run.json'] });
   if (r.map === null) throw new Error(r.errors.join('\n'));
   const map = r.map;

   describe('renderMarkdown', () => {
     const md = renderMarkdown(map);

     it('prints every denominator up front', () => {
       expect(md).toContain(
         [
           '# Coverage map (static level: files)',
           '',
           '- Journeys: 1 (1 undeclared; 0 excluded, not counted)',
           '- Deployables: 4 (2 unmapped; 1 unclassified)',
           '- Endpoints: 5 (reachability not graded at this level)',
           '- Test files: 5; unplaced: 5',
         ].join('\n'),
       );
     });

     it('prints the journey grid', () => {
       expect(md).toContain(
         '| Journey | unit | api | ui_e2e | manual | perf | a11y |',
       );
       expect(md).toContain(
         '| member-login (undeclared) | gap | gap | files (1) | unknown (no catalog adapter) | gap | gap |',
       );
     });

     it('flags unmapped and unclassified deployables', () => {
       expect(md).toContain('| console/admin | mfe | **unmapped** |');
       expect(md).toContain('| packages/ui | package | exempt (package) |');
       expect(md).toContain(
         'Unmapped deployables (2): apps/api, console/admin.',
       );
       expect(md).toContain(
         'Unclassified (1): tools/legacy-widget (webpack.config.js).',
       );
     });

     it('lists unplaced items with their reason', () => {
       expect(md).toContain('## Unplaced (5)');
       expect(md).toContain('- apps/web/lib/points.test.ts: no journey');
       expect(md).toContain(
         '- apps/web/e2e/reset.spec.ts ("member resets a password"): result names a file not in the tree',
       );
     });
   });

   describe('toJson', () => {
     const json = toJson(map) as Record<string, unknown>;

     it('carries the preview schema id and the denominators', () => {
       expect(json.schema).toBe(PREVIEW_SCHEMA);
       expect(json.static).toBe('files');
       expect(json.denominator).toEqual({
         journeys: 1,
         excludedJourneys: 0,
         undeclaredJourneys: 1,
         deployables: 4,
         unmapped: 2,
         unclassified: 1,
         endpoints: 5,
         finderFailures: 0,
         testFiles: 5,
         unplaced: 5,
       });
     });

     it('does not claim an unmapped-endpoint count it did not grade', () => {
       expect(JSON.stringify(json)).not.toContain('unmappedEndpoints');
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-render.test.ts`: fails.
3. Create `ts/src/coverage-map/render.ts`:

   ```ts
   /**
    * The P1 report: Markdown for people, preview JSON for tools. Both print
    * every denominator. The JSON id is `canary.coverage-preview/0` until P2
    * publishes `canary.coverage/1`; there is no "N of M" headline until cells
    * are graded from runs (P2).
    */
   import type { Cell } from './grade.js';
   import type { CoverageMap, DeployableRow, JourneyRow } from './map.js';
   import { DEPTHS, type UnplacedReason } from './types.js';

   export const PREVIEW_SCHEMA = 'canary.coverage-preview/0';

   export interface Denominator {
     journeys: number;
     excludedJourneys: number;
     undeclaredJourneys: number;
     deployables: number;
     unmapped: number;
     unclassified: number;
     endpoints: number;
     finderFailures: number;
     testFiles: number;
     unplaced: number;
   }

   const live = (m: CoverageMap): JourneyRow[] =>
     m.journeys.filter((j) => j.excluded === null);

   export const unmappedOf = (m: CoverageMap): DeployableRow[] =>
     m.deployables.filter((d) => !d.mapped && !d.exempt);

   export function denominator(m: CoverageMap): Denominator {
     const counted = live(m);
     return {
       journeys: counted.length,
       excludedJourneys: m.journeys.length - counted.length,
       undeclaredJourneys: counted.filter((j) => j.undeclared).length,
       deployables: m.deployables.length,
       unmapped: unmappedOf(m).length,
       unclassified: m.unclassified.length,
       endpoints: m.endpoints.length,
       finderFailures: m.finderFailures.length,
       testFiles: m.testFiles,
       unplaced: m.unplaced.length,
     };
   }

   export function toJson(m: CoverageMap): Record<string, unknown> {
     return {
       schema: PREVIEW_SCHEMA,
       static: 'files',
       gitignore: m.gitignore,
       depths: [...DEPTHS],
       denominator: denominator(m),
       journeys: m.journeys.map((j) => ({
         id: j.id,
         name: j.name,
         ui: j.ui,
         sources: j.sources,
         template: j.template,
         undeclared: j.undeclared,
         excluded: j.excluded,
         deployables: j.deployables,
         paths: j.paths,
         cells: j.cells,
       })),
       deployables: m.deployables.map((d) => ({
         id: d.id,
         kind: d.kind,
         markers: d.markers,
         mapped: d.mapped,
         exempt: d.exempt,
       })),
       unclassified: m.unclassified,
       endpoints: m.endpoints,
       finderFailures: m.finderFailures,
       unplaced: m.unplaced,
       suggestions: m.suggestions,
     };
   }

   export function renderMarkdown(m: CoverageMap): string {
     return [
       header(m),
       journeysSection(m),
       excludedSection(m),
       deployablesSection(m),
       endpointsSection(m),
       unplacedSection(m),
       suggestionsSection(m),
     ]
       .filter((s) => s !== '')
       .join('\n\n');
   }

   function header(m: CoverageMap): string {
     const d = denominator(m);
     const failed =
       d.finderFailures > 0 ? `; ${d.finderFailures} finder failure(s)` : '';
     const lines = [
       '# Coverage map (static level: files)',
       '',
       `- Journeys: ${d.journeys} (${d.undeclaredJourneys} undeclared; ${d.excludedJourneys} excluded, not counted)`,
       `- Deployables: ${d.deployables} (${d.unmapped} unmapped; ${d.unclassified} unclassified)`,
       `- Endpoints: ${d.endpoints} (reachability not graded at this level${failed})`,
       `- Test files: ${d.testFiles}; unplaced: ${d.unplaced}`,
     ];
     if (!m.gitignore) {
       lines.push(
         '',
         'Note: not a git checkout, so .gitignore was not applied (dependency, build and vendor directories were still skipped).',
       );
     }
     return lines.join('\n');
   }

   function cellText(c: Cell): string {
     if (c.state === undefined) return `files (${c.tests})`;
     return c.source === undefined ? c.state : `${c.state} (${c.source})`;
   }

   function journeyLabel(j: JourneyRow): string {
     const notes = [
       j.undeclared ? 'undeclared' : '',
       j.ui ? '' : 'no UI',
       j.template ?? '',
     ].filter((s) => s !== '');
     return notes.length > 0 ? `${j.id} (${notes.join(', ')})` : j.id;
   }

   function journeysSection(m: CoverageMap): string {
     const rows = live(m);
     if (rows.length === 0) {
       return '## Journeys\n\nNo journey is declared or named by a test. Declare journeys in .canary/coverage.json, or report `features` from the suite (ADR 0052).';
     }
     return [
       '## Journeys',
       '',
       `| Journey | ${DEPTHS.join(' | ')} |`,
       `| --- |${' --- |'.repeat(DEPTHS.length)}`,
       ...rows.map(
         (j) =>
           `| ${journeyLabel(j)} | ${DEPTHS.map((d) => cellText(j.cells[d])).join(' | ')} |`,
       ),
     ].join('\n');
   }

   function excludedSection(m: CoverageMap): string {
     const rows = m.journeys.flatMap((j) =>
       j.excluded === null
         ? []
         : [
             `- ${j.id} (${j.template ?? 'manifest'}): ${j.excluded.reason}; ${j.excluded.issue}`,
           ],
     );
     return rows.length === 0
       ? ''
       : ['## Excluded journeys (not counted)', '', ...rows].join('\n');
   }

   function mappedText(d: DeployableRow): string {
     if (d.exempt) return 'exempt (package)';
     return d.mapped ? 'yes' : '**unmapped**';
   }

   function deployablesSection(m: CoverageMap): string {
     const lines = [
       '## Deployables',
       '',
       '| Deployable | Kind | Mapped |',
       '| --- | --- | --- |',
       ...m.deployables.map(
         (d) => `| ${d.id} | ${d.kind} | ${mappedText(d)} |`,
       ),
     ];
     const un = unmappedOf(m);
     if (un.length > 0) {
       lines.push(
         '',
         `Unmapped deployables (${un.length}): ${un.map((d) => d.id).join(', ')}. No journey lists them and no test inside them is attributed to a journey.`,
       );
     }
     if (m.unclassified.length > 0) {
       const list = m.unclassified
         .map((u) => `${u.id} (${u.markers.join(', ')})`)
         .join('; ');
       lines.push(
         '',
         `Unclassified (${m.unclassified.length}): ${list}. A marker was found that no kind rule recognises.`,
       );
     }
     return lines.join('\n');
   }

   function endpointsSection(m: CoverageMap): string {
     if (m.endpoints.length === 0 && m.finderFailures.length === 0) return '';
     const lines = [
       '## Endpoints',
       '',
       ...m.endpoints.map(
         (e) => `- ${e.deployable}: ${e.method} ${e.path} (${e.source})`,
       ),
     ];
     if (m.finderFailures.length > 0) {
       lines.push(
         '',
         'Finders that failed (their endpoints are unknown, not absent):',
         ...m.finderFailures.map(
           (f) => `- ${f.deployable}: ${f.finder}: ${f.error}`,
         ),
       );
     }
     return lines.join('\n');
   }

   const REASONS: Readonly<Record<UnplacedReason, string>> = {
     'no-journey': 'no journey',
     'no-depth': 'no depth',
     'ambiguous-deployable': 'more than one journey lists its deployable',
     'not-in-tree': 'result names a file not in the tree',
   };

   function unplacedSection(m: CoverageMap): string {
     if (m.unplaced.length === 0) return '';
     return [
       `## Unplaced (${m.unplaced.length})`,
       '',
       ...m.unplaced.map(
         (u) =>
           `- ${u.file}${u.title === undefined ? '' : ` ("${u.title}")`}: ${REASONS[u.reason]}`,
       ),
     ].join('\n');
   }

   function suggestionsSection(m: CoverageMap): string {
     if (m.suggestions.length === 0) return '';
     return [
       '## Suggested templates (not applied)',
       '',
       ...m.suggestions.map(
         (s) =>
           `- ${s.deployable} (${s.kind}) matches ${s.template}. To require its journeys, add "${s.template}" to "extends" in .canary/coverage.json.`,
       ),
     ].join('\n');
   }
   ```

4. Run the test: passes.
5. Commit protocol. Message:
   `feat(coverage-map): Markdown and preview JSON, denominators first (#1857)`

### Task 20: `canary coverage-map report`

**Depends on:** Task 19 | **Files:** ts/src/coverage-map/cli.ts,
ts/test/coverage-map-cli.test.ts | **Criteria:** C1, C3, C4, truth 6

1. Write `ts/test/coverage-map-cli.test.ts`:

   ```ts
   import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
   import { tmpdir } from 'node:os';
   import { dirname, join } from 'node:path';
   import { fileURLToPath } from 'node:url';
   import { afterEach, describe, expect, it } from 'vitest';

   import { CliExitError } from '../src/cli-common.js';
   import { EXIT_ABSTAINED } from '../src/core/gate-result.js';
   import { buildCoverageMapCommand } from '../src/coverage-map/cli.js';

   const FIXTURE = join(
     dirname(fileURLToPath(import.meta.url)),
     'fixtures',
     'coverage-map',
     'monorepo',
   );
   let tmp = '';
   afterEach(() => {
     if (tmp !== '') rmSync(tmp, { recursive: true, force: true });
     tmp = '';
   });

   async function report(
     args: string[],
   ): Promise<{ code: number; out: string; err: string }> {
     const out: string[] = [];
     const err: string[] = [];
     const cmd = buildCoverageMapCommand({
       out: (s) => out.push(s),
       err: (s) => err.push(s),
       cwd: () => FIXTURE,
     });
     let code = 0;
     try {
       await cmd.parseAsync(['report', ...args], { from: 'user' });
     } catch (e) {
       if (e instanceof CliExitError) code = e.code;
       else throw e;
     }
     return { code, out: out.join('\n'), err: err.join('\n') };
   }

   describe('canary coverage-map report', () => {
     it('lists console/admin as an unmapped mfe with no configuration (criterion 1)', async () => {
       const r = await report(['--root', FIXTURE]);
       expect(r.code).toBe(0);
       expect(r.out).toContain('| console/admin | mfe | **unmapped** |');
       expect(r.out).toContain(
         'Unmapped deployables (3): apps/api, apps/web, console/admin.',
       );
     });

     it('prints the deployable count and the unclassified row (criterion 3)', async () => {
       const r = await report(['--root', FIXTURE]);
       expect(r.out).toContain('- Deployables: 4 (3 unmapped; 1 unclassified)');
       expect(r.out).toContain(
         'Unclassified (1): tools/legacy-widget (webpack.config.js).',
       );
     });

     it('lists unplaced items, resolving --runs against the working directory (criterion 4)', async () => {
       const r = await report([
         '--root',
         FIXTURE,
         '--runs',
         'runs/web-e2e.run.json',
       ]);
       expect(r.code).toBe(0);
       expect(r.out).toContain('## Unplaced (5)');
       expect(r.out).toContain(
         '- console/admin/app/utils/format.test.js: no journey',
       );
     });

     it('prints preview JSON with --json', async () => {
       const r = await report(['--root', FIXTURE, '--json']);
       const json = JSON.parse(r.out) as {
         schema: string;
         deployables: { id: string; mapped: boolean; kind: string }[];
       };
       expect(json.schema).toBe('canary.coverage-preview/0');
       expect(
         json.deployables.find((d) => d.id === 'console/admin'),
       ).toMatchObject({ kind: 'mfe', mapped: false });
     });

     it('abstains with exit 3, never a pass, when there is nothing to map', async () => {
       tmp = mkdtempSync(join(tmpdir(), 'cm-cli-'));
       const r = await report(['--root', tmp]);
       expect(r.code).toBe(EXIT_ABSTAINED);
       expect(r.out).toMatch(
         /^Abstained: 0 journeys and 0 deployables under .*; this is not a pass\.$/,
       );
     });

     it('exits 2 and names the entry when notApplicable lacks a reason (criterion 18)', async () => {
       tmp = mkdtempSync(join(tmpdir(), 'cm-cli-'));
       mkdirSync(join(tmp, '.canary'));
       writeFileSync(
         join(tmp, '.canary', 'coverage.json'),
         JSON.stringify({
           schema: 'canary.coverage-config/1',
           notApplicable: [
             {
               journey: 'acme:member-app/login',
               issue: 'https://github.com/acme/app/issues/1',
             },
           ],
         }),
       );
       const r = await report(['--root', tmp]);
       expect(r.code).toBe(2);
       expect(r.err).toBe(
         'coverage-map: .canary/coverage.json: notApplicable[0]: "reason" required',
       );
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-cli.test.ts`: fails.
3. Create `ts/src/coverage-map/cli.ts`:

   ```ts
   /**
    * `canary coverage-map` (wildcat, #1857): is every journey covered at every
    * depth? P1 ships `report` at the `files` static level; `baseline`,
    * `check` and `gaps` arrive in P3 and P5. Tier-0: no model, no network,
    * no secrets.
    *
    * Exit codes:
    *   - 0: the map was printed.
    *   - 2: the manifest, a template or a `--runs` file is invalid (each
    *     problem is named on stderr).
    *   - 3 (EXIT_ABSTAINED): no journeys and no deployables. Nothing was
    *     mapped, and that is not a pass.
    */
   import { resolve } from 'node:path';
   import { Command } from 'commander';

   import {
     CliExitError,
     jsonIndent2,
     normalizeUsageExit,
   } from '../cli-common.js';
   import { EXIT_ABSTAINED } from '../core/gate-result.js';
   import type { MainDeps } from '../main-deps.js';
   import { buildFromRoot } from './build.js';
   import {
     PREVIEW_SCHEMA,
     denominator,
     renderMarkdown,
     toJson,
   } from './render.js';

   type Deps = Pick<MainDeps, 'out' | 'err' | 'cwd'>;

   interface ReportOpts {
     root?: string;
     config?: string;
     runs?: string[];
     json?: boolean;
   }

   function runReport(opts: ReportOpts, deps: Deps): void {
     const root = resolve(opts.root ?? deps.cwd());
     const runs = (opts.runs ?? []).map((p) => resolve(deps.cwd(), p));
     const built = buildFromRoot(
       root,
       opts.config === undefined ? { runs } : { runs, config: opts.config },
     );
     if (built.map === null) {
       for (const e of built.errors) deps.err(`coverage-map: ${e}`);
       throw new CliExitError(2);
     }
     const d = denominator(built.map);
     if (d.journeys === 0 && d.deployables === 0) {
       deps.out(
         `Abstained: 0 journeys and 0 deployables under ${root} (${built.map.files} files listed, ${d.unclassified} unclassified, ${d.testFiles} test files); this is not a pass.`,
       );
       throw new CliExitError(EXIT_ABSTAINED);
     }
     deps.out(
       opts.json === true
         ? jsonIndent2(toJson(built.map))
         : renderMarkdown(built.map),
     );
   }

   export function buildCoverageMapCommand(deps: Deps): Command {
     const command = new Command('coverage-map');
     command.description(
       'Journeys x depths: is every journey covered at every depth? (P1: report at the files level)',
     );
     command
       .command('report')
       .description(
         'Print the map: deployables (mapped, unmapped, unclassified), journeys x depths at the files level, endpoints, unplaced tests and template suggestions.',
       )
       .option('--root <dir>', 'Repository root (default: current directory).')
       .option(
         '--config <path>',
         'Manifest path relative to --root (default: .canary/coverage.json).',
       )
       .option(
         '--runs <files...>',
         'canary.run/1 files whose results name features and levels.',
       )
       .option('--json', `Print ${PREVIEW_SCHEMA} JSON instead of Markdown.`)
       .exitOverride(normalizeUsageExit)
       .action((opts: ReportOpts) => {
         runReport(opts, deps);
       });
     return command;
   }
   ```

4. Run the test: passes. Run `harness check-deps` (the file binds to the `cli`
   layer, which now allows `coverage-map`).
5. Commit protocol. Message:
   `feat(coverage-map): canary coverage-map report (#1857)`

### Task 21: Register the command

**Depends on:** Task 20 | **Files:** ts/src/commands/audit/cli.ts,
ts/test/cli-command-registry.test.ts

1. In `ts/test/cli-command-registry.test.ts`, insert `'coverage-map',` into
   `EXPECTED_COMMANDS` directly after `'evidence',`.
2. Run `cd ts && npx vitest run test/cli-command-registry.test.ts`: fails (order
   mismatch).
3. In `ts/src/commands/audit/cli.ts`, add
   `import { buildCoverageMapCommand } from '../../coverage-map/cli.js';` after
   the `buildEvidenceCommand` import, and append
   `(deps) => buildCoverageMapCommand(deps),` after the evidence entry. Update
   the module comment's list to read "closure, rewind, test order, critical
   areas, evidence, coverage map."
4. Run the registry test: passes (the audit registry now has 8 imports, under
   the cap of 12). Run
   `cd ts && npx vitest run test/canary-cli.test.ts test/cli-failure-visibility.test.ts`
   to confirm nothing else pins the command list.
5. Smoke (the denominators print):

   ```bash
   cd ts && npm run build
   node bin/canary.js coverage-map report --root test/fixtures/coverage-map/monorepo | head -8
   ```

6. Commit protocol. Message:
   `feat(coverage-map): register canary coverage-map (#1857)`

**Milestone M3 boundary.**

### Task 22: Templated fixture end to end

[checkpoint:human-verify] Show the Markdown report for the templated fixture
(excluded row, `gap` cells, the suggestion line) before committing.

**Depends on:** Tasks 9, 11, 21 | **Files:** .gitignore,
ts/test/coverage-map-templates-e2e.test.ts,
ts/test/fixtures/coverage-map/templated/\*\* | **Criteria:** C18, C19

1. Write `ts/test/coverage-map-templates-e2e.test.ts`:

   ```ts
   import { dirname, join } from 'node:path';
   import { fileURLToPath } from 'node:url';
   import { describe, expect, it } from 'vitest';

   import { buildFromRoot } from '../src/coverage-map/build.js';
   import { renderMarkdown } from '../src/coverage-map/render.js';
   import { DEPTHS } from '../src/coverage-map/types.js';

   const FIXTURE = join(
     dirname(fileURLToPath(import.meta.url)),
     'fixtures',
     'coverage-map',
     'templated',
   );
   const r = buildFromRoot(FIXTURE);
   if (r.map === null) throw new Error(r.errors.join('\n'));
   const map = r.map;
   const row = (id: string) => {
     const j = map.journeys.find((x) => x.id === id);
     if (j === undefined) throw new Error(`no journey ${id}`);
     return j;
   };

   describe('extends with templates (criterion 18)', () => {
     it('shows every template journey', () => {
       expect(map.journeys.map((j) => j.id)).toEqual([
         'login',
         'profile',
         'points-history',
       ]);
     });

     it('reads gap at every applicable automated depth of a journey no test reaches', () => {
       const cells = row('profile').cells;
       for (const d of DEPTHS.filter((x) => x !== 'manual')) {
         expect(cells[d], d).toEqual({
           static: 'none',
           tests: 0,
           state: 'gap',
         });
       }
       expect(cells.manual.state).toBe('unknown');
     });

     it('merges the repo journey into the template one', () => {
       expect(row('login').sources).toEqual(['template', 'manifest']);
       expect(row('login').cells.ui_e2e).toEqual({ static: 'files', tests: 1 });
     });

     it('reads excluded, never na, on every cell of a notApplicable journey', () => {
       const cells = row('points-history').cells;
       expect(DEPTHS.map((d) => cells[d].state)).toEqual(
         Array(6).fill('excluded'),
       );
     });
   });

   describe('template suggestion (criterion 19)', () => {
     it('suggests acme:admin-console for console/admin and adds none of its journeys', () => {
       expect(map.suggestions).toEqual([
         {
           deployable: 'console/admin',
           kind: 'mfe',
           template: 'acme:admin-console',
         },
       ]);
       expect(
         map.journeys.some((j) => j.template === 'acme:admin-console'),
       ).toBe(false);
     });

     it('prints the suggestion and the excluded row, and does not count it', () => {
       const md = renderMarkdown(map);
       expect(md).toContain(
         '- Journeys: 2 (0 undeclared; 1 excluded, not counted)',
       );
       expect(md).toContain('## Excluded journeys (not counted)');
       expect(md).toContain(
         '- console/admin (mfe) matches acme:admin-console. To require its journeys, add "acme:admin-console" to "extends" in .canary/coverage.json.',
       );
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-templates-e2e.test.ts`: fails
   (fixture missing).
3. In the root `.gitignore`, directly after the `.canary/` line, add:

   ```gitignore
   # coverage-map fixtures commit their .canary/ manifest and templates (wildcat).
   !ts/test/fixtures/coverage-map/**/.canary/
   ```

4. Create `ts/test/fixtures/coverage-map/templated/`:
   - `.canary/coverage.json`:

     ```json
     {
       "schema": "canary.coverage-config/1",
       "extends": ["acme:member-app"],
       "notApplicable": [
         {
           "journey": "acme:member-app/points-history",
           "reason": "This product shows no points history",
           "issue": "https://github.com/acme/app/issues/1"
         }
       ],
       "journeys": [{ "id": "login", "paths": ["apps/web/e2e/**"] }]
     }
     ```

   - `.canary/coverage-templates/acme/member-app.json`:

     ```json
     {
       "schema": "canary.coverage-template/1",
       "id": "acme:member-app",
       "match": { "kinds": ["web", "mobile"] },
       "journeys": [
         { "id": "login", "name": "Sign in", "ui": true },
         { "id": "profile", "name": "Edit profile", "ui": true },
         { "id": "points-history", "name": "Points history", "ui": true }
       ]
     }
     ```

   - `.canary/coverage-templates/acme/admin-console.json`:

     ```json
     {
       "schema": "canary.coverage-template/1",
       "id": "acme:admin-console",
       "match": { "kinds": ["mfe"], "paths": ["**/admin"] },
       "journeys": [
         { "id": "member-lookup", "name": "Member lookup", "ui": true },
         {
           "id": "account-adjustment",
           "name": "Account adjustment",
           "ui": true
         }
       ]
     }
     ```

   - `apps/web/next.config.mjs`: `export default {};`
   - `apps/web/e2e/login.spec.ts`: same content as the monorepo fixture's.
   - `console/admin/package.json`:
     `{ "name": "acme-admin-console", "private": true }`
   - `console/admin/internals/webpack/webpack.prod.babel.js`: same content as
     the monorepo fixture's.

5. Verify the negation. The first prints `1` (not ignored), the second still
   prints `0`:

   ```bash
   git check-ignore -q ts/test/fixtures/coverage-map/templated/.canary/coverage.json; echo $?
   git check-ignore -q ts/.canary/x; echo $?
   ```

6. Run the test: passes. Run
   `cd ts && npx vitest run test/agent-artifact-ignores.test.ts`: passes.
7. `[checkpoint:human-verify]`: show
   `cd ts && npm run build && node bin/canary.js coverage-map report --root test/fixtures/coverage-map/templated`
   output.
8. `git add .gitignore ts/test/coverage-map-templates-e2e.test.ts ts/test/fixtures/coverage-map/templated`
   and confirm 7 fixture files are staged. Commit protocol. Message:
   `test(coverage-map): templates end to end: required, excluded, suggested (#1857)`

### Task 23: Tier-0 guard

**Depends on:** Task 20 | **Files:** ts/test/coverage-map-tier0.test.ts |
**Category:** nfr

1. Write `ts/test/coverage-map-tier0.test.ts`:

   ```ts
   /**
    * coverage-map is Tier-0 (wildcat CLI section, criterion 15): no model
    * import, no network, no secrets. Scans every module under
    * ts/src/coverage-map/ directly. P2 extends this to the import closure.
    */
   import { readdirSync, readFileSync } from 'node:fs';
   import { dirname, join } from 'node:path';
   import { fileURLToPath } from 'node:url';
   import { describe, expect, it } from 'vitest';

   const DIR = join(
     dirname(fileURLToPath(import.meta.url)),
     '..',
     'src',
     'coverage-map',
   );
   const MODEL = [
     /^@anthropic-ai\//,
     /^openai$/,
     /^@openai\//,
     /^@google\/(generative-ai|genai)$/,
     /^@google-cloud\/vertexai$/,
     /^@mistralai\//,
     /^cohere-ai$/,
     /^ollama$/,
     /^langchain$/,
     /^@langchain\//,
     /^ai$/,
   ];
   const NETWORK = [
     /^(node:)?(http|https|http2|net|tls|dgram|dns)$/,
     /^undici$/,
     /^axios$/,
     /^node-fetch$/,
     /^@supabase\//,
   ];

   const sources = readdirSync(DIR)
     .filter((f) => f.endsWith('.ts'))
     .map((f) => ({ f, text: readFileSync(join(DIR, f), 'utf-8') }));
   const specifiers = sources.flatMap(({ f, text }) =>
     [...text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map(
       (m) => ({ f, spec: m[1] ?? '' }),
     ),
   );

   describe('coverage-map is Tier-0', () => {
     it('scans a non-zero set of modules', () => {
       expect(sources.length).toBeGreaterThanOrEqual(17);
       expect(specifiers.length).toBeGreaterThan(0);
     });

     it('imports no model SDK', () => {
       expect(
         specifiers.filter(({ spec }) => MODEL.some((re) => re.test(spec))),
       ).toEqual([]);
     });

     it('imports no network module and calls no global fetch', () => {
       expect(
         specifiers.filter(({ spec }) => NETWORK.some((re) => re.test(spec))),
       ).toEqual([]);
       expect(
         sources
           .filter(({ text }) => /\bfetch\s*\(/.test(text))
           .map(({ f }) => f),
       ).toEqual([]);
     });

     it('reads the environment only in tree.ts, to drop GIT_* before git', () => {
       expect(
         sources
           .filter(({ text }) => /process\.env/.test(text))
           .map(({ f }) => f),
       ).toEqual(['tree.ts']);
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-tier0.test.ts`: passes on the
   first run (a guard over existing code). Prove it bites: temporarily add
   `import 'node:https';` to `ts/src/coverage-map/glob.ts`, re-run, see the
   network test fail, then revert with
   `git checkout ts/src/coverage-map/glob.ts`.
3. Commit protocol. Message:
   `test(coverage-map): guard Tier-0: no model, no network, no env reads (#1857)`

### Task 24: Registry row with the codename column

DECIDED 2026-12-21: option B, `coverage-map` (spec D11: no `canary-` prefix in
public ids). If `bop-name-registry.test.ts` or the step 2 regex assumes every
name starts with `canary-`, widen it to accept `coverage-map` explicitly; do not
rename the row to fit the test.

**Depends on:** none | **Files:** docs/naming-registry.md

1. Run `cd ts && npx vitest run test/bop-name-registry.test.ts`: passes
   (baseline).
2. Add the column to every registry row (from the repo root):

   ```bash
   node -e "const fs=require('fs');const p='docs/naming-registry.md';const s=fs.readFileSync(p,'utf8');const i=s.indexOf('## The registry');const head=s.slice(0,i);const tail=s.slice(i).split('\n').map(l=>/^\| \x60(canary-[a-z0-9-]+|oracle)\x60/.test(l)?l+' \u2014 |':l).join('\n');fs.writeFileSync(p,head+tail)"
   ```

3. Edit the table header and separator to
   `| Name | Status | Issue | Claim | Codename |` and
   `| --- | --- | --- | --- | --- |`, then insert in alphabetical position
   (after the `canary-*` rows if the table is sorted by full name):

   ```text
   | `coverage-map` | reserved | 1857 | Journeys x depths coverage map: every journey covered at every depth | `wildcat` |
   ```

4. In the paragraph under `## The registry`, add: "`Codename` is the internal
   Birds of Prey name used in ADRs, change directories, roadmap rows and issues
   (#1773); the public id stays descriptive. `—` means none is assigned."
5. `npx prettier --write docs/naming-registry.md` (repo root) to realign the
   table.
6. Run `cd ts && npx vitest run test/bop-name-registry.test.ts`: passes (the
   parser reads the first three cells). Run
   `npx --yes markdownlint-cli@0.50.1 docs/naming-registry.md`: clean.
7. Commit protocol. Message:
   `docs(registry): codename column; reserve coverage-map (wildcat) (#1857)`

### Task 25: Guide, guide index and README row

**Depends on:** Task 22 | **Files:** docs/guides/coverage-map.md,
docs/guides/index.md, README.md | **Category:** integration

1. Create `docs/guides/coverage-map.md`:

   ````markdown
   # canary coverage-map

   Is every journey covered at every depth? `coverage-map` (codename `wildcat`,
   [spec](../changes/wildcat/proposal.md), #1857) answers per journey, not per
   file. This guide covers phase 1: discovery, journeys and the report at the
   `files` static level. Run-based states (`covered`, `stale`), the PR ratchet
   and gap hand-off arrive in later phases.

   ## Run it

   ```bash
   canary coverage-map report
   canary coverage-map report --root path/to/repo --json
   canary coverage-map report --runs test-results/run.json
   ```

   Exit 0 prints the map. Exit 2 names every invalid manifest, template or runs
   entry. Exit 3 means no journeys and no deployables were found: nothing was
   mapped, and that is not a pass.

   ## What it reads

   - **Deployables** come from framework markers anywhere in the checkout
     (`next.config.*`, an Expo `app.json`, a module-federation webpack config,
     `serverless.*`, `sanity.config.*`, a `package.json` with `main` or
     `exports`, and more). Workspace config is never read, so an app outside the
     workspace still shows. The table is data:
     `ts/src/coverage-map/markers.json`. A directory whose only marker no rule
     recognises is `unclassified`.
   - **Journeys** come from the suite (`features` on `canary.run/1` results,
     [ADR 0052](../knowledge/decisions/0052-the-suite-says-what-it-covers.md)),
     then `.canary/coverage.json`, then templates it `extends`. A journey only a
     test names is shown as `undeclared`.
   - **Depths** are `unit`, `api`, `ui_e2e`, `manual`, `perf` and `a11y`. A
     suite level wins (`integration` and `contract` read `api`, `e2e` reads
     `ui_e2e`); otherwise the runner decides (Playwright with `page` is
     `ui_e2e`, supertest is `api`, k6 is `perf`, axe adds `a11y`).

   ## The manifest

   ```json
   {
     "schema": "canary.coverage-config/1",
     "extends": ["acme:member-app"],
     "notApplicable": [
       {
         "journey": "acme:member-app/points-history",
         "reason": "<why>",
         "issue": "<url>"
       }
     ],
     "journeys": [{ "id": "login", "paths": ["apps/web/e2e/**"] }],
     "noUi": ["partner-feed-ingest"]
   }
   ```

   `journeys` may instead be `{ "from": "<file>" }`, a JSON array of journeys or
   `{ "journeys": [...] }`. A `notApplicable` entry without `reason` and `issue`
   fails validation; with both, the row reads `excluded` and is not counted. A
   template journey cannot be lowered with `noUi`.

   ## Templates

   Phase 1 reads templates from
   `.canary/coverage-templates/<namespace>/<name>.json` (template
   `<namespace>:<name>`, schema `canary.coverage-template/1`) with a `match`
   (`kinds`, `paths`) and `journeys` (`id`, `name`, `ui`). When a deployable
   matches a template the manifest does not extend, the report suggests it and
   never applies it.

   ## Reading the report

   - Every count prints first: journeys, deployables (unmapped, unclassified),
     endpoints, test files and unplaced items.
   - A cell reads `files (n)` when test files exist for that journey and depth,
     `gap` when none do, `na` for `ui_e2e` and `a11y` on a `ui: false` journey,
     and `unknown (no catalog adapter)` for `manual`.
   - A deployable is `unmapped` when no journey lists it and no test inside it
     is placed on a journey. `package` deployables are exempt.
   - `Unplaced` lists test files with no journey, no depth, or a deployable two
     journeys share, and run results naming a file not in the tree.
   - Endpoints (Next.js route handlers and OpenAPI paths) are listed and
     counted. Whether a test reaches each is graded in a later phase.

   `--json` prints `canary.coverage-preview/0`. The stable `canary.coverage/1`
   schema comes with run-based grading.
   ````

2. In `docs/guides/index.md`, insert before `### [LLM Providers Guide]`:

   ```markdown
   ### [Coverage Map Guide](./coverage-map.md)

   `canary coverage-map report` lists every deployable in the tree from
   framework markers, places tests on journeys and depths, and prints the map
   with every denominator. Covers the manifest, templates, unmapped and
   unclassified deployables, and unplaced tests.

   **Best for:** Asking "which journeys have no browser test?" in any repo
   shape, including apps outside the workspace.
   ```

3. In `README.md`, add after the `canary critical-areas` CLI row (prettier
   realigns the columns):

   ```text
   | `canary coverage-map report` | CLI, deterministic — journeys x depths at the files level; lists unmapped deployables. |
   ```

4. `npx prettier --write docs/guides/coverage-map.md docs/guides/index.md README.md`
   (repo root). Then all of these pass:

   ```bash
   npx --yes markdownlint-cli@0.50.1 docs/guides/coverage-map.md docs/guides/index.md README.md
   node scripts/check_doc_fences.mjs
   (cd ts && npx vitest run test/doc-links.test.ts test/docs-ratchet.test.ts)
   ```

5. Commit protocol. Message:
   `docs(coverage-map): guide for the files-level report (#1857)`

### Task 26: CHANGELOG and AGENTS.md layer note

**Depends on:** Task 25 | **Files:** CHANGELOG.md, AGENTS.md | **Category:**
integration

1. In `CHANGELOG.md`, insert under `## [Unreleased]`, before `### Fixed`:

   ```markdown
   ### Added

   - **`canary coverage-map report` maps journeys to depths and lists every
     deployable in the tree (#1857, wildcat phase 1).** Deployables are found
     from framework markers anywhere in the checkout, never from workspace
     config, so an app outside the workspace shows as `unmapped` instead of not
     at all. Journeys come from suite `features`, `.canary/coverage.json` and
     templates it `extends`; each test file is placed on a journey and a depth
     or listed as `unplaced` with the reason. The report prints every
     denominator and exits 3 when it finds no journeys and no deployables.
   ```

2. In `AGENTS.md`, after the sentence ending "and the domain layer does not get
   `composition`.", add: "`coverage-map` (`ts/src/coverage-map/**`, wildcat)
   allows only `core` and `util`; its `cli.ts` binds to `cli`, which allows
   `coverage-map`."
3. `npx prettier --write CHANGELOG.md AGENTS.md` (repo root). Run
   `cd ts && npm run format:check` (it covers `../AGENTS.md`) and
   `cd ts && npx vitest run test/changelog-hygiene.test.ts`: pass.
4. Commit protocol. Message:
   `docs(coverage-map): changelog entry and layer note (#1857)`

### Task 27: Four-gate check on the branch

[checkpoint:human-verify] Report the denominators of each gate, not just exit
codes.

**Depends on:** Tasks 1-26 | **Files:** none

1. `git fetch origin && git rebase origin/main` if `main` moved (resolve, then
   re-run everything below).
2. From `ts/`: `npm run typecheck`, `npm run format:check`, `npm run build`,
   `npm test`. Record the test-file and test counts, and that coverage floors
   held.
3. From the repo root: `harness validate`, `harness check-deps`,
   `node scripts/check_removed_symbols.mjs` (prints `clean`),
   `npx --yes markdownlint-cli@0.50.1 "**/*.md" .harness/learnings.md`,
   `node scripts/check_doc_fences.mjs`.
4. The count of coverage-map tests is non-zero and all pass:

   ```bash
   cd ts && npx vitest run test/coverage-map-*.test.ts --reporter=verbose | tail -5
   ```

5. Any failure unrelated to this branch: confirm it on `main`, then file an
   issue (Rule 11) rather than leaving it.

**Milestone M4 boundary.** P1 is ready for review and the Canary test pipeline.

## Traceability

| Truth                        | Tasks              |
| ---------------------------- | ------------------ |
| 1 (C1 unmapped console)      | 7, 17, 18, 20      |
| 2 (C3 markers, unclassified) | 4, 6, 7, 19, 20    |
| 3 (C4 unplaced)              | 13, 17, 18, 19, 20 |
| 4 (C18 extends, excluded)    | 8, 11, 16, 22      |
| 5 (C19 suggestion)           | 9, 17, 22          |
| 6 (denominators, exit 3)     | 19, 20             |
| 7 (level aliases, runner)    | 12, 13             |
| 8 (endpoint finders)         | 14, 15, 17, 18     |
| 9 (registry)                 | 24                 |
| 10 (Tier-0)                  | 3, 23              |

## Out of scope (later phases)

`wired` and CI parsing, result readers beyond `canary.run/1`, cell states from
runs and the window, the headline and `canary.coverage/1` (P2); `baseline`,
`check`, waiver validation, endpoint reachability, the Action input (P3);
manifest `links` and `broken` (P4); `gaps --json`, `canary init --dir`, the
skill (P5); `CatalogAdapter`, overlay template and finder loading, package
exports (P6); ADRs for D2/D3, D8 and D10 (P2, P5, P6).
