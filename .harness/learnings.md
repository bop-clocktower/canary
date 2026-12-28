# Learnings

## 2026-05-14 — Multi-Provider LLM execution

- [skill:harness-execution] [outcome:success] All 5 tasks completed; 33 unit
  tests pass across all providers
- [skill:harness-execution] [outcome:gotcha] google.generativeai package is
  deprecated — FutureWarning on import; migrate to google.genai in a follow-up
- [skill:harness-execution] [outcome:gotcha] System /tmp ENOSPC mid-run caused
  by full root filesystem (npm cache + Library/Caches); clearing npm cache
  resolved it
- [skill:harness-execution] [outcome:decision] Codex provider implemented as
  distinct class (not alias) with gpt-4o default; keeps model selection
  independent from OpenAIProvider
- 2026-07-30 [skill:harness-verification] [outcome:pass]: Verified
  no-silent-abstention wave 1 (gate-result helper, freshness retrofit,
  conformance rows 1-2, dry-run copy). 1652/1652 tests, tsc clean, revert check
  proved dry-run tests catch pre-fix behavior.

## 2026-08-02 — No-Silent-Abstention Wave 2 (guardian)

- [skill:harness-execution] [outcome:success] All 12 tasks executed as written,
  one commit each, TDD red observed per task. Suite 1671 -> 1689 (18 new tests);
  tsc, prettier, harness validate green at every task boundary.
- [skill:harness-execution] [outcome:gotcha] Task 8's plan test contradicted its
  own implementation step: it asserted `stdout.toLowerCase()` did NOT contain
  'abstained' while the same task added a lowercase `abstained` JSON key. Fixed
  by asserting the CAPITALIZED human line ('⚠ Abstained — ...') instead. Lesson:
  when a task adds a field AND asserts a substring absent, check whether the
  field name collides with the copy — case-insensitive assertions on
  JSON-bearing stdout are a trap.
- [skill:harness-execution] [outcome:gotcha] The plan's Task 12 said
  `npx prettier --check src test`, which is BROADER than the repo's own
  `format:check` (`src/**/*.ts test/**/*.ts *.ts`). The broader command flags 11
  pre-existing golden JSON fixtures that are byte-pinned by parity tests —
  reformatting them would break the goldens. Verify a formatting command against
  the project's real gate before "fixing" what it reports.
- [skill:harness-execution] [outcome:decision] `HardGateAbstained` subclasses
  `HardGateBlocked` so pre-#508 catch sites keep working; the CLI arm for the
  subclass MUST precede the parent arm or the subclass is swallowed and exits 1
  instead of 3.
- [skill:harness-execution] [outcome:gotcha] Setting a roadmap row to
  `in-progress` without an `assignee` violates RMH005 and turns
  `harness validate` red. Caught at PREPARE while establishing a clean baseline;
  fixed in PR #525 using the repo's de-identified `@example.com` convention
  rather than the real git identity (this repo was de-identified in #249-#251).

## 2026-08-03..05 — The false-green class (#545, #551, #552, #555, #560, #561)

The headline is not any one of these fixes. It is that five separate PRs in
three days fixed the same defect wearing different clothes, and none of them was
written down — so the class was rediscovered each time.

- [skill:harness-code-review] [outcome:gotcha] **A configured rule that matches
  nothing still reports as configured.** This is the class. Five instances:
  `check-deps` analysed zero files because every layer pattern described the
  `agent/` tree deleted at v6.0.0 (#555); the Entropy Scan had never once run
  its analysis because `entryPoints` sat at a config path the schema never reads
  (#545); `arch-snapshot.yml` guarded its commit with `git diff` against a path
  git had never tracked, making the guard trivially true (#551); `engines.node`
  claimed a floor npm never enforces (#560); `activeFindingPaths` returned `[]`
  once linked table cells stopped matching its regex (#561). Ask what the
  DENOMINATOR was, never just the exit code — "0 files checked, passed" is an
  abstention wearing a pass.
- [skill:harness-code-review] [outcome:gotcha] An existence check is not a
  coverage check. #555's `layers[3].pattern` was `tests/**` and `tests/` does
  exist on disk — holding 280 untracked `.pyc` files and nothing git has ever
  tracked. Any check asking "does this path exist?" passes it. Ask instead how
  many tracked files the pattern actually matched.
- [skill:harness-code-review] [outcome:gotcha] `|| echo` on a failing command
  converts a hard rejection into a green job. `harness-security.yml` pushed to
  `main`, ruleset 16189198 rejected it (GH013, `bypass_actors: []` rejects every
  actor), and the `|| echo` printed a reassuring line and exited 0 (#551). Same
  for `continue-on-error` over a step that crashes at startup rather than at its
  assertion (#545).
- [skill:harness-execution] [outcome:decision] Workflows in this repo stop after
  pushing a branch and write a compare link to `$GITHUB_STEP_SUMMARY`; opening
  the PR is a human step. `can_approve_pull_request_reviews: false` refuses
  `gh pr create` from Actions outright, so any workflow ending in a PR creation
  is red by construction (#552).
- [skill:harness-execution] [outcome:gotcha] `engines.node` is ADVISORY. A
  package declaring `">=99"` installs on Node 24 with exit 0 and only
  `npm warn EBADENGINE`; it errors solely under `engine-strict=true`, which
  almost nobody sets. Raising the floor is therefore never by itself a fix —
  #560 added a runtime guard in `bin/` because the version bump alone would have
  been cosmetic.

## 2026-08-05 — Arch gate semantics (#561)

- [skill:harness-code-review] [outcome:gotcha] The arch `complexity` metric is a
  **count of violating symbols** (88 at the time), not a quality score.
  `--update-baseline` therefore raises the repo's permanent allowance rather
  than recording a measurement — refactor to zero new violations instead of
  baselining, unless the growth is genuinely accepted.
- [skill:harness-code-review] [outcome:gotcha] The analyzer counts each `?`
  optional-property marker in an **inline type literal** as a branch.
  `blobBaseFromEnv` scored cyclomatic 15; extracting a helper still left it at
  11; hoisting the payload shape
  (`{ pull_request?: { head?: { sha?: unknown } } }`, three `?` tokens) to a
  named `interface` cleared it. Near the threshold, prefer a named interface
  over an inline structural cast — cheaper on the metric and more readable.
- [skill:harness-code-review] [outcome:gotcha] `harness check-arch` on its own
  returns `passed: false` even on a clean tree, because it lists pre-existing
  `thresholdViolations` (symbols above the hard threshold, e.g. `ckInitCmd` at
  26). The CI gate is `harness ci check`, which judges the baseline DELTA —
  `newViolations` and `regressions`. Do not diagnose a branch from
  `check-arch`'s exit status; read `newViolations` or run the gate the workflow
  actually runs.
- [skill:harness-code-review] [outcome:gotcha] Renderer and parser drifted apart
  inside one module: `activeFindingPaths` anchored on a table cell opening with
  a backtick, and linking the path made the cell open with `[`. The regression
  test feeds `render`'s OWN output through the parser rather than a hand-written
  fixture — a fixture would just re-encode the assumption under test and stay
  green through the same break.

## 2026-08-05 — Knowledge pipeline

- [skill:harness-knowledge-pipeline] [outcome:gotcha] Domain inference picks up
  local agent scratch directories as knowledge domains: `.remember` graded F
  (0/100) and `.kiro` F (9/100), grading paths that are not the codebase.
  `harness.config.json` carried no `knowledge` key at all, so `domainBlocklist`
  had never been set. Blocklisting `.remember` and `.kiro` moved overall
  coverage D (39) -> C (45); blocked segments are reassigned to a single
  `unknown` domain rather than dropped (60 code nodes still counted), and every
  real domain's numbers were unchanged — `ts` stayed 2379/3675, `npm` 443/742.
  `.claude` and `.cursor` were deliberately NOT added: the graph holds no code
  nodes under either, the 4-entry and 2-entry blocklists score identically, and
  a blocklist entry matching nothing is the same vacuous-rule shape this file
  warns about two sections up.
- [skill:harness-knowledge-pipeline] [outcome:gotcha] **`.harness/graph/` is
  gitignored, so a fresh `git worktree` has no graph and the pipeline reports
  `0/0 code linked` for every domain.** That renders as a plausible-looking D
  (23/100) rather than as an error. I verified the blocklist change in a clean
  worktree first and read the drop as the change causing harm — it was a zero
  denominator. Copy `.harness/graph/*.json` in before trusting any
  knowledge-pipeline number measured in a worktree, and always run an unmodified
  control in the SAME environment.
- [skill:harness-knowledge-pipeline] [outcome:gotcha]
  `knowledge.domainBlocklist` takes path SEGMENTS (`[".kiro"]`), not globs, and
  the key is top-level: `resolveConfig().value.knowledge` feeds
  `resolveInferenceOptions`. Given this repo's #545 history of config keys
  sitting at paths the schema never reads, confirm a new key is consumed by code
  — not merely mentioned in a SKILL.md — before trusting it. Here the Zod schema
  and the reader were both present; a `grep` that found only documentation prose
  was the first, misleading signal.
- [skill:harness-knowledge-pipeline] [outcome:pass] Pipeline verdict WARN with
  2494 findings, all classified `new` — zero stale, zero drifted, zero
  contradicting. The standing WARN is the absence of a `docs/knowledge/` layer
  (0 documented / 2383 extracted), not decay in what exists.

## 2026-08-06 — #504 Milestone 1 (monorepo detection), Tasks 1-16

- [skill:harness-execution] [outcome:success] All 16 tasks executed as written,
  one commit each. Suite 2133 -> 2164 (+31). Chain
  `migrator -> workspace-detect -> framework-probes -> fs-glob` is acyclic,
  confirmed twice (harness check-deps from repo ROOT, and the repo's own
  import-graph-acyclic.test.ts).
- [skill:harness-execution] [outcome:gotcha] **macOS grep silently classified
  `ts/src/core/migrator.ts` as binary and suppressed ALL output** — `file`
  reports it as `data` though it is valid UTF-8 with no NUL bytes and no long
  lines. Several "residual definitions — should be empty" checks I ran after
  deleting moved code were therefore VACUOUS: empty output meant grep refused to
  look, not that the file was clean. Re-ran with `grep -a` and the deletions
  were genuinely clean, but this is the repo's own #545/#555 false-green class
  biting inside the tooling I was using to verify. Use `grep -a` on this file;
  never read empty grep output as proof.
- [skill:harness-execution] [outcome:gotcha] The plan's Task 5 named
  `npm run lint`, which does not exist in `ts/package.json`. The real gates are
  build / typecheck / **format:check** / test. A missing npm script exits
  non-zero and reads exactly like a failing linter — check `npm run` before
  believing a "lint: FAIL".
- [skill:harness-execution] [outcome:gotcha] Spec test 12's `scanned`
  expectation was wrong in my own test, not in the code: `apps/**` matches
  `apps` ITSELF because `**` matches zero directories, so scanned is 2, not 1.
  Had I "fixed" the implementation to satisfy it, I would have broken correct
  glob semantics to make a wrong test pass. The plan's instruction to record
  which cases were already green — rather than invent a change — is what caught
  it.
- [skill:harness-execution] [outcome:decision] `probe()` was split into per-tier
  helpers (probeConfig / probePyproject / probeRequirements /
  probePackageScripts / probeLanguage) rather than one function with three
  inline tier gates. The plan mandated "split rather than ratchet" for
  complexity; the result is that the arch `complexity` metric did NOT regress
  (stayed 88) while module-size did.
- [skill:harness-execution] [outcome:decision] The `workspace` field landed on
  MigrationContext in Task 15 rather than Task 16, because Task 14's own RED
  tests assert `ctx.workspace`. Plan-internal ordering wrinkle, not a scope
  change.
- [skill:harness-execution] [outcome:gotcha] The arch baseline's
  `updatedFrom: ca582505` points at a commit on a PEER branch
  (origin/fix/504-monorepo-aware-migrate), not an ancestor of main. The VALUES
  are nonetheless the ones committed at this branch's merge-base, so the +406
  delta is real. Verify the baseline blob at the merge-base rather than trusting
  or dismissing the `updatedFrom` label.
- [skill:harness-execution] [outcome:gotcha] Tests written after their
  implementation (Task 11, Task 15's markdown notes) pass on first run and prove
  nothing by themselves. Mutation-checking one — deleting `workspaceNotes`' body
  — failed 2 of 3, which is what earned the right to call them guards.

## 2026-12-02 — Learnings rewrap guard (#1820)

- [skill:harness-execution] [outcome:gotcha] A test that asserts only "no
  continuation line starts with a block marker" survived deleting the
  carry-a-word-down rule, because the overflow fallback also kept markers off
  line starts while leaving whitespace past column 80. The guard against that
  mutation is asserting MD013 itself on the same output, not just the rendering
  property.

## 2026-12-22 — Replay CI's blocking ratchets locally before a PR (wildcat P2)

- [skill:harness-execution] [outcome:gotcha] Before opening a PR, replay the
  blocking ratchets the way CI runs them, in clean detached worktrees of the
  merge base and the branch head: `scripts/entropy-ratchet.mjs` over
  `harness cleanup --findings-json`, `scripts/perf-ratchet.mjs` with
  `--report-root`, `--base-report-root`, `--base-report` and `--base-baseline`,
  and `harness check-arch --json` read by `scripts/arch-verdict.mjs`. A working
  tree with untracked files or build output counts findings CI never sees.
- [skill:harness-execution] [outcome:gotcha] Re-measure after every merge of
  main. A PR that lands first can move the arch floor (module-size, coupling)
  under you, so a number measured before the merge is stale.
- [skill:harness-execution] [outcome:gotcha] `harness check-perf --structural`
  does not report import-count or coupling findings, so it is no stand-in for
  CI's unnarrowed `harness check-perf` and the perf ratchet. Also,
  `npx tsx src/cli.ts coverage-map ...` printed nothing and exited 0, a silent
  false green, because `src/cli.ts` only builds the command and never runs it.
  From `ts/`, run `npm run build` and then
  `node bin/canary.js coverage-map ...`.
