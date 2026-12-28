# Plan: coverage-map (wildcat) P2: grading

**Date:** 2026-12-22 | **Spec:** docs/changes/wildcat/proposal.md (P2 row of
"Implementation Order") | **Issues:** #1857, #1988 | **Tasks:** 40 | **Time:**
~175 min | **Integration Tier:** large

## Criteria-to-task map

| Criterion or truth                                  | Tasks                  |
| --------------------------------------------------- | ---------------------- |
| C2 headline, `ui_e2e` gap or waived                 | 21, 22, 25, 27, 28, 33 |
| C5 failure marker, `skipped`, four counts per cell  | 11, 12, 24, 29, 33     |
| C6 `stale` past the window, `unknown` names source  | 12, 13, 14, 24, 26, 33 |
| C7 `na` only for `ui: false`; waiver needs an issue | 21, 22, 24, 26, 33     |
| C15 Tier-0 closure; `manual` unknown                | 24, 34                 |
| T1 `wired` from CI                                  | 15-20, 24              |
| T2 every new count says what it counted             | 27, 28, 29             |
| T3 abstention (headline, empty named results)       | 25, 27, 32             |
| T4 the six #1988 findings                           | 2-9                    |
| T5 ADR, docs, roadmap, learnings                    | 1, 35-39               |
| T6 ratchets replayed, no new finding                | 40                     |

## Goal

`canary coverage-map report` grades every journey x depth from the tree, CI
config and test results: each cell reads one of eight states with `tests`,
`fresh`, `failing` and `blocked` counts, a static level (`files` or `wired`) and
a failure marker where a result failed, and the report leads with "N of M
journeys covered at every depth" in Markdown and in `canary.coverage/1` JSON.

## Observable Truths (Acceptance Criteria)

Numbered as the spec's success criteria. P2 owns 2, 5, 6, 7 and 15; T1-T9 are P2
truths the criteria imply or the caller added.

1. **(C2)** When `canary coverage-map report` runs on
   `ts/test/fixtures/coverage-map/monorepo` with the journey map
   `monorepo-graded/coverage.json` and the results file
   `monorepo-graded/vitest.json`, the `admin-member-lookup` journey (deployable
   `console/admin`) shall show `ui_e2e` as `gap`, or `waived (<issue>)` once a
   waiver is declared, and the report shall lead with
   `**0 of 2 journeys covered at every depth**`, both numbers printed. (Tasks
   25, 27, 28, 33)
2. **(C5)** When a result for a placed test file failed inside the window, the
   cell shall read `covered` with `marker: "failure"` (`"slo-breach"` for
   `perf`); when every result for the cell's files was skipped, the cell shall
   read `skipped`. Every cell in `canary.coverage/1` shall carry `tests`,
   `fresh`, `failing` and `blocked`. (Tasks 11, 24, 29, 33)
3. **(C6)** When a depth's newest result ran before its window (default 14 days;
   manifest `window` overrides per depth), the cell shall read `stale` with
   `lastRun`. If a named result source cannot be read, then every cell with test
   files that is not `covered` or `waived` shall read `unknown` and name the
   source. (Tasks 12-14, 24, 33)
4. **(C7)** `ui_e2e` and `a11y` shall read `na` only for a journey declared
   `ui: false`. If a waiver lacks `reason` or `issue`, names no journey, or
   waives an `na` cell, then validation shall fail (exit 2, entry named). (Tasks
   21, 22, 24, 26, 33)
5. **(C15)** The `report` path's whole runtime import closure, from
   `coverage-map/cli.ts`, shall import no model SDK and no network module, call
   no `fetch`, never reach `history/store.ts` (the remote store), and read the
   environment only in modules listed with a reason. Without a catalog adapter,
   `manual` shall read `unknown (no catalog adapter)`, never `gap`. (Tasks
   24, 34)
6. **(T1, `wired`)** When a GitHub Actions job on `pull_request`, `push` or
   `schedule` runs a command (directly or through package scripts) whose runner
   family and scope cover a placed test file, its cell's static level shall read
   `wired`. If a workflow does not parse, a job calls a reusable workflow, or
   another CI system's config is present, then a non-wired cell with test files
   shall read static `unknown` and name the file. (Tasks 15-20, 24)
7. **(T2, denominators)** Every new count the report prints shall say what it
   counted: cells graded (live journeys x applicable depths), result rows (from
   `--runs` and from each source, on placed files, unjoinable), sources read and
   unreadable, CI workflows, jobs, off-trigger jobs, unreadable configs and
   wired files, and the window per depth. (Tasks 27, 29)
8. **(T3, abstention)** If there is no live journey, then the headline shall
   abstain (`Headline: abstained ... this is not a pass.`; JSON
   `coveredEveryDepth: null`), never print "0 of 0". If `--results` or
   `--history` is named, every named source read cleanly with 0 rows, and no
   `--runs` file or default history store held any rows (review finding 7), then
   `report` shall exit 3 (`EXIT_ABSTAINED`) and say so. Exit 3 for "no journeys
   and no deployables" is unchanged. (Tasks 25, 27, 30)
9. **(T4, #1988)** The six P1 review findings are fixed: `vendor` and
   `third_party` are skipped only at the root or directly under a package root;
   a journey path is rejected only when it names a listed directory; the
   abstention reason prints the skipped tracked-file count; a nameless stub
   `package.json` inside a package folds into it; a braced `page` counts only in
   a test or hook callback, a fixture with `use`, or a file that drives a page;
   an absolute result path under the root becomes repo-relative and one outside
   is warned about. (Tasks 2-9)
10. **(T5, docs and records)** ADR 0056 records D2/D3; README, AGENTS.md, the
    guide, CHANGELOG and the two skill docs carry the spec's wording; the
    roadmap row reads `in-progress` with this plan; `.harness/learnings.md`
    records the local ratchet replay. (Tasks 1, 35-39)
11. **(T6, ratchets)** CI's entropy, perf and arch ratchets, replayed locally in
    clean detached worktrees, report no new finding from this branch, or a
    human-approved allowance covers module-size growth only. (Task 40)

## NFR Targets

Elicitation could not be interactive (a planning subagent wrote this plan).
Defaults applied, plus targets from the caller's constraints:

- [Security / Tier-0] If any module in the `report` path's import closure
  imports a model SDK or a network module, calls `fetch`, reaches
  `history/store.ts`, or reads `process.env` outside the listed readers, then
  the suite shall fail. Task 34 (verified by
  `npx vitest run test/coverage-map-tier0.test.ts`).
- [Performance / structure] The perf ratchet has 0 headroom (201 of 201). Every
  new module stays under the `harness check-perf` thresholds by design (see
  "Design rules"); no allowance is planned for perf or entropy. Task 40
  (verified by `scripts/perf-ratchet.mjs` and `scripts/entropy-ratchet.mjs`).
- [Resilience] When a named result source cannot be read, the report shall still
  print, with the affected cells `unknown` and the source named (no crash, no
  silent `gap`). Tasks 14, 24, 33 (failure-path tests).
- Scalability: skipped (default). `[DEFERRABLE]` below.

## Decisions (DECIDED 2026-12-22)

The human approved option A for all eight decisions below: 1 headline keeps six
depths plus a second number without `manual`; 2 counts are test files; 3 test
files with no result read `unknown` with the reason; 4 zero journeys abstain in
the headline, exit 3 only when named result sources read 0 rows; 5 reuse the
`ts/src/history` readers; 6 local NDJSON store only; 7 `wired` by runner family
plus scope, revisited in P3; 8 module-size growth takes a human-approved arch
allowance measured as in P1 (no PR split).

## Uncertainties

- [ASSUMPTION] **Unit of `tests` and `fresh` is the test file** (P1's unit).
  `tests` = placed test files, `fresh` = files with a result that ran inside the
  window, `failing`/`blocked` = fresh files whose newest in-window result failed
  or was blocked. The spec example (`tests: 42, fresh: 40`) does not say.
  Decision 2.
- [ASSUMPTION] **Test files with no result read** read `unknown` ("no result
  read for its N test file(s)"), not `gap`: the spec defines `gap` as "nothing
  at all", and test files are something. Decision 3.
- [ASSUMPTION] **Headline with `manual` unknown.** Without a catalog adapter no
  journey is covered at every depth unless `manual` is waived. The headline
  keeps the six-depth rule (D3) and prints a second number for the automated
  depths. Decision 1.
- [ASSUMPTION] **Result readers reuse `ts/src/history/`** (Vitest, Playwright
  and JUnit readers, path keys, the NDJSON store). That pulls `util/redact.ts`
  into the closure, which reads `process.env` only to redact env values out of
  failure text. Decision 5.
- [ASSUMPTION] **Only the local history store is read.** The spec's
  `CANARY_HISTORY_DB_URL` is a secret; reading it would break criterion 15.
  Decision 6.
- [ASSUMPTION] **`wired` is a stated proxy**: runner family plus directory
  scope; runner include/exclude globs are not read, so a root `vitest run`
  over-claims; steps that `uses:` an action (for example a Cypress action) are
  not read, which under-claims. ADR 0056 records it. Decision 7.
- [ASSUMPTION] **Waiver validation moves into P2.** The spec lists it under P3,
  but criteria 2 and 7 (both P2) need waivers read and validated.
- [ASSUMPTION] **Status mapping.** `passed`/`flaky` pass; `failed`, `timed_out`,
  `interrupted` fail; `skipped` and any unknown or missing status read `skipped`
  (a result that cannot show it ran never makes a cell `covered`). Automated
  readers never emit `blocked`; the count is carried (always 0 in P2) for
  catalog adapters (P6).
- [ASSUMPTION] **Dating.** A `--runs` result is dated by its run's `started_at`;
  a report by its own start time, else it is undated (never its file mtime;
  review finding 1, changed after the plan); a history row by its run's
  `timestamp`. An undated result can make a cell `stale`, never `covered`.
- [ASSUMPTION] **Report file paths.** Non-Playwright report paths that are
  relative resolve against `--root`; Playwright's against its config `rootDir`.
  A path that cannot be made repo-relative is counted as unjoinable.
- [ASSUMPTION] **Waived vs stale.** A waiver applies to any cell that is not
  `covered` (rule order: covered, then waived). A waiver on a covered cell is
  listed as unused, so it can be removed.
- [ASSUMPTION] **`unmappedEndpoints` is `null`** in `canary.coverage/1` until P3
  grades reachability; `gaps[].suggestion` is `null` until P5. Null, never 0.
- [ASSUMPTION] **Template `depths` stays ignored** (P1 decision): criterion 7
  wins.
- [ASSUMPTION] **"Another CI system ... makes the cell unknown"** applies to the
  static level: such a cell reads static `unknown`, its run-based state is
  unaffected.
- [DEFERRABLE] `local`/`deployed` tags (base URL) stay deferred; P2 still emits
  only `device`.
- [DEFERRABLE] Large trees: CI parsing reads each workflow once and each placed
  test file once more; vendored-dir checks stat up to five files per vendored
  path segment. Measure on the first consumer (P3).
- [DEFERRABLE] Exact Markdown wording beyond the asserted fragments.

## Spec ambiguities found (for the spec owner)

1. `CANARY_HISTORY_DB_URL` (Assumptions) conflicts with Tier-0 "no secrets"
   (criterion 15). This plan reads only the local store.
2. Waiver validation sits in P3's row, but criteria 2 and 7 (P2) need it.
3. `manual` reads `unknown` without an adapter, so the six-depth headline is 0
   for every repo until P6 unless `manual` is waived.
4. The unit of `tests`/`fresh` is not defined.
5. `gap` is "nothing at all", but a cell with test files and no result read is
   neither `gap` nor any other listed state; this plan uses `unknown`.
6. The JSON example carries `unmappedEndpoints`, which P3 grades; P2 prints
   `null`.
7. `gaps[].suggestion` is P5; P2 prints `null`.
8. A template's `depths` contradicts criterion 7 (P1 already chose criterion 7).
9. "Another CI system ... makes the cell unknown" does not say whether the state
   or the static level is unknown.
10. `local`/`deployed` tags are listed with depth attribution but need the base
    URL, which no P2 input carries.

## Evidence

- P1 modules and sizes (lines): `map.ts` 294, `report/render.ts` 270,
  `inputs/discover.ts` 266, `inputs/manifest.ts` 235, `cli.ts` 219,
  `report/denominator.ts` 197, `inputs/runs.ts` 146, `inputs/tree.ts` 141,
  `build.ts` 123 (`wc -l`, 2026-12-22).
- Pre-existing perf findings in coverage-map: coupling on `map.ts` (0.79),
  `cli.ts` (0.89) and `build.ts` (0.93) (`harness check-perf`, CLI 14.1.1).
  Growing a flagged file is advisory; a new `(file, rule, subject)` identity
  fails (`scripts/lib/perf-findings.mjs`).
- Perf metric rules (harness core 0.57.1, `dist/index.js`): coupling ratio =
  fanOut / (fanIn + fanOut), flagged only when fanIn + fanOut > 5 and ratio >
  0.7; fanOut counts every import declaration (packages, `node:`,
  `import type`); fanIn counts source files importing it; fan-in flagged above
  20; complexity counts `if (`, `else if (`, `while (`, `for (`, `case` (with
  its trailing space), `&&`, `||`, every `?` not followed by `=` (so `?.` and
  `??` count) and `catch (`.
- Dead exports (`findDeadExports`): an export no file imports is a finding; one
  a test imports is exempt.
- `ts/src/coverage-map/types.ts` is imported by 13 files today; this plan adds 6
  (fan-in stays at 19, under 20).
- Reused readers: `detectReportShape`, `buildRunFromReport`
  (`ts/src/history/run-recorder.ts:82,108`), `readReport`
  (`history/formats/report-file.ts:35`), `normalizeTestFiles`,
  `playwrightBaseDir` (`history/keys/test-file-key.ts:76,102`),
  `NdjsonHistoryStore.readAll` (`history/ndjson-store.ts:120`). `RecordContext`
  needs `suite`, `repo`, `branch`, `commitSha`, `nowMs`
  (`history/schema.ts:71`).
- `canary.run/1`: result `status` enum
  `passed|failed|flaky|skipped|timed_out| interrupted`; run `started_at`
  (`agents/skills/lib/contracts/run.v1.schema.json`).
- `EXIT_ABSTAINED = 3`, `gateOutcome` (`ts/src/core/gate-result.ts`).
- Layers: `coverage-map` allows `["core","util"]`; `history` allows
  `["core","util"]` (`harness.config.json`).
- CI ratchet commands: `.github/workflows/harness-quality.yml:262-360`; arch
  verdict `scripts/arch-verdict.mjs`; P1 allowance
  `.harness/arch/allowances/feat-1857-coverage-map.json` (module-size 65918,
  coupling 70).
- ADR numbering: latest `0055` (2026-12-22); index
  `docs/knowledge/decisions/README.md:127`.

## Prerequisites

```bash
cd <worktree>                        # the feat/coverage-map-p2 worktree
mise use node@22.23.2 || nvm use     # .nvmrc pins 22.23.2
git fetch origin && git status --short   # expect clean on feat/coverage-map-p2
git merge-base --is-ancestor origin/main HEAD || echo "rebase onto origin/main first"
(cd ts && npm ci)
ls docs/knowledge/decisions | tail -2   # 0056 must still be free (Task 35)
```

Every command below runs with Node 22.23.2 active (prefix with `mise exec --` if
the shell default differs). Test commands run from `ts/`.

## Commit protocol (every task that commits)

All paths are relative to the worktree root `<worktree>`.

1. Format the task's files: `.ts`/`.json` under `ts/` from `ts/`
   (`cd ts && npx prettier --write <files relative to ts/>`); `.md` and root
   `.json` from the repo root (`npx prettier --write <file>`).
2. Leak scan: `node scripts/check_removed_symbols.mjs`. Its last line must read
   `check_removed_symbols: clean`. Any hit: replace the identifier with an ACME
   placeholder; never add an allow entry.
3. `harness validate`.
4. `git add <the task's files>` then `git commit -m "<message>"` with the
   session attribution trailer. Never `--no-verify`.

Fixtures, tests, code and messages use only ACME placeholders and generic paths
(`apps/web`, `console/admin`). No company, client or product names, and no
absolute home paths.

## Design rules (perf ratchet has 0 headroom)

Every new or changed module is shaped to stay under `harness check-perf`, so no
perf or entropy allowance is planned:

| Metric                | Limit                       | How this plan stays under it                                          |
| --------------------- | --------------------------- | --------------------------------------------------------------------- |
| File length           | 300 lines                   | `map.ts` (294) and `render.ts` are not grown; new modules < 230 lines |
| Function length       | 50 lines                    | `buildFromRoot`, `readRuns` split into helpers                        |
| Cyclomatic complexity | 10 (warning band counts)    | rule tables, small helpers; no `else if` chains                       |
| Nesting               | 4 (`{` and `${` both count) | helpers instead of nested literals in loops                           |
| Imports (fan-out)     | 20                          | `build.ts` 13 -> 19; every new module <= 4                            |
| Imported by (fan-in)  | 20                          | `types.ts` 13 -> 19; grading/report modules import `grading/types.ts` |
| Coupling ratio        | 0.7 when fanIn + fanOut > 5 | a module imported once keeps fanOut <= 4                              |
| Dead exports          | none                        | every export imported by a source file or a test                      |

Module budget (new and changed source files):

| Module                                  | Imports | Imported by (src) | Est. lines |
| --------------------------------------- | ------- | ----------------- | ---------- |
| `ci/shell.ts` (new)                     | 1       | 3                 | 75         |
| `ci/workflows.ts` (new)                 | 3       | 1                 | 115        |
| `ci/scripts.ts` (new)                   | 4       | 1                 | 205        |
| `ci/runners.ts` (new)                   | 3       | 1                 | 120        |
| `ci/wired.ts` (new)                     | 4       | 2                 | 65         |
| `results/rows.ts` (new)                 | 1       | 5                 | 75         |
| `results/reports.ts` (new)              | 4       | 1                 | 55         |
| `results/history.ts` (new)              | 2       | 1                 | 35         |
| `results/collect.ts` (new)              | 4       | 1                 | 65         |
| `inputs/waivers.ts` (new)               | 2       | 3                 | 120        |
| `grading/types.ts` (new)                | 5       | 6                 | 120        |
| `grading/cell.ts` (new)                 | 3       | 1                 | 150        |
| `grading/grade-map.ts` (new)            | 4       | 1                 | 95         |
| `report/grid.ts` (new)                  | 2       | 1                 | 170        |
| `report/export.ts` (new)                | 4       | 1                 | 130        |
| `build.ts` (changed)                    | 19      | 1                 | 195        |
| `report/render.ts` (changed)            | 4       | 1                 | 230        |
| `inputs/runs.ts`, `tree.ts`, `depth.ts` | +0      | +0/+1             | < 200 each |

`grading/types.ts` has 5 imports and 6 importers (ratio 0.45). Directory sizes
stay under the arch thresholds (12 files, 1800 lines per module directory):
`ci/` 5 files, `results/` 4, `grading/` 3, `report/` 4, `inputs/` 8.

## File Map

```text
MODIFY docs/roadmap.md                                     (Task 1)
MODIFY ts/src/coverage-map/inputs/tree.ts                  (Tasks 2, 26)
MODIFY ts/test/coverage-map-tree.test.ts                   (Task 2)
MODIFY ts/src/coverage-map/inputs/journeys.ts              (Task 3)
MODIFY ts/test/coverage-map-journeys.test.ts               (Tasks 3, 22)
MODIFY ts/src/coverage-map/build.ts                        (Tasks 4, 26)
MODIFY ts/src/coverage-map/inputs/manifest.ts              (Tasks 4, 22)
MODIFY ts/test/coverage-map-manifest.test.ts               (Tasks 4, 22)
MODIFY ts/test/coverage-map-build.test.ts                  (Tasks 4, 26)
MODIFY ts/src/coverage-map/glob.ts                         (Task 5)
MODIFY ts/test/coverage-map-glob.test.ts                   (Task 5)
MODIFY ts/src/coverage-map/cli.ts                          (Tasks 6, 30)
MODIFY ts/test/coverage-map-cli.test.ts                    (Tasks 6, 30)
MODIFY ts/src/coverage-map/inputs/discover.ts              (Task 7)
MODIFY ts/test/coverage-map-discover.test.ts               (Task 7)
MODIFY ts/src/coverage-map/depth.ts                        (Tasks 8, 18)
MODIFY ts/test/coverage-map-depth.test.ts                  (Tasks 8, 18)
MODIFY ts/src/coverage-map/inputs/runs.ts                  (Tasks 9, 11)
MODIFY ts/test/coverage-map-runs.test.ts                   (Task 9)
MODIFY harness.config.json                                 (Task 10)
MODIFY ts/src/coverage-map/json.ts                         (Task 10, comment)
MODIFY AGENTS.md                                           (Tasks 10, 37)
CREATE ts/src/coverage-map/results/rows.ts                 (Task 11)
CREATE ts/test/coverage-map-results.test.ts                (Tasks 11-14)
CREATE ts/src/coverage-map/results/reports.ts              (Task 12)
CREATE ts/src/coverage-map/results/history.ts              (Task 13)
CREATE ts/src/coverage-map/results/collect.ts              (Task 14)
CREATE ts/src/coverage-map/ci/shell.ts                     (Task 15)
CREATE ts/test/coverage-map-ci-shell.test.ts               (Task 15)
CREATE ts/src/coverage-map/ci/workflows.ts                 (Task 16)
CREATE ts/test/coverage-map-ci-workflows.test.ts           (Task 16)
CREATE ts/src/coverage-map/ci/scripts.ts                   (Task 17)
CREATE ts/test/coverage-map-ci-scripts.test.ts             (Task 17)
CREATE ts/src/coverage-map/ci/runners.ts                   (Task 19)
CREATE ts/test/coverage-map-ci-runners.test.ts             (Task 19)
CREATE ts/src/coverage-map/ci/wired.ts                     (Task 20)
CREATE ts/test/coverage-map-ci-wired.test.ts               (Task 20)
CREATE ts/src/coverage-map/inputs/waivers.ts               (Task 21)
CREATE ts/test/coverage-map-waivers.test.ts                (Task 21)
CREATE ts/src/coverage-map/grading/types.ts                (Task 23)
CREATE ts/test/coverage-map-grading-types.test.ts          (Task 23)
CREATE ts/src/coverage-map/grading/cell.ts                 (Task 24)
CREATE ts/test/coverage-map-cell.test.ts                   (Task 24)
CREATE ts/src/coverage-map/grading/grade-map.ts            (Task 25)
CREATE ts/test/coverage-map-grade-map.test.ts              (Task 25)
CREATE ts/test/fixtures/coverage-map/monorepo-graded/coverage.json  (Task 25)
CREATE ts/src/coverage-map/report/grid.ts                  (Task 27)
CREATE ts/test/coverage-map-grid.test.ts                   (Task 27)
MODIFY ts/src/coverage-map/report/render.ts                (Task 28)
MODIFY ts/test/coverage-map-render.test.ts                 (Tasks 28, 31)
CREATE ts/src/coverage-map/report/export.ts                (Task 29)
CREATE ts/test/coverage-map-export.test.ts                 (Task 29)
MODIFY ts/test/gate-conformance.test.ts                    (Task 30)
MODIFY ts/src/coverage-map/report/denominator.ts           (Task 31)
CREATE ts/test/fixtures/coverage-map/monorepo-graded/vitest.json    (Task 33)
CREATE ts/test/coverage-map-graded-e2e.test.ts             (Task 33)
MODIFY ts/test/coverage-map-tier0.test.ts                  (Task 34)
CREATE docs/knowledge/decisions/0056-one-depth-vocabulary-coverage-not-health.md (Task 35)
MODIFY docs/knowledge/decisions/README.md                  (Task 35)
MODIFY docs/guides/coverage-map.md                         (Task 36)
MODIFY README.md                                           (Task 37)
MODIFY CHANGELOG.md                                        (Task 37)
MODIFY agents/skills/claude-code/canary-critical-areas/SKILL.md (Task 38)
MODIFY agents/skills/claude-code/canary-ci-ready/SKILL.md  (Task 38)
MODIFY .harness/learnings.md                               (Task 39)
MAYBE  .harness/arch/allowances/feat-1857-coverage-map-p2.json (Task 40, human-approved only)
```

`map.ts`, `grade.ts`, `attribute.ts`, `types.ts` and the P1 `Cell` are not
changed: P1's files-level cells stay the input grading reads.

Module dependencies (one-way):

```text
types <- grading/types <- grading/cell <- grading/grade-map <- build <- cli
ci/shell <- {ci/workflows, ci/scripts, ci/runners} <- ci/wired <- build
results/rows <- {results/reports, results/history} <- results/collect <- build
inputs/waivers <- inputs/manifest <- build
grading/types <- {report/grid <- report/render, report/export} <- cli
```

## Skeleton

_Not approved interactively: the planning subagent could not pause. Review it
before Task 1; the milestone boundaries are the natural pause points, and each
milestone leaves `main`-quality code (all tests green)._

1. **A. Tracking and #1988** (Tasks 1-9, ~32 min): roadmap row, then the six P1
   review findings, each test-first.
2. **B. Result readers** (Tasks 10-14, ~20 min): `history` layer edge, result
   rows, report files, history store, collection.
3. **C. CI wiring** (Tasks 15-20, ~30 min): shell split, workflows, package
   scripts, runner families, runner scopes, `wired`.
4. **D. Grading** (Tasks 21-26, ~32 min): waivers and window, manifest, grading
   vocabulary, the cell rules, the headline, build integration.
5. **E. Report** (Tasks 27-33, ~33 min): grid and headline, render, the
   `canary.coverage/1` export, CLI options and abstentions, the acceptance
   fixture end to end.
6. **F. Guards, docs and gates** (Tasks 34-40, ~28 min): transitive Tier-0
   guard, ADR 0056, guide, README/AGENTS/CHANGELOG, skill pointers, learnings,
   ratchet replay and final gates.

**Estimated total:** 40 tasks, ~175 minutes. Task count is above 20: if the PR
grows too large to review, split it at the D/E boundary (Decision 8, option B).

## Tasks

### Task 1: Roadmap row reads in-progress with this plan

**Depends on:** none | **Files:** docs/roadmap.md | **Category:** integration

1. In `docs/roadmap.md`, under
   `### coverage-map (wildcat): every journey covered at every depth`, change
   two lines:

   ```markdown
   - **Status:** in-progress
   ```

   ```markdown
   - **Plan:** docs/changes/wildcat/plans/2026-12-22-coverage-map-p2-plan.md
   ```

2. Run:

   ```text
   cd ts && npx vitest run test/roadmap-field-contract.test.ts test/roadmap-denominator.test.ts test/roadmap-sync-guard.test.ts test/agents-roadmap-counts.test.ts
   ```

   and observe pass. If `agents-roadmap-counts` fails, update the count it names
   in AGENTS.md (it tracks rows per status) in this same commit.

3. Commit protocol. Message:
   `docs(roadmap): coverage-map (wildcat) in progress, P2 plan`

### Task 2: Skip `vendor` and `third_party` only at a root or package root (#1988)

**Depends on:** none | **Files:** ts/src/coverage-map/inputs/tree.ts,
ts/test/coverage-map-tree.test.ts | **Owns:** ts/src/coverage-map/inputs/tree.ts

1. In `ts/test/coverage-map-tree.test.ts`, test
   `skips tracked dependency dirs, counting them by name (N1)`: add
   `'apps/go/go.mod': 'module acme/go\n',` to the `write({...})` object and
   change the files expectation to:

   ```ts
   expect(tree.files).toEqual([
     'apps/go/go.mod',
     'package.json',
     'packages/build/package.json',
   ]);
   ```

   Then add two tests at the end of the `describe`:

   ```ts
   it('keeps a first-party dir named vendor or third_party away from a package root (#1988)', () => {
     const root = write({
       'package.json': '{"name":"acme"}',
       'apps/vendor/next.config.mjs': '',
       'apps/vendor/lib/a.test.ts': '',
       'services/third_party/serverless.yml': '',
       'vendor/lib/x.js': '',
     });
     gitInit(root);
     const env = Object.fromEntries(
       Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
     );
     execFileSync('git', ['add', '-f', '.'], { cwd: root, env });
     const tree = listTreeFiles(root);
     expect(tree.files).toEqual([
       'apps/vendor/lib/a.test.ts',
       'apps/vendor/next.config.mjs',
       'package.json',
       'services/third_party/serverless.yml',
     ]);
     expect(tree.skippedTracked).toEqual([{ dir: 'vendor', files: 1 }]);
   });

   it('applies the same vendored-dir rule when it falls back to a walk (#1988)', () => {
     const root = write({
       'package.json': '{}',
       'vendor/x/a.js': '',
       'apps/vendor/next.config.mjs': '',
     });
     const tree = listTreeFiles(root, () => ({ status: 128, stdout: '' }));
     expect(tree.files).toEqual([
       'apps/vendor/next.config.mjs',
       'package.json',
     ]);
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-tree.test.ts`. Observe the two
   new tests fail (`apps/vendor/...` missing) and the N1 test fail
   (`apps/go/go.mod` present only because the root rule is not there yet is
   fine; the failure to look for is the missing `apps/vendor` files).
3. In `ts/src/coverage-map/inputs/tree.ts`:
   - In the module comment, replace "Dependency directories (`node_modules`,
     `vendor`, ...) are skipped either way" with "Dependency directories
     (`node_modules`, ...) are skipped either way; `vendor` and `third_party`
     only at the root or directly under a package root (#1988), so a first-party
     `apps/vendor` app stays listed".
   - Replace the `DEPENDENCY_DIRS` constant with:

     ```ts
     /** Dependencies: skipped at any depth, whether git tracks them or not. */
     const DEPENDENCY_DIRS: ReadonlySet<string> = new Set([
       'node_modules',
       'bower_components',
       '.venv',
       'venv',
       '.git',
       '__pycache__',
     ]);

     /**
      * Vendored code: skipped only at the root or directly under a package
      * root (#1988). At any other depth the name is someone's choice of app
      * directory, and skipping it hid a first-party app.
      */
     const VENDOR_DIRS: ReadonlySet<string> = new Set([
       'vendor',
       'third_party',
     ]);
     const PACKAGE_FILES = [
       'package.json',
       'go.mod',
       'composer.json',
       'Gemfile',
       'pyproject.toml',
     ];
     ```

   - In `listTreeFiles`, change the two `skippedBy` calls to
     `skippedBy(root, f, DEPENDENCY_DIRS)` and `skippedBy(root, f, SKIP_DIRS)`.
   - Replace `skippedBy` with:

     ```ts
     /** The outermost skipped directory of `rel`, or null. */
     function skippedBy(
       root: string,
       rel: string,
       dirs: ReadonlySet<string>,
     ): string | null {
       const segs = rel.split('/').slice(0, -1);
       const at = segs.findIndex((seg, i) =>
         skipsDir(root, segs.slice(0, i), seg, dirs),
       );
       return segs[at] ?? null;
     }

     /** True when directory `name`, inside `parent` (segments), is skipped. */
     function skipsDir(
       root: string,
       parent: readonly string[],
       name: string,
       dirs: ReadonlySet<string>,
     ): boolean {
       if (dirs.has(name)) return true;
       return VENDOR_DIRS.has(name) && packageRoot(root, parent);
     }

     /** The repo root, or a directory holding a package manifest. */
     function packageRoot(root: string, parent: readonly string[]): boolean {
       if (parent.length === 0) return true;
       const dir = join(root, ...parent);
       return PACKAGE_FILES.some((f) => existsSync(join(dir, f)));
     }
     ```

   - In `walk`, replace `!SKIP_DIRS.has(e.name)` with
     `!skipsDir(root, rel === '' ? [] : rel.split('/'), e.name, SKIP_DIRS)`.

4. Run

   ```text
   cd ts && npx vitest run test/coverage-map-tree.test.ts test/coverage-map-build.test.ts test/coverage-map-fixture-discovery.test.ts
   ```

   and observe pass.

5. Commit protocol. Message:
   `fix(coverage-map): skip vendor dirs only at a root or package root (#1988)`

### Task 3: `directoryPaths`: a journey path naming a listed directory (#1988)

**Depends on:** none | **Files:** ts/src/coverage-map/inputs/journeys.ts,
ts/test/coverage-map-journeys.test.ts

1. In `ts/test/coverage-map-journeys.test.ts`, add `directoryPaths` to the
   import from `../src/coverage-map/inputs/journeys.js`, add
   `import type { Journey } from '../src/coverage-map/types.js';`, and append:

   ```ts
   describe('directoryPaths (#1988)', () => {
     const journey = (id: string, paths: string[]): Journey => ({
       id,
       name: id,
       ui: true,
       deployables: [],
       paths,
       sources: ['manifest'],
       template: null,
       undeclared: false,
       excluded: null,
     });
     const files = ['apps/web/Dockerfile', 'apps/web/e2e/login.spec.ts'];

     it('names a path that is a listed directory, suggesting dir/**', () => {
       expect(
         directoryPaths(
           [journey('login', ['apps/web/e2e'])],
           files,
           'cov.json',
         ),
       ).toEqual([
         'cov.json: journey "login" path "apps/web/e2e" is a directory, which matches no file; use "apps/web/e2e/**" for every file under it',
       ]);
     });

     it('accepts a file without an extension and a glob', () => {
       expect(
         directoryPaths(
           [journey('deploy', ['apps/web/Dockerfile', 'apps/web/e2e/**'])],
           files,
           'cov.json',
         ),
       ).toEqual([]);
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-journeys.test.ts`; observe
   failure (`directoryPaths` is not exported).
3. Append to `ts/src/coverage-map/inputs/journeys.ts`:

   ```ts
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
   ```

4. Run `cd ts && npx vitest run test/coverage-map-journeys.test.ts`; observe
   pass.
5. Commit protocol. Message:
   `feat(coverage-map): find journey paths that name a directory (#1988)`

### Task 4: Accept a file without an extension as a journey path (#1988)

**Depends on:** Task 3 | **Files:** ts/src/coverage-map/inputs/manifest.ts,
ts/src/coverage-map/build.ts, ts/test/coverage-map-manifest.test.ts,
ts/test/coverage-map-build.test.ts

Four files, but `build.ts` changes by two lines; the split would leave
`directoryPaths` unwired between commits.

1. In `ts/test/coverage-map-manifest.test.ts`, replace the test
   `rejects a directory-style journey path, suggesting dir/** (N6)` with:

   ```ts
   it('rejects a trailing / but accepts a path with no extension (#1988, N6)', () => {
     const r = root({
       '.canary/coverage.json': {
         schema: S,
         journeys: [
           { id: 'deploy', paths: ['apps/web/Dockerfile', 'apps/web/lib/'] },
         ],
         ignore: [{ path: 'apps/legacy/', reason: 'Retired' }],
       },
     });
     expect(loadManifest(r).errors).toEqual([
       expect.stringMatching(
         /journeys\[0\]\.paths: unsupported glob "apps\/web\/lib\/" \(a trailing \/ .*use "apps\/web\/lib\/\*\*"/,
       ),
       expect.stringMatching(
         /ignore\[0\]\.path: unsupported glob "apps\/legacy\/" \(a trailing \/ .*drop it/,
       ),
     ]);
   });
   ```

2. In `ts/test/coverage-map-build.test.ts`, add inside
   `describe('buildFromRoot on the monorepo fixture', ...)`:

   ```ts
   it('fails validation when a journey path names a listed directory (#1988)', () => {
     const dir = mkdtempSync(join(tmpdir(), 'cm-build-'));
     try {
       const config = join(dir, 'cov.json');
       writeFileSync(
         config,
         JSON.stringify({
           schema: 'canary.coverage-config/1',
           journeys: [{ id: 'login', paths: ['apps/web/e2e'] }],
         }),
       );
       expect(buildFromRoot(FIXTURE, { config })).toEqual({
         map: null,
         errors: [
           `${config}: journey "login" path "apps/web/e2e" is a directory, which matches no file; use "apps/web/e2e/**" for every file under it`,
         ],
       });
     } finally {
       rmSync(dir, { recursive: true, force: true });
     }
   });
   ```

3. Run
   `cd ts && npx vitest run test/coverage-map-manifest.test.ts test/coverage-map-build.test.ts`;
   observe both new tests fail (the manifest still rejects
   `apps/web/Dockerfile`; build returns the load-time error, not the tree one).
4. In `ts/src/coverage-map/inputs/manifest.ts`: change the import to
   `import { globError } from '../glob.js';` and in `decls` replace
   `globsValid(d.paths, \`${rel}: journeys[${i}].paths\`, errors,
   pathGlobError)`with`globsValid(d.paths, \`${rel}: journeys[${i}].paths\`,
   errors)`.
5. In `ts/src/coverage-map/build.ts`: change the journeys import to
   `import { directoryPaths, mergeJourneys, unknownDeployables } from './inputs/journeys.js';`
   and add to the `errors` array, after `...unknownDeployables(...)`:

   ```ts
       ...directoryPaths(
         merged.journeys,
         tree.files,
         manifest.manifest?.path ?? '',
       ),
   ```

6. Run

   ```text
   cd ts && npx vitest run test/coverage-map-manifest.test.ts test/coverage-map-build.test.ts test/coverage-map-glob.test.ts
   ```

   observe pass (`pathGlobError` keeps its own tests until Task 5).

7. Commit protocol. Message:
   `fix(coverage-map): reject a journey path only when it is a directory (#1988)`

### Task 5: Remove `pathGlobError`

**Depends on:** Task 4 | **Files:** ts/src/coverage-map/glob.ts,
ts/test/coverage-map-glob.test.ts

1. In `ts/test/coverage-map-glob.test.ts`, delete the two `it.each` blocks that
   call `pathGlobError` (`rejects a directory-style file path ...` and
   `accepts a file path glob ...`) and drop `pathGlobError` from the import.
   Keep `still allows a literal directory where globs match directories`.
2. Run `cd ts && npx vitest run test/coverage-map-glob.test.ts`; observe pass
   (removal of a now-unused export; the guard is the dead-export check in Task
   40).
3. In `ts/src/coverage-map/glob.ts`, delete `pathGlobError` and its doc comment.
   Keep `asDirGlob` (used by `globError`).
4. Run `cd ts && npx tsc -p tsconfig.check.json --noEmit` and
   `npx vitest run test/coverage-map-glob.test.ts test/coverage-map-manifest.test.ts`;
   observe pass.
5. Commit protocol. Message:
   `refactor(coverage-map): drop pathGlobError, superseded by the tree check`

### Task 6: The abstention reason names the skipped tracked files (#1988)

**Depends on:** none | **Files:** ts/src/coverage-map/cli.ts,
ts/test/coverage-map-cli.test.ts

1. In `ts/test/coverage-map-cli.test.ts`:
   - In the `ABSTAINED` regex, replace `\\d+ files listed;` (and the space after
     it) with
     `\\d+ files listed, \\d+ tracked files skipped in dependency directories;`
     (and the same trailing space).
   - In the test around line 202, replace `1 files listed; 1 exempt` with
     `1 files listed, 0 tracked files skipped in dependency directories; 1 exempt`.
   - Add:

     ```ts
     it('names the tracked files it skipped when nothing is left to map (#1988)', async () => {
       tmp = mkdtempSync(join(tmpdir(), 'cm-cli-'));
       mkdirSync(join(tmp, 'node_modules', 'x'), { recursive: true });
       writeFileSync(join(tmp, 'node_modules', 'x', 'package.json'), '{}');
       const env = Object.fromEntries(
         Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
       );
       execFileSync('git', ['init', '-q'], { cwd: tmp, env });
       execFileSync('git', ['add', '-f', '.'], { cwd: tmp, env });
       const r = await report(['--root', tmp]);
       expect(r.code).toBe(EXIT_ABSTAINED);
       expect(r.out).toContain(
         '0 files listed, 1 tracked files skipped in dependency directories;',
       );
     });
     ```

     and add `import { execFileSync } from 'node:child_process';` at the top.

2. Run `cd ts && npx vitest run test/coverage-map-cli.test.ts`; observe the
   regex tests and the new test fail.
3. In `ts/src/coverage-map/cli.ts`, `nothingToMap`, replace the `reason` line
   with:

   ```ts
       reason: `Nothing to map under ${root} (0 journeys; 0 deployables to map: ${map.files} files listed, ${d.skippedTracked} tracked files skipped in dependency directories; ${exempt} exempt, ${d.ignored} ignored, ${d.unclassified} unclassified; ${d.testFiles} test files)`,
   ```

4. Run
   `cd ts && npx vitest run test/coverage-map-cli.test.ts test/gate-conformance.test.ts`;
   observe pass.
5. Commit protocol. Message:
   `fix(coverage-map): abstention reason counts skipped tracked files (#1988)`

### Task 7: Fold a nameless stub `package.json` into the package around it (#1988)

**Depends on:** none | **Files:** ts/src/coverage-map/inputs/discover.ts,
ts/test/coverage-map-discover.test.ts

1. In `ts/test/coverage-map-discover.test.ts`, replace the test
   `keeps packages under a root that is only a package (N2)` with:

   ```ts
   it('keeps named packages under a package-only root, folding a nameless stub (N2, #1988)', () => {
     const found = run({
       'package.json': '{"private": true}',
       'packages/ui/package.json': '{"name": "ui"}',
       'packages/ui/src/esm/package.json': '{"type": "module"}',
     });
     expect(found.deployables.map((d) => [d.id, d.kind])).toEqual([
       ['.', 'package'],
       ['packages/ui', 'package'],
     ]);
     expect(found.folded).toEqual([
       { id: 'packages/ui/src/esm', into: 'packages/ui' },
     ]);
   });

   it('keeps a named package inside another package (#1988)', () => {
     const found = run({
       'packages/ui/package.json': '{"name": "ui"}',
       'packages/ui/icons/package.json': '{"name": "ui-icons"}',
     });
     expect(found.deployables.map((d) => d.id)).toEqual([
       'packages/ui',
       'packages/ui/icons',
     ]);
     expect(found.folded).toEqual([]);
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-discover.test.ts`; observe the
   first test fail (`packages/ui/src/esm` kept).
3. In `ts/src/coverage-map/inputs/discover.ts`:
   - Add to the module comment, after the N2 sentence: "A nameless stub (no
     `name`, such as `{"type":"module"}`) with no firm encloser folds into the
     deepest named deployable around it (#1988)."
   - Add to `interface Hit`:

     ```ts
     /** A yielding package.json with no `name`: a module-type marker. */
     stub: boolean;
     ```

   - Add before `ruleHit` (a helper, so `ruleHit` stays at 9 branches):

     ```ts
     /** A yielding rule's package.json with no `name` (#1988). */
     const isStub = (rule: MarkerRule, file: string, read: ReadFile): boolean =>
       rule.yieldsToEnclosing === true && !hasJsonKeys(['name'], file, read);
     ```

     In `ruleHit`, add `stub: isStub(c.rule, file, read),` to the returned
     object, and in `candidateHit` add `stub: false,`.

   - In `group`, replace the line
     `if (kind !== null && best.every((h) => h.yields)) yielding.add(id);` with
     `if (kind !== null) markYields(id, best, sets);`, declare
     `const sets = { yielding: new Set<string>(), stubs: new Set<string>() };`
     in place of `const yielding = new Set<string>();`, and return
     `{ ...fold(deployables, sets), unclassified }`.
   - Add, and replace `fold` with:

     ```ts
     interface YieldSets {
       yielding: Set<string>;
       stubs: Set<string>;
     }

     function markYields(
       id: string,
       best: readonly Hit[],
       sets: YieldSets,
     ): void {
       if (best.every((h) => h.yields)) sets.yielding.add(id);
       if (best.every((h) => h.stub)) sets.stubs.add(id);
     }

     /**
      * Splits off each yielding deployable a firm one encloses. A nameless
      * stub no firm deployable encloses folds into the deepest named one
      * around it (#1988). Anything else yielding stays.
      */
     function fold(
       deployables: readonly Deployable[],
       sets: YieldSets,
     ): { deployables: Deployable[]; folded: Folded[] } {
       const firm = deployables.filter((d) => !sets.yielding.has(d.id));
       const named = deployables.filter((d) => !sets.stubs.has(d.id));
       const kept: Deployable[] = [];
       const folded: Folded[] = [];
       for (const d of deployables) {
         const into = foldTarget(d.id, sets, firm, named);
         if (into === null) kept.push(d);
         else folded.push({ id: d.id, into: into.id });
       }
       return { deployables: kept, folded };
     }

     function foldTarget(
       id: string,
       sets: YieldSets,
       firm: readonly Deployable[],
       named: readonly Deployable[],
     ): Deployable | null {
       if (!sets.yielding.has(id)) return null;
       const into = deepestEnclosing(id, firm);
       if (into !== null || !sets.stubs.has(id)) return into;
       return deepestEnclosing(id, named);
     }
     ```

4. Run

   ```text
   cd ts && npx vitest run test/coverage-map-discover.test.ts test/coverage-map-fixture-discovery.test.ts test/coverage-map-build.test.ts test/coverage-map-templates-e2e.test.ts
   ```

   observe pass. Then `wc -l src/coverage-map/inputs/discover.ts`: it lands near
   296 and must stay under 300 (a new file-length finding fails the perf
   ratchet). If it does not, shorten doc comments in this file; do not move code
   to a new module (that would add a seventh `types.ts` importer).

5. Commit protocol. Message:
   `fix(coverage-map): fold a nameless stub package.json into its package (#1988)`

### Task 8: A braced `page` counts only in a test or hook callback (#1988)

**Depends on:** none | **Files:** ts/src/coverage-map/depth.ts,
ts/test/coverage-map-depth.test.ts

1. In `ts/test/coverage-map-depth.test.ts`, add rows to the
   `Playwright page fixture vs pagination (S2)` table:

   ```ts
       [
         'helper destructuring a page option (#1988)',
         `${pw}async function list(request, { page = 1 } = {}) {\n  return request.get('/items', { params: { page } });\n}\ntest('x', async ({ request }) => {\n  await list(request, { page: 2 });\n});`,
         'api',
       ],
       [
         'arrow helper destructuring a page option (#1988)',
         `${pw}const list = async (request, { page = 1 }) => request.get('/i');\ntest('x', async ({ request }) => {\n  await list(request);\n});`,
         'api',
       ],
       [
         'fixture definition binding page beside use (#1988)',
         `${pw}export const test = base.extend({\n  acmePage: async ({ page }, use) => {\n    await use(new AcmePage(page));\n  },\n});`,
         'ui_e2e',
       ],
       [
         'untyped helper destructuring page in a file that drives the page',
         `${pw}export async function signIn({ page }) {\n  await page.goto('/');\n}`,
         'ui_e2e',
       ],
   ```

2. Run `cd ts && npx vitest run test/coverage-map-depth.test.ts`; observe the
   two `api` rows fail (they read `ui_e2e`).
3. In `ts/src/coverage-map/depth.ts`:
   - Add after `PAGE_METHOD`:

     ```ts
     /**
      * What precedes a test or hook callback's parameter list: `test('t', async `,
      * `test.beforeEach(async `, `it.only('t', `. Parentheses inside the title
      * are balanced one level deep.
      */
     const CALLBACK_BEFORE =
       /\b(?:test|it|beforeEach|afterEach|beforeAll|afterAll)(?:\.\w+)*\s*\((?:(?:[^()]|\([^()]*\))*,\s*)?(?:async\s+)?$/;
     /** A Playwright fixture definition binds `use` beside the page. */
     const USE_PARAM = /(?<![.\w$])use\b/;
     ```

   - Replace `usesPage` and `bindsPage` with:

     ```ts
     function usesPage(text: string): boolean {
       const callsPage = PAGE_METHOD.test(text);
       for (const m of text.matchAll(PARAM_LISTS)) {
         const at = m.index ?? 0;
         const before = text.slice(Math.max(0, at - 200), at);
         const ctx = { callsPage, callback: CALLBACK_BEFORE.test(before) };
         if (bindsPage(m[1] ?? m[2] ?? m[3] ?? '', ctx)) return true;
       }
       return false;
     }

     /**
      * One parameter list binds a Playwright page: destructured (`{ page }`) in
      * a test or hook callback, a fixture with `use`, or a file that calls a
      * Page method (#1988: a helper's `{ page = 1 }` option is not a page);
      * typed (`p: Page`); or positional when the file calls a Page method.
      */
     function bindsPage(
       params: string,
       ctx: { callsPage: boolean; callback: boolean },
     ): boolean {
       const braced = (params.match(BRACES) ?? []).some((b) =>
         PAGE_BINDING.test(b),
       );
       const owner = ctx.callback || ctx.callsPage || USE_PARAM.test(params);
       if (braced && owner) return true;
       if (PAGE_TYPED.test(params)) return true;
       return ctx.callsPage && PAGE_BINDING.test(params.replace(BRACES, ''));
     }
     ```

   - In the `usesPage` doc comment, replace "`page` destructured in braces in a
     test/hook/helper's parameters, in any position" with "`page` destructured
     in braces in a test or hook callback (or a fixture with `use`), in any
     position".
4. Run

   ```text
   cd ts && npx vitest run test/coverage-map-depth.test.ts test/coverage-map-attribute.test.ts test/coverage-map-fixture-discovery.test.ts
   ```

   observe pass (every S2 and N3 row still holds).

5. Commit protocol. Message:
   `fix(coverage-map): count a braced page only in a test callback (#1988)`

### Task 9: An absolute result path under the root joins the tree (#1988)

**Depends on:** none | **Files:** ts/src/coverage-map/inputs/runs.ts,
ts/test/coverage-map-runs.test.ts

`readRuns` is split into helpers here so Task 11 can add fields without a
function over 50 lines or 10 branches.

1. In `ts/test/coverage-map-runs.test.ts`, add:

   ```ts
   it('makes an absolute result path under the root relative, and warns on one outside (#1988)', () => {
     const p = runFile('abs.json', {
       contract: 'canary.run/1',
       results: [
         { title: 'in', file: join(dir, 'e2e', 'a.spec.ts') },
         { title: 'out', file: '/elsewhere/e2e/b.spec.ts' },
       ],
     });
     const out = readRuns(dir, [p]);
     expect(out.results.map((r) => r.file)).toEqual([
       'e2e/a.spec.ts',
       '/elsewhere/e2e/b.spec.ts',
     ]);
     expect(out.warnings).toEqual([
       'abs.json: 1 result file(s) escape the root (results[1] /elsewhere/e2e/b.spec.ts); reported as not in the tree',
     ]);
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-runs.test.ts`; observe failure
   (`e2e/a.spec.ts` is absolute; no warning).
3. In `ts/src/coverage-map/inputs/runs.ts`, change the path import to
   `import { isAbsolute, posix, relative, resolve, sep } from 'node:path';` and
   replace everything from `export function readRuns(` through the end of
   `function result(...)` with:

   ```ts
   interface RunsRead {
     results: RunResult[];
     errors: string[];
     warnings: string[];
     runs: number;
   }

   export function readRuns(root: string, paths: readonly string[]): RunsRead {
     const out: RunsRead = { results: [], errors: [], warnings: [], runs: 0 };
     for (const p of paths) readRun(root, p, out);
     return out;
   }

   function readRun(root: string, p: string, out: RunsRead): void {
     const raw = parseJsonOrNull(readTextOrNull(resolve(root, p)));
     if (!isObj(raw) || raw.contract !== 'canary.run/1') {
       out.errors.push(`${p}: not a canary.run/1 file`);
       return;
     }
     if (!Array.isArray(raw.results)) {
       const was = raw.results === null ? 'null' : 'missing';
       out.errors.push(
         `${p}: results is ${was}; a coverage map needs the results array`,
       );
       return;
     }
     out.runs += 1;
     if (raw.results.length === 0) {
       out.warnings.push(
         `${p}: results is []; the run contributed 0 results to the map`,
       );
       return;
     }
     addResults(p, raw.results, runFacts(raw.run, root), out);
   }

   /** What every result of one run shares. */
   interface RunFacts {
     root: string;
     level: string | null;
   }

   const runFacts = (run: unknown, root: string): RunFacts => ({
     root,
     level: isObj(run) ? text(run.level) : null,
   });

   function addResults(
     p: string,
     results: readonly unknown[],
     facts: RunFacts,
     out: RunsRead,
   ): void {
     const fileless: number[] = [];
     const escaping: string[] = [];
     results.forEach((r: unknown, i) => {
       const res = result(r, facts);
       if (res === null) return void fileless.push(i);
       if (escapes(res.file)) escaping.push(`results[${i}] ${res.file}`);
       out.results.push(res);
     });
     if (fileless.length > 0) {
       const at = fileless.map((i) => `results[${i}]`).join(', ');
       out.errors.push(
         `${p}: ${fileless.length} result(s) without a file (${at})`,
       );
     }
     if (escaping.length > 0) {
       out.warnings.push(
         `${p}: ${escaping.length} result file(s) escape the root (${escaping.join(', ')}); reported as not in the tree`,
       );
     }
   }

   /**
    * Backslashes and a leading `./` (normalizePath), then `a/../b` and mid-path
    * `./` collapsed, so the result joins the tree's own spelling of the file.
    */
   const resultPath = (file: string): string =>
     file === '' ? '' : posix.normalize(normalizePath(file));

   const escapesRoot = (file: string): boolean =>
     file === '..' || file.startsWith('../');

   /** Outside the root: `../x`, or an absolute path not under it. */
   const escapes = (file: string): boolean =>
     escapesRoot(file) || isAbsolute(file);

   /**
    * An absolute result path under the root becomes repo-relative, so it joins
    * the tree (#1988). One outside the root stays as written and is warned
    * about as escaping, never silently read as not in the tree.
    */
   function underRoot(file: string, root: string): string {
     if (!isAbsolute(file)) return file;
     const rel = relative(resolve(root), file).split(sep).join('/');
     return rel === '' || escapesRoot(rel) || isAbsolute(rel) ? file : rel;
   }

   const featuresOf = (v: unknown): string[] | null =>
     Array.isArray(v)
       ? v.filter((f): f is string => typeof f === 'string' && f !== '')
       : null;

   function result(r: unknown, facts: RunFacts): RunResult | null {
     if (!isObj(r)) return null;
     const raw = typeof r.file === 'string' ? resultPath(r.file) : null;
     const file = text(raw === null ? null : underRoot(raw, facts.root));
     if (file === null) return null;
     return {
       file,
       title: text(r.title) ?? '',
       features: featuresOf(r.features),
       level: text(r.level) ?? facts.level,
     };
   }
   ```

   Update the `readRuns` doc comment: "A result file that escapes the root
   (`../x`, or an absolute path outside it) is kept ... An absolute path under
   the root is made relative (#1988)."

4. Run

   ```text
   cd ts && npx vitest run test/coverage-map-runs.test.ts test/coverage-map-build.test.ts test/coverage-map-cli.test.ts
   ```

   observe pass.

5. Commit protocol. Message:
   `fix(coverage-map): join absolute run result paths under the root (#1988)`

### Task 10: `coverage-map` may import `history` (layer edge)

**Depends on:** none | **Files:** harness.config.json, AGENTS.md,
ts/src/coverage-map/json.ts

The result readers (Tasks 12-13) reuse `ts/src/history/` instead of copying it
(Decision 5). `history` does not allow `coverage-map`, so no two layers allow
each other.

1. In `harness.config.json`, layer `coverage-map`: set
   `"allowedDependencies": ["core", "util", "history"]`.
2. In AGENTS.md (layers paragraph near line 502), replace "`coverage-map`
   (`ts/src/coverage-map/**`, wildcat) allows only `core` and `util`; its
   `cli.ts` binds to `cli`, which allows `coverage-map`." with:

   ```markdown
   `coverage-map` (`ts/src/coverage-map/**`, wildcat) allows `core`, `util` and
   `history`: its result readers reuse history's report readers, path keys and
   the local NDJSON store rather than copies. It never imports
   `history/store.ts`, which reaches the remote store; the Tier-0 closure test
   (`ts/test/coverage-map-tier0.test.ts`) fails if it does. Its `cli.ts` binds
   to `cli`, which allows `coverage-map`.
   ```

3. In `ts/src/coverage-map/json.ts`, change "(core, util)" in the comment to
   "(core, util, history)".
4. Run `harness check-deps` and
   `cd ts && npx vitest run test/harness-config-denominator.test.ts test/harness-config-doc-claims.test.ts`;
   observe pass. (The edge is exercised in Task 12: without this step,
   `harness check-deps` fails there on `coverage-map -> history`.)
5. Commit protocol (`npx prettier --write harness.config.json AGENTS.md` from
   the repo root). Message:
   `chore(coverage-map): allow the history layer for result readers`

### Task 11: Result rows, and `--runs` results carry status and run start

**Depends on:** Task 9 | **Files:** ts/src/coverage-map/results/rows.ts,
ts/src/coverage-map/inputs/runs.ts, ts/test/coverage-map-results.test.ts |
**Owns:** ts/src/coverage-map/results/rows.ts

1. Create `ts/test/coverage-map-results.test.ts`:

   ```ts
   import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
   import { tmpdir } from 'node:os';
   import { join } from 'node:path';
   import { afterEach, beforeEach, describe, expect, it } from 'vitest';

   import { readRuns } from '../src/coverage-map/inputs/runs.js';
   import {
     fromRunResults,
     outcomeOf,
     type ResultRow,
   } from '../src/coverage-map/results/rows.js';

   let dir = '';
   beforeEach(() => {
     dir = mkdtempSync(join(tmpdir(), 'cm-results-'));
   });
   afterEach(() => {
     rmSync(dir, { recursive: true, force: true });
   });

   function write(rel: string, body: string): string {
     const p = join(dir, rel);
     mkdirSync(join(p, '..'), { recursive: true });
     writeFileSync(p, body);
     return p;
   }

   describe('result rows (wildcat D3)', () => {
     it.each([
       ['passed', 'pass'],
       ['flaky', 'pass'],
       ['failed', 'fail'],
       ['timed_out', 'fail'],
       ['interrupted', 'fail'],
       ['blocked', 'blocked'],
       ['skipped', 'skipped'],
       ['pending', 'skipped'],
       ['constructor', 'skipped'],
       [undefined, 'skipped'],
     ] as const)('status %s reads %s', (status, outcome) => {
       expect(outcomeOf(status)).toBe(outcome);
     });

     it('carries a --runs result status and its run start (P2)', () => {
       write(
         's.json',
         JSON.stringify({
           contract: 'canary.run/1',
           run: { started_at: '2026-12-20T10:00:00Z' },
           results: [
             { title: 'a', file: 'e2e/a.spec.ts', status: 'failed' },
             { title: 'b', file: 'e2e/b.spec.ts' },
           ],
         }),
       );
       const { results } = readRuns(dir, ['s.json']);
       expect(results[0]).toEqual({
         file: 'e2e/a.spec.ts',
         title: 'a',
         features: null,
         level: null,
         status: 'failed',
         at: '2026-12-20T10:00:00Z',
       });
       expect(fromRunResults(results)).toEqual<ResultRow[]>([
         { file: 'e2e/a.spec.ts', outcome: 'fail', at: '2026-12-20T10:00:00Z' },
         {
           file: 'e2e/b.spec.ts',
           outcome: 'skipped',
           at: '2026-12-20T10:00:00Z',
         },
       ]);
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-results.test.ts`; observe
   failure (module not found).
3. Create `ts/src/coverage-map/results/rows.ts`:

   ```ts
   /**
    * Result rows for grading (wildcat D3): one per test result, from `--runs`
    * files, test reports or the local history store, reduced to what a cell
    * needs: the test file it joins on, an outcome, and when it ran.
    */
   import type { RunResult } from '../inputs/runs.js';

   /** `blocked` comes from catalog adapters (P6); automated readers never emit it. */
   export type Outcome = 'pass' | 'fail' | 'blocked' | 'skipped';

   export interface ResultRow {
     file: string;
     outcome: Outcome;
     /** ISO time the run started, or null when the source did not date it. */
     at: string | null;
   }

   /** One results source: a `--results` file or a history store. */
   export interface SourceRead {
     path: string;
     kind: 'report' | 'history';
     /** Named on the command line. The default history store is not. */
     named: boolean;
     rows: number;
     /** Rows whose test file could not be made relative to the root. */
     unjoinable: number;
     /** Why it could not be read, or null. */
     error: string | null;
   }

   export interface Results {
     rows: ResultRow[];
     sources: SourceRead[];
     /** Rows from `--runs` files; the rest came from `sources`. */
     fromRuns: number;
     /** The default history store: read, absent (it is optional), or replaced by --history. */
     defaultHistory: 'read' | 'absent' | 'replaced';
   }

   /**
    * canary statuses to outcomes. A status this table does not know, or none,
    * reads `skipped`: a result that cannot show it ran never makes a cell
    * `covered`. `interrupted` ran and did not pass, so it is a failure.
    */
   const OUTCOMES: ReadonlyMap<string, Outcome> = new Map<string, Outcome>([
     ['passed', 'pass'],
     ['flaky', 'pass'],
     ['failed', 'fail'],
     ['timed_out', 'fail'],
     ['interrupted', 'fail'],
     ['blocked', 'blocked'],
     ['skipped', 'skipped'],
   ]);

   export const outcomeOf = (status: string | undefined): Outcome =>
     OUTCOMES.get(status ?? '') ?? 'skipped';

   export const fromRunResults = (results: readonly RunResult[]): ResultRow[] =>
     results.map((r) => ({
       file: r.file,
       outcome: outcomeOf(r.status),
       at: r.at ?? null,
     }));

   export function failedSource(
     path: string,
     kind: SourceRead['kind'],
     named: boolean,
     error: string,
   ): SourceRead {
     return { path, kind, named, rows: 0, unjoinable: 0, error };
   }
   ```

4. In `ts/src/coverage-map/inputs/runs.ts`:
   - Add to `interface RunResult`:

     ```ts
       /** The result's canary.run/1 status, when it carries one (P2). */
       status?: string;
       /** The run's `started_at`, when it has one: when the result ran. */
       at?: string;
     ```

   - Add `at: string | null;` to `interface RunFacts`, and make `runFacts`:

     ```ts
     const runFacts = (run: unknown, root: string): RunFacts => ({
       root,
       level: isObj(run) ? text(run.level) : null,
       at: isObj(run) ? text(run.started_at) : null,
     });
     ```

   - Add before `result`:

     ```ts
     /** The optional P2 facts, set only when present so P1 shapes stay equal. */
     const extras = (
       status: string | null,
       at: string | null,
     ): Pick<RunResult, 'status' | 'at'> => ({
       ...(status === null ? {} : { status }),
       ...(at === null ? {} : { at }),
     });
     ```

   - In `result`, add `...extras(text(r.status), facts.at),` as the last
     property of the returned object.
   - In the module comment, replace "P1 reads only what placement needs; P2
     grades results." with "Placement reads `features` and the level; grading
     (P2) also reads `status` and the run's `started_at`."
5. Run

   ```text
   cd ts && npx vitest run test/coverage-map-results.test.ts test/coverage-map-runs.test.ts test/coverage-map-build.test.ts
   ```

   observe pass (P1's exact-shape `readRuns` assertions hold: their runs carry
   no status and no `started_at`).

6. Commit protocol. Message:
   `feat(coverage-map): result rows; run results carry status and start time`

### Task 12: Read test report files through the history readers

**Depends on:** Tasks 10, 11 | **Files:**
ts/src/coverage-map/results/reports.ts, ts/test/coverage-map-results.test.ts

1. Append to `ts/test/coverage-map-results.test.ts` (add
   `import { readReportFile } from '../src/coverage-map/results/reports.js';`):

   ```ts
   /** A Vitest JSON report with one passing and one failing test in src/a.test.ts. */
   const vitest = (file: string): string =>
     JSON.stringify({
       numTotalTests: 2,
       startTime: Date.parse('2026-12-20T10:00:00Z'),
       testResults: [
         {
           name: file,
           assertionResults: [
             {
               fullName: 'a passes',
               title: 'a passes',
               status: 'passed',
               duration: 1,
             },
             {
               fullName: 'a fails',
               title: 'a fails',
               status: 'failed',
               duration: 1,
               failureMessages: ['expected 1 to be 2'],
             },
           ],
         },
       ],
     });

   describe('readReportFile', () => {
     it('reads a Vitest report, keyed repo-relative and dated by its start', () => {
       const test = write('src/a.test.ts', '');
       const p = write('vitest.json', vitest(test));
       const r = readReportFile(p, dir, 0);
       expect(r.source).toEqual({
         path: p,
         kind: 'report',
         named: true,
         rows: 2,
         unjoinable: 0,
         error: null,
       });
       expect(r.rows).toEqual([
         {
           file: 'src/a.test.ts',
           outcome: 'pass',
           at: '2026-12-20T10:00:00.000+00:00',
         },
         {
           file: 'src/a.test.ts',
           outcome: 'fail',
           at: '2026-12-20T10:00:00.000+00:00',
         },
       ]);
     });

     it('dates an undated JUnit report by the time it is given (the file mtime)', () => {
       write('src/b.test.ts', '');
       const p = write(
         'junit.xml',
         '<testsuites><testsuite name="acme" tests="1"><testcase classname="b" name="adds points" file="src/b.test.ts"/></testsuite></testsuites>',
       );
       const r = readReportFile(p, dir, Date.parse('2026-12-01T00:00:00Z'));
       expect(r.rows).toEqual([
         {
           file: 'src/b.test.ts',
           outcome: 'pass',
           at: '2026-12-01T00:00:00.000+00:00',
         },
       ]);
     });

     it('counts a row whose path cannot be made relative as unjoinable', () => {
       const p = write('vitest.json', vitest('/elsewhere/src/a.test.ts'));
       expect(readReportFile(p, dir, 0).source.unjoinable).toBe(2);
     });

     it('keeps a report it cannot read, with the reason, and no rows', () => {
       const p = write('other.json', '{"hello": 1}');
       const r = readReportFile(p, dir, 0);
       expect(r.rows).toEqual([]);
       expect(r.source.error).toBe('not a Vitest, Playwright or JUnit report');
       expect(
         readReportFile(write('bad.json', '{'), dir, 0).source.error,
       ).not.toBeNull();
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-results.test.ts`; observe
   failure (module not found).
3. Create `ts/src/coverage-map/results/reports.ts`:

   ```ts
   /**
    * Test report files (`--results`): Vitest JSON, Playwright JSON and JUnit
    * XML, read through the history readers so `coverage-map` and
    * `canary history record` agree on what each status means. Nothing is
    * written to any store.
    */
   import { readReport } from '../../history/formats/report-file.js';
   import {
     normalizeTestFiles,
     playwrightBaseDir,
   } from '../../history/keys/test-file-key.js';
   import {
     buildRunFromReport,
     detectReportShape,
   } from '../../history/run-recorder.js';
   import {
     failedSource,
     outcomeOf,
     type ResultRow,
     type SourceRead,
   } from './rows.js';

   /** Run facts the readers require and the map never shows. */
   const CTX = {
     suite: 'coverage-map',
     repo: 'local',
     branch: 'local',
     commitSha: 'local',
   };
   const UNKNOWN = 'not a Vitest, Playwright or JUnit report';

   /**
    * One report. `mtimeMs` dates a report that carries no start time, so an
    * undated report is never fresher than the file itself. Paths become
    * repo-relative against `root` (Playwright: its config `rootDir`); a row
    * whose path cannot is counted as unjoinable and joins no test file.
    */
   export function readReportFile(
     path: string,
     root: string,
     mtimeMs: number,
   ): { source: SourceRead; rows: ResultRow[] } {
     try {
       const parsed = readReport(path);
       const shape = detectReportShape(parsed);
       if (shape === 'unknown') throw new Error(UNKNOWN);
       const built = buildRunFromReport(shape, parsed, {
         ...CTX,
         nowMs: mtimeMs,
       });
       const baseDir =
         shape === 'playwright' ? playwrightBaseDir(parsed) : root;
       const keyed = normalizeTestFiles(built.results, {
         topLevel: root,
         baseDir,
       });
       const at = built.run.timestamp;
       const rows = keyed.results.map((r) => ({
         file: r.test_file,
         outcome: outcomeOf(r.status),
         at,
       }));
       const source: SourceRead = {
         path,
         kind: 'report',
         named: true,
         rows: rows.length,
         unjoinable: keyed.unjoinable,
         error: null,
       };
       return { source, rows };
     } catch (e) {
       const why = e instanceof Error ? e.message : String(e);
       return { source: failedSource(path, 'report', true, why), rows: [] };
     }
   }
   ```

4. Run `cd ts && npx vitest run test/coverage-map-results.test.ts`; observe
   pass. Run `harness check-deps`; observe pass (Task 10's edge).
5. Commit protocol. Message:
   `feat(coverage-map): read Vitest, Playwright and JUnit report files`

### Task 13: Read the local history store

**Depends on:** Task 11 | **Files:** ts/src/coverage-map/results/history.ts,
ts/test/coverage-map-results.test.ts

1. Append to `ts/test/coverage-map-results.test.ts` (add imports
   `import { NdjsonHistoryStore } from '../src/history/ndjson-store.js';` and
   `import { readHistory } from '../src/coverage-map/results/history.js';`):

   ```ts
   describe('readHistory', () => {
     it('reads one row per recorded test, dated by its run', () => {
       const path = join(dir, 'history-v2.jsonl');
       const ids = { run_id: 'r1', suite: 'unit', repo: 'acme/app' };
       new NdjsonHistoryStore(path).pushRun(
         {
           ...ids,
           branch: 'main',
           commit_sha: 'abc1234',
           timestamp: '2026-12-19T08:00:00+00:00',
           total: 2,
           passed: 1,
           failed: 1,
           flaky: 0,
           skipped: 0,
         },
         [
           {
             ...ids,
             test_name: 'adds',
             test_file: 'src/a.test.ts',
             status: 'passed',
           },
           {
             ...ids,
             test_name: 'rounds',
             test_file: 'src/a.test.ts',
             status: 'failed',
           },
         ],
       );
       const h = readHistory(path, true);
       expect(h.source).toEqual({
         path,
         kind: 'history',
         named: true,
         rows: 2,
         unjoinable: 0,
         error: null,
       });
       expect(h.rows.map((r) => [r.file, r.outcome])).toEqual([
         ['src/a.test.ts', 'pass'],
         ['src/a.test.ts', 'fail'],
       ]);
       expect(h.rows[0]?.at).toMatch(/^2026-12-19T08:00:00/);
     });

     it('keeps a store it cannot read, with the reason, and no rows', () => {
       const h = readHistory(write('history-v2.jsonl', '{not json}\n'), false);
       expect(h.rows).toEqual([]);
       expect(h.source.error).not.toBeNull();
       expect(h.source.named).toBe(false);
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-results.test.ts`; observe
   failure (module not found).
3. Create `ts/src/coverage-map/results/history.ts`:

   ```ts
   /**
    * The local run-history store (`history-v2.jsonl`, written by
    * `canary history record`). Only the local NDJSON store is read: the remote
    * store needs `CANARY_HISTORY_DB_URL`, a secret, and the report path is
    * Tier-0 (criterion 15; Decision 6 of the P2 plan).
    */
   import { NdjsonHistoryStore } from '../../history/ndjson-store.js';
   import {
     failedSource,
     outcomeOf,
     type ResultRow,
     type SourceRead,
   } from './rows.js';

   export function readHistory(
     path: string,
     named: boolean,
   ): { source: SourceRead; rows: ResultRow[] } {
     try {
       const rows = new NdjsonHistoryStore(path).readAll().flatMap((run) =>
         (run.tests ?? []).flatMap((t) =>
           t.test_file
             ? [
                 {
                   file: t.test_file,
                   outcome: outcomeOf(t.status),
                   at: run.timestamp,
                 },
               ]
             : [],
         ),
       );
       const source: SourceRead = {
         path,
         kind: 'history',
         named,
         rows: rows.length,
         unjoinable: 0,
         error: null,
       };
       return { source, rows };
     } catch (e) {
       const why = e instanceof Error ? e.message : String(e);
       return { source: failedSource(path, 'history', named, why), rows: [] };
     }
   }
   ```

4. Run `cd ts && npx vitest run test/coverage-map-results.test.ts`; observe
   pass.
5. Commit protocol. Message:
   `feat(coverage-map): read result rows from the local history store`

### Task 14: Collect every result source for one report

**Depends on:** Tasks 12, 13 | **Files:**
ts/src/coverage-map/results/collect.ts, ts/test/coverage-map-results.test.ts

1. Append to `ts/test/coverage-map-results.test.ts` (add
   `import { DEFAULT_HISTORY, collectResults } from '../src/coverage-map/results/collect.js';`):

   ```ts
   describe('collectResults', () => {
     it('collects --runs rows, report files and the default store, counting each', () => {
       const report = write('vitest.json', vitest(write('src/a.test.ts', '')));
       const runRows: ResultRow[] = [
         { file: 'e2e/a.spec.ts', outcome: 'pass', at: null },
       ];
       const r = collectResults({
         root: dir,
         results: [report],
         history: { path: join(dir, DEFAULT_HISTORY), named: false },
         runRows,
       });
       expect(r.fromRuns).toBe(1);
       expect(r.rows).toHaveLength(3);
       expect(r.sources.map((s) => [s.kind, s.rows, s.error])).toEqual([
         ['report', 2, null],
       ]);
       expect(r.defaultHistory).toBe('absent');
     });

     it('keeps a named source it cannot read, with its error (criterion 6)', () => {
       const missing = join(dir, 'missing.json');
       const store = join(dir, 'h.jsonl');
       const r = collectResults({
         root: dir,
         results: [missing],
         history: { path: store, named: true },
         runRows: [],
       });
       expect(r.sources).toEqual([
         {
           path: missing,
           kind: 'report',
           named: true,
           rows: 0,
           unjoinable: 0,
           error: 'not found',
         },
         {
           path: store,
           kind: 'history',
           named: true,
           rows: 0,
           unjoinable: 0,
           error: 'not found',
         },
       ]);
       expect(r.defaultHistory).toBe('replaced');
     });

     it('reads the default store when it exists', () => {
       write(DEFAULT_HISTORY, '');
       const r = collectResults({
         root: dir,
         results: [],
         history: { path: join(dir, DEFAULT_HISTORY), named: false },
         runRows: [],
       });
       expect(r.defaultHistory).toBe('read');
       expect(r.sources.map((s) => [s.kind, s.named, s.rows])).toEqual([
         ['history', false, 0],
       ]);
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-results.test.ts`; observe
   failure (module not found).
3. Create `ts/src/coverage-map/results/collect.ts`:

   ```ts
   /**
    * Every result source for one report (wildcat P2): `--runs` rows, `--results`
    * report files and a history store. A named source that cannot be read is
    * kept with its error, so the cells it might have graded read `unknown` and
    * name it (criterion 6). The default store being absent is not an error:
    * most repos have none.
    */
   import { existsSync, statSync } from 'node:fs';

   import { readHistory } from './history.js';
   import { readReportFile } from './reports.js';
   import {
     failedSource,
     type ResultRow,
     type Results,
     type SourceRead,
   } from './rows.js';

   /** Where `canary history record` writes, relative to the root. */
   export const DEFAULT_HISTORY = 'test-results/reports/history-v2.jsonl';

   export interface CollectOptions {
     root: string;
     /** Report files, absolute. */
     results: readonly string[];
     /** The store to read, absolute, and whether --history named it. */
     history: { path: string; named: boolean };
     /** Rows already read from the `--runs` files. */
     runRows: readonly ResultRow[];
   }

   interface Read {
     source: SourceRead;
     rows: ResultRow[];
   }

   export function collectResults(opts: CollectOptions): Results {
     const reads = opts.results.map((p) => reportAt(p, opts.root));
     const history = historyAt(opts.history);
     const all = history === null ? reads : [...reads, history];
     return {
       rows: [...opts.runRows, ...all.flatMap((r) => r.rows)],
       sources: all.map((r) => r.source),
       fromRuns: opts.runRows.length,
       defaultHistory: defaultState(opts.history.named, history),
     };
   }

   const defaultState = (
     named: boolean,
     history: Read | null,
   ): Results['defaultHistory'] =>
     named ? 'replaced' : history === null ? 'absent' : 'read';

   function reportAt(path: string, root: string): Read {
     const stat = statSync(path, { throwIfNoEntry: false });
     if (stat === undefined)
       return {
         source: failedSource(path, 'report', true, 'not found'),
         rows: [],
       };
     return readReportFile(path, root, stat.mtimeMs);
   }

   function historyAt(h: CollectOptions['history']): Read | null {
     if (existsSync(h.path)) return readHistory(h.path, h.named);
     if (!h.named) return null;
     return {
       source: failedSource(h.path, 'history', true, 'not found'),
       rows: [],
     };
   }
   ```

4. Run `cd ts && npx vitest run test/coverage-map-results.test.ts`; observe
   pass.
5. Commit protocol. Message:
   `feat(coverage-map): collect result sources, keeping unreadable ones named`

### Task 15: Split a workflow `run:` script into commands

**Depends on:** none | **Files:** ts/src/coverage-map/ci/shell.ts,
ts/test/coverage-map-ci-shell.test.ts | **Owns:** ts/src/coverage-map/ci/**

1. Create `ts/test/coverage-map-ci-shell.test.ts`:

   ```ts
   import { describe, expect, it } from 'vitest';

   import {
     commandsOf,
     joinDir,
     type Command,
   } from '../src/coverage-map/ci/shell.js';

   describe('commandsOf (wildcat D5)', () => {
     it('splits on newlines, &&, ||, ; and |', () => {
       expect(
         commandsOf(
           'pnpm install\npnpm test && echo ok || exit 1; cat a | wc -l',
           '.',
         ),
       ).toEqual<Command[]>([
         { words: ['pnpm', 'install'], dir: '.' },
         { words: ['pnpm', 'test'], dir: '.' },
         { words: ['echo', 'ok'], dir: '.' },
         { words: ['exit', '1'], dir: '.' },
         { words: ['cat', 'a'], dir: '.' },
         { words: ['wc', '-l'], dir: '.' },
       ]);
     });

     it('follows cd for the rest of the script, from the step directory', () => {
       expect(
         commandsOf(
           'cd apps/web && npx vitest run\ncd ../.. && jest',
           'services',
         ),
       ).toEqual([
         { words: ['vitest', 'run'], dir: 'services/apps/web' },
         { words: ['jest'], dir: 'services' },
       ]);
     });

     it('drops env assignments and wrappers so the runner is the first word', () => {
       expect(
         commandsOf(
           'CI=1 xvfb-run --auto-servernum npx -y playwright test',
           '.',
         ),
       ).toEqual([{ words: ['playwright', 'test'], dir: '.' }]);
       expect(commandsOf('pnpm exec vitest run', 'apps/web')).toEqual([
         { words: ['vitest', 'run'], dir: 'apps/web' },
       ]);
       expect(commandsOf('env NODE_ENV=test time yarn dlx jest', '.')).toEqual([
         { words: ['jest'], dir: '.' },
       ]);
     });

     it('joins a line continuation and unquotes words', () => {
       expect(
         commandsOf('npx playwright test \\\n  "e2e/login.spec.ts"', '.'),
       ).toEqual([
         { words: ['playwright', 'test', 'e2e/login.spec.ts'], dir: '.' },
       ]);
     });
   });

   describe('joinDir', () => {
     it.each([
       ['.', 'apps/web/', 'apps/web'],
       ['apps/web', '..', 'apps'],
       ['apps/web', '$GITHUB_WORKSPACE/console/admin', 'console/admin'],
       // Built so no string literal holds `${` (no-template-curly-in-string).
       ['apps/web', '$' + '{{ github.workspace }}', '.'],
       ['.', '/opt/app', '/opt/app'],
       ['.', '$ACME_DIR/x', '$ACME_DIR/x'],
     ])('%s + %s is %s', (base, sub, want) => {
       expect(joinDir(base, sub)).toBe(want);
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-ci-shell.test.ts`; observe
   failure (module not found).
3. Create `ts/src/coverage-map/ci/shell.ts`:

   ```ts
   /**
    * A workflow `run:` script as the commands it runs (wildcat D5, `wired`).
    * Shallow on purpose: newlines, `&&`, `||`, `;` and `|` split commands;
    * `cd <dir>` moves the directory for the rest of the script; leading
    * `NAME=value` assignments and wrappers (`npx`, `pnpm exec`, `xvfb-run`,
    * ...) are dropped so the runner is the first word. What it cannot follow
    * (a `$VAR` directory, a subshell, a `;` inside quotes) matches no runner,
    * so the cell stays at `files`: an under-claim, never a false `wired`.
    */
   import { posix } from 'node:path';

   export interface Command {
     words: string[];
     /** Repo-relative directory the command runs in (`.` for the root). */
     dir: string;
   }

   const SEPARATORS = /\r?\n|&&|\|\||;|\|/;
   const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
   const WRAPPERS: ReadonlySet<string> = new Set([
     'npx',
     'bunx',
     'xvfb-run',
     'env',
     'time',
     'sudo',
     'exec',
     'command',
   ]);
   /** Two-word wrappers: the tool and the subcommand that runs a binary. */
   const PAIRS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
     ['pnpm', new Set(['exec', 'dlx'])],
     ['yarn', new Set(['exec', 'dlx'])],
     ['npm', new Set(['exec'])],
     ['bun', new Set(['x'])],
   ]);
   /** `$GITHUB_WORKSPACE` or `${{ github.workspace }}`: the checkout root. */
   const WORKSPACE =
     /^(?:\$\{?GITHUB_WORKSPACE\}?|\$\{\{\s*github\.workspace\s*\}\})(?:\/|$)/;

   export function commandsOf(run: string, dir: string): Command[] {
     let cwd = dir;
     const out: Command[] = [];
     for (const part of run.replace(/\\\r?\n/g, ' ').split(SEPARATORS)) {
       const words = stripWrappers(wordsOf(part));
       if (words[0] === 'cd') {
         cwd = joinDir(cwd, words[1] ?? '.');
         continue;
       }
       if (words.length > 0) out.push({ words, dir: cwd });
     }
     return out;
   }

   const wordsOf = (part: string): string[] =>
     part
       .trim()
       .split(/\s+/)
       .filter((w) => w !== '')
       .map((w) => w.replace(/^(['"])(.*)\1$/, '$2'));

   function stripWrappers(words: string[]): string[] {
     let rest = dropWhile(words, isAssignment);
     let width = wrapperWidth(rest);
     while (width > 0) {
       rest = dropWhile(dropWhile(rest.slice(width), isFlag), isAssignment);
       width = wrapperWidth(rest);
     }
     return rest;
   }

   const isAssignment = (w: string): boolean => ASSIGNMENT.test(w);
   const isFlag = (w: string): boolean => w.startsWith('-');

   function dropWhile(words: string[], drop: (w: string) => boolean): string[] {
     const i = words.findIndex((w) => !drop(w));
     return i === -1 ? [] : words.slice(i);
   }

   /** How many words the wrapper at the front takes: 1, 2, or 0 for none. */
   function wrapperWidth(words: readonly string[]): number {
     const [first = '', second = ''] = words;
     if (WRAPPERS.has(first)) return 1;
     return PAIRS.get(first)?.has(second) === true ? 2 : 0;
   }

   /**
    * `sub` resolved against `base`, repo-relative with `/`. A path from the
    * checkout root (`$GITHUB_WORKSPACE/apps/web`) restarts at `.`. An absolute
    * path, or one holding another variable, is returned as written, so it
    * matches no package and no test file.
    */
   export function joinDir(base: string, sub: string): string {
     const fromRoot = WORKSPACE.test(sub);
     const rel = sub.replace(WORKSPACE, '');
     if (rel.startsWith('/') || rel.includes('$')) return rel;
     const joined = posix.normalize(posix.join(fromRoot ? '.' : base, rel));
     return joined.replace(/\/+$/, '') || '.';
   }
   ```

4. Run `cd ts && npx vitest run test/coverage-map-ci-shell.test.ts`; observe
   pass.
5. Commit protocol. Message:
   `feat(coverage-map): split workflow run scripts into runner commands`

### Task 16: Read GitHub Actions workflows

**Depends on:** Task 15 | **Files:** ts/src/coverage-map/ci/workflows.ts,
ts/test/coverage-map-ci-workflows.test.ts

1. Create `ts/test/coverage-map-ci-workflows.test.ts`:

   ```ts
   import { describe, expect, it } from 'vitest';

   import {
     readWorkflows,
     type CiJob,
   } from '../src/coverage-map/ci/workflows.js';

   const reader =
     (files: Record<string, string>) =>
     (rel: string): string | null =>
       files[rel] ?? null;

   const CI = [
     'on:',
     '  pull_request:',
     '  push:',
     '    branches: [main]',
     'defaults:',
     '  run:',
     '    working-directory: apps/web',
     'jobs:',
     '  unit:',
     '    runs-on: ubuntu-latest',
     '    steps:',
     '      - uses: actions/checkout@v4',
     '      - run: pnpm test',
     '      - run: npx playwright test',
     '        working-directory: console/admin',
     '  api:',
     '    defaults:',
     '      run:',
     '        working-directory: apps/api',
     '    steps:',
     '      - run: npx jest',
   ].join('\n');

   describe('readWorkflows (wildcat D5)', () => {
     it('reads triggered jobs and each run step with its working directory', () => {
       const files = { '.github/workflows/ci.yml': CI };
       const ci = readWorkflows(Object.keys(files), reader(files));
       expect(ci.workflows).toBe(1);
       expect(ci.jobs).toEqual<CiJob[]>([
         {
           file: '.github/workflows/ci.yml',
           job: 'unit',
           steps: [
             { run: 'pnpm test', dir: 'apps/web' },
             { run: 'npx playwright test', dir: 'console/admin' },
           ],
         },
         {
           file: '.github/workflows/ci.yml',
           job: 'api',
           steps: [{ run: 'npx jest', dir: 'apps/api' }],
         },
       ]);
       expect(ci.unreadable).toEqual([]);
     });

     it('counts jobs on other triggers apart, never as wiring', () => {
       const files = {
         '.github/workflows/manual.yml':
           'on: workflow_dispatch\njobs:\n  e2e:\n    steps:\n      - run: npx playwright test\n',
       };
       const ci = readWorkflows(Object.keys(files), reader(files));
       expect([ci.workflows, ci.jobs.length, ci.offTrigger]).toEqual([1, 0, 1]);
     });

     it('reads the string and list forms of on', () => {
       const files = {
         '.github/workflows/a.yml':
           'on: push\njobs:\n  t:\n    steps:\n      - run: jest\n',
         '.github/workflows/b.yaml':
           'on: [schedule]\njobs:\n  t:\n    steps:\n      - run: jest\n',
       };
       expect(
         readWorkflows(Object.keys(files), reader(files)).jobs,
       ).toHaveLength(2);
     });

     it('names what it cannot read: a reusable workflow, bad YAML, another CI', () => {
       const files = {
         '.github/workflows/ci.yml':
           'on: push\njobs:\n  deploy:\n    uses: ./.github/workflows/deploy.yml\n',
         '.github/workflows/broken.yml': 'jobs: [',
         '.gitlab-ci.yml': 'test:\n  script: npm test\n',
         'docs/ci.yml': 'on: push\n',
       };
       const ci = readWorkflows(Object.keys(files), reader(files));
       expect(ci.unreadable.map((u) => u.file)).toEqual([
         '.github/workflows/ci.yml#deploy',
         '.github/workflows/broken.yml',
         '.gitlab-ci.yml',
       ]);
       expect(ci.workflows).toBe(1);
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-ci-workflows.test.ts`; observe
   failure (module not found).
3. Create `ts/src/coverage-map/ci/workflows.ts`:

   ```ts
   /**
    * GitHub Actions workflows for the `wired` static level (wildcat D5): the
    * jobs that run on `pull_request`, `push` or `schedule`, and each `run:`
    * step with its working directory (step, else job, else workflow
    * `defaults.run.working-directory`). A workflow that does not parse, a job
    * that calls a reusable workflow, and another CI system's config are
    * `unreadable` and named, so a cell they might wire reads `unknown`, never
    * a silent `files`. Steps that `uses:` an action are not read.
    */
   import { load as loadYaml } from 'js-yaml';

   import { isObj, type Obj } from '../json.js';
   import { joinDir } from './shell.js';

   export interface CiStep {
     run: string;
     dir: string;
   }

   export interface CiJob {
     file: string;
     job: string;
     steps: CiStep[];
   }

   export interface Unreadable {
     file: string;
     reason: string;
   }

   export interface CiConfig {
     /** Workflow files that parsed to a mapping. */
     workflows: number;
     /** Jobs on pull_request, push or schedule. */
     jobs: CiJob[];
     /** Jobs in workflows with none of those triggers. */
     offTrigger: number;
     unreadable: Unreadable[];
   }

   const TRIGGERS: ReadonlySet<string> = new Set([
     'pull_request',
     'push',
     'schedule',
   ]);
   const WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/;
   const OTHER_CI =
     /^(?:\.gitlab-ci\.yml|\.circleci\/config\.yml|Jenkinsfile|azure-pipelines\.yml|bitbucket-pipelines\.yml|\.travis\.yml|\.buildkite\/pipeline\.ya?ml)$/;

   export function readWorkflows(
     files: readonly string[],
     read: (rel: string) => string | null,
   ): CiConfig {
     const out: CiConfig = {
       workflows: 0,
       jobs: [],
       offTrigger: 0,
       unreadable: [],
     };
     for (const file of files) {
       if (OTHER_CI.test(file)) out.unreadable.push(otherCi(file));
       if (WORKFLOW.test(file)) addWorkflow(file, read(file), out);
     }
     return out;
   }

   const otherCi = (file: string): Unreadable => ({
     file,
     reason: 'another CI system; only GitHub Actions workflows are read',
   });

   function parse(text: string): unknown {
     try {
       return loadYaml(text);
     } catch {
       return null;
     }
   }

   function addWorkflow(
     file: string,
     text: string | null,
     out: CiConfig,
   ): void {
     const doc = text === null ? null : parse(text);
     if (!isObj(doc)) {
       const reason =
         text === null
           ? 'could not be read'
           : 'does not parse to a YAML mapping';
       out.unreadable.push({ file, reason });
       return;
     }
     out.workflows += 1;
     const jobs = isObj(doc.jobs) ? Object.entries(doc.jobs) : [];
     if (!triggersOf(doc.on).some((t) => TRIGGERS.has(t))) {
       out.offTrigger += jobs.length;
       return;
     }
     const dir = defaultDir(doc, '.');
     for (const [id, job] of jobs) addJob(file, id, job, dir, out);
   }

   function addJob(
     file: string,
     id: string,
     job: unknown,
     dir: string,
     out: CiConfig,
   ): void {
     if (!isObj(job)) return;
     if (typeof job.uses === 'string') {
       const reason = `calls the reusable workflow ${job.uses}, which is not read`;
       out.unreadable.push({ file: `${file}#${id}`, reason });
       return;
     }
     const jobDir = defaultDir(job, dir);
     const list: unknown[] = Array.isArray(job.steps) ? job.steps : [];
     const steps = list.filter(isObj).flatMap((s) => stepOf(s, jobDir));
     out.jobs.push({ file, job: id, steps });
   }

   /** A `run:` step; its own `working-directory` is relative to the root. */
   function stepOf(step: Obj, dir: string): CiStep[] {
     if (typeof step.run !== 'string') return [];
     const wd = step['working-directory'];
     return [
       { run: step.run, dir: typeof wd === 'string' ? joinDir('.', wd) : dir },
     ];
   }

   /** `defaults.run.working-directory`, else `fallback`. */
   function defaultDir(o: Obj, fallback: string): string {
     const run = isObj(o.defaults) ? o.defaults.run : undefined;
     const wd = isObj(run) ? run['working-directory'] : undefined;
     return typeof wd === 'string' ? joinDir('.', wd) : fallback;
   }

   function triggersOf(on: unknown): string[] {
     if (typeof on === 'string') return [on];
     if (Array.isArray(on))
       return on.filter((t): t is string => typeof t === 'string');
     return isObj(on) ? Object.keys(on) : [];
   }
   ```

4. Run `cd ts && npx vitest run test/coverage-map-ci-workflows.test.ts`; observe
   pass.
5. Commit protocol. Message:
   `feat(coverage-map): read GitHub Actions jobs for the wired level`

### Task 17: Expand package scripts behind a CI command

**Depends on:** Task 15 | **Files:** ts/src/coverage-map/ci/scripts.ts,
ts/test/coverage-map-ci-scripts.test.ts

1. Create `ts/test/coverage-map-ci-scripts.test.ts`:

   ```ts
   import { describe, expect, it } from 'vitest';

   import {
     expand,
     packagesOf,
     type Pkg,
   } from '../src/coverage-map/ci/scripts.js';
   import { commandsOf } from '../src/coverage-map/ci/shell.js';

   const TREE: Record<string, string> = {
     'package.json': JSON.stringify({
       name: 'acme-monorepo',
       scripts: {
         test: 'turbo run test',
         'test:e2e': 'pnpm --filter @acme/web e2e',
       },
     }),
     'apps/web/package.json': JSON.stringify({
       name: '@acme/web',
       scripts: {
         test: 'vitest run',
         e2e: 'playwright test',
         loop: 'pnpm loop',
       },
     }),
     'console/admin/package.json': JSON.stringify({
       name: 'acme-admin-console',
       scripts: { test: 'jest' },
     }),
     'packages/ui/package.json': JSON.stringify({ name: '@acme/ui' }),
     'broken/package.json': '{ not json',
   };
   const pkgs: Pkg[] = packagesOf(
     Object.keys(TREE),
     (rel) => TREE[rel] ?? null,
   );
   const run = (line: string, dir = '.') =>
     commandsOf(line, dir).flatMap((c) => expand(c, pkgs));
   const VITEST = { words: ['vitest', 'run'], dir: 'apps/web' };
   const JEST = { words: ['jest'], dir: 'console/admin' };

   describe('package scripts (wildcat D5)', () => {
     it('lists each parseable package.json with its directory and name', () => {
       expect(pkgs.map((p) => [p.dir, p.name])).toEqual([
         ['.', 'acme-monorepo'],
         ['apps/web', '@acme/web'],
         ['console/admin', 'acme-admin-console'],
         ['packages/ui', '@acme/ui'],
       ]);
     });

     it('expands pnpm test through turbo into every workspace package script', () => {
       expect(run('pnpm test')).toEqual([VITEST, JEST]);
     });

     it.each([
       [
         'pnpm run test:e2e',
         '.',
         [{ words: ['playwright', 'test'], dir: 'apps/web' }],
       ],
       ['npm --prefix console/admin test', '.', [JEST]],
       ['npm -w @acme/web run test', '.', [VITEST]],
       ['yarn workspace acme-admin-console test', '.', [JEST]],
       ['pnpm -r test', '.', [VITEST, JEST]],
       ['npx lerna run test --scope acme-admin-console', '.', [JEST]],
       ['nx run-many -t test -p @acme/web', '.', [VITEST]],
       ['npm test', 'apps/web/src', [VITEST]],
       ['pnpm vitest run', 'apps/web', [VITEST]],
     ] as const)('%s (in %s)', (line, dir, want) => {
       expect(run(line, dir)).toEqual(want);
     });

     it('runs nothing for a script that does not exist', () => {
       expect(run('npm run missing')).toEqual([]);
     });

     it('stops a script that calls itself', () => {
       expect(run('pnpm loop', 'apps/web')).toEqual([
         { words: ['pnpm', 'loop'], dir: 'apps/web' },
       ]);
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-ci-scripts.test.ts`; observe
   failure (module not found).
3. Create `ts/src/coverage-map/ci/scripts.ts`:

   ```ts
   /**
    * Package scripts behind a CI command (wildcat D5, `wired`): `pnpm test`,
    * `npm run test:e2e`, `yarn workspace <name> test`, `turbo run test`,
    * `lerna run test` and `nx run-many -t test` expand to the scripts they run,
    * in the packages they select, until a runner is reached. A script that does
    * not exist runs nothing; `pnpm <bin>`/`yarn <bin>` with no such script runs
    * the binary. Expansion stops at MAX_DEPTH, so a script that calls itself
    * ends. turbo, lerna and `-r` select every package but the root.
    */
   import { parseJsonOrNull } from '../../core/fs-glob.js';
   import { globToRegExp } from '../glob.js';
   import { isObj } from '../json.js';
   import { commandsOf, joinDir, type Command } from './shell.js';

   export interface Pkg {
     dir: string;
     name: string | null;
     scripts: ReadonlyMap<string, string>;
   }

   interface Call {
     scripts: string[];
     targets: Pkg[];
     /** `pnpm vitest run`: words to run as a binary when no target has the script. */
     bare: string[] | null;
   }

   interface Args {
     positional: string[];
     opts: Map<string, string | true>;
   }

   type Parser = (
     args: readonly string[],
     dir: string,
     pkgs: readonly Pkg[],
   ) => Call | null;

   const MAX_DEPTH = 4;
   /** Options that take a value, per tool, so the value is not read as a script. */
   const VALUED = {
     npm: ['--prefix', '-w', '--workspace'],
     pnpm: ['-C', '--dir', '--filter', '-F'],
     yarn: ['--cwd'],
     turbo: ['--filter', '-F'],
     lerna: ['--scope'],
     nx: ['-t', '--target', '--targets', '-p', '--projects'],
   } as const;
   const NPM_TEST: ReadonlySet<string> = new Set(['test', 't', 'tst']);
   const NPM_RUN: ReadonlySet<string> = new Set(['run', 'run-script', 'rr']);
   const RUN_FORMS: ReadonlySet<string> = new Set(['run', 'test', 't']);
   /**
    * pnpm and yarn commands that are not scripts; any other first word runs a
    * script. One string, so Prettier keeps it to a few lines (file length).
    */
   const BUILTINS: ReadonlySet<string> = new Set(
     (
       'install i add remove rm update up upgrade exec dlx publish pack link ' +
       'unlink audit outdated list ls why store rebuild prune fetch deploy ' +
       'patch config env setup dedupe licenses init create import bin root ' +
       'workspaces info cache npm plugin version node set constraints explain'
     ).split(' '),
   );

   /** Every package.json in the listing, as its directory, name and scripts. */
   export function packagesOf(
     files: readonly string[],
     read: (rel: string) => string | null,
   ): Pkg[] {
     return files
       .filter((f) => f === 'package.json' || f.endsWith('/package.json'))
       .flatMap((f) => pkgAt(f, read(f)));
   }

   function pkgAt(file: string, text: string | null): Pkg[] {
     const raw = parseJsonOrNull(text);
     if (!isObj(raw)) return [];
     const entries = isObj(raw.scripts) ? Object.entries(raw.scripts) : [];
     const scripts = entries.filter(
       (e): e is [string, string] => typeof e[1] === 'string',
     );
     const dir =
       file === 'package.json' ? '.' : file.slice(0, -'/package.json'.length);
     const name = typeof raw.name === 'string' ? raw.name : null;
     return [{ dir, name, scripts: new Map(scripts) }];
   }

   /** `cmd`, with every package-script call replaced by the commands it runs. */
   export function expand(
     cmd: Command,
     pkgs: readonly Pkg[],
     depth = 0,
   ): Command[] {
     const parser = PARSERS.get(cmd.words[0] ?? '');
     const call =
       parser === undefined || depth > MAX_DEPTH
         ? null
         : parser(cmd.words.slice(1), cmd.dir, pkgs);
     if (call === null) return [cmd];
     const found = call.targets.some((p) =>
       call.scripts.some((s) => p.scripts.has(s)),
     );
     if (!found && call.bare !== null)
       return [{ words: call.bare, dir: cmd.dir }];
     return call.targets.flatMap((p) =>
       call.scripts.flatMap((s) => scriptCommands(p, s, pkgs, depth)),
     );
   }

   function scriptCommands(
     p: Pkg,
     script: string,
     pkgs: readonly Pkg[],
     depth: number,
   ): Command[] {
     const body = p.scripts.get(script);
     if (body === undefined) return [];
     return commandsOf(body, p.dir).flatMap((c) => expand(c, pkgs, depth + 1));
   }

   function parseArgs(
     words: readonly string[],
     valued: readonly string[],
   ): Args {
     const out: Args = { positional: [], opts: new Map() };
     for (let i = 0; i < words.length; i += 1)
       i += takeWord(words, i, valued, out);
     return out;
   }

   /** Records `words[i]`; returns 1 when it took the next word as its value. */
   function takeWord(
     words: readonly string[],
     i: number,
     valued: readonly string[],
     out: Args,
   ): number {
     const w = words[i] ?? '';
     const eq = w.indexOf('=');
     if (w.startsWith('-') && eq > 0) {
       out.opts.set(w.slice(0, eq), w.slice(eq + 1));
       return 0;
     }
     if (valued.includes(w)) {
       out.opts.set(w, words[i + 1] ?? '');
       return 1;
     }
     if (w.startsWith('-')) out.opts.set(w, true);
     else out.positional.push(w);
     return 0;
   }

   function opt(a: Args, ...names: string[]): string | null {
     for (const n of names) {
       const v = a.opts.get(n);
       if (typeof v === 'string') return v;
     }
     return null;
   }

   const contains = (outer: string, inner: string): boolean =>
     outer === '.' || inner === outer || inner.startsWith(`${outer}/`);

   /** Every package but the root, as turbo, lerna and `-r` select. */
   const workspaceOf = (pkgs: readonly Pkg[]): Pkg[] =>
     pkgs.filter((p) => p.dir !== '.');

   /** The nearest package at or above `dir`: where a bare `npm test` runs. */
   function nearest(dir: string, pkgs: readonly Pkg[]): Pkg[] {
     const best = pkgs
       .filter((p) => contains(p.dir, dir))
       .reduce<Pkg | null>(
         (b, p) => (b === null || p.dir.length > b.dir.length ? p : b),
         null,
       );
     return best === null ? [] : [best];
   }

   /** Packages a filter selects: by name (globs allowed) or by path. */
   function selected(filter: string, dir: string, pkgs: readonly Pkg[]): Pkg[] {
     const sel = filter
       .replace(/^\.\.\.|\.\.\.$/g, '')
       .replace(/^\{(.*)\}$/, '$1');
     const byName = globToRegExp(sel);
     const byPath = globToRegExp(joinDir(dir, sel));
     return workspaceOf(pkgs).filter(
       (p) => byName.test(p.name ?? '') || byPath.test(p.dir),
     );
   }

   const scriptCall = (
     script: string,
     targets: Pkg[],
     bare: string[] | null = null,
   ): Call | null =>
     script === '' ? null : { scripts: [script], targets, bare };

   const npmCall: Parser = (args, dir, pkgs) => {
     const a = parseArgs(args, VALUED.npm);
     const [sub = '', name = ''] = a.positional;
     const script = NPM_TEST.has(sub) ? 'test' : NPM_RUN.has(sub) ? name : '';
     return scriptCall(script, npmTargets(a, dir, pkgs));
   };

   function npmTargets(a: Args, dir: string, pkgs: readonly Pkg[]): Pkg[] {
     if (a.opts.has('-ws') || a.opts.has('--workspaces'))
       return workspaceOf(pkgs);
     const ws = opt(a, '-w', '--workspace');
     if (ws !== null) return selected(ws, dir, pkgs);
     return nearest(joinDir(dir, opt(a, '--prefix') ?? '.'), pkgs);
   }

   /** `run <s>` and `test` run scripts; another non-builtin word is a script or a binary. */
   function scriptName(sub: string, name: string): string {
     if (sub === 'run') return name;
     if (sub === 'test' || sub === 't') return 'test';
     return BUILTINS.has(sub) ? '' : sub;
   }

   const bareOf = (args: readonly string[], sub: string): string[] | null =>
     RUN_FORMS.has(sub) ? null : args.slice(args.indexOf(sub));

   const pnpmCall: Parser = (args, dir, pkgs) => {
     const a = parseArgs(args, VALUED.pnpm);
     const [sub = '', name = ''] = a.positional;
     return scriptCall(
       scriptName(sub, name),
       pnpmTargets(a, dir, pkgs),
       bareOf(args, sub),
     );
   };

   function pnpmTargets(a: Args, dir: string, pkgs: readonly Pkg[]): Pkg[] {
     const base = joinDir(dir, opt(a, '-C', '--dir') ?? '.');
     const filter = opt(a, '--filter', '-F');
     if (filter !== null) return selected(filter, base, pkgs);
     if (a.opts.has('-r') || a.opts.has('--recursive'))
       return workspaceOf(pkgs).filter((p) => contains(base, p.dir));
     return nearest(base, pkgs);
   }

   const yarnCall: Parser = (args, dir, pkgs) => {
     const a = parseArgs(args, VALUED.yarn);
     const [sub = '', ...rest] = a.positional;
     if (sub === 'workspace') return yarnWorkspace(rest, dir, pkgs);
     const base = joinDir(dir, opt(a, '--cwd') ?? '.');
     return scriptCall(
       scriptName(sub, rest[0] ?? ''),
       nearest(base, pkgs),
       bareOf(args, sub),
     );
   };

   /** `yarn workspace <name> [run] <script>`. */
   function yarnWorkspace(
     rest: readonly string[],
     dir: string,
     pkgs: readonly Pkg[],
   ): Call | null {
     const [name = '', sub = '', next = ''] = rest;
     return scriptCall(scriptName(sub, next), selected(name, dir, pkgs));
   }

   const bunCall: Parser = (args, dir, pkgs) => {
     const [sub = '', name = ''] = parseArgs(args, []).positional;
     return sub === 'run' ? scriptCall(name, nearest(dir, pkgs)) : null;
   };

   const turboCall: Parser = (args, dir, pkgs) => {
     const a = parseArgs(args, VALUED.turbo);
     const scripts =
       a.positional[0] === 'run' ? a.positional.slice(1) : a.positional;
     const filter = opt(a, '--filter', '-F');
     const targets =
       filter === null ? workspaceOf(pkgs) : selected(filter, dir, pkgs);
     return scripts.length === 0 ? null : { scripts, targets, bare: null };
   };

   const lernaCall: Parser = (args, dir, pkgs) => {
     const a = parseArgs(args, VALUED.lerna);
     const [sub = '', script = ''] = a.positional;
     const scope = opt(a, '--scope');
     const targets =
       scope === null ? workspaceOf(pkgs) : selected(scope, dir, pkgs);
     return sub === 'run' ? scriptCall(script, targets) : null;
   };

   const nxCall: Parser = (args, dir, pkgs) => {
     const a = parseArgs(args, VALUED.nx);
     const [sub = '', spec = ''] = a.positional;
     if (sub === 'run-many') return nxMany(a, dir, pkgs);
     const [project = '', target = ''] = spec.split(':');
     return sub === 'run'
       ? scriptCall(target, selected(project, dir, pkgs))
       : null;
   };

   function nxMany(a: Args, dir: string, pkgs: readonly Pkg[]): Call | null {
     const target = opt(a, '-t', '--target', '--targets');
     const projects = opt(a, '-p', '--projects');
     if (target === null) return null;
     const targets =
       projects === null
         ? workspaceOf(pkgs)
         : projects.split(',').flatMap((p) => selected(p, dir, pkgs));
     return { scripts: target.split(','), targets, bare: null };
   }

   const PARSERS: ReadonlyMap<string, Parser> = new Map<string, Parser>([
     ['npm', npmCall],
     ['pnpm', pnpmCall],
     ['yarn', yarnCall],
     ['bun', bunCall],
     ['turbo', turboCall],
     ['lerna', lernaCall],
     ['nx', nxCall],
   ]);
   ```

   `PARSERS` is declared after the parsers it lists; `expand` reads it only when
   called, so the order is safe.

4. Run `cd ts && npx vitest run test/coverage-map-ci-scripts.test.ts`; observe
   pass. Run `wc -l src/coverage-map/ci/scripts.ts` after Prettier: under 300
   (expect about 250).
5. Commit protocol. Message:
   `feat(coverage-map): expand package scripts behind CI commands`

### Task 18: `familyOf`: which runner family runs a test file

**Depends on:** Task 8 | **Files:** ts/src/coverage-map/depth.ts,
ts/test/coverage-map-depth.test.ts

1. In `ts/test/coverage-map-depth.test.ts`, add `familyOf` to the import and
   append:

   ```ts
   describe('familyOf (wired, wildcat D5)', () => {
     it.each([
       ['.maestro/login.yaml', 'appId: com.acme\n---\n- launchApp', 'maestro'],
       ['api/members.postman_collection.json', '{}', 'newman'],
       ['k6/members.js', "import http from 'k6/http';", 'k6'],
       ['e2e/d.spec.ts', "import { by } from 'detox';", 'device-js'],
       [
         'e2e/a.spec.ts',
         "import { test } from '@playwright/test';\ntest('a', async ({ page }) => {});",
         'playwright',
       ],
       [
         'e2e/b.spec.ts',
         "import { test } from '@playwright/test';\ntest('a', async ({ request }) => {\n  await request.get('/');\n});",
         'playwright',
       ],
       ['cypress/e2e/a.cy.ts', "cy.visit('/')", 'cypress'],
       ['src/a.test.ts', "import request from 'supertest';", 'js-unit'],
       ['tests/test_points.py', 'def test_x(): pass', 'pytest'],
       ['src/b.test.ts', '', 'js-unit'],
     ] as const)('%s is %s', (file, text, family) => {
       expect(familyOf(file, text)).toBe(family);
     });

     it('returns null when no runner rule matches', () => {
       expect(familyOf('src/points.ts', '')).toBeNull();
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-depth.test.ts`; observe
   failure (`familyOf` not exported).
3. In `ts/src/coverage-map/depth.ts`:
   - Add after the `DepthEvidence` interface:

     ```ts
     /** The runner that runs a test file, for the `wired` level (ci/runners.ts). */
     export type Family =
       | 'js-unit'
       | 'playwright'
       | 'cypress'
       | 'newman'
       | 'k6'
       | 'maestro'
       | 'device-js'
       | 'pytest';
     ```

   - Add `family: Family;` to `interface RunnerRule`, and a `family` to each
     `RUNNERS` entry, in order: Maestro `'maestro'`, Newman `'newman'`, k6
     `'k6'`, detox/appium/webdriverio `'device-js'`, Playwright page
     `'playwright'`, Playwright request `'playwright'`, Cypress `'cypress'`,
     supertest `'js-unit'`, unit `'js-unit'`.
   - Append:

     ```ts
     /**
      * The runner family that runs `file` (the same first-match rules as
      * `runnerDepths`), or null when no rule matched. A collected Python test
      * file is `pytest`.
      */
     export function familyOf(
       file: string,
       text: string | null,
     ): Family | null {
       const t = text ?? '';
       const rule = RUNNERS.find((r) => r.test(file, t));
       if (rule === undefined) return null;
       return rule.family === 'js-unit' && file.endsWith('.py')
         ? 'pytest'
         : rule.family;
     }
     ```

4. Run `cd ts && npx vitest run test/coverage-map-depth.test.ts`; observe pass.
5. Commit protocol. Message:
   `feat(coverage-map): name the runner family that runs a test file`

### Task 19: Runner commands and the test files they reach

**Depends on:** Tasks 15, 18 | **Files:** ts/src/coverage-map/ci/runners.ts,
ts/test/coverage-map-ci-runners.test.ts

1. Create `ts/test/coverage-map-ci-runners.test.ts`:

   ```ts
   import { describe, expect, it } from 'vitest';

   import {
     scoped,
     wiredBy,
     type Scoped,
   } from '../src/coverage-map/ci/runners.js';

   const CONFIG = 'apps/web/playwright.config.ts';
   const files = new Set([CONFIG, 'apps/web/e2e/login.spec.ts']);
   const read = (rel: string): string | null =>
     rel === CONFIG ? "export default { testDir: './e2e' };" : null;
   const cmd = (line: string, dir = '.') => ({ words: line.split(' '), dir });
   const JOB = 'ci.yml#unit';
   const PW =
     "import { test } from '@playwright/test';\ntest('x', async ({ page }) => {\n  await page.goto('/');\n});";

   describe('scoped (wildcat D5)', () => {
     it('reads the runner family, with the directory it runs in as the scope', () => {
       expect(
         scoped(cmd('vitest run', 'apps/web'), JOB, files, read),
       ).toEqual<Scoped>({
         family: 'js-unit',
         scopes: ['apps/web'],
         job: JOB,
       });
     });

     it('narrows to path-like arguments and the base of a glob', () => {
       expect(
         scoped(
           cmd('jest app/utils src/**/*.test.ts', 'console/admin'),
           JOB,
           files,
           read,
         )?.scopes,
       ).toEqual(['console/admin/app/utils', 'console/admin/src']);
     });

     it('narrows Playwright to its literal testDir, found or given', () => {
       expect(
         scoped(cmd('playwright test', 'apps/web'), JOB, files, read)?.scopes,
       ).toEqual(['apps/web/e2e']);
       expect(
         scoped(cmd(`playwright test -c ${CONFIG}`), JOB, files, read)?.scopes,
       ).toEqual(['apps/web/e2e']);
     });

     it('does not read an option value as a scope', () => {
       expect(
         scoped(
           cmd('vitest run --outputFile ./out/r.json --shard 1/2'),
           JOB,
           files,
           read,
         )?.scopes,
       ).toEqual(['.']);
     });

     it('reads a runner behind node_modules/.bin and python -m', () => {
       expect(
         scoped(cmd('node_modules/.bin/jest'), JOB, files, read)?.family,
       ).toBe('js-unit');
       expect(scoped(cmd('python -m pytest tests/'), JOB, files, read)).toEqual(
         {
           family: 'pytest',
           scopes: ['tests'],
           job: JOB,
         },
       );
     });

     it('returns null for a command that runs no known runner', () => {
       expect(scoped(cmd('echo hi'), JOB, files, read)).toBeNull();
     });
   });

   describe('wiredBy', () => {
     const runs = [
       scoped(cmd('vitest run', 'apps/web'), 'ci.yml#unit', files, read),
       scoped(cmd('playwright test', 'apps/web'), 'ci.yml#e2e', files, read),
     ].filter((r): r is Scoped => r !== null);

     it('names the job whose family and scope cover the file', () => {
       expect(
         wiredBy(
           'apps/web/lib/points.test.ts',
           "import { it } from 'vitest';",
           runs,
         ),
       ).toBe('ci.yml#unit');
       expect(wiredBy('apps/web/e2e/login.spec.ts', PW, runs)).toBe(
         'ci.yml#e2e',
       );
     });

     it('returns null outside every scope or for another family', () => {
       expect(wiredBy('console/admin/a.test.js', '', runs)).toBeNull();
       expect(
         wiredBy('apps/web/k6/load.js', "import http from 'k6/http';", runs),
       ).toBeNull();
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-ci-runners.test.ts`; observe
   failure (module not found).
3. Create `ts/src/coverage-map/ci/runners.ts`:

   ```ts
   /**
    * Which test files a runner command reaches (wildcat D5, `wired`; ADR 0056).
    * A stated proxy: a command runs a test file when the runner's family
    * matches the file's (`familyOf`) and the file sits under the command's
    * scope: its path-like arguments, else its `--config` file's directory
    * (Playwright: the config's literal `testDir`), else the directory it runs
    * in. Runner include/exclude globs are not read, so `vitest run` at a
    * package root claims every unit file under it.
    */
   import { posix } from 'node:path';

   import { familyOf, type Family } from '../depth.js';
   import { joinDir, type Command } from './shell.js';

   export interface Scoped {
     family: Family;
     /** Repo-relative directories (or files) the command reaches. */
     scopes: string[];
     /** `<workflow>#<job>` that runs it. */
     job: string;
   }

   type Read = (rel: string) => string | null;

   const RUNNERS: ReadonlyMap<string, Family> = new Map<string, Family>([
     ['vitest', 'js-unit'],
     ['jest', 'js-unit'],
     ['mocha', 'js-unit'],
     ['ava', 'js-unit'],
     ['bun test', 'js-unit'],
     ['playwright test', 'playwright'],
     ['cypress run', 'cypress'],
     ['newman run', 'newman'],
     ['k6 run', 'k6'],
     ['maestro test', 'maestro'],
     ['detox test', 'device-js'],
     ['wdio', 'device-js'],
     ['pytest', 'pytest'],
     ['python -m pytest', 'pytest'],
     ['python3 -m pytest', 'pytest'],
   ]);
   /** Options whose value must not be read as a scope. */
   const VALUE_FLAGS: ReadonlySet<string> = new Set(
     (
       '--outputFile --output-file -o --output --shard --reporter --project ' +
       '-g --grep -t --testNamePattern --globalSetup'
     ).split(' '),
   );
   const CONFIG_FLAGS: ReadonlySet<string> = new Set(['-c', '--config']);
   const PW_CONFIGS = [
     'playwright.config.ts',
     'playwright.config.js',
     'playwright.config.mjs',
     'playwright.config.mts',
     'playwright.config.cjs',
   ];
   const TEST_DIR = /\btestDir\s*:\s*['"`]([^'"`$]+)['"`]/;

   interface Scan {
     paths: string[];
     config: string | null;
   }

   /** The command as a runner with its scopes, or null when it runs none. */
   export function scoped(
     cmd: Command,
     job: string,
     files: ReadonlySet<string>,
     read: Read,
   ): Scoped | null {
     const head = [posix.basename(cmd.words[0] ?? ''), ...cmd.words.slice(1)];
     const n = [3, 2, 1].find((k) => RUNNERS.has(head.slice(0, k).join(' ')));
     const family =
       n === undefined ? undefined : RUNNERS.get(head.slice(0, n).join(' '));
     if (n === undefined || family === undefined) return null;
     const s = scan(head.slice(n));
     const config = s.config === null ? null : joinDir(cmd.dir, s.config);
     const paths = s.paths.map((p) => joinDir(cmd.dir, globBase(p)));
     const scopes =
       paths.length > 0
         ? paths
         : [defaultScope(family, cmd.dir, config, files, read)];
     return { family, scopes, job };
   }

   function scan(args: readonly string[]): Scan {
     const out: Scan = { paths: [], config: null };
     for (let i = 0; i < args.length; i += 1) i += scanWord(args, i, out);
     return out;
   }

   /** Records one argument; returns 1 when it took the next as its value. */
   function scanWord(args: readonly string[], i: number, out: Scan): number {
     const w = args[i] ?? '';
     const [flag = '', value] = w.split('=', 2);
     if (CONFIG_FLAGS.has(flag)) {
       out.config = value ?? args[i + 1] ?? null;
       return value === undefined ? 1 : 0;
     }
     if (VALUE_FLAGS.has(flag)) return value === undefined ? 1 : 0;
     if (!w.startsWith('-') && /[/.*]/.test(w)) out.paths.push(w);
     return 0;
   }

   /** The directory part of a glob, before its first wildcard segment. */
   function globBase(p: string): string {
     const parts = p.split('/');
     const at = parts.findIndex((s) => s.includes('*'));
     return at === -1 ? p : parts.slice(0, at).join('/') || '.';
   }

   function defaultScope(
     family: Family,
     dir: string,
     config: string | null,
     files: ReadonlySet<string>,
     read: Read,
   ): string {
     const base = config === null ? dir : posix.dirname(config);
     if (family !== 'playwright') return base;
     return playwrightDir(dir, config, files, read) ?? base;
   }

   /** Playwright's literal `testDir`, against its config's directory, or null. */
   function playwrightDir(
     dir: string,
     config: string | null,
     files: ReadonlySet<string>,
     read: Read,
   ): string | null {
     const found = PW_CONFIGS.map((c) => joinDir(dir, c)).find((c) =>
       files.has(c),
     );
     const file = config ?? found ?? null;
     if (file === null) return null;
     const m = TEST_DIR.exec(read(file) ?? '');
     return m?.[1] === undefined ? null : joinDir(posix.dirname(file), m[1]);
   }

   /** The job that runs `file`: same family, file under one of its scopes. */
   export function wiredBy(
     file: string,
     text: string | null,
     runs: readonly Scoped[],
   ): string | null {
     const family = familyOf(file, text);
     const covers = (s: string): boolean =>
       s === '.' || file === s || file.startsWith(`${s}/`);
     const by = runs.find((r) => r.family === family && r.scopes.some(covers));
     return by === undefined ? null : by.job;
   }
   ```

4. Run `cd ts && npx vitest run test/coverage-map-ci-runners.test.ts`; observe
   pass.
5. Commit protocol. Message:
   `feat(coverage-map): scope runner commands to the test files they reach`

### Task 20: `wireFiles`: the `wired` static level

**Depends on:** Tasks 16, 17, 19 | **Files:** ts/src/coverage-map/ci/wired.ts,
ts/test/coverage-map-ci-wired.test.ts

1. Create `ts/test/coverage-map-ci-wired.test.ts`:

   ```ts
   import { describe, expect, it } from 'vitest';

   import { wireFiles, type Wiring } from '../src/coverage-map/ci/wired.js';

   const PW =
     "import { test } from '@playwright/test';\ntest('x', async ({ page }) => {\n  await page.goto('/');\n});";
   const TREE: Record<string, string> = {
     'package.json': JSON.stringify({
       name: 'acme-monorepo',
       scripts: { test: 'turbo run test' },
     }),
     'apps/web/package.json': JSON.stringify({
       name: '@acme/web',
       scripts: { test: 'vitest run' },
     }),
     'apps/web/playwright.config.ts': "export default { testDir: './e2e' };",
     'apps/web/lib/points.test.ts':
       "import { it } from 'vitest';\nit('x', () => {});",
     'apps/web/e2e/login.spec.ts': PW,
     'console/admin/package.json': JSON.stringify({
       name: 'acme-admin-console',
       scripts: { test: 'jest' },
     }),
     'console/admin/app/utils/format.test.js': "test('x', () => {});",
     'console/admin/e2e/lookup.spec.ts': PW,
     '.github/workflows/ci.yml': [
       'on: [pull_request, push]',
       'jobs:',
       '  unit:',
       '    steps:',
       '      - uses: actions/checkout@v4',
       '      - run: pnpm install',
       '      - run: pnpm test',
       '  e2e:',
       '    defaults:',
       '      run:',
       '        working-directory: apps/web',
       '    steps:',
       '      - run: npx playwright test',
     ].join('\n'),
     '.github/workflows/manual.yml':
       'on: workflow_dispatch\njobs:\n  admin-e2e:\n    steps:\n      - run: cd console/admin && npx playwright test\n',
   };
   const TESTS = [
     'apps/web/lib/points.test.ts',
     'apps/web/e2e/login.spec.ts',
     'console/admin/app/utils/format.test.js',
     'console/admin/e2e/lookup.spec.ts',
   ];
   const read = (rel: string): string | null => TREE[rel] ?? null;

   describe('wireFiles (wildcat D5)', () => {
     const w: Wiring = wireFiles(TESTS, Object.keys(TREE), read);

     it('wires a file a triggered job runs, through package scripts and turbo', () => {
       expect([...w.byFile]).toEqual([
         ['apps/web/lib/points.test.ts', '.github/workflows/ci.yml#unit'],
         ['apps/web/e2e/login.spec.ts', '.github/workflows/ci.yml#e2e'],
         [
           'console/admin/app/utils/format.test.js',
           '.github/workflows/ci.yml#unit',
         ],
       ]);
     });

     it('leaves a file only a workflow_dispatch job runs unwired, and counts that job apart', () => {
       expect(w.byFile.has('console/admin/e2e/lookup.spec.ts')).toBe(false);
       expect(w.summary).toEqual({
         workflows: 2,
         jobs: 2,
         offTrigger: 1,
         unreadable: [],
         wiredFiles: 3,
       });
     });

     it('lists another CI system as unreadable', () => {
       const files = [...Object.keys(TREE), '.gitlab-ci.yml'];
       expect(wireFiles(TESTS, files, read).summary.unreadable).toEqual([
         {
           file: '.gitlab-ci.yml',
           reason: 'another CI system; only GitHub Actions workflows are read',
         },
       ]);
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-ci-wired.test.ts`; observe
   failure (module not found).
3. Create `ts/src/coverage-map/ci/wired.ts`:

   ```ts
   /**
    * The `wired` static level (wildcat D5): a placed test file is wired when a
    * CI job on `pull_request`, `push` or `schedule` runs a command whose runner
    * family and scope cover it, after package scripts are expanded. Only
    * GitHub Actions is read; anything else is listed as unreadable, so a cell
    * it might wire reads static `unknown`, not `files`.
    */
   import { readWorkflows, type Unreadable } from './workflows.js';
   import { expand, packagesOf } from './scripts.js';
   import { commandsOf } from './shell.js';
   import { scoped, wiredBy } from './runners.js';

   type Read = (rel: string) => string | null;

   export interface CiSummary {
     /** Workflow files read. */
     workflows: number;
     /** Jobs on pull_request, push or schedule. */
     jobs: number;
     /** Jobs whose workflow has none of those triggers: never wiring. */
     offTrigger: number;
     /** Configs and jobs that could not be read. */
     unreadable: Unreadable[];
     /** Placed test files a read job runs. */
     wiredFiles: number;
   }

   export interface Wiring {
     /** Test file to the `<workflow>#<job>` that runs it. */
     byFile: ReadonlyMap<string, string>;
     summary: CiSummary;
   }

   export function wireFiles(
     tests: readonly string[],
     files: readonly string[],
     read: Read,
   ): Wiring {
     const ci = readWorkflows(files, read);
     const pkgs = packagesOf(files, read);
     const listed = new Set(files);
     const runs = ci.jobs.flatMap((job) =>
       job.steps
         .flatMap((s) => commandsOf(s.run, s.dir))
         .flatMap((c) => expand(c, pkgs))
         .flatMap(
           (c) => scoped(c, `${job.file}#${job.job}`, listed, read) ?? [],
         ),
     );
     const byFile = new Map<string, string>();
     for (const t of tests) {
       const job = wiredBy(t, read(t), runs);
       if (job !== null) byFile.set(t, job);
     }
     const summary = {
       workflows: ci.workflows,
       jobs: ci.jobs.length,
       offTrigger: ci.offTrigger,
       unreadable: ci.unreadable,
       wiredFiles: byFile.size,
     };
     return { byFile, summary };
   }
   ```

4. Run
   `cd ts && npx vitest run test/coverage-map-ci-wired.test.ts test/coverage-map-ci-*.test.ts`;
   observe pass.
5. Commit protocol. Message:
   `feat(coverage-map): wired static level from GitHub Actions jobs`

### Task 21: Read and check waivers and the window

**Depends on:** none | **Files:** ts/src/coverage-map/inputs/waivers.ts,
ts/test/coverage-map-waivers.test.ts | **Owns:**
ts/src/coverage-map/inputs/waivers.ts

Waiver validation is listed under P3, but criteria 2 and 7 (P2) need it (spec
ambiguity 2). `inputs/manifest.ts` is at 235 lines, so the readers live in their
own module.

1. Create `ts/test/coverage-map-waivers.test.ts`:

   ```ts
   import { describe, expect, it } from 'vitest';

   import {
     readWaivers,
     readWindow,
     waiverErrors,
     windows,
     type Waiver,
   } from '../src/coverage-map/inputs/waivers.js';
   import type { Journey } from '../src/coverage-map/types.js';

   const ISSUE = 'https://github.com/acme/app/issues/123';
   const W: Waiver = {
     journey: 'admin-member-lookup',
     depth: 'ui_e2e',
     reason: 'Staff login needs an SSO broker not yet in test',
     issue: ISSUE,
   };

   function read<T>(
     fn: (v: unknown, rel: string, errors: string[]) => T,
     v: unknown,
   ) {
     const errors: string[] = [];
     return { value: fn(v, 'cov.json', errors), errors };
   }

   describe('readWaivers (criterion 7)', () => {
     it('reads a waiver with journey, depth, reason and issue', () => {
       expect(read(readWaivers, [W])).toEqual({ value: [W], errors: [] });
       expect(read(readWaivers, undefined)).toEqual({ value: [], errors: [] });
     });

     it('fails validation when a waiver lacks reason or issue', () => {
       expect(read(readWaivers, [{ journey: 'a', depth: 'unit' }])).toEqual({
         value: [],
         errors: ['cov.json: waivers[0]: "reason", "issue" required'],
       });
       expect(read(readWaivers, [{ ...W, issue: ' ' }]).errors).toEqual([
         'cov.json: waivers[0]: "issue" required',
       ]);
     });

     it('names a depth that is not one of the six', () => {
       expect(read(readWaivers, [{ ...W, depth: 'e2e' }]).errors).toEqual([
         'cov.json: waivers[0]: "depth" must be one of unit, api, ui_e2e, manual, perf, a11y',
       ]);
       expect(read(readWaivers, {}).errors).toEqual([
         'cov.json: "waivers" must be an array',
       ]);
     });
   });

   describe('readWindow', () => {
     it('reads days per depth; the rest default to 14', () => {
       const r = read(readWindow, { manual: '30d' });
       expect(r).toEqual({ value: { manual: 30 }, errors: [] });
       expect(windows(r.value)).toEqual({
         unit: 14,
         api: 14,
         ui_e2e: 14,
         manual: 30,
         perf: 14,
         a11y: 14,
       });
     });

     it.each([['0d'], ['30'], ['2w'], [30], ['30000d']])('rejects %j', (v) => {
       expect(read(readWindow, { unit: v }).errors).toEqual([
         'cov.json: window.unit: must be "<days>d" with 1 to 9999 days, e.g. "30d"',
       ]);
     });

     it('rejects a key that is not a depth, and a window that is not an object', () => {
       expect(read(readWindow, { e2e: '7d' }).errors).toEqual([
         'cov.json: window.e2e: not a depth (unit, api, ui_e2e, manual, perf, a11y)',
       ]);
       expect(read(readWindow, ['7d']).errors).toEqual([
         'cov.json: "window" must be an object of depth to days, e.g. { "manual": "30d" }',
       ]);
     });
   });

   describe('waiverErrors', () => {
     const journey = (id: string, over: Partial<Journey> = {}): Journey => ({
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
     });
     const journeys = [
       journey('admin-member-lookup'),
       journey('feed-ingest', { ui: false }),
       journey('points-history', {
         excluded: { reason: 'Not shown', issue: ISSUE },
       }),
     ];

     it('accepts a waiver on an applicable cell', () => {
       expect(waiverErrors([W], journeys, 'cov.json')).toEqual([]);
     });

     it('names a waiver on no journey, an na cell, an excluded journey or a repeat', () => {
       expect(
         waiverErrors(
           [
             { ...W, journey: 'nope' },
             { ...W, journey: 'feed-ingest' },
             { ...W, journey: 'points-history' },
             W,
             W,
           ],
           journeys,
           'cov.json',
         ),
       ).toEqual([
         'cov.json: waivers[0] (nope ui_e2e): names no journey',
         'cov.json: waivers[1] (feed-ingest ui_e2e): ui_e2e is na for a journey declared "ui": false; remove the waiver',
         'cov.json: waivers[2] (points-history ui_e2e): the journey is excluded (notApplicable); a waiver cannot apply',
         'cov.json: waivers[4] (admin-member-lookup ui_e2e): a second waiver for the same cell',
       ]);
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-waivers.test.ts`; observe
   failure (module not found).
3. Create `ts/src/coverage-map/inputs/waivers.ts`:

   ```ts
   /**
    * Manifest `waivers` and `window` (wildcat D4, criterion 7). A waiver
    * lowers one cell's bar in the open: it needs `reason` and `issue`, must
    * name a journey that exists, and cannot waive an `na` cell or an excluded
    * journey. `window` sets days per depth ("30d"); unset depths use 14.
    */
   import { isObj, type Obj } from '../json.js';
   import { DEPTHS, applies, type Depth, type Journey } from '../types.js';

   export interface Waiver {
     journey: string;
     depth: Depth;
     reason: string;
     issue: string;
   }

   /** Window overrides from the manifest, in days. */
   export type WindowDays = Partial<Record<Depth, number>>;

   const DEFAULT_DAYS = 14;
   const DAYS = /^([1-9]\d{0,3})d$/;
   const DEPTH_LIST = DEPTHS.join(', ');
   const REQUIRED = ['journey', 'depth', 'reason', 'issue'] as const;

   const filled = (v: unknown): v is string =>
     typeof v === 'string' && v.trim() !== '';
   const isDepth = (v: unknown): v is Depth =>
     (DEPTHS as readonly unknown[]).includes(v);

   export function readWaivers(
     v: unknown,
     rel: string,
     errors: string[],
   ): Waiver[] {
     if (v === undefined) return [];
     if (!Array.isArray(v)) {
       errors.push(`${rel}: "waivers" must be an array`);
       return [];
     }
     return v.flatMap((e: unknown, i) =>
       waiverAt(e, `${rel}: waivers[${i}]`, errors),
     );
   }

   function waiverAt(e: unknown, where: string, errors: string[]): Waiver[] {
     const entry: Obj = isObj(e) ? e : {};
     const missing = REQUIRED.filter((k) => !filled(entry[k]));
     if (missing.length > 0) {
       const keys = missing.map((k) => `"${k}"`).join(', ');
       errors.push(`${where}: ${keys} required`);
       return [];
     }
     if (!isDepth(entry.depth)) {
       errors.push(`${where}: "depth" must be one of ${DEPTH_LIST}`);
       return [];
     }
     const { journey, depth, reason, issue } = entry;
     return [
       {
         journey: String(journey),
         depth,
         reason: String(reason),
         issue: String(issue),
       },
     ];
   }

   export function readWindow(
     v: unknown,
     rel: string,
     errors: string[],
   ): WindowDays {
     if (v === undefined) return {};
     if (!isObj(v)) {
       errors.push(
         `${rel}: "window" must be an object of depth to days, e.g. { "manual": "30d" }`,
       );
       return {};
     }
     const out: WindowDays = {};
     for (const [k, d] of Object.entries(v)) {
       const why = windowProblem(k, d);
       if (why === null) out[k as Depth] = Number(String(d).slice(0, -1));
       else errors.push(`${rel}: window.${k}: ${why}`);
     }
     return out;
   }

   function windowProblem(key: string, days: unknown): string | null {
     if (!isDepth(key)) return `not a depth (${DEPTH_LIST})`;
     return typeof days === 'string' && DAYS.test(days)
       ? null
       : 'must be "<days>d" with 1 to 9999 days, e.g. "30d"';
   }

   /** Days per depth: the manifest's override, else 14. */
   export const windows = (overrides: WindowDays): Record<Depth, number> =>
     Object.fromEntries(
       DEPTHS.map((d) => [d, overrides[d] ?? DEFAULT_DAYS]),
     ) as Record<Depth, number>;

   /** Waivers that cannot apply, checked against the merged journeys. */
   export function waiverErrors(
     waivers: readonly Waiver[],
     journeys: readonly Journey[],
     manifestPath: string,
   ): string[] {
     const byId = new Map(journeys.map((j) => [j.id, j]));
     const seen = new Set<string>();
     return waivers.flatMap((w, i) => {
       const cell = `${w.journey}\u0000${w.depth}`;
       const why = waiverProblem(w, byId.get(w.journey), seen.has(cell));
       seen.add(cell);
       const where = `${manifestPath}: waivers[${i}] (${w.journey} ${w.depth})`;
       return why === null ? [] : [`${where}: ${why}`];
     });
   }

   function waiverProblem(
     w: Waiver,
     j: Journey | undefined,
     repeat: boolean,
   ): string | null {
     if (j === undefined) return 'names no journey';
     if (j.excluded !== null)
       return 'the journey is excluded (notApplicable); a waiver cannot apply';
     if (!applies(w.depth, j.ui))
       return `${w.depth} is na for a journey declared "ui": false; remove the waiver`;
     return repeat ? 'a second waiver for the same cell' : null;
   }
   ```

4. Run `cd ts && npx vitest run test/coverage-map-waivers.test.ts`; observe
   pass.
5. Commit protocol. Message:
   `feat(coverage-map): read and check waivers and the window (criterion 7)`

### Task 22: The manifest reads `waivers` and `window`

**Depends on:** Task 21 | **Files:** ts/src/coverage-map/inputs/manifest.ts,
ts/test/coverage-map-manifest.test.ts, ts/test/coverage-map-journeys.test.ts

1. In `ts/test/coverage-map-manifest.test.ts`:
   - In the test

     ```text
     reads extends, notApplicable, inline journeys and noUi, tolerating later-phase keys
     ```

     rename it to

     ```text
     reads extends, notApplicable, journeys, noUi, waivers and window, tolerating links
     ```

     replace `waivers: [{}],` in the input with

     ```ts
         waivers: [
           { journey: 'login', depth: 'manual', reason: 'Exploratory only', issue: ISSUE },
         ],
     ```

     and add to the expected `manifest` object, after `ignore: [],`:

     ```ts
         waivers: [
           { journey: 'login', depth: 'manual', reason: 'Exploratory only', issue: ISSUE },
         ],
         window: { manual: 30 },
     ```

   - Append inside the top-level `describe`:

     ```ts
     it('fails validation when a waiver lacks its issue (criterion 7)', () => {
       const r = root({
         '.canary/coverage.json': {
           schema: S,
           waivers: [{ journey: 'login', depth: 'ui_e2e', reason: 'SSO' }],
           window: { unit: '2w' },
         },
       });
       expect(loadManifest(r)).toEqual({
         manifest: null,
         errors: [
           '.canary/coverage.json: waivers[0]: "issue" required',
           '.canary/coverage.json: window.unit: must be "<days>d" with 1 to 9999 days, e.g. "30d"',
         ],
       });
     });
     ```

2. In `ts/test/coverage-map-journeys.test.ts`, in the `manifest()` helper add
   `waivers: [],` and `window: {},` after `ignore: [],`.
3. Run `cd ts && npx vitest run test/coverage-map-manifest.test.ts`; observe the
   two changed tests fail. (`coverage-map-journeys.test.ts` fails typecheck
   only, which vitest does not run.)
4. In `ts/src/coverage-map/inputs/manifest.ts`:
   - Replace the module comment's last two sentences ("Keys later phases own ...
     at once.") with:

     ```ts
      * P2 adds `waivers` and `window` (inputs/waivers.ts). `links` (P4) is
      * tolerated, not read. Every problem is returned, so the CLI can name
      * them all at once.
     ```

     and change "P1 reads" to "It reads".

   - Add
     `import { readWaivers, readWindow, type Waiver, type WindowDays } from './waivers.js';`
     after the `../json.js` import.
   - Add to `interface Manifest`, after `ignore: IgnoreRule[];`:

     ```ts
       waivers: Waiver[];
       /** Window overrides in days; see `windows()`. */
       window: WindowDays;
     ```

   - Add to the `manifest` object in `loadManifest`, after
     `ignore: readIgnore(raw.ignore, rel, errors),`:

     ```ts
         waivers: readWaivers(raw.waivers, rel, errors),
         window: readWindow(raw.window, rel, errors),
     ```

5. Run

   ```text
   cd ts && npx vitest run test/coverage-map-manifest.test.ts test/coverage-map-journeys.test.ts test/coverage-map-build.test.ts
   ```

   and `cd ts && npx tsc -p tsconfig.check.json --noEmit`; observe pass.
   `wc -l src/coverage-map/inputs/manifest.ts`: about 243.

6. Commit protocol. Message:
   `feat(coverage-map): the manifest reads waivers and window`

### Task 23: The grading vocabulary

**Depends on:** Tasks 11, 20, 21 | **Files:**
ts/src/coverage-map/grading/types.ts, ts/test/coverage-map-grading-types.test.ts
| **Owns:** ts/src/coverage-map/grading/**

One module every grading and report module reads, so the state list, the cell
shape and what counts toward "every depth" are defined once.

1. Create `ts/test/coverage-map-grading-types.test.ts`:

   ```ts
   import { describe, expect, it } from 'vitest';

   import {
     CELL_STATES,
     COUNTS_AS_COVERED,
   } from '../src/coverage-map/grading/types.js';

   describe('grading vocabulary (wildcat D3)', () => {
     it('lists the eight cell states in the spec order', () => {
       expect(CELL_STATES).toEqual([
         'covered',
         'stale',
         'skipped',
         'waived',
         'na',
         'gap',
         'unknown',
         'excluded',
       ]);
     });

     it('counts only covered and waived toward every depth', () => {
       expect(CELL_STATES.filter((s) => COUNTS_AS_COVERED.has(s))).toEqual([
         'covered',
         'waived',
       ]);
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-grading-types.test.ts`;
   observe failure (module not found).
3. Create `ts/src/coverage-map/grading/types.ts`:

   ```ts
   /**
    * The grading vocabulary (wildcat D3, ADR 0056): a cell measures coverage,
    * not health. Its state says whether a test at that depth ran inside the
    * window; a failure is a marker on a `covered` cell, never a state. Counts
    * are test files (Decision 2). `na` and `excluded` cells are not counted;
    * `waived` counts toward "every depth" and is shown apart.
    */
   import type { CiSummary, Wiring } from '../ci/wired.js';
   import type { Waiver } from '../inputs/waivers.js';
   import type { CoverageMap, JourneyRow } from '../map.js';
   import type { Results } from '../results/rows.js';
   import type { Depth, RunCounts } from '../types.js';

   export const CELL_STATES = [
     'covered',
     'stale',
     'skipped',
     'waived',
     'na',
     'gap',
     'unknown',
     'excluded',
   ] as const;
   export type CellState = (typeof CELL_STATES)[number];

   /** What a PR can prove without history: none < files < wired; unknown when CI could not be read. */
   export type StaticLevel = 'none' | 'files' | 'wired' | 'unknown';

   export const COUNTS_AS_COVERED: ReadonlySet<CellState> = new Set<CellState>([
     'covered',
     'waived',
   ]);

   export interface GradedCell {
     state: CellState;
     static: StaticLevel;
     /** Placed test files at this journey and depth. */
     tests: number;
     /** Of `tests`, files with a result that ran inside the window. */
     fresh: number;
     /** Of `fresh`, files whose newest run failed. */
     failing: number;
     /** Of `fresh`, files whose newest run was blocked (catalog adapters, P6). */
     blocked: number;
     /** UTC day of the newest result that ran. */
     lastRun?: string;
     /** Why the state is `unknown`, naming the source. */
     source?: string;
     /** The `<workflow>#<job>` for `wired`; the unread CI files for `unknown`. */
     staticSource?: string;
     marker?: 'failure' | 'slo-breach';
     waiver?: { reason: string; issue: string };
   }

   /** One cell's test files, counted against the window. */
   export interface Tally {
     tests: number;
     fresh: number;
     failing: number;
     blocked: number;
     /** Files with any result that ran (pass, fail or blocked), in or out of the window. */
     ran: number;
     /** Files whose every result was skipped. */
     skippedOnly: number;
     /** Newest run time (ms) of a dated result that ran, or null. */
     lastRun: number | null;
   }

   export interface CellInput {
     depth: Depth;
     ui: boolean;
     excluded: boolean;
     tally: Tally;
     staticLevel: StaticLevel;
     staticSource: string | null;
     waiver: Waiver | null;
     /** Result sources that could not be read; each is named in an affected cell. */
     unreadable: readonly Results['sources'][number][];
   }

   export interface Headline {
     /** Live journeys covered or waived at every applicable depth; null when abstained. */
     coveredEveryDepth: number | null;
     /** The same, leaving `manual` out (Decision 1); null when abstained. */
     coveredEveryAutomatedDepth: number | null;
     /** Live journeys: the denominator of both numbers. */
     journeys: number;
     /** True when there is no live journey: no headline, not a pass. */
     abstained: boolean;
   }

   export interface Grading {
     /** ISO time the windows are measured back from. */
     now: string;
     windows: Record<Depth, number>;
     /** Live journeys x applicable depths; na and excluded cells not counted. */
     cellsGraded: number;
     /** Result rows whose file is a placed test file. */
     rowsOnPlacedFiles: number;
     results: Omit<Results, 'rows'> & { rows: number };
     ci: CiSummary;
     /** Waivers whose cell is not `waived` (it is covered): remove them. */
     unusedWaivers: Waiver[];
   }

   export interface GradeInputs {
     results: Results;
     wiring: Wiring;
     waivers: readonly Waiver[];
     windows: Record<Depth, number>;
     nowMs: number;
     /** HEAD commit, or null outside git. */
     commit: string | null;
     runs: RunCounts;
   }

   export interface GradedRow extends JourneyRow {
     graded: Record<Depth, GradedCell>;
   }

   export interface GradedMap extends CoverageMap {
     journeys: GradedRow[];
     headline: Headline;
     grading: Grading;
     commit: string | null;
     runs: RunCounts;
   }
   ```

4. Run `cd ts && npx vitest run test/coverage-map-grading-types.test.ts` and
   `harness check-deps`; observe pass. (The type-only exports gain importers in
   Tasks 24-29; `harness cleanup` is replayed in Task 40, after they have.)
5. Commit protocol. Message:
   `feat(coverage-map): the grading vocabulary (cell states and counts)`

### Task 24: Grade one cell

**Depends on:** Task 23 | **Files:** ts/src/coverage-map/grading/cell.ts,
ts/test/coverage-map-cell.test.ts

1. Create `ts/test/coverage-map-cell.test.ts`:

   ```ts
   import { describe, expect, it } from 'vitest';

   import {
     cutoffOf,
     gradeCell,
     staticOf,
     tally,
   } from '../src/coverage-map/grading/cell.js';
   import type { CellInput, Tally } from '../src/coverage-map/grading/types.js';
   import type { ResultRow } from '../src/coverage-map/results/rows.js';

   const NOW = Date.parse('2026-12-22T00:00:00Z');
   const CUT = cutoffOf(NOW, 14);
   const AT = '2026-12-20T10:00:00Z';
   const row = (
     file: string,
     outcome: ResultRow['outcome'],
     at: string | null = AT,
   ): ResultRow => ({
     file,
     outcome,
     at,
   });
   const rowsOf = (rows: ResultRow[]) => {
     const m = new Map<string, ResultRow[]>();
     for (const r of rows) m.set(r.file, [...(m.get(r.file) ?? []), r]);
     return m;
   };

   describe('tally (counts are test files)', () => {
     it('counts fresh, failing on the newest run, ran and skipped-only', () => {
       const rows = rowsOf([
         row('a', 'pass'),
         row('b', 'pass', '2026-12-01T00:00:00Z'),
         row('b', 'fail'),
         row('c', 'fail', '2026-11-01T00:00:00Z'),
         row('d', 'skipped'),
       ]);
       expect(tally(['a', 'b', 'c', 'd', 'e'], rows, CUT)).toEqual<Tally>({
         tests: 5,
         fresh: 2,
         failing: 1,
         blocked: 0,
         ran: 3,
         skippedOnly: 1,
         lastRun: Date.parse(AT),
       });
     });

     it('reads a file as failing when any row of its newest run failed', () => {
       const rows = rowsOf([row('a', 'pass'), row('a', 'fail')]);
       expect(tally(['a'], rows, CUT).failing).toBe(1);
     });

     it('never counts an undated result as fresh', () => {
       const t = tally(['a'], rowsOf([row('a', 'pass', null)]), CUT);
       expect([t.ran, t.fresh, t.lastRun]).toEqual([1, 0, null]);
     });
   });

   const T0: Tally = {
     tests: 0,
     fresh: 0,
     failing: 0,
     blocked: 0,
     ran: 0,
     skippedOnly: 0,
     lastRun: null,
   };
   const input = (
     over: Partial<CellInput> = {},
     t: Partial<Tally> = {},
   ): CellInput => ({
     depth: 'unit',
     ui: true,
     excluded: false,
     tally: { ...T0, ...t },
     staticLevel: 'files',
     staticSource: null,
     waiver: null,
     unreadable: [],
     ...over,
   });
   const WAIVER = {
     journey: 'j',
     depth: 'ui_e2e' as const,
     reason: 'SSO broker not in test',
     issue: 'https://github.com/acme/app/issues/123',
   };
   const DEC_1 = Date.parse('2026-12-01T09:00:00Z');

   describe('gradeCell (wildcat D3)', () => {
     it.each([
       [
         'excluded',
         input({ excluded: true }, { tests: 1, fresh: 1 }),
         { state: 'excluded' },
       ],
       ['na', input({ depth: 'ui_e2e', ui: false }), { state: 'na' }],
       [
         'covered',
         input({}, { tests: 2, fresh: 1, ran: 2 }),
         { state: 'covered', fresh: 1 },
       ],
       [
         'covered + failure (C5)',
         input({}, { tests: 1, fresh: 1, failing: 1, ran: 1 }),
         { state: 'covered', marker: 'failure', failing: 1 },
       ],
       [
         'covered + slo-breach for perf',
         input({ depth: 'perf' }, { tests: 1, fresh: 1, failing: 1, ran: 1 }),
         { state: 'covered', marker: 'slo-breach' },
       ],
       [
         'waived (C2)',
         input({ depth: 'ui_e2e', waiver: WAIVER }),
         {
           state: 'waived',
           waiver: { reason: WAIVER.reason, issue: WAIVER.issue },
         },
       ],
       [
         'manual without an adapter (C15)',
         input({ depth: 'manual' }, { tests: 2, fresh: 2, ran: 2 }),
         { state: 'unknown', source: 'no catalog adapter', tests: 2 },
       ],
       [
         'manual waived',
         input({ depth: 'manual', waiver: { ...WAIVER, depth: 'manual' } }),
         { state: 'waived' },
       ],
       [
         'unknown: a source could not be read (C6)',
         input(
           {
             unreadable: [
               {
                 path: '/ci/vitest.json',
                 kind: 'report',
                 named: true,
                 rows: 0,
                 unjoinable: 0,
                 error: 'not found',
               },
             ],
           },
           { tests: 1, ran: 1, lastRun: DEC_1 },
         ),
         {
           state: 'unknown',
           source: 'results not read: /ci/vitest.json (not found)',
         },
       ],
       [
         'stale (C6)',
         input({}, { tests: 1, ran: 1, lastRun: DEC_1 }),
         { state: 'stale', lastRun: '2026-12-01' },
       ],
       [
         'skipped (C5)',
         input({}, { tests: 1, skippedOnly: 1 }),
         { state: 'skipped' },
       ],
       [
         'unknown: test files, no result read',
         input({}, { tests: 3 }),
         { state: 'unknown', source: 'no result read for its 3 test file(s)' },
       ],
       [
         'gap',
         input({ staticLevel: 'none' }),
         { state: 'gap', static: 'none' },
       ],
     ] as const)('%s', (_, c, want) => {
       expect(gradeCell(c)).toMatchObject(want);
     });

     it('puts no marker on a cell with no failure', () => {
       expect(
         gradeCell(input({}, { tests: 1, fresh: 1, ran: 1 })),
       ).not.toHaveProperty('marker');
     });

     it('carries tests, fresh, failing and blocked on every cell (C5)', () => {
       for (const c of [
         input({ excluded: true }),
         input({ depth: 'a11y', ui: false }),
         input(),
       ])
         expect(Object.keys(gradeCell(c))).toEqual(
           expect.arrayContaining(['tests', 'fresh', 'failing', 'blocked']),
         );
     });
   });

   describe('staticOf (wired, D5)', () => {
     const wired = new Map([['a.test.ts', 'ci.yml#unit']]);
     const gitlab = [{ file: '.gitlab-ci.yml', reason: 'another CI system' }];

     it.each([
       [[], 'unit', [], { level: 'none', source: null }],
       [
         ['a.test.ts', 'b.test.ts'],
         'unit',
         [],
         { level: 'wired', source: 'ci.yml#unit' },
       ],
       [['b.test.ts'], 'unit', [], { level: 'files', source: null }],
       [
         ['b.test.ts'],
         'unit',
         gitlab,
         { level: 'unknown', source: 'CI not read: .gitlab-ci.yml' },
       ],
       [['b.test.ts'], 'manual', gitlab, { level: 'files', source: null }],
     ] as const)('%j at %s', (files, depth, unreadable, want) => {
       expect(staticOf(files, depth, wired, unreadable)).toEqual(want);
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-cell.test.ts`; observe failure
   (module not found).
3. Create `ts/src/coverage-map/grading/cell.ts`:

   ```ts
   /**
    * One cell's state (wildcat D3; ADR 0056): coverage, not health. A rule
    * table, first match wins: excluded; na; covered (a result ran inside the
    * window; a failure is a marker); waived; manual without a catalog adapter
    * (unknown, never gap: criterion 15); unknown when a result source could
    * not be read; stale; skipped; unknown for test files with no result read
    * (Decision 3); gap. Counts are test files (Decision 2).
    */
   import type { Unreadable } from '../ci/workflows.js';
   import type { Outcome, ResultRow, SourceRead } from '../results/rows.js';
   import { applies, type Depth } from '../types.js';
   import type { CellInput, GradedCell, StaticLevel, Tally } from './types.js';

   type Hit = Pick<GradedCell, 'state' | 'source' | 'marker' | 'waiver'>;
   type Rule = (c: CellInput) => Hit | null;

   const DAY_MS = 86_400_000;
   const NO_ADAPTER = 'no catalog adapter';
   const RAN: ReadonlySet<Outcome> = new Set<Outcome>([
     'pass',
     'fail',
     'blocked',
   ]);
   const GAP: Hit = { state: 'gap' };

   /** Results that ran before this time are not fresh. */
   export const cutoffOf = (nowMs: number, days: number): number =>
     nowMs - days * DAY_MS;

   export function tally(
     files: readonly string[],
     rows: ReadonlyMap<string, readonly ResultRow[]>,
     cutoffMs: number,
   ): Tally {
     const t: Tally = {
       tests: files.length,
       fresh: 0,
       failing: 0,
       blocked: 0,
       ran: 0,
       skippedOnly: 0,
       lastRun: null,
     };
     for (const f of files) addFile(t, rows.get(f) ?? [], cutoffMs);
     return t;
   }

   function addFile(
     t: Tally,
     rows: readonly ResultRow[],
     cutoffMs: number,
   ): void {
     const ran = rows.filter((r) => RAN.has(r.outcome));
     if (ran.length === 0) {
       if (rows.length > 0) t.skippedOnly += 1;
       return;
     }
     t.ran += 1;
     const last = latest(ran);
     t.lastRun = later(t.lastRun, last.ms);
     if (last.ms === null || last.ms < cutoffMs) return;
     t.fresh += 1;
     if (last.outcome === 'fail') t.failing += 1;
     if (last.outcome === 'blocked') t.blocked += 1;
   }

   /** The newest run's verdict for one file: failed if any of its rows failed. */
   function latest(ran: readonly ResultRow[]): {
     ms: number | null;
     outcome: Outcome;
   } {
     const ms = ran.map(msOf).reduce<number | null>(later, null);
     const newest = ran.filter((r) => msOf(r) === ms);
     const has = (o: Outcome): boolean => newest.some((r) => r.outcome === o);
     return {
       ms,
       outcome: has('fail') ? 'fail' : has('blocked') ? 'blocked' : 'pass',
     };
   }

   function msOf(r: ResultRow): number | null {
     const ms = r.at === null ? NaN : Date.parse(r.at);
     return Number.isNaN(ms) ? null : ms;
   }

   function later(a: number | null, b: number | null): number | null {
     if (a === null) return b;
     return b === null ? a : Math.max(a, b);
   }

   /** The static level (D5): wired when a read CI job runs any of the files. */
   export function staticOf(
     files: readonly string[],
     depth: Depth,
     wired: ReadonlyMap<string, string>,
     unreadableCi: readonly Unreadable[],
   ): { level: StaticLevel; source: string | null } {
     if (files.length === 0) return { level: 'none', source: null };
     const job = files.map((f) => wired.get(f)).find((j) => j !== undefined);
     if (job !== undefined) return { level: 'wired', source: job };
     // `manual` is not part of the PR gate, so unread CI cannot lower it.
     if (depth === 'manual' || unreadableCi.length === 0)
       return { level: 'files', source: null };
     return {
       level: 'unknown',
       source: `CI not read: ${unreadableCi.map((u) => u.file).join(', ')}`,
     };
   }

   const covered = (c: CellInput): Hit =>
     c.tally.failing === 0
       ? { state: 'covered' }
       : {
           state: 'covered',
           marker: c.depth === 'perf' ? 'slo-breach' : 'failure',
         };

   const unread = (sources: CellInput['unreadable']): Hit => ({
     state: 'unknown',
     source: `results not read: ${sources.map(named).join('; ')}`,
   });

   const named = (s: SourceRead): string =>
     `${s.path} (${s.error ?? 'unreadable'})`;

   const RULES: readonly Rule[] = [
     (c) => (c.excluded ? { state: 'excluded' } : null),
     (c) => (applies(c.depth, c.ui) ? null : { state: 'na' }),
     (c) => (c.depth !== 'manual' && c.tally.fresh > 0 ? covered(c) : null),
     (c) =>
       c.waiver === null
         ? null
         : {
             state: 'waived',
             waiver: { reason: c.waiver.reason, issue: c.waiver.issue },
           },
     (c) =>
       c.depth === 'manual' ? { state: 'unknown', source: NO_ADAPTER } : null,
     (c) =>
       c.tally.tests > 0 && c.unreadable.length > 0
         ? unread(c.unreadable)
         : null,
     (c) => (c.tally.ran > 0 ? { state: 'stale' } : null),
     (c) => (c.tally.skippedOnly > 0 ? { state: 'skipped' } : null),
     (c) =>
       c.tally.tests > 0
         ? {
             state: 'unknown',
             source: `no result read for its ${c.tally.tests} test file(s)`,
           }
         : null,
   ];

   export function gradeCell(c: CellInput): GradedCell {
     const hit =
       RULES.reduce<Hit | null>((found, rule) => found ?? rule(c), null) ?? GAP;
     const { tests, fresh, failing, blocked, lastRun } = c.tally;
     return {
       ...hit,
       static: c.staticLevel,
       tests,
       fresh,
       failing,
       blocked,
       ...(lastRun === null
         ? {}
         : { lastRun: new Date(lastRun).toISOString().slice(0, 10) }),
       ...(c.staticSource === null ? {} : { staticSource: c.staticSource }),
     };
   }
   ```

4. Run `cd ts && npx vitest run test/coverage-map-cell.test.ts`; observe pass.
   Then `harness check-perf` and confirm no finding names `grading/cell.ts`
   (expect each function well under complexity 10; `gradeCell` is the largest,
   about 7).
5. Commit protocol. Message:
   `feat(coverage-map): grade a cell: coverage, not health (criteria 5, 6, 15)`

### Task 25: Grade the map and read the headline

**Depends on:** Tasks 22, 24 | **Files:**
ts/src/coverage-map/grading/grade-map.ts,
ts/test/coverage-map-grade-map.test.ts,
ts/test/fixtures/coverage-map/monorepo-graded/coverage.json

The new fixture directory sits beside `monorepo/`, not inside it, so the P1
render test's `Files listed: 18` is unchanged.

1. Create `ts/test/fixtures/coverage-map/monorepo-graded/coverage.json`:

   ```json
   {
     "schema": "canary.coverage-config/1",
     "journeys": [
       {
         "id": "admin-member-lookup",
         "name": "Staff look up a member",
         "ui": true,
         "deployables": ["console/admin"]
       },
       {
         "id": "member-points",
         "name": "Member sees points",
         "ui": true,
         "paths": ["apps/web/lib/**"]
       }
     ]
   }
   ```

2. Create `ts/test/coverage-map-grade-map.test.ts`:

   ```ts
   import { dirname, join } from 'node:path';
   import { fileURLToPath } from 'node:url';
   import { describe, expect, it } from 'vitest';

   import { buildFromRoot } from '../src/coverage-map/build.js';
   import { gradeMap } from '../src/coverage-map/grading/grade-map.js';
   import type {
     GradeInputs,
     GradedRow,
   } from '../src/coverage-map/grading/types.js';
   import { windows, type Waiver } from '../src/coverage-map/inputs/waivers.js';
   import type { Depth } from '../src/coverage-map/types.js';

   const FIXTURES = join(
     dirname(fileURLToPath(import.meta.url)),
     'fixtures',
     'coverage-map',
   );
   const FIXTURE = join(FIXTURES, 'monorepo');
   const CONFIG = join(FIXTURES, 'monorepo-graded', 'coverage.json');
   const AT = '2026-12-20T10:00:00Z';
   const ISSUE = 'https://github.com/acme/app/issues/123';
   const ZERO = { tests: 0, fresh: 0, failing: 0, blocked: 0 };

   function mapOf(config?: string) {
     const r = buildFromRoot(FIXTURE, config === undefined ? {} : { config });
     if (r.map === null) throw new Error(r.errors.join('\n'));
     return r.map;
   }

   function inputs(over: Partial<GradeInputs> = {}): GradeInputs {
     return {
       results: {
         rows: [
           {
             file: 'console/admin/app/utils/format.test.js',
             outcome: 'pass',
             at: AT,
           },
           { file: 'apps/web/lib/points.test.ts', outcome: 'fail', at: AT },
           { file: 'apps/web/e2e/login.spec.ts', outcome: 'pass', at: AT },
         ],
         sources: [],
         fromRuns: 0,
         defaultHistory: 'absent',
       },
       wiring: {
         byFile: new Map(),
         summary: {
           workflows: 0,
           jobs: 0,
           offTrigger: 0,
           unreadable: [],
           wiredFiles: 0,
         },
       },
       waivers: [],
       windows: windows({}),
       nowMs: Date.parse('2026-12-22T00:00:00Z'),
       commit: null,
       runs: { runs: 0, results: 0 },
       ...over,
     };
   }

   const waive = (journey: string, depth: Depth): Waiver => ({
     journey,
     depth,
     reason: 'Not automated yet',
     issue: ISSUE,
   });
   const row = (rows: GradedRow[], id: string): GradedRow => {
     const j = rows.find((r) => r.id === id);
     if (j === undefined) throw new Error(`no journey ${id}`);
     return j;
   };

   describe('gradeMap (criterion 2)', () => {
     const g = gradeMap(mapOf(CONFIG), inputs());
     const admin = row(g.journeys, 'admin-member-lookup');
     const points = row(g.journeys, 'member-points');

     it('grades a fresh pass covered and a fresh failure covered + failure (C5)', () => {
       expect(admin.graded.unit).toEqual({
         state: 'covered',
         static: 'files',
         tests: 1,
         fresh: 1,
         failing: 0,
         blocked: 0,
         lastRun: '2026-12-20',
       });
       expect(points.graded.unit).toEqual({
         state: 'covered',
         marker: 'failure',
         static: 'files',
         tests: 1,
         fresh: 1,
         failing: 1,
         blocked: 0,
         lastRun: '2026-12-20',
       });
     });

     it('shows ui_e2e as gap and manual as unknown, never gap (C2, C15)', () => {
       expect(admin.graded.ui_e2e).toEqual({
         state: 'gap',
         static: 'none',
         ...ZERO,
       });
       expect(admin.graded.manual).toEqual({
         state: 'unknown',
         source: 'no catalog adapter',
         static: 'none',
         ...ZERO,
       });
     });

     it('reads 0 of 2 with both numbers, and counts what it graded', () => {
       expect(g.headline).toEqual({
         coveredEveryDepth: 0,
         coveredEveryAutomatedDepth: 0,
         journeys: 2,
         abstained: false,
       });
       expect(g.grading.cellsGraded).toBe(12);
       expect(g.grading.rowsOnPlacedFiles).toBe(2);
       expect(g.grading.results.rows).toBe(3);
       expect(g.grading.now).toBe('2026-12-22T00:00:00.000Z');
     });

     it('reads 1 of 2 once every other depth of one journey is waived (C2)', () => {
       const waivers = (
         ['api', 'ui_e2e', 'manual', 'perf', 'a11y'] as const
       ).map((d) => waive('admin-member-lookup', d));
       const w = gradeMap(mapOf(CONFIG), inputs({ waivers }));
       expect(row(w.journeys, 'admin-member-lookup').graded.ui_e2e).toEqual({
         state: 'waived',
         waiver: { reason: 'Not automated yet', issue: ISSUE },
         static: 'none',
         ...ZERO,
       });
       expect(w.headline).toMatchObject({
         coveredEveryDepth: 1,
         coveredEveryAutomatedDepth: 1,
         journeys: 2,
       });
       expect(w.grading.unusedWaivers).toEqual([]);
     });

     it('lists a waiver on a covered cell as unused', () => {
       const unit = waive('admin-member-lookup', 'unit');
       expect(
         gradeMap(mapOf(CONFIG), inputs({ waivers: [unit] })).grading
           .unusedWaivers,
       ).toEqual([unit]);
     });

     it('reads stale past the window, covered inside a longer one (C6)', () => {
       const late = { nowMs: Date.parse('2027-01-10T00:00:00Z') };
       expect(
         row(
           gradeMap(mapOf(CONFIG), inputs(late)).journeys,
           'admin-member-lookup',
         ).graded.unit,
       ).toMatchObject({ state: 'stale', lastRun: '2026-12-20', fresh: 0 });
       const longer = inputs({ ...late, windows: windows({ unit: 30 }) });
       expect(
         row(gradeMap(mapOf(CONFIG), longer).journeys, 'admin-member-lookup')
           .graded.unit.state,
       ).toBe('covered');
     });

     it('abstains with no live journey instead of printing 0 of 0 (T3)', () => {
       const none = gradeMap(mapOf(), inputs());
       expect(none.headline).toEqual({
         coveredEveryDepth: null,
         coveredEveryAutomatedDepth: null,
         journeys: 0,
         abstained: true,
       });
       expect(none.grading.cellsGraded).toBe(0);
     });
   });
   ```

3. Run `cd ts && npx vitest run test/coverage-map-grade-map.test.ts`; observe
   failure (module not found).
4. Create `ts/src/coverage-map/grading/grade-map.ts`:

   ```ts
   /**
    * Grade every journey's cells and read the headline (wildcat D3, criterion
    * 2). A journey is covered at every depth when each applicable depth is
    * `covered` or `waived`. With no live journey the headline abstains (null
    * counts), never "0 of 0". The second number leaves `manual` out, which
    * reads `unknown` until a catalog adapter exists (Decision 1).
    */
   import type { CoverageMap, JourneyRow } from '../map.js';
   import { DEPTHS, applies, type Depth } from '../types.js';
   import { cutoffOf, gradeCell, staticOf, tally } from './cell.js';
   import {
     COUNTS_AS_COVERED,
     type GradeInputs,
     type GradedCell,
     type GradedMap,
     type GradedRow,
     type Grading,
     type Headline,
   } from './types.js';

   type Row = GradeInputs['results']['rows'][number];

   interface Context {
     map: CoverageMap;
     inp: GradeInputs;
     rows: ReadonlyMap<string, readonly Row[]>;
     unreadable: GradeInputs['results']['sources'];
   }

   const AUTOMATED: readonly Depth[] = DEPTHS.filter((d) => d !== 'manual');

   export function gradeMap(map: CoverageMap, inp: GradeInputs): GradedMap {
     const ctx = context(map, inp);
     const journeys = map.journeys.map((j) => gradeJourney(j, ctx));
     const live = journeys.filter((j) => j.excluded === null);
     return {
       ...map,
       journeys,
       headline: headline(live),
       grading: grading(live, ctx),
       commit: inp.commit,
       runs: inp.runs,
     };
   }

   function context(map: CoverageMap, inp: GradeInputs): Context {
     const rows = new Map<string, Row[]>();
     for (const r of inp.results.rows) {
       const list = rows.get(r.file);
       if (list === undefined) rows.set(r.file, [r]);
       else list.push(r);
     }
     const unreadable = inp.results.sources.filter((s) => s.error !== null);
     return { map, inp, rows, unreadable };
   }

   function gradeJourney(j: JourneyRow, ctx: Context): GradedRow {
     const cells = DEPTHS.map((d) => [d, gradeDepth(j, d, ctx)] as const);
     return { ...j, graded: Object.fromEntries(cells) as GradedRow['graded'] };
   }

   function gradeDepth(j: JourneyRow, depth: Depth, ctx: Context): GradedCell {
     const { inp } = ctx;
     const files = ctx.map.placements
       .filter((p) => p.journeys.includes(j.id) && p.depths.includes(depth))
       .map((p) => p.file);
     const st = staticOf(
       files,
       depth,
       inp.wiring.byFile,
       inp.wiring.summary.unreadable,
     );
     const waiver = inp.waivers.find(
       (w) => w.journey === j.id && w.depth === depth,
     );
     return gradeCell({
       depth,
       ui: j.ui,
       excluded: j.excluded !== null,
       tally: tally(files, ctx.rows, cutoffOf(inp.nowMs, inp.windows[depth])),
       staticLevel: st.level,
       staticSource: st.source,
       waiver: waiver ?? null,
       unreadable: ctx.unreadable,
     });
   }

   const everyDepth = (j: GradedRow, depths: readonly Depth[]): boolean =>
     depths.every(
       (d) =>
         j.graded[d].state === 'na' || COUNTS_AS_COVERED.has(j.graded[d].state),
     );

   function headline(live: readonly GradedRow[]): Headline {
     if (live.length === 0)
       return {
         coveredEveryDepth: null,
         coveredEveryAutomatedDepth: null,
         journeys: 0,
         abstained: true,
       };
     return {
       coveredEveryDepth: live.filter((j) => everyDepth(j, DEPTHS)).length,
       coveredEveryAutomatedDepth: live.filter((j) => everyDepth(j, AUTOMATED))
         .length,
       journeys: live.length,
       abstained: false,
     };
   }

   function grading(live: readonly GradedRow[], ctx: Context): Grading {
     const { inp, map } = ctx;
     const placed = new Set(map.placements.map((p) => p.file));
     const { rows, ...results } = inp.results;
     const byId = new Map(live.map((j) => [j.id, j]));
     return {
       now: new Date(inp.nowMs).toISOString(),
       windows: inp.windows,
       cellsGraded: live.reduce(
         (n, j) => n + DEPTHS.filter((d) => applies(d, j.ui)).length,
         0,
       ),
       rowsOnPlacedFiles: rows.filter((r) => placed.has(r.file)).length,
       results: { ...results, rows: rows.length },
       ci: inp.wiring.summary,
       unusedWaivers: inp.waivers.filter(
         (w) => byId.get(w.journey)?.graded[w.depth].state !== 'waived',
       ),
     };
   }
   ```

5. Run `cd ts && npx vitest run test/coverage-map-grade-map.test.ts`; observe
   pass.
6. Commit protocol. Message:
   `feat(coverage-map): grade the map and read the headline (criterion 2)`

### Task 26: `buildFromRoot` grades: results, wiring, waivers, commit

**Depends on:** Tasks 4, 14, 20, 25 | **Files:** ts/src/coverage-map/build.ts,
ts/src/coverage-map/inputs/tree.ts, ts/test/coverage-map-build.test.ts

1. Append to `ts/test/coverage-map-build.test.ts` (inside
   `describe('buildFromRoot on the monorepo fixture', ...)`; add `mkdtempSync`,
   `rmSync`, `writeFileSync`, `tmpdir` imports if Task 4 did not):

   ```ts
   const GRADED = join(FIXTURE, '..', 'monorepo-graded', 'coverage.json');
   const NOW = Date.parse('2026-12-22T00:00:00Z');

   it('grades the map: --runs results, the HEAD commit and the default store (P2)', () => {
     const r = buildFromRoot(FIXTURE, {
       runs: ['runs/web-e2e.run.json'],
       nowMs: NOW,
     });
     if (r.map === null) throw new Error(r.errors.join('\n'));
     expect(r.map.journeys[0]?.graded.ui_e2e).toMatchObject({
       state: 'covered',
       fresh: 1,
     });
     expect(r.map.commit).toMatch(/^[0-9a-f]{40,64}$/);
     expect(r.map.grading.results).toMatchObject({
       rows: 2,
       fromRuns: 2,
       sources: [],
       defaultHistory: 'absent',
     });
     expect(r.map.grading.ci.workflows).toBe(0);
   });

   it('keeps a named --results file that is missing, with its error (C6)', () => {
     const missing = join(tmpdir(), 'cm-build-missing', 'vitest.json');
     const r = buildFromRoot(FIXTURE, {
       config: GRADED,
       results: [missing],
       nowMs: NOW,
     });
     if (r.map === null) throw new Error(r.errors.join('\n'));
     expect(r.map.grading.results.sources).toEqual([
       {
         path: missing,
         kind: 'report',
         named: true,
         rows: 0,
         unjoinable: 0,
         error: 'not found',
       },
     ]);
     const points = r.map.journeys.find((j) => j.id === 'member-points');
     expect(points?.graded.unit).toMatchObject({
       state: 'unknown',
       source: `results not read: ${missing} (not found)`,
     });
   });

   it('fails validation on a waiver that names no journey (C7)', () => {
     const dir = mkdtempSync(join(tmpdir(), 'cm-build-'));
     try {
       const config = join(dir, 'cov.json');
       writeFileSync(
         config,
         JSON.stringify({
           schema: 'canary.coverage-config/1',
           waivers: [
             {
               journey: 'nope',
               depth: 'unit',
               reason: 'r',
               issue: 'https://github.com/acme/app/issues/1',
             },
           ],
         }),
       );
       expect(buildFromRoot(FIXTURE, { config })).toEqual({
         map: null,
         errors: [`${config}: waivers[0] (nope unit): names no journey`],
       });
     } finally {
       rmSync(dir, { recursive: true, force: true });
     }
   });
   ```

   And in `ts/test/coverage-map-tree.test.ts` append:

   ```ts
   describe('headCommit', () => {
     it('reads HEAD, or null when git fails or prints no sha', () => {
       const sha = 'a'.repeat(40);
       expect(headCommit('.', () => ({ status: 0, stdout: `${sha}\n` }))).toBe(
         sha,
       );
       expect(headCommit('.', () => ({ status: 128, stdout: '' }))).toBeNull();
       expect(
         headCommit('.', () => ({ status: 0, stdout: 'HEAD\n' })),
       ).toBeNull();
     });
   });
   ```

   (add `headCommit` to that file's import from
   `../src/coverage-map/inputs/tree.js`). `coverage-map-tree.test.ts` is a
   fourth file for this task; it carries only the `headCommit` test.

2. Run
   `cd ts && npx vitest run test/coverage-map-build.test.ts test/coverage-map-tree.test.ts`;
   observe failure (`graded` undefined; `headCommit` not exported).
3. Append to `ts/src/coverage-map/inputs/tree.ts`:

   ```ts
   /** The checked-out commit for `canary.coverage/1`; null outside git. */
   export function headCommit(
     root: string,
     run: GitRunner = gitRunner,
   ): string | null {
     const res = run(['rev-parse', 'HEAD'], root);
     const sha = res.stdout.trim();
     return res.status === 0 && /^[0-9a-f]{40,64}$/.test(sha) ? sha : null;
   }
   ```

4. Replace `ts/src/coverage-map/build.ts` from the `import { statSync }` line to
   the end of the file with the code below, and add to the module comment,
   before "Layout:", the paragraph: " * P2 grades the map: result rows
   (`--runs`, `--results`, the history store), CI wiring and manifest waivers
   feed `gradeMap` (grading/)." and add `results/` (result rows), `ci/` (the
   `wired` level) and `grading/` (cell states, headline) to the Layout sentence.

   ```ts
   import { statSync } from 'node:fs';
   import { join, resolve } from 'node:path';

   import { readTextOrNull } from '../core/fs-glob.js';
   import { wireFiles } from './ci/wired.js';
   import { gradeMap } from './grading/grade-map.js';
   import type { GradedMap } from './grading/types.js';
   import { discover } from './inputs/discover.js';
   import { CORE_FINDERS } from './inputs/endpoints.js';
   import {
     directoryPaths,
     mergeJourneys,
     unknownDeployables,
   } from './inputs/journeys.js';
   import { buildMap } from './map.js';
   import { loadManifest } from './inputs/manifest.js';
   import { loadMarkers } from './markers.js';
   import { readRuns, suiteFeatures } from './inputs/runs.js';
   import {
     loadTemplates,
     resolveExtends,
     type TemplateError,
   } from './inputs/templates.js';
   import { headCommit, listTreeFiles, type GitRunner } from './inputs/tree.js';
   import { waiverErrors, windows } from './inputs/waivers.js';
   import { DEFAULT_HISTORY, collectResults } from './results/collect.js';
   import { fromRunResults } from './results/rows.js';
   import type { RunCounts } from './types.js';

   export interface BuildOptions {
     /** Manifest path: relative to the root, or absolute. */
     config?: string;
     /** canary.run/1 files, absolute or relative to the root. */
     runs?: readonly string[];
     /** Vitest/Playwright JSON or JUnit XML reports, absolute or relative to the root. */
     results?: readonly string[];
     /** A history store to read instead of the default one. */
     history?: string;
     /** When each window is measured back from (ms); default now. */
     nowMs?: number;
     git?: GitRunner;
   }

   export type BuildResult =
     | { map: GradedMap; errors: []; warnings: string[]; runs: RunCounts }
     | { map: null; errors: string[] };

   /** (unchanged: splitTemplateErrors and MissingRootError stay as they are) */

   /** Everything read from the root, before any verdict. */
   function readInputs(root: string, opts: BuildOptions) {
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
     const tree = listTreeFiles(root, opts.git);
     const read = (rel: string): string | null =>
       readTextOrNull(join(root, rel));
     const discovery = discover(tree.files, loadMarkers(), read);
     return {
       manifest,
       templates,
       runs,
       extended,
       ext,
       merged,
       tree,
       read,
       discovery,
     };
   }

   type Inputs = ReturnType<typeof readInputs>;
   type Declared = Pick<
     NonNullable<ReturnType<typeof loadManifest>['manifest']>,
     'path' | 'ignore' | 'waivers' | 'window'
   >;

   /**
    * No manifest reads as an empty one. One `??` here instead of one per
    * field keeps each function under the complexity budget (`??` and `?.`
    * count).
    */
   const NO_MANIFEST: Declared = {
     path: '',
     ignore: [],
     waivers: [],
     window: {},
   };

   function errorsOf(i: Inputs, m: Declared): string[] {
     const deployables = i.discovery.deployables.map((d) => d.id);
     return [
       ...i.manifest.errors,
       ...splitTemplateErrors(i.templates.errors, i.extended).fatal,
       ...i.runs.errors,
       ...i.ext.errors,
       ...i.merged.errors,
       ...unknownDeployables(i.merged.journeys, deployables, m.path),
       ...directoryPaths(i.merged.journeys, i.tree.files, m.path),
       ...waiverErrors(m.waivers, i.merged.journeys, m.path),
     ];
   }

   export function buildFromRoot(
     root: string,
     opts: BuildOptions = {},
   ): BuildResult {
     if (statSync(root, { throwIfNoEntry: false })?.isDirectory() !== true)
       throw new MissingRootError(root);
     const i = readInputs(root, opts);
     const m = i.manifest.manifest ?? NO_MANIFEST;
     const errors = errorsOf(i, m);
     if (errors.length > 0) return { map: null, errors };
     const map = buildMap({
       files: i.tree.files,
       gitignore: i.tree.gitignore,
       skippedTracked: i.tree.skippedTracked,
       discovery: i.discovery,
       journeys: i.merged.journeys,
       results: i.runs.results,
       templates: i.templates.templates,
       extended: i.extended,
       finders: CORE_FINDERS,
       read: i.read,
       ignore: m.ignore,
     });
     const runs = { runs: i.runs.runs, results: i.runs.results.length };
     const warnings = splitTemplateErrors(
       i.templates.errors,
       i.extended,
     ).warnings;
     const tests = [...new Set(map.placements.map((p) => p.file))];
     return {
       map: gradeMap(map, gradeInputs({ root, opts, i, m, tests, runs })),
       errors: [],
       warnings: [...warnings, ...i.runs.warnings],
       runs,
     };
   }

   interface GradeSource {
     root: string;
     opts: BuildOptions;
     i: Inputs;
     m: Declared;
     /** Placed test files: the only files `wired` is computed for. */
     tests: string[];
     runs: RunCounts;
   }

   function gradeInputs({ root, opts, i, m, tests, runs }: GradeSource) {
     const history = opts.history ?? DEFAULT_HISTORY;
     return {
       results: collectResults({
         root,
         results: (opts.results ?? []).map((p) => resolve(root, p)),
         history: {
           path: resolve(root, history),
           named: opts.history !== undefined,
         },
         runRows: fromRunResults(i.runs.results),
       }),
       wiring: wireFiles(tests, i.tree.files, i.read),
       waivers: m.waivers,
       windows: windows(m.window),
       nowMs: opts.nowMs ?? Date.now(),
       commit: headCommit(root, opts.git),
       runs,
     };
   }
   ```

   Keep `splitTemplateErrors` and `MissingRootError` exactly as they are,
   between `BuildResult` and `readInputs` (the placeholder comment above marks
   where; do not paste it). `buildFromRoot` drops to about 35 lines;
   `readInputs` 18; the file to about 215 with 19 imports (under 20). Each
   function stays at complexity 7 or less: `gradeInputs` has three `??`, which
   the perf check counts twice each. `headCommit(root, opts.git)` passes
   `undefined` when no runner is given, which selects the default parameter.

5. Run `cd ts && npx vitest run test/coverage-map-*.test.ts` and
   `cd ts && npx tsc -p tsconfig.check.json --noEmit`; observe pass. The P1
   render and CLI tests still pass: `renderMarkdown` and the preview `toJson`
   read only `CoverageMap` fields, which a `GradedMap` keeps.
6. `harness check-deps`; observe pass (no layer violation: `coverage-map`
   reaches `history` only through `results/`).
7. Commit protocol. Message:
   `feat(coverage-map): build grades the map from results, CI and waivers`

### Task 27: The graded grid, the headline and the grading counts

**Depends on:** Task 26 | **Files:** ts/src/coverage-map/report/grid.ts,
ts/test/coverage-map-grid.test.ts | **Owns:** ts/src/coverage-map/report/grid.ts

`render.ts` is at 270 lines, so the grid moves out to a new module rather than
growing it.

1. Create `ts/test/coverage-map-grid.test.ts`:

   ```ts
   import { describe, expect, it } from 'vitest';

   import type {
     GradedCell,
     Grading,
   } from '../src/coverage-map/grading/types.js';
   import { windows } from '../src/coverage-map/inputs/waivers.js';
   import {
     cellText,
     gradingLines,
     headlineLines,
   } from '../src/coverage-map/report/grid.js';

   const cell = (over: Partial<GradedCell>): GradedCell => ({
     state: 'gap',
     static: 'none',
     tests: 0,
     fresh: 0,
     failing: 0,
     blocked: 0,
     ...over,
   });

   describe('cellText', () => {
     it.each([
       [cell({}), 'gap'],
       [cell({ state: 'na' }), 'na'],
       [cell({ state: 'excluded' }), 'excluded'],
       [
         cell({ state: 'covered', static: 'files', tests: 1, fresh: 1 }),
         'covered (1 fresh) · files (1)',
       ],
       [
         cell({
           state: 'covered',
           marker: 'failure',
           static: 'wired',
           tests: 2,
           fresh: 1,
           failing: 1,
         }),
         'covered + failure (1 fresh, 1 failing) · wired (2)',
       ],
       [
         cell({
           state: 'stale',
           static: 'files',
           tests: 1,
           lastRun: '2026-12-01',
         }),
         'stale (last run 2026-12-01) · files (1)',
       ],
       [
         cell({ state: 'skipped', static: 'files', tests: 1 }),
         'skipped (every result skipped) · files (1)',
       ],
       [
         cell({
           state: 'waived',
           waiver: {
             reason: 'r',
             issue: 'https://github.com/acme/app/issues/123',
           },
         }),
         'waived (https://github.com/acme/app/issues/123)',
       ],
       [
         cell({ state: 'unknown', source: 'no catalog adapter' }),
         'unknown (no catalog adapter)',
       ],
       [
         cell({
           state: 'unknown',
           source: 'CI not read: .gitlab-ci.yml',
           static: 'unknown',
           tests: 1,
         }),
         'unknown (CI not read: .gitlab-ci.yml) · unknown (1)',
       ],
     ])('%j reads %s', (c, text) => {
       expect(cellText(c)).toBe(text);
     });
   });

   describe('headlineLines (criterion 2, T3)', () => {
     it('prints both numbers', () => {
       expect(
         headlineLines({
           coveredEveryDepth: 0,
           coveredEveryAutomatedDepth: 1,
           journeys: 2,
           abstained: false,
         }),
       ).toEqual([
         '**0 of 2 journeys covered at every depth** (1 of 2 at every automated depth, manual left out)',
       ]);
     });

     it('abstains over zero journeys instead of printing 0 of 0', () => {
       const lines = headlineLines({
         coveredEveryDepth: null,
         coveredEveryAutomatedDepth: null,
         journeys: 0,
         abstained: true,
       });
       expect(lines).toEqual([
         '**Headline: abstained** (0 journeys to grade; this is not a pass). Declare journeys in .canary/coverage.json, or report `features` from the suite (ADR 0052).',
       ]);
       expect(lines.join('')).not.toContain('0 of 0');
     });
   });

   describe('gradingLines (T2: every count says what it counted)', () => {
     const g: Grading = {
       now: '2026-12-22T00:00:00.000Z',
       windows: windows({ manual: 30 }),
       cellsGraded: 12,
       rowsOnPlacedFiles: 2,
       results: {
         rows: 3,
         fromRuns: 1,
         defaultHistory: 'absent',
         sources: [
           {
             path: '/ci/vitest.json',
             kind: 'report',
             named: true,
             rows: 2,
             unjoinable: 1,
             error: null,
           },
           {
             path: '/ci/junit.xml',
             kind: 'report',
             named: true,
             rows: 0,
             unjoinable: 0,
             error: 'not found',
           },
         ],
       },
       ci: {
         workflows: 2,
         jobs: 2,
         offTrigger: 1,
         unreadable: [{ file: '.gitlab-ci.yml', reason: 'another CI system' }],
         wiredFiles: 3,
       },
       unusedWaivers: [],
     };

     it('prints cells graded, rows, sources, CI, the window and unused waivers', () => {
       expect(gradingLines(g)).toEqual([
         '- Cells graded: 12 (live journeys x applicable depths; na and excluded cells not counted)',
         '- Result rows read: 3 (1 from --runs; 2 from 2 source(s)); on placed test files: 2; unjoinable paths: 1',
         '- Result sources: 1 read, 1 unreadable: /ci/junit.xml (not found); default history store (test-results/reports/history-v2.jsonl): absent (optional)',
         '- CI (GitHub Actions): 2 workflow file(s); 2 job(s) on pull_request, push or schedule; 1 job(s) on other triggers, not counted; 1 unreadable (.gitlab-ci.yml); wired test files: 3',
         '- Window (days): unit 14, api 14, ui_e2e 14, manual 30, perf 14, a11y 14; measured back from 2026-12-22T00:00:00.000Z',
         '- Waivers on covered cells (remove them): 0',
       ]);
     });
   });
   ```

2. Run `cd ts && npx vitest run test/coverage-map-grid.test.ts`; observe failure
   (module not found).
3. Create `ts/src/coverage-map/report/grid.ts`:

   ```ts
   /**
    * The graded grid and the headline (wildcat D3, criterion 2). Every count
    * printed says what it counted (T2), and a headline over zero journeys
    * abstains instead of reading "0 of 0" (T3). A cell reads its state, then
    * its static level and test-file count when it has tests:
    * `covered + failure (1 fresh, 1 failing) · wired (2)`.
    */
   import type {
     CellState,
     GradedCell,
     GradedMap,
     GradedRow,
     Grading,
     Headline,
   } from '../grading/types.js';
   import { DEFAULT_HISTORY } from '../results/collect.js';
   import { DEPTHS } from '../types.js';

   const coveredText = (c: GradedCell): string => {
     const marker = c.marker === undefined ? '' : ` + ${c.marker}`;
     const failing = c.failing > 0 ? `, ${c.failing} failing` : '';
     return `covered${marker} (${c.fresh} fresh${failing})`;
   };

   const STATE_TEXT: Readonly<Record<CellState, (c: GradedCell) => string>> = {
     covered: coveredText,
     stale: (c) => `stale (last run ${c.lastRun ?? 'undated'})`,
     skipped: () => 'skipped (every result skipped)',
     waived: (c) => `waived (${c.waiver?.issue ?? 'no issue'})`,
     na: () => 'na',
     gap: () => 'gap',
     unknown: (c) => `unknown (${c.source ?? 'no source named'})`,
     excluded: () => 'excluded',
   };

   export function cellText(c: GradedCell): string {
     const state = STATE_TEXT[c.state](c);
     return c.tests > 0 ? `${state} · ${c.static} (${c.tests})` : state;
   }

   export function headlineLines(h: Headline): string[] {
     if (h.abstained)
       return [
         '**Headline: abstained** (0 journeys to grade; this is not a pass). Declare journeys in .canary/coverage.json, or report `features` from the suite (ADR 0052).',
       ];
     const n = h.journeys;
     return [
       `**${h.coveredEveryDepth} of ${n} journeys covered at every depth** (${h.coveredEveryAutomatedDepth} of ${n} at every automated depth, manual left out)`,
     ];
   }

   export function gradingLines(g: Grading): string[] {
     const windows = DEPTHS.map((d) => `${d} ${g.windows[d]}`).join(', ');
     return [
       `- Cells graded: ${g.cellsGraded} (live journeys x applicable depths; na and excluded cells not counted)`,
       resultsLine(g),
       sourcesLine(g.results),
       ciLine(g.ci),
       `- Window (days): ${windows}; measured back from ${g.now}`,
       `- Waivers on covered cells (remove them): ${g.unusedWaivers.length}`,
     ];
   }

   function resultsLine(g: Grading): string {
     const r = g.results;
     const unjoinable = r.sources.reduce((n, s) => n + s.unjoinable, 0);
     const counts = `${r.fromRuns} from --runs; ${r.rows - r.fromRuns} from ${r.sources.length} source(s)`;
     return `- Result rows read: ${r.rows} (${counts}); on placed test files: ${g.rowsOnPlacedFiles}; unjoinable paths: ${unjoinable}`;
   }

   const HISTORY: Readonly<
     Record<Grading['results']['defaultHistory'], string>
   > = {
     read: 'read',
     absent: 'absent (optional)',
     replaced: 'not read (--history named another)',
   };

   const listed = (items: readonly string[], sep: string): string =>
     items.length === 0 ? '' : `${sep}${items.join(', ')}`;

   function sourcesLine(r: Grading['results']): string {
     const bad = r.sources.filter((s) => s.error !== null);
     const list = listed(
       bad.map((s) => `${s.path} (${s.error})`),
       ': ',
     );
     const read = r.sources.length - bad.length;
     return `- Result sources: ${read} read, ${bad.length} unreadable${list}; default history store (${DEFAULT_HISTORY}): ${HISTORY[r.defaultHistory]}`;
   }

   function ciLine(ci: Grading['ci']): string {
     const unread =
       ci.unreadable.length === 0
         ? ''
         : ` (${ci.unreadable.map((u) => u.file).join(', ')})`;
     return `- CI (GitHub Actions): ${ci.workflows} workflow file(s); ${ci.jobs} job(s) on pull_request, push or schedule; ${ci.offTrigger} job(s) on other triggers, not counted; ${ci.unreadable.length} unreadable${unread}; wired test files: ${ci.wiredFiles}`;
   }

   function journeyLabel(j: GradedRow): string {
     const notes = [
       j.undeclared ? 'undeclared' : '',
       j.ui ? '' : 'no UI',
       j.template ?? '',
     ].filter((s) => s !== '');
     return notes.length > 0 ? `${j.id} (${notes.join(', ')})` : j.id;
   }

   const row = (j: GradedRow): string =>
     `| ${journeyLabel(j)} | ${DEPTHS.map((d) => cellText(j.graded[d])).join(' | ')} |`;

   /** The live journeys x depths, with the overlap, level and waiver notes. */
   export function gridSection(m: GradedMap): string {
     const rows = m.journeys.filter((j) => j.excluded === null);
     if (rows.length === 0)
       return '## Journeys\n\nNo journey is declared or named by a test. Declare journeys in .canary/coverage.json, or report `features` from the suite (ADR 0052).';
     const lines = [
       '## Journeys',
       '',
       `| Journey | ${DEPTHS.join(' | ')} |`,
       `| --- |${' --- |'.repeat(DEPTHS.length)}`,
       ...rows.map(row),
     ];
     return [...lines, ...notes(m)].join('\n');
   }

   function notes(m: GradedMap): string[] {
     const out: string[] = [];
     const overlaps = m.overlaps.map(
       (o) => `${o.file} (${o.journeys.join(', ')})`,
     );
     if (overlaps.length > 0)
       out.push(
         '',
         `Overlapping paths (${overlaps.length}): ${overlaps.join('; ')}. The paths of more than one journey match these files, so each counts for every one of them.`,
       );
     const levels = m.unrecognisedLevels.map(
       (u) => `${u.file} (${u.levels.join(', ')})`,
     );
     if (levels.length > 0)
       out.push(
         '',
         `Unrecognised levels (${levels.length}): ${levels.join('; ')}. These files are placed at their recognised levels only; no alias maps the levels shown.`,
       );
     const unused = m.grading.unusedWaivers.map(
       (w) => `${w.journey} ${w.depth} (${w.issue})`,
     );
     if (unused.length > 0)
       out.push(
         '',
         `Waivers on covered cells (${unused.length}): ${unused.join('; ')}. The cell is covered, so the waiver can be removed.`,
       );
     return out;
   }
   ```

4. Run `cd ts && npx vitest run test/coverage-map-grid.test.ts`; observe pass.
   (`gridSection` is exercised through `renderMarkdown` in Task 28.)
5. Commit protocol. Message:
   `feat(coverage-map): graded grid, headline and grading counts`

### Task 28: The Markdown report leads with the headline

**Depends on:** Task 27 | **Files:** ts/src/coverage-map/report/render.ts,
ts/src/coverage-map/report/denominator.ts, ts/test/coverage-map-render.test.ts

1. In `ts/test/coverage-map-render.test.ts`:
   - Build at a fixed time, so the 2026-12-20 run is inside the window:

     ```text
     const r = buildFromRoot(FIXTURE, { runs: ['runs/web-e2e.run.json'], nowMs: Date.parse('2026-12-22T00:00:00Z') });
     ```

   - In `prints every denominator up front`, replace the first array entries
     `'# Coverage map (static level: files)', '',` with:

     ```ts
         '# Coverage map',
         '',
         '**0 of 1 journeys covered at every depth** (0 of 1 at every automated depth, manual left out)',
         '',
     ```

   - In `prints the journey grid`, replace the expected row with

     ```text
     '| member-login (undeclared) | gap | gap | covered (1 fresh) · files (1) | unknown (no catalog adapter) | gap | gap |'
     ```

   - Replace the test
     `keeps the file count on an unknown cell that has tests (I7)` with:

     ```ts
     it('keeps the file count on an unknown cell that has tests (I7)', () => {
       const journeys = map.journeys.map((j) => ({
         ...j,
         graded: {
           ...j.graded,
           manual: { ...j.graded.manual, static: 'files' as const, tests: 2 },
         },
       }));
       expect(renderMarkdown({ ...map, journeys })).toContain(
         '| member-login (undeclared) | gap | gap | covered (1 fresh) · files (1) | unknown (no catalog adapter) · files (2) | gap | gap |',
       );
     });

     it('prints the grading counts after the P1 denominators (T2)', () => {
       expect(md).toContain(
         [
           '- Runs read: 1; results read: 2',
           '- Cells graded: 6 (live journeys x applicable depths; na and excluded cells not counted)',
           '- Result rows read: 2 (2 from --runs; 0 from 0 source(s)); on placed test files: 1; unjoinable paths: 0',
         ].join('\n'),
       );
     });

     it('abstains the headline when no journey is live (T3)', () => {
       const none = {
         ...map,
         journeys: [],
         headline: {
           coveredEveryDepth: null,
           coveredEveryAutomatedDepth: null,
           journeys: 0,
           abstained: true,
         },
       };
       expect(renderMarkdown(none)).toContain(
         '**Headline: abstained** (0 journeys to grade; this is not a pass).',
       );
     });
     ```

2. Run `cd ts && npx vitest run test/coverage-map-render.test.ts`; observe the
   changed tests fail (old title, `files (1)` cell).
3. In `ts/src/coverage-map/report/render.ts`:
   - Replace the module comment with:

     ```ts
     /**
      * The report as Markdown for people: the headline first (or its
      * abstention), then every denominator (counted in denominator.ts) and
      * the grading counts, then the graded grid (grid.ts) and the lists.
      */
     ```

   - Replace the imports after the `./denominator.js` import with:

     ```ts
     import type { GradedMap } from '../grading/types.js';
     import { DEPTHS, type RunCounts, type UnplacedReason } from '../types.js';
     import { gradingLines, gridSection, headlineLines } from './grid.js';
     ```

     and drop `live,` from the `./denominator.js` import list. `DEPTHS` is no
     longer used here once the grid moves: drop it too
     (`import type { RunCounts, UnplacedReason } from '../types.js';`).

   - Change every `m: CoverageMap` parameter to `m: GradedMap`, and
     `function mappedText(d: DeployableRow)` to
     `function mappedText(d: GradedMap['deployables'][number])`.
   - In `renderMarkdown`, replace `journeysSection(m),` with `gridSection(m),`.
   - In `header`, replace `'# Coverage map (static level: files)', '',` with
     `'# Coverage map', '', ...headlineLines(m.headline), '',`, and after the
     `- Runs read: ...` line add `...gradingLines(m.grading),`.
   - Delete `cellText`, `journeyLabel` and `journeysSection` (now in grid.ts).
4. In `ts/src/coverage-map/report/denominator.ts`, change `export const live` to
   `const live` (its only importer was `render.ts`; an export nothing imports is
   a dead-export finding).
5. Run

   ```text
   cd ts && npx vitest run test/coverage-map-render.test.ts test/coverage-map-cli.test.ts test/coverage-map-grid.test.ts
   ```

   observe pass. `wc -l src/coverage-map/report/render.ts`: about 225.

6. Commit protocol. Message:
   `feat(coverage-map): the report leads with the headline and graded grid`

### Task 29: `canary.coverage/1`

**Depends on:** Task 26 | **Files:** ts/src/coverage-map/report/export.ts,
ts/test/coverage-map-export.test.ts

1. Create `ts/test/coverage-map-export.test.ts`:

   ```ts
   import { dirname, join } from 'node:path';
   import { fileURLToPath } from 'node:url';
   import { describe, expect, it } from 'vitest';

   import { buildFromRoot } from '../src/coverage-map/build.js';
   import {
     COVERAGE_SCHEMA,
     toJson,
   } from '../src/coverage-map/report/export.js';

   const FIXTURES = join(
     dirname(fileURLToPath(import.meta.url)),
     'fixtures',
     'coverage-map',
   );
   const r = buildFromRoot(join(FIXTURES, 'monorepo'), {
     config: join(FIXTURES, 'monorepo-graded', 'coverage.json'),
     runs: ['runs/web-e2e.run.json'],
     nowMs: Date.parse('2026-12-22T00:00:00Z'),
   });
   if (r.map === null) throw new Error(r.errors.join('\n'));
   const map = r.map;

   interface Exported {
     schema: string;
     generatedAt: string;
     commit: string | null;
     states: string[];
     checked: number;
     abstained: boolean;
     headline: Record<string, unknown>;
     denominator: Record<string, number | null>;
     grading: { windows: Record<string, number> };
     journeys: { id: string; cells: Record<string, Record<string, unknown>> }[];
     gaps: { journey: string; depth: string; suggestion: null }[];
   }
   const json = toJson(map) as unknown as Exported;

   describe('canary.coverage/1', () => {
     it('carries the schema, the commit, the states and the headline', () => {
       expect(json.schema).toBe(COVERAGE_SCHEMA);
       expect(COVERAGE_SCHEMA).toBe('canary.coverage/1');
       expect(json.generatedAt).toBe('2026-12-22T00:00:00.000Z');
       expect(json.commit).toMatch(/^[0-9a-f]{40,64}$/);
       expect(json.states).toEqual([
         'covered',
         'stale',
         'skipped',
         'waived',
         'na',
         'gap',
         'unknown',
         'excluded',
       ]);
       expect(json.headline).toEqual({
         coveredEveryDepth: 0,
         coveredEveryAutomatedDepth: 0,
         journeys: 3,
         abstained: false,
       });
       expect([json.checked, json.abstained]).toEqual([6, false]);
     });

     it('gives every cell tests, fresh, failing and blocked (C5)', () => {
       const cells = json.journeys.flatMap((j) => Object.values(j.cells));
       expect(cells).toHaveLength(18);
       for (const c of cells)
         for (const k of ['tests', 'fresh', 'failing', 'blocked'])
           expect(typeof c[k], `${JSON.stringify(c)} ${k}`).toBe('number');
     });

     it('counts the cells graded and prints ungraded counts as null, never 0', () => {
       expect(json.denominator.cellsGraded).toBe(18);
       expect(json.denominator.unmappedEndpoints).toBeNull();
       expect(json.gaps).toContainEqual({
         journey: 'admin-member-lookup',
         depth: 'ui_e2e',
         suggestion: null,
       });
       expect(json.grading.windows.manual).toBe(14);
     });

     it('abstains exactly on a zero denominator', () => {
       const empty = toJson({
         ...map,
         journeys: [],
         deployables: [],
       }) as unknown as Exported;
       expect([empty.checked, empty.abstained]).toEqual([0, true]);
     });
   });
   ```

   (`checked` is 3 live journeys (`admin-member-lookup`, `member-points`, and
   the undeclared `member-login` the run names) plus 3 deployables to map
   (`apps/api`, `apps/web`, `console/admin`; the two `package` rows are exempt).
   `cellsGraded` is 3 x 6: every journey has a UI.)

2. Run `cd ts && npx vitest run test/coverage-map-export.test.ts`; observe
   failure (module not found).
3. Create `ts/src/coverage-map/report/export.ts`:

   ```ts
   /**
    * `canary.coverage/1`, the graded map for tools (wildcat). Counts come from
    * denominator.ts and the grading, so they match the Markdown. `null` means
    * "not graded in this phase", never zero: `unmappedEndpoints` until P3
    * grades reachability, `gaps[].suggestion` until P5.
    */
   import { gateOutcome } from '../../core/gate-result.js';
   import {
     CELL_STATES,
     type GradedMap,
     type GradedRow,
   } from '../grading/types.js';
   import { DEPTHS, type RunCounts } from '../types.js';
   import { checkedOf, denominator } from './denominator.js';

   export const COVERAGE_SCHEMA = 'canary.coverage/1';

   const journeyJson = (j: GradedRow): Record<string, unknown> => ({
     id: j.id,
     name: j.name,
     ui: j.ui,
     sources: j.sources,
     template: j.template,
     undeclared: j.undeclared,
     excluded: j.excluded,
     deployables: j.deployables,
     paths: j.paths,
     cells: j.graded,
   });

   const gapsOf = (g: GradedMap) =>
     g.journeys
       .filter((j) => j.excluded === null)
       .flatMap((j) =>
         DEPTHS.filter((d) => j.graded[d].state === 'gap').map((depth) => ({
           journey: j.id,
           depth,
           suggestion: null,
         })),
       );

   export function toJson(
     g: GradedMap,
     runs: RunCounts = g.runs,
   ): Record<string, unknown> {
     const checked = checkedOf(g);
     return {
       schema: COVERAGE_SCHEMA,
       generatedAt: g.grading.now,
       commit: g.commit,
       depths: [...DEPTHS],
       states: [...CELL_STATES],
       // Additive gate fields (AGENTS.md new-gate checklist). The CLI prints
       // its own abstention payload, so a printed map says false.
       checked,
       abstained: gateOutcome({ checked, findings: [] }, 'gate').abstained,
       headline: g.headline,
       gitignore: g.gitignore,
       denominator: {
         ...denominator(g, runs),
         cellsGraded: g.grading.cellsGraded,
         unmappedEndpoints: null,
       },
       grading: g.grading,
       journeys: g.journeys.map(journeyJson),
       gaps: gapsOf(g),
       deployables: g.deployables.map((d) => ({
         id: d.id,
         kind: d.kind,
         markers: d.markers,
         mapped: d.mapped,
         exempt: d.exempt,
         ignored: d.ignored,
       })),
       folded: g.folded,
       unclassified: g.unclassified,
       skippedTracked: g.skippedTracked,
       endpoints: g.endpoints,
       finderFailures: g.finderFailures,
       unplaced: g.unplaced,
       ignoredTests: g.ignoredTests,
       pathMatches: g.pathMatches,
       ignoreMatches: g.ignoreMatches,
       overlaps: g.overlaps,
       unrecognisedLevels: g.unrecognisedLevels,
       suggestions: g.suggestions,
     };
   }
   ```

   `toJson` is about 45 lines, under the 50-line function budget; if Prettier
   pushes it over, move the `deployables` mapping into a `deployableJson` arrow
   beside `journeyJson`.

4. Run `cd ts && npx vitest run test/coverage-map-export.test.ts`; observe pass.
   (`grading.results.sources[].path` is the absolute path the user named: a
   runtime value, never written to a committed file.)
5. Commit protocol. Message:
   `feat(coverage-map): canary.coverage/1 export (criteria 2, 5)`

### Task 30: CLI: `--results`, `--history`, `--now`; JSON is `canary.coverage/1`

**Depends on:** Tasks 28, 29 | **Files:** ts/src/coverage-map/cli.ts,
ts/test/coverage-map-cli.test.ts

1. In `ts/test/coverage-map-cli.test.ts`:
   - In `prints preview JSON with --json`, rename it
     `prints canary.coverage/1 with --json` and change the schema assertion to
     `expect(json.schema).toBe('canary.coverage/1');`.
   - In the `--json` abstention test, change
     `schema: 'canary.coverage-preview/0'` to `schema: 'canary.coverage/1'` and
     add `expect(json).not.toHaveProperty('static');`.
   - Append inside the top-level `describe`:

     ```ts
     it('exits 2 on a --now that is not a date-time', async () => {
       const r = await report(['--root', FIXTURE, '--now', 'yesterday']);
       expect(r.code).toBe(2);
       expect(r.err).toBe(
         'coverage-map: --now must be an ISO date-time, e.g. 2026-12-22T00:00:00Z (got "yesterday")',
       );
     });

     it('names a --results file it cannot read and still prints (C6)', async () => {
       const r = await report([
         '--root',
         FIXTURE,
         '--results',
         'missing.json',
         '--json',
       ]);
       expect(r.code).toBe(0);
       const json = JSON.parse(r.out) as {
         grading: {
           results: { sources: { path: string; error: string | null }[] };
         };
       };
       expect(json.grading.results.sources).toEqual([
         expect.objectContaining({
           path: join(FIXTURE, 'missing.json'),
           error: 'not found',
         }),
       ]);
     });

     it('grades against --now: the 2026-12-20 run is stale by 2027-01-10 (C6)', async () => {
       const runs = ['--runs', 'runs/web-e2e.run.json'];
       const fresh = await report([
         '--root',
         FIXTURE,
         ...runs,
         '--now',
         '2026-12-22T00:00:00Z',
       ]);
       expect(fresh.out).toContain('covered (1 fresh) · files (1)');
       const late = await report([
         '--root',
         FIXTURE,
         ...runs,
         '--now',
         '2027-01-10T00:00:00Z',
       ]);
       expect(late.out).toContain('stale (last run 2026-12-20) · files (1)');
     });
     ```

2. Run `cd ts && npx vitest run test/coverage-map-cli.test.ts`; observe the
   changed and new tests fail.
3. In `ts/src/coverage-map/cli.ts`:
   - Module comment: change "P1 ships `report` at the `files` static level" to
     "`report` grades the map (P2): results from `--runs`, `--results` and the
     local history store, the `wired` level from CI"; add to the Paths paragraph
     "`--results` and `--history` resolve against the working directory, like
     `--runs`"; add to exit 2 "or `--now` is not a date-time"; change
     `{ schema, static, checked: 0, ...` to `{ schema, checked: 0, ...`
     (canary.coverage/1).
   - Imports: change the build import to

     ```text
     import { MissingRootError, buildFromRoot, type BuildOptions, type BuildResult } from './build.js';
     ```

     the denominator import to
     `import { checkedOf, denominator, type Denominator } from './report/denominator.js';`
     and add `import { COVERAGE_SCHEMA, toJson } from './report/export.js';`.

   - `interface ReportOpts`: add `results?: string[];`, `history?: string;`,
     `now?: string;`.
   - In `abstention`, replace `schema: PREVIEW_SCHEMA, static: 'files',` with
     `schema: COVERAGE_SCHEMA,`.
   - In `buildOrAbstain`, replace the `runs` line and the `buildFromRoot` call
     with `return buildFromRoot(root, buildOptions(opts, deps));` (inside the
     existing `try`) and add:

     ```ts
     /** Paths the user named resolve against the working directory. */
     function buildOptions(opts: ReportOpts, deps: Deps): BuildOptions {
       const abs = (p: string): string => resolve(deps.cwd(), p);
       return {
         runs: (opts.runs ?? []).map(abs),
         results: (opts.results ?? []).map(abs),
         nowMs: nowOf(opts.now, deps),
         ...(opts.config === undefined ? {} : { config: opts.config }),
         ...(opts.history === undefined ? {} : { history: abs(opts.history) }),
       };
     }

     /** `--now`, so a report can be graded as of a fixed time (tests, replays). */
     function nowOf(now: string | undefined, deps: Deps): number {
       if (now === undefined) return Date.now();
       const ms = Date.parse(now);
       if (!Number.isNaN(ms)) return ms;
       deps.err(
         `coverage-map: --now must be an ISO date-time, e.g. 2026-12-22T00:00:00Z (got "${now}")`,
       );
       throw new CliExitError(2);
     }
     ```

   - In `buildCoverageMapCommand`: description
     `'Journeys x depths: is every journey covered at every depth?'`; report
     description

     ```text
     'Print the map: the headline, journeys x depths graded from results (covered, stale, skipped, waived, na, gap, unknown, excluded), deployables, endpoints, unplaced tests and template suggestions.'
     ```

     after `--runs` add:

     ```ts
         .option(
           '--results <files...>',
           'Vitest or Playwright JSON, or JUnit XML, reports to grade from, relative to the working directory unless absolute.',
         )
         .option(
           '--history <file>',
           'A canary history store (history-v2.jsonl) to read instead of test-results/reports/history-v2.jsonl under --root.',
         )
         .option(
           '--now <iso>',
           'Grade as of this time instead of now (each depth window is measured back from it).',
         )
     ```

     and change the `--json` help to
     `` `Print ${COVERAGE_SCHEMA} JSON instead of Markdown.` ``.
4. Run
   `cd ts && npx vitest run test/coverage-map-cli.test.ts test/coverage-map-render.test.ts`
   and `cd ts && npx tsc -p tsconfig.check.json --noEmit`; observe pass.
   `wc -l src/coverage-map/cli.ts`: about 255.
5. Commit protocol. Message:
   `feat(coverage-map): report reads --results, --history and --now; JSON is canary.coverage/1`

### Task 31: Retire the preview JSON

**Depends on:** Task 30 | **Files:** ts/src/coverage-map/report/denominator.ts,
ts/test/coverage-map-render.test.ts

1. In `ts/test/coverage-map-render.test.ts`:
   - Replace the import of `PREVIEW_SCHEMA, toJson` from
     `../src/coverage-map/report/denominator.js` with
     `import { COVERAGE_SCHEMA, toJson } from '../src/coverage-map/report/export.js';`.
   - In `carries the preview schema id and the denominators`, rename it
     `carries the schema id and the denominators`, replace
     `expect(json.schema).toBe(PREVIEW_SCHEMA); expect(json.static).toBe('files');`
     with
     `expect(json.schema).toBe(COVERAGE_SCHEMA); expect(json).not.toHaveProperty('static');`,
     and add `cellsGraded: 6,` and `unmappedEndpoints: null,` at the end of the
     expected `denominator` object.
   - Replace `does not claim an unmapped-endpoint count it did not grade` with:

     ```ts
     it('prints the unmapped-endpoint count as null: not graded until P3', () => {
       expect(
         (json.denominator as Record<string, unknown>).unmappedEndpoints,
       ).toBeNull();
     });
     ```

2. Run `cd ts && npx vitest run test/coverage-map-render.test.ts`; observe pass
   already (the tests now read `export.ts`); this step proves the tests no
   longer need the old export before it is removed.
3. In `ts/src/coverage-map/report/denominator.ts`: delete `PREVIEW_SCHEMA`, the
   `toJson` function, the `gateOutcome` import, and `DEPTHS` from the
   `../types.js` import (`import type { RunCounts } from '../types.js';`).
   Replace the module comment with:

   ```ts
   /**
    * The report's counts. Every denominator is computed here once, so the
    * Markdown header (render.ts) and `canary.coverage/1` (export.ts) print
    * the same numbers.
    */
   ```

4. Run `cd ts && npx vitest run test/coverage-map-*.test.ts` and
   `cd ts && npx tsc -p tsconfig.check.json --noEmit`; then
   `grep -rn "coverage-preview" ts/src ts/test docs README.md AGENTS.md`; expect
   matches only in `docs/` text that Task 36 rewrites and in CHANGELOG's P1
   entry (history, left as written).
5. Commit protocol. Message:
   `refactor(coverage-map): retire the canary.coverage-preview/0 JSON`

### Task 32: Abstain when the named result sources hold no results

**Depends on:** Task 30 | **Files:** ts/src/coverage-map/cli.ts,
ts/test/coverage-map-cli.test.ts, ts/test/gate-conformance.test.ts

A `--results` report that parsed but held zero results graded nothing from it.
Printing the map with exit 0 would read as "results considered". This is the
zero-denominator rule for the new input (T3).

1. In `ts/test/coverage-map-cli.test.ts` append inside the top-level `describe`:

   ```ts
   it('abstains (exit 3) when every named result source read cleanly with 0 rows (T3)', async () => {
     tmp = mkdtempSync(join(tmpdir(), 'cm-cli-'));
     const empty = join(tmp, 'vitest.json');
     writeFileSync(
       empty,
       JSON.stringify({ numTotalTests: 0, testResults: [] }),
     );
     const r = await report(['--root', FIXTURE, '--results', empty]);
     expect(r.code).toBe(EXIT_ABSTAINED);
     expect(r.out).toBe(
       `${SUMMARY}\nThe named result sources read 0 result rows (${empty}), so no cell was graded from them. First step: point --results at the report your test run wrote, or run the suite first.`,
     );
   });

   it('does not abstain when a named source could not be read: its cells read unknown (C6)', async () => {
     const r = await report(['--root', FIXTURE, '--results', 'missing.json']);
     expect(r.code).toBe(0);
   });
   ```

2. In `ts/test/gate-conformance.test.ts`, add after the two coverage-map rows:

   ```ts
     {
       // wildcat P2: a DIFFERENT zero. There is a deployable to map, so the
       // map is not empty, but the one named results file holds no results.
       // A printed map would read as "results considered".
       command: 'coverage-map report (named results file holds 0 results)',
       layer: 'engine',
       kind: 'gate',
       expect: 'exit3',
       forbid: ['# Coverage map'],
       run: (base) => {
         mkdirSync(join(base, 'apps', 'web'), { recursive: true });
         writeFileSync(join(base, 'apps', 'web', 'next.config.mjs'), 'export default {};\n', 'utf-8');
         writeFileSync(join(base, 'apps', 'web', 'package.json'), '{"name": "acme-web"}', 'utf-8');
         const empty = join(base, 'vitest.json');
         writeFileSync(empty, '{"numTotalTests": 0, "testResults": []}', 'utf-8');
         return invokeCanary(['coverage-map', 'report', '--root', base, '--results', empty]);
       },
     },
   ```

   (add `mkdirSync` to the file's `node:fs` import if it is not there).

3. Run `cd ts && npx vitest run test/coverage-map-cli.test.ts`; observe the
   first new test fail (exit 0, the map printed). Run
   `cd ts && npm run build && npx vitest run test/gate-conformance.test.ts`;
   observe the new row fail the same way.
4. In `ts/src/coverage-map/cli.ts`:
   - Add to the exit-3 paragraph of the module comment: "Also when `--results`
     or `--history` named sources and every one read cleanly with 0 result rows:
     nothing was graded from them."
   - Add after `nothingToMap`:

     ```ts
     /**
      * Named result sources that all read cleanly with 0 rows graded nothing
      * (T3). A source that failed is not this case: its cells read
      * `unknown` and name it (criterion 6).
      */
     function noResults(map: NonNullable<BuildResult['map']>): Why | null {
       const named = map.grading.results.sources.filter((s) => s.named);
       if (
         named.length === 0 ||
         named.some((s) => s.error !== null || s.rows > 0)
       )
         return null;
       return {
         reason: `The named result sources read 0 result rows (${named.map((s) => s.path).join(', ')}), so no cell was graded from them`,
         firstStep:
           'point --results at the report your test run wrote, or run the suite first',
       };
     }
     ```

   - In `runReport`, after `if (abstained !== null) throw abstained;` add:

     ```ts
     const empty = noResults(built.map);
     // checked 0: gateOutcome always abstains on zero, so this is never null.
     if (empty !== null) throw abstention(0, empty, d, opts, deps)!;
     ```

5. Run `cd ts && npx vitest run test/coverage-map-cli.test.ts` and
   `cd ts && npm run build && npx vitest run test/gate-conformance.test.ts`;
   observe pass. Confirm the conformance denominator moved by exactly one: the
   suite's row count printed by vitest is one higher than before.
6. Commit protocol. Message:
   `feat(coverage-map): abstain when named result sources hold no results`

### Task 33: The acceptance fixture, end to end (criteria 2, 5, 6, 7, 15)

**Depends on:** Tasks 30, 31, 32 | **Files:**
ts/test/fixtures/coverage-map/monorepo-graded/vitest.json,
ts/test/coverage-map-graded-e2e.test.ts

[checkpoint:human-verify] After step 3, show the human the Markdown printed for
the fixture (the command in step 4) and wait for confirmation that the headline,
the grid and the grading counts read correctly.

1. Create `ts/test/fixtures/coverage-map/monorepo-graded/vitest.json`
   (`startTime` 1797760800000 is 2026-12-20T10:00:00Z; relative paths resolve
   against `--root`):

   ```json
   {
     "numTotalTests": 2,
     "numPassedTests": 1,
     "numFailedTests": 1,
     "startTime": 1797760800000,
     "testResults": [
       {
         "name": "console/admin/app/utils/format.test.js",
         "assertionResults": [
           {
             "fullName": "formats points with a thousands separator",
             "title": "formats points with a thousands separator",
             "status": "passed",
             "duration": 2
           }
         ]
       },
       {
         "name": "apps/web/lib/points.test.ts",
         "assertionResults": [
           {
             "fullName": "addPoints adds to the balance",
             "title": "adds to the balance",
             "status": "failed",
             "duration": 3,
             "failureMessages": ["expected 3 to be 4"]
           }
         ]
       }
     ]
   }
   ```

2. Create `ts/test/coverage-map-graded-e2e.test.ts`:

   ```ts
   import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
   import { tmpdir } from 'node:os';
   import { dirname, join } from 'node:path';
   import { fileURLToPath } from 'node:url';
   import { afterEach, describe, expect, it } from 'vitest';

   import { CliExitError } from '../src/cli-common.js';
   import { buildCoverageMapCommand } from '../src/coverage-map/cli.js';

   const FIXTURES = join(
     dirname(fileURLToPath(import.meta.url)),
     'fixtures',
     'coverage-map',
   );
   const ROOT = join(FIXTURES, 'monorepo');
   const GRADED = join(FIXTURES, 'monorepo-graded');
   const CONFIG = join(GRADED, 'coverage.json');
   const VITEST = join(GRADED, 'vitest.json');
   const ISSUE = 'https://github.com/acme/app/issues/123';
   const NOW = ['--now', '2026-12-22T00:00:00Z'];
   const tmps: string[] = [];
   afterEach(() => {
     for (const t of tmps.splice(0))
       rmSync(t, { recursive: true, force: true });
   });
   const tmpDir = (): string => {
     const t = mkdtempSync(join(tmpdir(), 'cm-e2e-'));
     tmps.push(t);
     return t;
   };

   async function report(
     args: string[],
   ): Promise<{ code: number; out: string; err: string }> {
     const out: string[] = [];
     const err: string[] = [];
     const cmd = buildCoverageMapCommand({
       out: (s) => out.push(s),
       err: (s) => err.push(s),
       cwd: () => ROOT,
     });
     let code = 0;
     try {
       await cmd.parseAsync(['report', '--root', ROOT, ...args], {
         from: 'user',
       });
     } catch (e) {
       if (!(e instanceof CliExitError)) throw e;
       code = e.code;
     }
     return { code, out: out.join('\n'), err: err.join('\n') };
   }

   type Cells = Record<string, Record<string, unknown>>;
   async function cells(args: string[]): Promise<Record<string, Cells>> {
     const r = await report([...args, '--json']);
     const json = JSON.parse(r.out) as {
       journeys: { id: string; cells: Cells }[];
     };
     return Object.fromEntries(json.journeys.map((j) => [j.id, j.cells]));
   }

   /** The graded config with extra keys, written to a temp file. */
   function config(extra: Record<string, unknown>): string {
     const base = JSON.parse(readFileSync(CONFIG, 'utf-8')) as Record<
       string,
       unknown
     >;
     const path = join(tmpDir(), 'coverage.json');
     writeFileSync(path, JSON.stringify({ ...base, ...extra }));
     return path;
   }

   const GRADE = ['--config', CONFIG, '--results', VITEST, ...NOW];

   describe('coverage-map report on the graded fixture (wildcat P2)', () => {
     it('C2: ui_e2e is gap and the headline prints both numbers', async () => {
       const r = await report(GRADE);
       expect(r.code).toBe(0);
       expect(r.out).toContain(
         '**0 of 2 journeys covered at every depth** (0 of 2 at every automated depth, manual left out)',
       );
       expect(r.out).toMatch(
         /\| admin-member-lookup \| covered \(1 fresh\) · files \(1\) \| gap \| gap \| unknown \(no catalog adapter\) \| gap \| gap \|/,
       );
     });

     it('C2: ui_e2e reads waived (issue) once a waiver is declared', async () => {
       const waivers = ['api', 'ui_e2e', 'manual', 'perf', 'a11y'].map(
         (depth) => ({
           journey: 'admin-member-lookup',
           depth,
           reason: 'Staff login needs an SSO broker not yet in test',
           issue: ISSUE,
         }),
       );
       const r = await report([
         '--config',
         config({ waivers }),
         '--results',
         VITEST,
         ...NOW,
       ]);
       expect(r.out).toContain(`waived (${ISSUE})`);
       expect(r.out).toContain('**1 of 2 journeys covered at every depth**');
     });

     it('C5: a failing result keeps the cell covered with a failure marker; every cell carries four counts', async () => {
       const c = await cells(GRADE);
       expect(c['member-points']?.unit).toMatchObject({
         state: 'covered',
         marker: 'failure',
         tests: 1,
         fresh: 1,
         failing: 1,
         blocked: 0,
       });
       for (const cell of Object.values(c).flatMap((j) => Object.values(j)))
         expect(Object.keys(cell)).toEqual(
           expect.arrayContaining(['tests', 'fresh', 'failing', 'blocked']),
         );
     });

     it('C5: a cell whose results all skipped reads skipped', async () => {
       const skipped = join(tmpDir(), 'vitest.json');
       const all = JSON.parse(readFileSync(VITEST, 'utf-8')) as {
         testResults: { assertionResults: { status: string }[] }[];
       };
       for (const f of all.testResults)
         for (const a of f.assertionResults) a.status = 'skipped';
       writeFileSync(skipped, JSON.stringify(all));
       const c = await cells([
         '--config',
         CONFIG,
         '--results',
         skipped,
         ...NOW,
       ]);
       expect(c['admin-member-lookup']?.unit).toMatchObject({
         state: 'skipped',
         fresh: 0,
       });
     });

     it('C6: past its window a depth reads stale with its last run', async () => {
       const c = await cells([
         '--config',
         CONFIG,
         '--results',
         VITEST,
         '--now',
         '2027-01-10T00:00:00Z',
       ]);
       expect(c['admin-member-lookup']?.unit).toMatchObject({
         state: 'stale',
         lastRun: '2026-12-20',
       });
     });

     it('C6: a source that cannot be read makes the cell unknown and names it', async () => {
       const missing = join(GRADED, 'no-such-report.json');
       const c = await cells([
         '--config',
         CONFIG,
         '--results',
         missing,
         ...NOW,
       ]);
       expect(c['admin-member-lookup']?.unit).toMatchObject({
         state: 'unknown',
         source: `results not read: ${missing} (not found)`,
       });
     });

     it('C7: na only for ui:false; a waiver without an issue fails validation', async () => {
       const noUi = config({
         journeys: [
           {
             id: 'admin-member-lookup',
             ui: false,
             deployables: ['console/admin'],
           },
         ],
       });
       const c = await cells(['--config', noUi, '--results', VITEST, ...NOW]);
       expect([
         c['admin-member-lookup']?.ui_e2e?.state,
         c['admin-member-lookup']?.a11y?.state,
       ]).toEqual(['na', 'na']);
       expect(c['admin-member-lookup']?.api?.state).toBe('gap');
       const bad = config({
         waivers: [
           { journey: 'admin-member-lookup', depth: 'ui_e2e', reason: 'SSO' },
         ],
       });
       const r = await report(['--config', bad, ...NOW]);
       expect(r.code).toBe(2);
       expect(r.err).toContain('waivers[0]: "issue" required');
     });

     it('C15: manual reads unknown (no catalog adapter), never gap', async () => {
       const c = await cells(GRADE);
       for (const j of Object.values(c))
         expect(j.manual).toMatchObject({
           state: 'unknown',
           source: 'no catalog adapter',
         });
     });
   });
   ```

3. Run `cd ts && npx vitest run test/coverage-map-graded-e2e.test.ts`; observe
   pass (every unit it exercises already exists; this task adds the acceptance
   proof). To show this test can fail, change `"status": "failed"` to `"passed"`
   in `vitest.json`, rerun, and watch the C5 test fail; then revert.
4. Show the human:

   ```text
   cd ts && npx tsx src/cli.ts coverage-map report --root test/fixtures/coverage-map/monorepo --config test/fixtures/coverage-map/monorepo-graded/coverage.json --results test/fixtures/coverage-map/monorepo-graded/vitest.json --now 2026-12-22T00:00:00Z
   ```

   (if `tsx` is not available, `npm run build` then `node bin/canary.js ...`
   with the same arguments).

5. Commit protocol. Message:
   `test(coverage-map): acceptance fixture for grading (criteria 2, 5, 6, 7, 15)`

### Task 34: Tier-0 guard over the transitive import closure (criterion 15)

**Depends on:** Task 33 | **Files:** ts/test/coverage-map-tier0.test.ts |
**Category:** nfr

The P1 guard scans only `ts/src/coverage-map/`. From Task 12 on, the report path
also runs `history/` and `util/` code, so the guard must follow the imports.
Measured on the P1 tree plus the history modules P2 imports, the closure is 47
modules; it reads `process.env` in exactly two places
(`coverage-map/inputs/tree.ts`, `util/redact.ts`) and reaches no store but
`history/ndjson-store.ts`.

1. Replace the module comment in `ts/test/coverage-map-tier0.test.ts` with:

   ```ts
   /**
    * coverage-map is Tier-0 (wildcat CLI section, criterion 15): no model
    * import, no network, no secrets. Two scans: every module under
    * ts/src/coverage-map/ directly, and the whole runtime import closure from
    * coverage-map/cli.ts, which since P2 runs history/ and util/ code too.
    * Type-only imports are skipped: they are erased and run nothing.
    */
   ```

   Add `existsSync` to the `node:fs` import and `resolve` to the `node:path`
   import, then append after the existing `describe`:

   ```ts
   const SRC = join(DIR, '..');
   /** A runtime import or re-export; `import type` / `export type` are erased. */
   const RUNTIME =
     /^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\bfrom\s+)?['"]([^'"]+)['"]/gm;
   const DYNAMIC = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

   /** Every module reachable at runtime from `entry`, relative to ts/src. */
   function closure(entry: string): {
     files: Map<string, string>;
     externals: Set<string>;
     unresolved: string[];
   } {
     const files = new Map<string, string>();
     const externals = new Set<string>();
     const unresolved: string[] = [];
     const queue = [join(SRC, entry)];
     for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
       const rel = file.slice(SRC.length + 1).replaceAll('\\', '/');
       if (files.has(rel)) continue;
       const text = readFileSync(file, 'utf-8');
       files.set(rel, text);
       for (const m of [...text.matchAll(RUNTIME), ...text.matchAll(DYNAMIC)]) {
         const spec = m[1] ?? '';
         if (!spec.startsWith('.')) {
           externals.add(spec);
           continue;
         }
         const next = resolve(dirname(file), spec).replace(/\.js$/, '.ts');
         if (existsSync(next)) queue.push(next);
         else unresolved.push(`${rel} -> ${spec}`);
       }
     }
     return { files, externals, unresolved };
   }

   /** The only modules in the closure allowed to read the environment, and why. */
   const ENV_READERS: Readonly<Record<string, string>> = {
     'coverage-map/inputs/tree.ts': 'drops GIT_* before running git',
     'util/redact.ts':
       'redacts env values out of failure text; reads no secret it needs',
   };

   describe('the coverage-map report closure is Tier-0 (criterion 15)', () => {
     const c = closure('coverage-map/cli.ts');
     const paths = [...c.files.keys()].sort();

     it('walks a non-zero closure that includes the P2 readers', () => {
       expect(c.unresolved).toEqual([]);
       expect(paths.length).toBeGreaterThanOrEqual(55);
       expect(paths).toEqual(
         expect.arrayContaining([
           'coverage-map/ci/wired.ts',
           'coverage-map/results/collect.ts',
           'history/run-recorder.ts',
           'history/ndjson-store.ts',
         ]),
       );
     });

     it('imports no model SDK and no network module anywhere in the closure', () => {
       const bad = [...c.externals].filter((s) =>
         [...MODEL, ...NETWORK].some((re) => re.test(s)),
       );
       expect(bad).toEqual([]);
     });

     it('calls no global fetch anywhere in the closure', () => {
       expect(
         paths.filter((p) => /\bfetch\s*\(/.test(c.files.get(p) ?? '')),
       ).toEqual([]);
     });

     it('never reaches the remote history store or its secret', () => {
       expect(paths.filter((p) => /(^|\/)store\.ts$|supabase/.test(p))).toEqual(
         [],
       );
       expect(
         paths.filter((p) =>
           (c.files.get(p) ?? '').includes('CANARY_HISTORY_DB_URL'),
         ),
       ).toEqual([]);
     });

     it('reads the environment only in the listed modules', () => {
       expect(
         paths.filter((p) => /process\.env/.test(c.files.get(p) ?? '')),
       ).toEqual(Object.keys(ENV_READERS).sort());
     });
   });
   ```

   Also raise the P1 direct-scan floor in `scans a non-zero set of modules` from
   `17` to `33` (P1's 17 plus the 16 modules P2 adds under
   `ts/src/coverage-map/`). VERIFY at execution: the floor is the actual count
   of `.ts` files under `ts/src/coverage-map/` after Task 33.

2. Run `cd ts && npx vitest run test/coverage-map-tier0.test.ts`; observe pass.
   If `reads the environment only in the listed modules` lists a module that is
   not in `ENV_READERS`, stop: **[checkpoint:decision]** show the human the
   module and the line, with option A (cut the import so the closure does not
   reach it) and option B (add it to `ENV_READERS` with a reason, only if it
   reads no secret). Recommend A.
3. Prove the guard bites: add `import '../../history/store.js';` as the last
   import of `ts/src/coverage-map/results/history.ts`, rerun the test file, and
   watch `never reaches the remote history store or its secret` fail. Revert
   with `git checkout -- ts/src/coverage-map/results/history.ts` and rerun:
   pass.
4. Commit protocol. Message:

   ```text
   test(coverage-map): Tier-0 guard walks the report's whole import closure (criterion 15)
   ```

### Task 35: ADR 0056: one depth vocabulary; a cell measures coverage, not health

**Depends on:** Task 33 | **Files:**
docs/knowledge/decisions/0056-one-depth-vocabulary-coverage-not-health.md,
docs/knowledge/decisions/README.md | **Category:** integration

1. Create
   `docs/knowledge/decisions/0056-one-depth-vocabulary-coverage-not-health.md`
   (frontmatter and header in the 0055 file's shape):

   ```markdown
   ---
   number: 0056
   title: One depth vocabulary; a cell measures coverage, not health
   date: 2026-12-22
   status: accepted
   tier: large
   source: https://github.com/bop-clocktower/canary/issues/1857
   ---

   <!-- markdownlint-disable-file MD025 -->

   # ADR 0056 — One depth vocabulary; a cell measures coverage, not health

   **Status:** accepted **Date:** 2026-12-22 **Deciders:** the maintainer,
   approving the wildcat spec (`docs/changes/wildcat/proposal.md`, D2 and D3)
   and its P2 plan **Related:** #1857, #1988; ADR 0052 (the suite says what it
   covers); ADR 0029 (the history join key)

   ## Context

   `canary coverage-map` answers "is every journey covered at every depth?". Two
   questions decide what that answer means. Which depths are there, and who
   names them? And what does a cell say when its tests ran and failed?

   ## Decision

   1. **One depth vocabulary (D2).** Every journey is graded at six depths in
      two groups: works (`unit`, `api`, `ui_e2e`, `manual`) and member
      experience (`perf`, `a11y`). A suite's own levels map onto them through
      aliases (`integration` and `contract` read `api`, `e2e` reads `ui_e2e`).
      No per-kind profiles.
   2. **A cell measures coverage, not health (D3).** Its state says whether a
      test at that depth ran inside the window: `covered`, `stale`, `skipped`,
      `waived`, `na`, `gap`, `unknown` (a source could not be read, named in the
      cell) and `excluded`. A failing result keeps the cell `covered` and adds a
      failure marker (`slo-breach` for `perf`). A journey is covered at every
      depth when each applicable depth is `covered` or `waived`.
   3. **Counts are test files.** `tests`, `fresh`, `failing` and `blocked` count
      test files; a file is failing when any row of its newest in-window run
      failed.
   4. **Test files with no result read are `unknown`, not `gap`.** `gap` is
      "nothing at all".
   5. **`wired` is a stated proxy.** A cell is `wired` when a GitHub Actions job
      on `pull_request`, `push` or `schedule` runs a command, directly or
      through package scripts, whose runner family matches the test file's and
      whose scope holds it. Runner include and exclude globs are not read; a
      step that `uses:` an action is not read. Another CI system, a reusable
      workflow or a workflow that does not parse makes a non-wired cell's static
      level `unknown` and names the file.
   6. **Results are read locally.** `--runs`, `--results` (Vitest and Playwright
      JSON, JUnit XML, through the history readers) and the local history store.
      The remote store is never read: it needs a secret, and the report is
      Tier-0.

   ## Consequences

   - A red suite never hides a gap, and a gap never hides behind a red cell.
   - Without a catalog adapter, `manual` reads `unknown`, so the six-depth
     headline is 0 until `manual` is waived or an adapter lands (P6). The report
     prints a second number that leaves `manual` out.
   - `wired` can over-claim when a runner's own config excludes a file under its
     scope, and under-claim when a job runs tests through an action. P3 measures
     how often on the first consumer before relying on it.
   - `canary.coverage/1` replaces the P1 preview JSON. Counts not graded yet
     print `null`, never 0.
   ```

2. In `docs/knowledge/decisions/README.md`, add a row after 0055:

   ```text
   | [0056](0056-one-depth-vocabulary-coverage-not-health.md) | One depth vocabulary; a cell measures coverage, not health | accepted |
   ```

   then `npx prettier --write docs/knowledge/decisions/README.md` to align it.

3. Run
   `cd ts && npx vitest run test/adr-index.test.ts test/adr-ingestable.test.ts`
   and

   ```text
   npx --yes markdownlint-cli@0.50.1 docs/knowledge/decisions/0056-one-depth-vocabulary-coverage-not-health.md docs/knowledge/decisions/README.md
   ```

   observe pass.

4. Commit protocol. Message:
   `docs(adr): 0056 one depth vocabulary; a cell measures coverage, not health`

### Task 36: The guide covers grading

**Depends on:** Task 33 | **Files:** docs/guides/coverage-map.md | **Category:**
integration

1. In `docs/guides/coverage-map.md`:
   - Intro: replace "This guide covers phase 1: ... arrive in later phases."
     with: "This guide covers phases 1 and 2: discovery, journeys, and the
     report graded from test results. The PR ratchet (`baseline`, `check`) and
     gap hand-off arrive in later phases. A cell measures coverage, not health:
     whether a test at that depth ran, not whether it passed
     (`[ADR 0056](../knowledge/decisions/0056-one-depth-vocabulary-coverage-not-health.md)`)."
   - `## Run it` code block: add
     `canary coverage-map report --results test-results/vitest.json test-results/junit.xml`
     and `canary coverage-map report --now 2026-12-22T00:00:00Z`.
   - After the exit-code paragraph add: "Exit 2 also names a waiver that lacks
     `reason` or `issue`, names no journey, waives an `na` cell or an excluded
     journey, a bad `window`, and a `--now` that is not a date-time. Exit 3 also
     covers `--results` or `--history` naming sources that all read cleanly with
     0 results: nothing was graded from them."
   - Change "(`schema`, `static`, `"checked": 0`," to "(`schema`,
     `"checked": 0`,".
   - Paths paragraph: "A relative `--root`, `--runs`, `--results` and
     `--history` resolve against the working directory".
   - Add `## Results and grading` before `## Reading the report`:

     ```markdown
     ## Results and grading

     - **Results** come from `--runs` (`canary.run/1`; status and the run's
       `started_at`), `--results` (Vitest or Playwright JSON, JUnit XML, read by
       the same readers as `canary history record`), and the local history store
       `test-results/reports/history-v2.jsonl` (or `--history <file>`). The
       remote store is never read. A report with no start time is dated by the
       file's modification time. A path that cannot be made relative to the root
       is counted as unjoinable.
     - **Cell states:** `covered` (a result ran inside the window; pass, fail or
       blocked), `stale` (it ran, not inside the window), `skipped` (results
       exist, none ran), `waived` (a manifest waiver), `na` (`ui_e2e` and `a11y`
       on a `ui: false` journey), `gap` (no test file), `unknown` (named in the
       cell: a result source that could not be read, test files with no result,
       or `manual` with no catalog adapter) and `excluded`.
     - **A failure is a marker:** `covered + failure (1 fresh, 1 failing)`
       (`slo-breach` for `perf`). Each cell counts test files: `tests`, `fresh`,
       `failing`, `blocked`.
     - **Window:** 14 days per depth; set `"window": { "manual": "30d" }` in the
       manifest. `--now` grades as of a fixed time.
     - **Waivers:** `"waivers": [{ "journey", "depth", "reason", "issue" }]`. A
       waived cell counts toward "every depth" and shows its issue. A waiver on
       a cell that is covered anyway is listed so it can be removed.
     - **Static level:** `files` when test files exist; `wired` when a GitHub
       Actions job on `pull_request`, `push` or `schedule` runs them (directly
       or through `npm`/`pnpm`/`yarn`/`turbo`/`nx`/`lerna` scripts); `unknown`
       when another CI system, a reusable workflow or a workflow that does not
       parse might. Runner include and exclude globs are not read.
     - **Headline:** `N of M journeys covered at every depth`, then the same
       count leaving `manual` out. With no live journey it abstains; it never
       reads `0 of 0`.
     ```

   - Deployables bullet in `## What it reads`: add "A `package.json` with no
     `name` inside another package is folded into it (#1988). `vendor` and
     `third_party` are skipped only at the root or directly under a package
     root."
   - `## Reading the report`: replace the "A cell reads `files (n)` ..." bullet
     with: "The report opens with the headline, then every count, then the
     grading counts: cells graded (live journeys x applicable depths), result
     rows (from `--runs` and from each source, on placed test files,
     unjoinable), sources read and unreadable, CI workflows, jobs, off-trigger
     jobs, unreadable configs and wired test files, and the window per depth. A
     cell reads its state, then its static level and test-file count:
     `stale (last run 2026-12-01) · files (2)`."
   - Replace the last paragraph (`--json` prints `canary.coverage-preview/0`
     ...) with: "`--json` prints `canary.coverage/1`: the headline, the graded
     cells (each with `tests`, `fresh`, `failing`, `blocked`), the grading
     counts, `gaps`, the commit, and every list above. `unmappedEndpoints` and
     each gap's `suggestion` are `null` until later phases grade them."
2. Run `npx --yes markdownlint-cli@0.50.1 docs/guides/coverage-map.md` and
   `node scripts/check_doc_fences.mjs`; observe pass.
   `grep -n "coverage-preview\|static level: files" docs/guides/coverage-map.md`
   finds nothing.
3. Commit protocol. Message:
   `docs(coverage-map): guide covers results, cell states, wired and the headline`

### Task 37: README, AGENTS.md and CHANGELOG wording

**Depends on:** Task 36 | **Files:** README.md, AGENTS.md, CHANGELOG.md |
**Category:** integration

1. README.md:
   - In `## 🚀 Features`, after the Test Intelligence bullet:

     ```markdown
     - **Coverage map:** is every journey covered at every depth (unit, api,
       ui_e2e, manual, perf, a11y)? `canary coverage-map report` grades
       coverage, not health: a failing test keeps its cell covered and marks it.
       Its discovery lists every deployable in the tree, unlike the backlog view
       of `canary-critical-areas`, which ranks what to test next.
     ```

   - Replace the `canary coverage-map report` table row (line ~282) with
     `| \`canary coverage-map report\` | CLI, deterministic — every journey x
     depth graded from test results (covered, stale, skipped, waived, gap,
     unknown); lists unmapped deployables. |` and let Prettier align it.
2. AGENTS.md, under `### Naming and capability vocabulary`, after the
   `#### canary-* names` subsection:

   ```markdown
   #### `coverage-map`: coverage, not health

   `canary coverage-map` asks whether every journey is covered at every depth. A
   cell measures coverage, not health: `covered` means a test at that depth ran
   inside the window, and a failing test adds a marker instead of changing the
   state (ADR 0056). Health (pass rate, flakiness) belongs to `canary history`
   and `canary-flake-hunter`. Its deployable discovery is the full inventory of
   the tree; `canary-critical-areas` is the backlog view that ranks where to
   test next. Do not describe either as the other.
   ```

3. CHANGELOG.md, `## [Unreleased]` `### Added`, after the P1 entry:

   ```markdown
   - **`canary coverage-map report` grades each cell from test results (#1857,
     wildcat phase 2, ADR 0056).** Results come from `--runs`, `--results`
     (Vitest and Playwright JSON, JUnit XML) and the local history store. A cell
     reads `covered`, `stale`, `skipped`, `waived`, `na`, `gap`, `unknown` or
     `excluded`; a failure is a marker on a covered cell. The static level reads
     `wired` when a GitHub Actions job runs the tests. The report leads with "N
     of M journeys covered at every depth", abstains instead of printing 0 of 0,
     and exits 3 when the named result files held no results. Manifest `waivers`
     and `window` are read and checked. `--json` now prints `canary.coverage/1`,
     which replaces `canary.coverage-preview/0`.
   ```

4. Run `npx prettier --write README.md AGENTS.md CHANGELOG.md`, then

   ```text
   cd ts && npx vitest run test/changelog-hygiene.test.ts test/changelog-entry-check.test.ts test/harness-config-doc-claims.test.ts
   ```

   `cd ts && npm run format:check` and
   `npx --yes markdownlint-cli@0.50.1 README.md AGENTS.md CHANGELOG.md`; observe
   pass.

5. Commit protocol. Message:
   `docs: coverage map grades coverage, not health (README, AGENTS, CHANGELOG)`

### Task 38: Pointers from canary-critical-areas and canary-ci-ready

**Depends on:** Task 36 | **Files:**
agents/skills/claude-code/canary-critical-areas/SKILL.md,
agents/skills/claude-code/canary-ci-ready/SKILL.md | **Category:** integration

1. In `canary-critical-areas/SKILL.md`, at the end of `## When to Use` (blank
   line before, like the others):

   ```markdown
   - Not for "is every journey covered at every depth?": that is
     `canary coverage-map report` (`docs/guides/coverage-map.md`), which lists
     every deployable; this skill ranks the backlog.
   ```

2. In `canary-ci-ready/SKILL.md`, at the end of `## When to Use`:

   ```markdown
   - To see which test files a CI job actually runs, per journey and depth: the
     `wired` level of `canary coverage-map report`
     (`docs/guides/coverage-map.md`).
   ```

3. Run

   ```text
   cd ts && npx vitest run test/skill-surfaces.test.ts test/skill-packaging.test.ts test/plugin-skills.test.ts
   ```

   and markdownlint on both files; observe pass. VERIFY at execution: if a
   packaging test compares copied plugin skills, regenerate them as its failure
   message says, in this commit.

4. Commit protocol. Message:
   `docs(skills): point critical-areas and ci-ready at coverage-map`

### Task 39: Record the local ratchet replay in learnings

**Depends on:** none | **Files:** .harness/learnings.md | **Category:**
integration

1. Append (wrapped at 80 columns):

   ```markdown
   ## 2026-12-22 — Replay CI's blocking ratchets locally before a PR (wildcat P2)

   - [skill:harness-execution] [outcome:gotcha] Before opening a PR, replay the
     blocking ratchets the way CI runs them, in clean detached worktrees of the
     merge base and the branch head: `scripts/entropy-ratchet.mjs` over
     `harness cleanup --findings-json`, `scripts/perf-ratchet.mjs` with
     `--report-root`, `--base-report-root`, `--base-report` and
     `--base-baseline`, and `harness check-arch --json` read by
     `scripts/arch-verdict.mjs`. A working tree with untracked files or build
     output counts findings CI never sees.
   - [skill:harness-execution] [outcome:gotcha] Re-measure after every merge of
     main. A PR that lands first can move the arch floor (module-size, coupling)
     under you, so a number measured before the merge is stale.
   ```

2. Run `cd ts && npx vitest run test/learnings-wrap.test.ts` and
   `npx --yes markdownlint-cli@0.50.1 .harness/learnings.md`; observe pass.
3. Commit protocol. Message:
   `docs(learnings): replay CI's blocking ratchets locally before a PR`

### Task 40: Replay CI's ratchets and the final gates

**Depends on:** Tasks 1-39 | **Files:** none expected; MAYBE
.harness/arch/allowances/feat-1857-coverage-map-p2.json | **Category:** nfr

[checkpoint:decision] if step 6 shows module-size growth (expected) or any other
arch category up.

The perf ratchet has 0 headroom (201 of 201). Coupling, complexity and
function-length findings block. Every new finding is fixed in code; an allowance
is a last resort that needs the human.

1. Fetch and merge the latest `main`; resolve conflicts; rerun
   `cd ts && npx vitest run test/coverage-map-*.test.ts`.
2. Make the two trees, from the repo root (siblings of `<worktree>`):

   ```bash
   git fetch origin main
   BASE=$(git merge-base HEAD origin/main)
   git worktree add --detach ../canary-p2-base "$BASE"
   git worktree add --detach ../canary-p2-head HEAD
   mise exec -- harness --version   # must print 14.1.1, the CI pin's line
   ```

3. Entropy:

   ```bash
   (cd ../canary-p2-base && mise exec -- harness cleanup --findings-json > entropy-report.txt || true)
   (cd ../canary-p2-head && mise exec -- harness cleanup --findings-json > entropy-report.txt || true)
   (cd ../canary-p2-head && node scripts/entropy-ratchet.mjs --report entropy-report.txt --cli-version 14.1.1 --base-report ../canary-p2-base/entropy-report.txt --base-baseline ../canary-p2-base/.harness/entropy-baseline.json)
   ```

   Expect `+0` against the base (100). A new finding is almost always a dead
   export or a duplicate block: fix it in code, never in the baseline. VERIFY at
   execution: flag names against `harness-quality.yml` lines 260-290.

4. Perf:

   ```bash
   (cd ../canary-p2-base && mise exec -- harness check-perf > perf-report.txt || true)
   (cd ../canary-p2-head && mise exec -- harness check-perf > perf-report.txt || true)
   (cd ../canary-p2-head && node scripts/perf-ratchet.mjs --report perf-report.txt --cli-version 14.1.1 --report-root "$PWD" --base-report-root ../canary-p2-base --base-report ../canary-p2-base/perf-report.txt --base-baseline ../canary-p2-base/.harness/perf-baseline.json)
   ```

   Expect no new `(file, rule, subject)`. The three coupling findings P1 carries
   (`map.ts`, `cli.ts`, `build.ts`) are existing identities. Any new one: fix it
   in code using the Design rules table, then rerun 3 and 4.

5. Arch:

   ```bash
   (cd ../canary-p2-head && mise exec -- harness check-arch --json > arch-report.json || true)
   (cd ../canary-p2-head && node scripts/arch-verdict.mjs arch-report.json; echo "verdict exit $?")
   ```

   Exit 0 is clean; 1 a new violation; 3 means it could not classify, which is a
   finding, not a pass. Module directories stay under 12 files and 1800 lines
   (`inputs/` is closest, about 1630 after P2).

6. If the verdict reports only module-size growth (expected: about 2400 lines),
   stop and show the human the measured base and head numbers, with option A (an
   allowance `.harness/arch/allowances/feat-1857-coverage-map-p2.json` in the P1
   file's shape) and option B (split this PR at the D/E boundary). Recommend A;
   write the file only after the human approves it, then rerun step 5. Any other
   category up: fix it in code.
7. The four gates, in `ts/`: `npm run build`, `npm run typecheck`,
   `npm run format:check`, `npm test` (vitest with coverage thresholds); from
   the repo root: markdownlint as `docs-lint.yml` runs it,
   `node scripts/check_doc_fences.mjs`, `harness validate`,
   `harness check-deps`. A failure unrelated to this branch gets a GitHub issue,
   not a skip.
8. Leak scan: `node scripts/check_removed_symbols.mjs`; the last line must be
   `check_removed_symbols: clean`.
9. Remove the temporary trees and confirm:
   `git worktree remove ../canary-p2-base`,
   `git worktree remove ../canary-p2-head`, `git worktree prune`,
   `git worktree list`.
10. If step 6 added the allowance, commit it alone. Message:
    `chore(arch): allowance for coverage-map P2 module-size growth`

## Decisions (open; recommendation first)

| #   | Question                           | A (recommended)                                                                                                                | B                                                         |
| --- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| 1   | Headline while `manual` is unknown | Keep the six-depth headline (D3) and print a second number leaving `manual` out                                                | Leave `manual` out of the headline until P6               |
| 2   | Unit of `tests` / `fresh`          | Test files (P1's unit; joins on `test_file`)                                                                                   | Test cases (needs a stable case key per reader)           |
| 3   | Test files, no result read         | `unknown (no result read for its N test file(s))`                                                                              | `gap`                                                     |
| 4   | Zero live journeys                 | Headline abstains in-band (null counts); exit 0 while deployables are mapped; exit 3 when named result sources all read 0 rows | Exit 3 whenever there are 0 journeys (breaks criterion 1) |
| 5   | Result readers                     | Reuse `ts/src/history/` readers through a new `history` layer edge                                                             | Slim copies inside `coverage-map/`                        |
| 6   | History store                      | Local NDJSON only                                                                                                              | Also read `CANARY_HISTORY_DB_URL` (breaks Tier-0)         |
| 7   | `wired`                            | The stated proxy (family plus scope); revisit with P3's first consumer                                                         | Read runner include and exclude globs now                 |
| 8   | Module-size growth                 | A human-approved arch allowance, measured like P1's                                                                            | Split this PR at the D/E boundary                         |

## Out of scope (later phases)

- `baseline`, `check`, the PR gate and the `lowered` list (P3).
- Repo shapes and cross-repo `links` (P4); `links` stays tolerated, not read.
- `gaps` command, suggestions and hand-off (P5); `gaps[].suggestion` is `null`.
- Catalog adapters and `blocked` results (P6); `manual` stays `unknown`.
- `local` and `deployed` tags (need a base URL no P2 input carries).
- Endpoint reachability; `unmappedEndpoints` stays `null`.
