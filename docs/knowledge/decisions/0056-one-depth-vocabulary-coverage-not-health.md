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
approving the wildcat spec (`docs/changes/wildcat/proposal.md`, D2 and D3) and
its P2 plan **Related:** #1857, #1988; ADR 0052 (the suite says what it covers);
ADR 0029 (the history join key)

## Context

`canary coverage-map` answers "is every journey covered at every depth?". Two
questions decide what that answer means. Which depths are there, and who names
them? And what does a cell say when its tests ran and failed?

## Decision

1. **One depth vocabulary (D2).** Every journey is graded at six depths in two
   groups: works (`unit`, `api`, `ui_e2e`, `manual`) and member experience
   (`perf`, `a11y`). A suite's own levels map onto them through aliases
   (`integration` and `contract` read `api`, `e2e` reads `ui_e2e`). No per-kind
   profiles.
2. **A cell measures coverage, not health (D3).** Its state says whether a test
   at that depth ran inside the window: `covered`, `stale`, `skipped`, `waived`,
   `na`, `gap`, `unknown` (a source could not be read, named in the cell) and
   `excluded`. A failing result keeps the cell `covered` and adds a failure
   marker (`slo-breach` for `perf`). A journey is covered at every depth when
   each applicable depth is `covered` or `waived`.
3. **Counts are test files.** `tests`, `fresh`, `failing` and `blocked` count
   test files; a file is failing when any row of its newest in-window run
   failed.
4. **Test files with no result read are `unknown`, not `gap`.** `gap` is
   "nothing at all".
5. **`wired` is a stated proxy.** A cell is `wired` when a GitHub Actions job on
   `pull_request`, `push` or `schedule` runs a command, directly or through
   package scripts, whose runner family matches the test file's and whose scope
   holds it. Runner include and exclude globs are not read; a step that `uses:`
   an action is not read. Another CI system, a reusable workflow or a workflow
   that does not parse makes a non-wired cell's static level `unknown` and names
   the file.
6. **Results are read locally.** `--runs`, `--results` (Vitest and Playwright
   JSON, JUnit XML, through the history readers) and the local history store.
   The remote store is never read: it needs a secret, and the report is Tier-0.

## Consequences

- A red suite never hides a gap, and a gap never hides behind a red cell.
- Without a catalog adapter, `manual` reads `unknown`, so the six-depth headline
  is 0 until `manual` is waived or an adapter lands (P6). The report prints a
  second number that leaves `manual` out.
- `wired` can over-claim when a runner's own config excludes a file under its
  scope, and under-claim when a job runs tests through an action. P3 measures
  how often on the first consumer before relying on it.
- `canary.coverage/1` replaces the P1 preview JSON. Counts not graded yet print
  `null`, never 0.
