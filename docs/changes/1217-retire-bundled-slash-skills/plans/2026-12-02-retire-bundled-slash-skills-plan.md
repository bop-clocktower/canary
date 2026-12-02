# Plan: Retire the bundled flat slash-command skills

**Date:** 2026-12-02 | **Spec:**
`docs/changes/1217-retire-bundled-slash-skills/proposal.md` | **Issue:** #1217 |
**Tasks:** 6 | **Time:** ~25 min | **Integration Tier:** small

## Goal

`canary skills list`, `canary skills run` and `SkillRegistry.discover()` /
`find()` stop surfacing `/canary:generate`, `/canary:init` and
`/canary:migrate`, because the three flat files and the registry tier that read
them are gone.

## Observable Truths (Acceptance Criteria)

1. When `new SkillRegistry(emptyHome, <repo>/agents/skills).discover(root)`
   runs, the result shall contain no `canary:generate`, `canary:init` or
   `canary:migrate`, and shall still be non-empty (spec SC1).
2. When an injected `agents/skills` dir holds flat `alpha.md` and
   `canary:init.md`, `discover()` shall return `[]` and `find()` shall return
   `null` for both (spec SC2).
3. When `canary skills list` runs against the real bundled tree, stdout shall
   contain `/canary-cassandra` and shall not contain `/canary:` (spec SC3).
4. When `canary skills run canary:init` runs, it shall exit 1 and print
   `No skill named canary:init found.` (spec SC4).
5. A nested `claude-code/<name>/SKILL.md` skill is discovered with
   `source === 'bundled'`, including when a same-named flat `<name>.md` sits
   beside it (spec SC5).
6. `npm run build`, `npm run typecheck`, `npm run format:check`, `npm test` pass
   from `ts/`; `harness validate` and `harness check-deps` pass from the repo
   root; no dead export, perf, arch or entropy ratchet regresses (spec SC6).
7. `git ls-files 'agents/skills/canary:*'` prints nothing, and
   `git grep -n 'bundledSlashSkills\|parseFlat' -- ts/src` prints nothing.

## Uncertainties

- [ASSUMPTION] Deleting code only lowers the perf/arch/entropy counts, and a
  lower count passes those ratchets without a baseline refresh. If a ratchet
  reports the improvement as a stale floor, the PR needs the `refresh-baseline`
  label (see the arch ratchet refresh flow), not a code change.
- [ASSUMPTION] `ts/vitest.config.ts` coverage thresholds are not tight enough
  for removing about 40 covered lines to cross one. Task 6 runs `npm test` (with
  `--coverage`) to confirm.
- [ASSUMPTION] Both `basename` and `extname` become unused in
  `ts/src/core/skill-registry.ts` (verified: their only use is
  `skill-registry.ts:450`, inside `parseFlat`). `tsconfig.json` has no
  `noUnusedLocals`, so typecheck would not catch a leftover. The task removes
  both explicitly.
- [DEFERRABLE] PR title type. The CHANGELOG gate counts `feat`/`fix`/`perf` as
  user-facing; this plan adds an `[Unreleased]` `### Removed` entry, so any
  title type passes. Suggested title:
  `fix(skills): retire the bundled flat /canary:* slash skills (#1217)`.
- [DEFERRABLE] AGENTS.md may still describe the flat tier. It is out of scope
  (spec); report any stale line as a follow-up in the PR body.
- [DEFERRABLE] Historical mentions stay unedited: `CHANGELOG.md:275` and `:6166`
  (past releases), `docs/plans/2026-05-31-rename-oracle-canary-plan.md`,
  `docs/changes/504-monorepo-detection/proposal.md`, `docs/roadmap-archive.md`,
  and the comment at `ts/test/public-docs-first-run.test.ts:14` (describes a
  past bug).

## Evidence (verified 2026-12-02 in this worktree)

- `ts/src/core/skill-registry.ts:193-195` — `discover()` first loop over
  `this.bundledSlashSkills()`.
- `ts/src/core/skill-registry.ts:276-291` — `bundledSlashSkills()`; only caller
  of `isFile()` (`:429-435`) and `parseFlat()` (`:441-463`).
- `ts/src/core/skill-registry.ts:403` — `listEntries()` is also used by
  `bundledHarnessSkills()` (`:298`), so it stays.
- `ts/src/core/skill-registry.ts:38,40` — `basename`, `extname` imports; sole
  use `:450`. `statSync` stays (used by `isDir()`, `:423`).
- `ts/test/skill-registry.test.ts:948-975` — two tests pinning the old flat-tier
  behaviour.
- `ts/test/skill-packaging.test.ts:100-102` — comment says "21 nested skills
  plus the flat slash commands".
- `ts/src/skills-cli.ts:297-300` — unknown skill prints
  `No skill named <name> found.` and exits 1; `:72` renders each name as
  `/${skill.name}`.
- `.claude-plugin/plugin.json`, `npm/`, `.github/workflows/validate-plugin.yml`,
  `scripts/check_removed_symbols.mjs`: no reference to the three files (git grep
  of `canary:generate|canary:init|canary:migrate` hits only docs, CHANGELOG and
  the files themselves).
- `harness validate` and `harness check-deps` pass at `16be14b9` (521 modules,
  16 layers).

## File Map

- MODIFY `ts/test/skill-registry.test.ts` (rewrite the two flat-tier tests)
- CREATE `ts/test/retired-slash-skills.test.ts` (real bundled tree + CLI)
- DELETE `agents/skills/canary:generate.md`
- DELETE `agents/skills/canary:init.md`
- DELETE `agents/skills/canary:migrate.md`
- MODIFY `ts/src/core/skill-registry.ts` (retire the flat tier)
- MODIFY `ts/test/skill-packaging.test.ts` (stale comment only)
- MODIFY `docs/specs/skill-discovery.md`
- MODIFY `docs/specs/oracle-plugin.md`
- MODIFY `CHANGELOG.md`

`agents/skills/README.md` is checked and **not** modified: it does not list the
three files (its tree shows only `claude-code/` and `README.md`).

## Skeleton

_Not produced — 6 tasks, below the standard-rigor threshold of 8._

## Conventions for every task

- Work only in `/Users/bs/Github/canary-fc1202b-roadmap-1217` (branch
  `chore/1217-retire-bundled-slash-skills`). Use absolute paths or `git -C`.
- Before each commit, from the worktree root:
  `ts/node_modules/.bin/prettier --write <changed files>`. For a Markdown file,
  run `git diff --stat <file>` afterwards; if prettier rewrote hunks you did not
  touch, restore the file and hand-align the edited table instead.
- Conventional Commits, no co-author trailer, never `--no-verify`.
- The Bash tool is zsh: run `npx vitest` from `ts/` and read the exit code
  directly, not through a pipe.

## Tasks

### Task 1: Failing tests that pin the retirement

**Depends on:** none | **Files:** `ts/test/skill-registry.test.ts`,
`ts/test/retired-slash-skills.test.ts`

1. In `ts/test/skill-registry.test.ts`, replace the two tests at lines 948-975
   (`'reads flat *.md slash skills, skipping README.md and non-file entries'`
   and `'a flat slash skill wins over a nested harness skill of the same name'`)
   with:

   ```ts
   it('ignores flat *.md files: the slash-command tier is retired (#1217)', () => {
     const agents = mkTmp('canary-skreg-agents-');
     writeFileSync(
       join(agents, 'alpha.md'),
       '---\ndescription: flat one\n---\n',
       'utf-8',
     );
     writeFileSync(
       join(agents, 'canary:init.md'),
       '---\nname: canary:init\n---\n',
     );
     writeFileSync(join(agents, 'README.md'), '---\nname: readme\n---\n');
     const reg = new SkillRegistry(mkTmp('canary-skreg-home-'), agents);
     const root = emptyRoot();
     expect(reg.discover(root)).toEqual([]);
     expect(reg.find('alpha', root)).toBeNull();
     expect(reg.find('canary:init', root)).toBeNull();
   });

   it('a nested harness skill is bundled even beside a same-named flat file', () => {
     const agents = mkTmp('canary-skreg-agents-');
     writeFileSync(join(agents, 'dup.md'), '---\ndescription: flat\n---\n');
     writeSkill(join(agents, 'claude-code'), 'dup', { description: 'nested' });
     mkdirSync(join(agents, 'claude-code', 'no-skill-md'));
     const reg = new SkillRegistry(mkTmp('canary-skreg-home-'), agents);
     const found = reg.discover(emptyRoot());
     expect(found.map((s) => [s.name, s.source, s.description])).toEqual([
       ['dup', 'bundled', 'nested'],
     ]);
   });
   ```

   (`mkdirSync`, `writeFileSync`, `join`, `writeSkill`, `mkTmp` and `emptyRoot`
   are already in scope in that file.)

2. Create `ts/test/retired-slash-skills.test.ts`:

   ```ts
   /**
    * The bundled flat slash-command skills are retired (#1217).
    *
    * `agents/skills/canary:{generate,init,migrate}.md` were never loaded by the
    * Claude Code plugin (its manifest and the `commands/` scan skip them), yet
    * `SkillRegistry` read every flat `agents/skills/*.md` as a bundled skill.
    * So `canary skills list` advertised three names no plugin surface backed,
    * and `canary skills run` resolved them. These cases run against the REAL
    * bundled tree, so re-adding a flat file or reviving the flat tier fails
    * here, not just in an injected fixture.
    */

   import { mkdirSync } from 'node:fs';
   import { dirname, join, resolve } from 'node:path';
   import { fileURLToPath } from 'node:url';

   import { afterEach, describe, expect, it } from 'vitest';

   import { SkillRegistry } from '../src/core/skill-registry.js';
   import { invokeCanary, mkTmp, rmTmp } from './canary-cli-testkit.js';

   const REPO_ROOT = resolve(
     dirname(fileURLToPath(import.meta.url)),
     '..',
     '..',
   );
   const AGENTS_SKILLS = join(REPO_ROOT, 'agents', 'skills');
   const RETIRED = ['canary:generate', 'canary:init', 'canary:migrate'];

   const tmps: string[] = [];
   afterEach(() => {
     while (tmps.length) rmTmp(tmps.pop()!);
   });

   /** A git root with nothing in it, so the local tier finds no skill. */
   function isolatedRoot(): string {
     const root = mkTmp();
     tmps.push(root);
     mkdirSync(join(root, '.git'));
     return root;
   }

   /** A home with no `.canary`, so the overlay and global tiers are empty. */
   function emptyHome(): string {
     const home = mkTmp();
     tmps.push(home);
     return home;
   }

   function realRegistry(home: string): SkillRegistry {
     return new SkillRegistry(home, AGENTS_SKILLS);
   }

   describe('retired bundled slash skills (#1217)', () => {
     it('discovery over the real bundled tree surfaces none of them', () => {
       const names = realRegistry(emptyHome())
         .discover(isolatedRoot())
         .map((s) => s.name);
       // Denominator: the bundled tier did run and found skills.
       expect(names.length).toBeGreaterThan(0);
       for (const name of RETIRED) expect(names).not.toContain(name);
     });

     it('nested harness skills are still discovered as bundled', () => {
       const skills = realRegistry(emptyHome()).discover(isolatedRoot());
       const cassandra = skills.find((s) => s.name === 'canary-cassandra');
       expect(cassandra?.source).toBe('bundled');
     });

     it('`canary skills list` prints no /canary: slash name', async () => {
       const home = emptyHome();
       const res = await invokeCanary(['skills', 'list'], {
         cwd: isolatedRoot(),
         deps: { makeSkillRegistry: () => realRegistry(home) },
       });
       expect(res.code).toBe(0);
       expect(res.stdout).toContain('/canary-cassandra');
       expect(res.stdout).not.toContain('/canary:');
     });

     it('`canary skills run canary:init` fails as an unknown skill', async () => {
       const home = emptyHome();
       const res = await invokeCanary(['skills', 'run', 'canary:init'], {
         cwd: isolatedRoot(),
         deps: { makeSkillRegistry: () => realRegistry(home) },
       });
       expect(res.code).toBe(1);
       expect(res.stdout).toContain('No skill named');
       expect(res.stdout).toContain('canary:init');
     });
   });
   ```

3. Run from `ts/`:
   `npx vitest run test/skill-registry.test.ts test/retired-slash-skills.test.ts`
   Expect **failures** in exactly these five cases: the two rewritten registry
   tests, `discovery over the real bundled tree surfaces none of them`,
   `` `canary skills list` prints no /canary: slash name `` and
   `` `canary skills run canary:init` fails as an unknown skill ``. The
   `nested harness skills are still discovered as bundled` case passes already
   (it guards SC5 against over-deletion). Any other failure means the fixture is
   wrong; fix the test, not the source.
4. `ts/node_modules/.bin/prettier --write ts/test/skill-registry.test.ts ts/test/retired-slash-skills.test.ts`
5. Run `harness validate` from the repo root.
6. Commit (failing tests, committed on purpose for TDD order):
   `test(skills): pin retirement of the bundled flat slash skills (#1217)`

### Task 2: Delete the three files and retire the flat registry tier

**Depends on:** Task 1 | **Files:** `agents/skills/canary:generate.md`,
`agents/skills/canary:init.md`, `agents/skills/canary:migrate.md`,
`ts/src/core/skill-registry.ts`

1. Delete the files:

   ```bash
   git -C /Users/bs/Github/canary-fc1202b-roadmap-1217 rm \
     'agents/skills/canary:generate.md' \
     'agents/skills/canary:init.md' \
     'agents/skills/canary:migrate.md'
   ```

2. In `ts/src/core/skill-registry.ts`:
   - Remove the first loop of `discover()` (lines 193-195):

     ```ts
     for (const info of this.bundledSlashSkills()) {
       skills.set(info.name, info);
     }
     ```

     and change the comment on the next loop from `// setdefault` to
     `// setdefault (first source, so a plain insert)` — keep the `has` guard
     (D3: semantics unchanged).

   - Delete the whole `bundledSlashSkills()` method including its doc comment
     (lines 276-291).
   - Delete the `isFile()` static helper (lines 429-435).
   - Delete the `parseFlat()` method (lines 441-463, plus the blank line after).
   - In the `node:path` import (lines 37-46), remove `basename,` and `extname,`
     so it reads:

     ```ts
     import {
       dirname,
       isAbsolute,
       join,
       relative,
       resolve,
       sep,
     } from 'node:path';
     ```

3. Confirm nothing else referenced them; this must print nothing:

   ```bash
   git -C /Users/bs/Github/canary-fc1202b-roadmap-1217 grep -n \
     -e bundledSlashSkills -e parseFlat -e 'isFile(' -e basename -e extname \
     -- ts/src/core/skill-registry.ts
   ```

4. Run from `ts/`; all pass:

   ```bash
   npx vitest run test/skill-registry.test.ts \
     test/retired-slash-skills.test.ts test/skill-packaging.test.ts \
     test/skills-cli-branches.test.ts test/canary-cli.test.ts
   ```

5. Run from `ts/`: `npm run typecheck`.
6. `ts/node_modules/.bin/prettier --write ts/src/core/skill-registry.ts`
7. Run `harness validate` and `harness check-deps` from the repo root.
8. Commit: `fix(skills): retire the bundled flat /canary:* slash skills (#1217)`

### Task 3: Correct the stale packaging-test comment

**Depends on:** Task 2 | **Files:** `ts/test/skill-packaging.test.ts`

1. In `ts/test/skill-packaging.test.ts` (lines 100-102), replace:

   ```ts
   // The repo ships 21 nested skills plus the flat slash commands; asserting a
   // floor rather than an exact count keeps this from breaking on every new
   // skill while still refusing a zero.
   ```

   with:

   ```ts
   // The repo ships only nested claude-code/<name>/SKILL.md skills (the flat
   // slash-command tier was retired in #1217); asserting a floor rather than an
   // exact count keeps this from breaking on every new skill while still
   // refusing a zero.
   ```

2. Run from `ts/`: `npx vitest run test/skill-packaging.test.ts` — passes.
3. `ts/node_modules/.bin/prettier --write ts/test/skill-packaging.test.ts`
4. Run `harness validate`.
5. Commit:
   `test(skills): drop the flat slash-command note from the packaging test (#1217)`

### Task 4: Update `docs/specs/skill-discovery.md`

**Depends on:** Task 2 | **Files:** `docs/specs/skill-discovery.md`

1. Line 72: change
   `Canary ships bundled skills (slash commands, harness-prescriptive agents) that`
   to `Canary ships bundled skills (harness-prescriptive agents) that` and
   rewrap the paragraph to 80 columns.
2. Line 347 (tier table, Bundled row): change the Notes cell
   `Slash commands + harness prescriptive skills` to
   `Harness prescriptive skills` (re-pad the cell to the column width).
3. Lines 278-283 (`## Bundled Skills`): replace

   ```text
   Canary ships two layers of bundled skills:

   | Location                                    | Format           | Purpose                                                        |
   | ------------------------------------------- | ---------------- | -------------------------------------------------------------- |
   | `agents/skills/canary:*.md`                 | Flat `.md`       | Claude Code slash commands (`/canary:init`, `/canary:migrate`) |
   | `agents/skills/claude-code/<name>/SKILL.md` | Nested directory | Prescriptive harness skills invoked by harness agents          |
   ```

   with

   ```text
   Canary ships one layer of bundled skills:

   | Location                                    | Format           | Purpose                                               |
   | ------------------------------------------- | ---------------- | ----------------------------------------------------- |
   | `agents/skills/claude-code/<name>/SKILL.md` | Nested directory | Prescriptive harness skills invoked by harness agents |

   A flat `agents/skills/*.md` file is not a skill. The flat slash-command tier
   (`/canary:generate`, `/canary:init`, `/canary:migrate`) was retired in #1217:
   the plugin never loaded those files, and discovery no longer reads them. Use
   the `canary-generate-test` skill (`/canary-write-test`) and the
   `/canary-init` and `/canary-migrate` commands (`commands/*.md`) instead.
   ```

4. Lines 380-382: delete precedence rule 5 entirely (the three lines starting
   `5. Among bundled skills, slash-command skills`), leaving rules 1-4 and the
   blank line before `Full precedence, lowest to highest:`.
5. Lines 410-411 (example `canary skills list` output): delete the two lines
   `/canary:init ...` and `/canary:migrate ...`.
6. Verify; this must print only lines of the new retirement paragraph:

   ```bash
   git -C /Users/bs/Github/canary-fc1202b-roadmap-1217 grep -n \
     -e 'canary:\*' -e '/canary:init' -e '/canary:migrate' \
     -e 'slash-command skills' -- docs/specs/skill-discovery.md
   ```

7. Run from the repo root: `node scripts/check_doc_links.mjs` and
   `node scripts/check_doc_fences.mjs` — both exit 0.
8. Prettier per the conventions (check `git diff --stat`), then
   `harness validate`.
9. Commit (one line):

   ```text
   docs(skills): drop the retired flat slash tier from the discovery spec (#1217)
   ```

### Task 5: Mark the `/canary:*` skills retired in `docs/specs/oracle-plugin.md`

**Depends on:** Task 2 | **Files:** `docs/specs/oracle-plugin.md`

Snippets below use `text` fences so they stay verbatim; the old text is copied
exactly from the file at `16be14b9`.

1. Lines 10-14 (v5.0.0 status note): replace

   ```text
   > The MCP server (`canary-mcp`), skills (`/canary:init`,
   > `/canary:migrate`), and all deterministic CLI commands remain active.
   > `/canary:generate` was removed with the keyed path; test generation
   > is now handled directly by the host LLM session without a dedicated
   > slash command.
   ```

   with

   ```text
   > The MCP server (`canary-mcp`) and all deterministic CLI commands
   > remain active. `/canary:generate` was removed with the keyed path;
   > test generation is now handled directly by the host LLM session.
   >
   > **Status (#1217):** the flat `agents/skills/canary:init.md` and
   > `canary:migrate.md` skill files were removed too. The plugin never
   > loaded them; the live entry points are the `/canary-init` and
   > `/canary-migrate` commands (`commands/canary-init.md`,
   > `commands/canary-migrate.md`) and, for generation, the
   > `canary-generate-test` skill (`/canary-write-test`). The goals,
   > scope, diagram and Skills section below are the historical design.
   ```

2. Lines 23-26: replace

   ```text
   Canary is a Claude Code plugin: an MCP server exposing analysis and
   execution tools, skills (`canary:init`, `canary:migrate`), and thin
   agents. The Claude Code agent handles test generation using its own
   session — no API key required for plugin users.
   ```

   with

   ```text
   Canary is a Claude Code plugin: an MCP server exposing analysis and
   execution tools, slash commands (`/canary-init`, `/canary-migrate`),
   and thin agents. The Claude Code agent handles test generation using
   its own session — no API key required for plugin users.
   ```

3. Lines 38-40 (goal 3): replace

   ```text
   3. **Slash-command UX** — Three skills (`/canary:generate`, `/canary:init`,
      `/canary:migrate`) give users single-command access from the Claude Code
      command bar.
   ```

   with

   ```text
   3. **Slash-command UX** — Three skills (`/canary:generate`, `/canary:init`,
      `/canary:migrate`) give users single-command access from the Claude Code
      command bar. _Retired: `/canary:generate` at v5.0.0, the other two in
      #1217._
   ```

4. Lines 77-78 (in-scope bullet): replace

   ```text
   - `agents/skills/canary:generate`, `canary:init`, `canary:migrate` — three
     slash-command skills
   ```

   with

   ```text
   - `agents/skills/canary:generate`, `canary:init`, `canary:migrate` — three
     slash-command skills (all since removed; see the status notes)
   ```

5. Lines 124-126 (architecture diagram inside the `text` fence): replace

   ```text
   ├── canary:init skill      ──► canary-initializer agent        ◄── user
   ├── canary:migrate skill   ──► canary-migrator agent
   │   (canary:generate removed at v5.0.0)
   ```

   with

   ```text
   ├── /canary-init command    ──► canary-initializer agent       ◄── user
   ├── /canary-migrate command ──► canary-migrator agent
   │   (canary:* skill files removed: generate at v5.0.0, init/migrate in #1217)
   ```

6. Lines 316-317 (`## Skills`): replace

   ```text
   Three skill files under `agents/skills/`. Each is a short markdown file
   with frontmatter (`name`, `description`) and instructions for the agent.
   ```

   with

   ```text
   Three skill files once lived under `agents/skills/`; all are removed
   (see the status notes at the top). Each was a short markdown file with
   frontmatter (`name`, `description`) and instructions for the agent. The
   subsections below are historical.
   ```

7. Verify the present-tense claims are gone; this must print nothing (the
   remaining `/canary:*` mentions are all in historical or retired context):

   ```bash
   git -C /Users/bs/Github/canary-fc1202b-roadmap-1217 grep -n \
     -e 'skills (`/canary:init`' -e 'skills (`canary:init`' \
     -e 'Each is a short markdown' -- docs/specs/oracle-plugin.md
   ```

8. Run `node scripts/check_doc_links.mjs` and
   `node scripts/check_doc_fences.mjs` from the repo root — both exit 0.
9. Prettier per the conventions, then `harness validate`.
10. Commit:
    `docs(plugin): mark the /canary:* slash skills retired in the plugin spec (#1217)`

### Task 6: CHANGELOG `Removed` entry and full gate run

**Depends on:** Tasks 1-5 | **Files:** `CHANGELOG.md`

1. In `CHANGELOG.md`, inside `## [Unreleased]`, insert a new section immediately
   before `### Security` (currently line 88), following Keep a Changelog order
   (Added, Changed, Removed, Security):

   ```text
   ### Removed

   - **`/canary:generate`, `/canary:init` and `/canary:migrate` are gone from
     `canary skills list` and `canary skills run` (#1217).** The Claude Code
     plugin never loaded the flat `agents/skills/canary:*.md` files, but the
     CLI's skill registry read every flat `agents/skills/*.md` as a bundled
     skill, so `canary skills list` advertised three names no plugin surface
     backed. The files and the flat tier that read them are removed, and
     `canary skills run canary:init` now exits 1 as an unknown skill. For test
     generation use the `canary-generate-test` skill (`/canary-write-test`); for
     the other two use the `/canary-init` and `/canary-migrate` commands
     (`commands/canary-init.md`, `commands/canary-migrate.md`).
   ```

2. Prettier per the conventions (check `git diff --stat CHANGELOG.md` touches
   only the new hunk).
3. Commit: `docs(changelog): note the retired /canary:* slash skills (#1217)`
4. Full gates from `ts/` (each must exit 0; read each exit code directly):
   - `npm run build`
   - `npm run typecheck`
   - `npm run format:check`
   - `npm test` (includes `--coverage`; confirm no threshold failure)
5. From the repo root:
   - `harness validate`
   - `harness check-deps`
   - `node scripts/check_removed_symbols.mjs`
   - `node scripts/check_doc_links.mjs`
   - `node scripts/check_doc_fences.mjs`
6. Smoke test with the freshly built CLI (a stale `ts/dist` lies, so step 4's
   build must come first):
   - This prints `OK`:

     ```bash
     out=$(node ts/bin/canary.js skills list)
     [[ $out != */canary:* && $out == */canary-cassandra* ]] && echo OK
     ```

     (the `/canary-cassandra` match is the denominator: an empty list would also
     lack `/canary:` and must not read as a pass).

   - `node ts/bin/canary.js skills run canary:init; echo "exit=$?"` prints
     `No skill named canary:init found.` and `exit=1`.
7. Ratchet hazards (CI-only, not covered by the local gates): this change only
   deletes private methods and code, so dead-export, perf, arch, entropy and
   blackhawk-strict should only improve. If any CI ratchet reports a stale
   floor, apply the `refresh-baseline` label rather than editing baselines by
   hand. No new module, so no `entropy.entryPoints` change.
8. Doc-drift and testing-gap check for the PR body: name AGENTS.md as not edited
   (out of scope) and list any line in it that still mentions `canary:*.md` or
   the flat tier as a follow-up.

## Traceability

| Observable truth          | Task(s)            |
| ------------------------- | ------------------ |
| 1 (real tree, SC1)        | 1 (test), 2 (impl) |
| 2 (flat ignored, SC2)     | 1, 2               |
| 3 (`skills list`, SC3)    | 1, 2, 6 (smoke)    |
| 4 (`skills run`, SC4)     | 1, 2, 6 (smoke)    |
| 5 (nested bundled, SC5)   | 1, 2               |
| 6 (gates/ratchets, SC6)   | 2, 6               |
| 7 (files and code gone)   | 2                  |
| Docs (integration points) | 3, 4, 5, 6         |
