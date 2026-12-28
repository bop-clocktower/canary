# Zero-denominator audit of canary's checks

This audit reads code and runs probes. It changes no code. It looks for every
check, gate, skill CLI, CLI command, MCP tool, hook and CI workflow step that
reports a pass on zero items examined. A pass here means exit 0, `ok`, `clean`,
`✓` or `0 findings`. Under
[ADR 0009](../../knowledge/decisions/0009-exit-3-reserved-for-abstained.md), a
zero denominator is an abstention: a gate must exit 3, and an advisory command
must say ABSTAINED.

Measured on canary `origin/main` at `033873ed` on 2026-12-21, with Node 22.23.2
and harness CLI 14.1.1. The surface inventory starts from
[the #1913 feature map](../1913-feature-skill-map/report.md). Every CLI entry
was re-read from `canary --help` on a fresh build. Paths are relative to the
repo root.

## Summary

- I enumerated **200 surfaces** across 6 classes and classified all of them.
- **7 new false passes**, one issue each: #1936 to #1942. Two of them sit on
  **required** checks: `Code fences open and close correctly` (#1941) and
  `security` (#1942).
- **4 known false passes were confirmed, not re-filed.** fail-fast and
  test-reporter are #1934. I added the all-skipped variant to #1934 as a comment
  instead of opening a duplicate. The other three are harness-side:
  harness#2735, harness#2736 and harness#2234.
- **The registry rows are accurate.** All 57 rows pass (33 engine, 3 npm, 21
  skill), and none is stale. Two rows are weak, and **25 correctly abstaining
  surfaces have no row** (#1943).
- **CI workflows are mostly guarded.** Every `|| true` I found feeds a
  summariser that abstains on an empty report, and I probed each one. The two
  workflow-level false passes are a scanner that skips missing roots and a
  harness flag left off.
- One adjacent defect was filed: the `scaling-curve` crash (#1944).

## Coverage

| Class                                         | Enumerated | Assessed | abstains-correctly | false-pass | not-applicable | could-not-assess |
| --------------------------------------------- | ---------: | -------: | -----------------: | ---------: | -------------: | ---------------: |
| Skills (`agents/skills/claude-code/*`)        |         43 |       43 |                 33 |          3 |              6 |                1 |
| CLI commands (40 top-level, 37 nested, 8 npm) |         85 |       85 |                 48 |          3 |             33 |                1 |
| canary-mcp tools                              |          6 |        6 |                  0 |          1 |              5 |                0 |
| Hooks (`hooks/`)                              |          8 |        8 |                  2 |          0 |              6 |                0 |
| Workflows (`.github/workflows/`)              |         20 |       20 |                 12 |          2 |              6 |                0 |
| Gate scripts (`scripts/*.mjs`)                |         38 |       38 |                 22 |          1 |             15 |                0 |
| **Total**                                     |    **200** |  **200** |            **117** |     **10** |         **71** |            **2** |

There are 10 false-pass rows but 8 distinct defects. `check_doc_fences` is
counted once as a script and once in its workflow, `docs-lint.yml`. fail-fast
and test-reporter share #1934. The 8 npm CLI entries are
`overlay add|list|lint|update|remove`, `testtracker push|push-perf` and
`manhunter verify`. The 11 dispatcher nodes (`history`, `analyze`, `guardian`,
`skills`, `workflow`, `company-knowledge`, `evidence`, `judomaster`, `php`,
`overlay`, `testtracker`) count as not-applicable.

Probe method: each surface ran in a fresh, empty `git init` directory, against
an empty input (a file, directory, diff, results file, ledger, cases file or
model). `HOME` was redirected for the npm commands. Surfaces that need GitHub, a
database or secrets were read along their zero path and are marked `static`.

## False passes

### New, filed by this audit

| Issue | Surface                                       | `file:line`                                                                    | Probe                                                      | Observed                                                                      | Expected                                                                                                |
| ----- | --------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| #1936 | `canary-shadow` (parity gate)                 | `agents/skills/claude-code/shadow/scripts/cli.mjs:186`                         | `--cases` file with `"cases": []`                          | `=== 0 ok, 0 accepted, 0 DIVERGE (0 cases)`, exit 0                           | exit 3 with an abstention line; a missing `cases` key is exit 2, not a `TypeError` crash                |
| #1937 | `canary permission-matrix`                    | `ts/src/core/permission-matrix.ts:54-63`; `ts/src/permission-matrix-cli.ts:85` | model with `endpoints: {}`                                 | `Wrote 0 cell test(s) … (0 cross-tenant)`, exit 0                             | exit 3 (or exit 2 as unusable input); a zero-cell matrix must not read as complete                      |
| #1938 | `canary overlay list --conflicts`             | `npm/src/overlay-commands.ts:456-459`                                          | zero overlays registered                                   | `No skill-name conflicts across registered overlays.`, exit 0                 | exit 3 when zero overlays or zero skills were compared                                                  |
| #1939 | MCP `canary__run_tests`                       | `ts/src/mcp-server.ts:685-689`, `:718-720`                                     | pytest file whose only test is skipped                     | `{"passed":1,"failed":0,"exit_code":0}` from `1 skipped`                      | `passed: 0` and an explicit abstention when zero tests executed; a missing summary means unknown, not 1 |
| #1940 | `canary history push`                         | `ts/src/history/publish/cli.ts:100-103`                                        | empty `history-v2.jsonl`, live `--db-url` and `--dry-run`  | `No runs found in history file.`, exit 0                                      | exit 3, as `testtracker push` does on zero testcases                                                    |
| #1941 | `scripts/check_doc_fences.mjs` (**required**) | `scripts/check_doc_fences.mjs:53-60`, `:37-40`, `:143-145`                     | a copy of the script in a tree with no scan roots          | `check_doc_fences: clean — all code fences open and close correctly.`, exit 0 | exit 3 on zero Markdown files, as `check_doc_links.mjs` already does                                    |
| #1942 | `security` job (**required**)                 | `.github/workflows/harness-security.yml:107-110`                               | `harness check-security --severity error` in an empty repo | `ABSTAINED: 0 files scanned …`, but exit 0                                    | add `--fail-on-empty`, which harness recommends for CI; pin it in `workflow-false-green.test.ts`        |

### Known, cited and not re-filed

| Issue        | Surface                                                      | Re-observed                                                                                                                                                                |
| ------------ | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1934        | `canary-fail-fast`, `canary-test-reporter`, zero tests       | `✅ 0 failing tests.` exit 0; `**Total** 0` exit 0. **New variant:** an all-skipped file (total 1, executed 0) also exits 0 from both. Commented on #1934; same code path. |
| #1919        | redact scaling-ratio check divides by a zero timing          | not re-probed; it is a test-suite ratio, outside the six classes above                                                                                                     |
| harness#2735 | `harness agent review` reviews 0 files on a committed branch | upstream; not re-probed                                                                                                                                                    |
| harness#2736 | `harness review-ci` floor-only approves with 0 examined      | upstream; not re-probed                                                                                                                                                    |
| harness#2234 | `security_craft` abstains at 0 files                         | upstream; canary-side mirror is #1108                                                                                                                                      |

No new harness-side false pass was found. `harness check-security` abstains out
loud and offers `--fail-on-empty`, so #1942 is a canary wiring gap. harness#2084
and harness#2072 already track the default. `harness check-deps` exits 3 on zero
modules.

## Classification by class

`AC` = abstains-correctly, `FP` = false-pass, `NA` = not-applicable, `CNA` =
could-not-assess. `reg` = covered by a conformance-registry row that passes
today. `probe` = run locally on empty input. `static` = zero path read in the
code.

### Skills (43)

| Skill CLIs (23)                                                                                                                        | Class  | How                                                                                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------ |
| barda, blackhawk, cassandra, cry, dev-pipeline, hawk-dove, ivy, katana, misfit, savant, screech, signal, starling, sweep, unquarantine | AC     | reg, plus probes of non-registry paths (`katana --check`, `--update-baseline`, `savant --confirm`, `unquarantine trial`) |
| batgirl, harley, question, strix                                                                                                       | AC     | probe: exit 3, or exit 0 with `ABSTAINED` for advisory runs; **no registry row** (#1943)                                 |
| shadow                                                                                                                                 | **FP** | probe (#1936)                                                                                                            |
| fail-fast, test-reporter                                                                                                               | **FP** | probe (#1934, known)                                                                                                     |
| instrument                                                                                                                             | NA     | writes a `run.json` artifact (`0 spans, 0 test buckets`) with no verdict; a consumer must abstain                        |

| CLI-backed and prose skills (20)                                                                 | Class | How                                                                                                             |
| ------------------------------------------------------------------------------------------------ | ----- | --------------------------------------------------------------------------------------------------------------- |
| batwoman, clocktower, judomaster, manhunter, mission-briefing, rewind, shiva                     | AC    | `cli:` is a canary command; assessed in the CLI table                                                           |
| ci-ready, critical-areas, failure-impact, fleet-health, pr-guardian, promote-test, test-pipeline | AC    | prose that runs a canary command which abstains; fleet-health also documents `history push` (#1940)             |
| ship                                                                                             | CNA   | a model-run merge loop; its "no required checks" guard is SKILL.md prose (`canary-ship/SKILL.md:170`), not code |
| add-framework, company-knowledge, edge-case-discovery, generate-test, setup-harness              | NA    | produce no verdict                                                                                              |

### CLI commands (85)

| Commands                                                                                                         | Class  | How                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| migrate, review-test, flake-check, promote-check, vacuity-check, doctor, ticket-update, critical-areas, ci-ready | AC     | reg (doctor also probed: denominator 3 on an empty repo)                                                                                         |
| rewind, order, scaling-curve, inventory, gen-data, briefing, manhunter, adoption                                 | AC     | probe; **no registry row**                                                                                                                       |
| batwoman                                                                                                         | AC     | static: `ts/src/analysis/batwoman/closure.ts:168` refuses an empty changed-file set                                                              |
| permission-matrix                                                                                                | **FP** | probe (#1937)                                                                                                                                    |
| recommend, frameworks, feedback, init, setup, version, upgrade, uninstall                                        | NA     | no verdict                                                                                                                                       |
| run                                                                                                              | NA     | passes the runner's exit code through; vitest and pytest both exit non-zero on zero tests (probe)                                                |
| heal-test                                                                                                        | NA     | fixer whose denominator is the one named file (#508 decision). Prints `✅ No auto-fixable patterns found.` on a zero-byte file; noted, not filed |
| history record, flaky, timeline, summary, gaps                                                                   | AC     | reg                                                                                                                                              |
| history migrate                                                                                                  | AC     | probe: exit 0 with `⚠ Abstained`; **no row**                                                                                                     |
| history push                                                                                                     | **FP** | probe (#1940)                                                                                                                                    |
| history trim                                                                                                     | NA     | retention; says `0 run(s) … nothing removed`                                                                                                     |
| analyze flaky, gh-flaky, area-health, regression-candidates                                                      | AC     | reg                                                                                                                                              |
| analyze spikes, common-failures, digest                                                                          | AC     | probe: advisory exit 0 with `⚠ Abstained`; **no row**                                                                                            |
| guardian pr-check, analyze, validate-coverage, harden-gate, author-plan                                          | AC     | reg (pr-check also probed: exit 3)                                                                                                               |
| guardian mutation                                                                                                | AC     | probe: exit 3 on an empty diff and on a zero-mutant report; **no row**                                                                           |
| guardian precision                                                                                               | AC     | static: `precision: null` below the ADR 0025 floor (`ts/src/guardian/adjudication.ts:145-150`)                                                   |
| guardian mark-authored                                                                                           | NA     | writes a sentinel and states its count                                                                                                           |
| guardian watch                                                                                                   | CNA    | a polling loop against GitHub with no empty-input entry point                                                                                    |
| skills verify, run                                                                                               | AC     | reg; `run` exits 3 when it refuses (#508 decision)                                                                                               |
| skills list, workflow discover/show/init, company-knowledge show/init                                            | NA     | no verdict                                                                                                                                       |
| evidence export, php floor, php audit                                                                            | AC     | reg                                                                                                                                              |
| judomaster brief, verify                                                                                         | AC     | probe for brief (exit 3); static for verify (`3 unverified`; exit 2 off `tests/generated/`)                                                      |
| overlay lint                                                                                                     | AC     | reg                                                                                                                                              |
| overlay list --conflicts                                                                                         | **FP** | probe (#1938)                                                                                                                                    |
| overlay add, update, remove; manhunter verify                                                                    | NA     | actions, or a one-file digest check                                                                                                              |
| testtracker push, push-perf                                                                                      | AC     | probe: exit 3 on zero testcases and on zero metrics; **no row**                                                                                  |
| 11 dispatcher nodes                                                                                              | NA     | no action of their own                                                                                                                           |

### canary-mcp tools (6)

| Tool                                                                                                                  | Class  | How                                                                                       |
| --------------------------------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------- |
| `canary__run_tests`                                                                                                   | **FP** | probe of `runTestsImpl` (#1939); an empty pytest file correctly reads `failed: 1`, exit 5 |
| `canary__analyze_file`, `canary__write_test_file`, `canary__init_suite`, `canary__list_frameworks`, `canary__migrate` | NA     | analysis, writers and listings; `migrate` has no check mode                               |

### Hooks (8)

| Hook                                                                                                          | Class | How                                                                                                         |
| ------------------------------------------------------------------------------------------------------------- | ----- | ----------------------------------------------------------------------------------------------------------- |
| `canary-session-siren.sh`                                                                                     | AC    | static: a siren that cannot emit exits 1 rather than 0 (`:179-206`)                                         |
| `canary-deep-siren.sh`                                                                                        | AC    | static: a doctor abstention is a finding (`:126-176`)                                                       |
| `quality-gate.mjs`                                                                                            | NA    | never blocks; prints `passed` only after ruff linted the edited file; silent when ruff is absent (`:51-52`) |
| `block-no-verify.mjs`, `protect-config.mjs`, `pre-compact-state.mjs`, `_harness_dedup.mjs`, the launchd plist | NA    | blockers, a state dump, a helper and a config file                                                          |

### Workflows (20)

The brief listed four patterns to look for. `|| true`: 13 command hits. Nine
feed a summariser or ratchet that I probed with an empty report
(`harness.yml:100,110`, `harness-quality.yml:172,184,235,272,312,344`,
`refresh-arch-baseline.yml:120`). Two feed a contract check: `dogfood.yml:172`
asserts doctor's `checked` and `abstained` keys, and `dogfood.yml:438` feeds
`history record`, which abstains on zero results (a registry row). The other two
aren't counts: `batwoman.yml:96` parses a number in an advisory job, and
`release.yml:204` is an `npm view` probe. `continue-on-error`: only in
`batwoman.yml`, which is advisory by its own header. `if: always()` with a
missing artifact: in `guardian.yml` the poster treats a missing report as an
abstention, and in `harness-quality.yml` the uploads use
`if-no-files-found: error|ignore`. `grep -c` as a boolean: one hit,
`dogfood.yml:486`. It is a count compared to a minimum, and an empty store fails
the step under `bash -e`, so it can't pass on zero.

| Workflow                                                                                                                                                       | Class  | How                                                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `docs-lint.yml`                                                                                                                                                | **FP** | `Code fences open and close correctly` (#1941); `Wiki diagrams render` fails on `found=0` (AC); markdownlint always names one file (NA) |
| `harness-security.yml`                                                                                                                                         | **FP** | `security` (#1942); `check-deps` probe exits 3 (AC); `supply_chain_audit` is informational by design                                    |
| `harness.yml`, `harness-quality.yml`, `harness-architecture.yml`, `refresh-arch-baseline.yml`                                                                  | AC     | every `\|\| true` scan feeds a summariser or ratchet that exits 3 on an empty report (probes in the scripts table)                      |
| `guardian.yml`, `dogfood.yml`, `changelog-entry.yml`, `leak-gate.yml`, `schedule-watchdog.yml`, `site-deploy.yml`, `browser-e2e.yml`, `guardian-precision.yml` | AC     | exit-3-aware branches, annotated; leak-gate's skip of a closed PR is deliberate and tested                                              |
| `arch-snapshot.yml`, `batwoman.yml`, `release.yml`, `validate-plugin.yml`, `wiki-sync.yml`, `workflow-lint.yml`                                                | NA     | captures, advisory, publish idempotence, one-file validation, a mirror that fails on zero pages, actionlint                             |

### Gate scripts (38)

| Scripts                                                                                                                                                                                                                | Class  | How                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------- |
| arch-verdict, traceability-verdict, harness-report-summary, refresh-arch-baseline, docs-ratchet, entropy-ratchet, perf-ratchet, test-duration-ratchet, site-leak-check, source-visibility, check_doc_links             | AC     | probe: each exits 3 on an empty report or root                                                                   |
| check_changelog_entry, check_removed_symbols, gemini-commands-drift, agent-definitions-drift, roadmap-denominator-check, schedule-staleness, route-queue, rehearse, roadmap-groom, roadmap_comment_guard, branch-prune | AC     | static: exit-3 or abstain branch on the zero path; a probe in a copied tree failed on missing imports            |
| check_doc_fences                                                                                                                                                                                                       | **FP** | probe (#1941)                                                                                                    |
| check_hook_customizations                                                                                                                                                                                              | NA     | fixed, non-empty denominator; a missing file is a failure                                                        |
| security_ledger, supply_chain_audit, site-record                                                                                                                                                                       | NA     | renderer, an informational audit by design (`not measured`), and a recorder whose skipped suite ages on the site |
| retry-fetch, backfill-type-labels, brand-assets, bump-version, demo-feed, highest-stable-tag, install-siren, learnings_rewrap, node-junit-reporter, roadmap-sync, test-duration-collect                                | NA     | tools with no verdict                                                                                            |

## Registry

The registries are `ts/test/gate-conformance.test.ts` (33 rows),
`npm/scripts/__tests__/gate-conformance.test.js` (3) and
`agents/skills/test/gate-conformance.test.ts` (21). Each suite was run on this
tree, and all 57 rows pass. The #508 record of "24 rows" is out of date: the
registry has grown, and no row has decayed.

| Finding                                   | Detail                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Issue |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| Correctly abstaining surfaces with no row | 25. Engine: `analyze spikes`, `common-failures`, `digest`; `history migrate`; `guardian mutation`; `adoption`; `inventory`; `briefing`; `manhunter`; `judomaster brief`; `rewind`; `gen-data`; `scaling-curve`; `order`; `order --report`; `ticket-update` 0-of-0 (pinned only in `guardian-silent-green-1748.test.ts`); `batwoman`. npm: `testtracker push`. Skill: `katana --check`, `batgirl`, `harley`, `question`, `strix --strict`, `blackhawk`/`savant --update-baseline`, `unquarantine trial` | #1943 |
| Weak rows                                 | `ts/test/gate-conformance.test.ts:214` (`analyze regression-candidates`) and `:223` (`analyze area-health`) carry `forbid: []`, so they don't assert that the old success copy is absent                                                                                                                                                                                                                                                                                                               | #1943 |
| No layer for `scripts/`                   | `GateRow.layer` declares `'workflow'`, but no row uses it; the 22 abstaining gate scripts are pinned only by their own tests                                                                                                                                                                                                                                                                                                                                                                           | #1943 |
| Stale rows                                | none: every row still collapses the denominator through the real command and passes                                                                                                                                                                                                                                                                                                                                                                                                                    | —     |
| False-pass surfaces that will need a row  | #1936 to #1940 each name the registry their fix should add a row to                                                                                                                                                                                                                                                                                                                                                                                                                                    | —     |

## Could not assess

| Surface                 | Why                                                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `canary guardian watch` | A polling loop over GitHub merges. It has no empty-input entry point, and its per-merge work is `guardian analyze`, which is covered. |
| `canary-ship` skill     | The merge loop is run by the model. Its zero-checks guard is prose (`SKILL.md:170`), so there is no code path to probe.               |

Not counted in either list: harness's own MCP tools (`canary_probe`,
`canary_run_history` and the others) belong to harness, not canary-mcp. The raw
zero behaviour of `harness ci check`, `check-arch`, `check-docs`, `check-perf`,
`cleanup` and `traceability` wasn't probed, because canary's CI never gates on
it directly. Each one feeds a canary summariser, and those were probed.

## Adjacent findings

| #   | Finding                                                                                                                     | Action                                                         |
| --- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| J1  | `canary scaling-curve` crashes with a stack trace and exit 1 on a malformed points file (`[]`); exit 1 means a real finding | filed #1944                                                    |
| J2  | `canary-shadow` crashes with a `TypeError` on a cases file with no `cases` key                                              | folded into #1936                                              |
| J3  | `canary heal-test` prints `✅ No auto-fixable patterns found.` on a zero-byte file                                          | not filed: the #508 decision fixes its denominator at one file |
| J4  | The `quality-gate.mjs` hook is silent when ruff is missing (`hooks/quality-gate.mjs:51-52`)                                 | not filed: a non-blocking advisory hook                        |
| J5  | `canary-instrument` writes `run.json` with `0 spans, 0 test buckets` and exits 0                                            | not filed: a producer with no verdict                          |

## Issues filed

| Issue | Title                                                                                             |
| ----- | ------------------------------------------------------------------------------------------------- |
| #1936 | fix(shadow): canary-shadow reports a pass on a cases file with zero cases                         |
| #1937 | fix(permission-matrix): permission-matrix reports a pass on a model with zero endpoints           |
| #1938 | fix(overlay): overlay list --conflicts reports a pass on zero registered overlays                 |
| #1939 | fix(mcp): canary\_\_run_tests reports a pass on a file where no test ran                          |
| #1940 | fix(history): history push reports a pass on a history file with zero runs                        |
| #1941 | fix(docs-lint): check_doc_fences reports a pass on zero Markdown files                            |
| #1942 | fix(ci): the required security check reports a pass on a zero-file scan                           |
| #1943 | test(gate-conformance): 25 correctly-abstaining surfaces have no registry row                     |
| #1944 | fix(scaling-curve): malformed points file crashes with a stack trace and exit 1 instead of exit 2 |
| —     | comment on #1934: the all-skipped variant                                                         |

Refs #508.
