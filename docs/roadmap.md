---
project: canary
version: 1
created: 2026-05-11
updated: 2026-08-02
last_synced: 2026-06-29
last_manual_edit: 2026-12-22T00:58:16.384Z
---

# Roadmap

<!-- markdownlint-disable-file MD013 -->
<!-- Machine-managed by harness roadmap tooling: each feature field is a single
     line by schema contract, so the 80-column line-length rule does not apply.
     Completed work lives in docs/roadmap-archive.md — move it there with
     `node scripts/roadmap-groom.mjs --apply`. There is no `harness roadmap
     groom`; this comment claimed one for months while ten done rows piled up
     here (#595). -->

## Maintenance and Public Readiness

## Example Library

### Realworld-functions example library

- **Status:** backlog
- **Spec:** —
- **Summary:** Ongoing curated batches of real-world function examples with multi-framework test parity, used to exercise and demo canary's generation/analysis. Batches 1–11 shipped (latest: path-normalizer-posix — batch 11, the batch-10 pool's recorded next-up; catalog now 22 examples: 10 pytest / 12 vitest); the batch-6 AND batch-10 below-the-cut pools are both EXHAUSTED (every remaining candidate was cut for overlap or is a standing hard reject), so batch 12 needs fresh ideation. Continue adding batches; numeric examples must pin integer/fractional input contracts (soundness S4) to stay sound. (refs: docs/ideation/realworld-function-batch*.md; docs/changes/realworld-functions-batch10/; docs/changes/realworld-functions-batch11/)
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#602

## Intake

### coverage-map (wildcat): every journey covered at every depth

- **Status:** in-progress
- **Spec:** docs/changes/wildcat/proposal.md
- **Summary:** Issue #1857. Answer "N of M journeys covered at every depth": journeys × six depths (unit, api, ui_e2e, manual | perf, a11y, one vocabulary shared with test catalogs and dashboards), coverage not health, deployable and endpoint completeness (overlay finders for other runtimes), overlay journey templates, a static PR ratchet that blocks silent baseline lowering, and gap hand-off to harness:test-fleet. Spec approved 2026-12-21. Six phases; absorbs #1857.
- **Blockers:** —
- **Plan:** docs/changes/wildcat/plans/2026-12-22-coverage-map-p2-plan.md
- **Assignee:** @ahhrealmonster
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1857

### Mutation-testing signal via Stryker

- **Status:** backlog
- **Spec:** —
- **Summary:** Ideation pick (score 1.00, lowest / stretch) from docs/ideation/deepen-core-test-intelligence-2026-07-19.md. Surface a mutation score (Stryker, already in the framework registry) as a coverage-quality signal - 'lines covered but assertions do not kill mutants'. Accepted risk / DEFERRED: Stryker per-PR is minutes-to-tens-of-minutes; without diff-scoped incremental mutation it is DOA in CI, and incremental mutation is itself hard. Revisit only if a diff-scoped mutation spike proves tractable. High effort / low confidence. Next: spike before /harness:brainstorming. LINKED 2026-08-07 to Issue #486, which is the diff-scoped proposal this deferral was waiting on and arrives with the evidence this row lacked (three vacuous tests that passed CI against the bug they were written to catch; two hand-run mutants decisive on #484). The row and the issue existed for weeks without either being reachable from the other. Also note Issue #339's canary-katana checkbox described this same work before that name shipped as deleted-test quarantine; #339 is now closed and #486 is the sole owner. Status stays backlog — the spike is still the next step, this is a link and not a decision.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#486

### canary-cry — pre-launch "try to break it" exploratory sweep

- **Status:** done
- **Spec:** docs/changes/canary-cry/proposal.md
- **Summary:** New skill (`agents/skills/claude-code/cry/`, `/canary-cry`) for timeboxed adversarial exploration ahead of a launch, so a sales demo never has to explain away a bug. Targets real-world abuse of ordinary user flows rather than function-level inputs: impatient double/triple-submit of a CTA on a degraded network, back-button or force-close midway through a multi-form flow that already wrote partial rows, a second user on a shared machine signing out and signing up as themselves against stale session/cache/autofill state, plus duplicated-tab, token-expiry-mid-flow, and stale-optimistic-UI variants. Success criterion is state corruption ("platform left in a bad state"), not merely a rendering defect. Tiered execution: always emits a ranked scenario matrix (works with zero infra); when a live non-prod target plus credentials are supplied it additionally drives the app (Playwright MCP) and reports what actually broke, degrading loudly rather than silently skipping (per the #294/#295 fail-loud pattern). Timeboxed via an `--amplitude` dial where amplitude is how hard each flow is pushed and radius is how many flows are hit: `whisper` (narrow/shallow, ~30-60 min, routine major release) / `shout` (moderate, ~2-4 hrs, new-client onboarding) / `scream` (full radius, max depth, unbounded — initial launch and demo hardening). Composes rather than forks: canary-edge-case-discovery for case generation, canary-critical-areas + canary-failure-impact for radius ranking, canary-company-knowledge for org-specific flows and the user catalog, canary-test-reporter for output. Accepted risks to handle in spec: (1) `scream` against a live target is genuinely destructive — spammed CTAs and killed mid-write flows can corrupt shared data and fire real emails/payments/webhooks, so require an explicit non-prod target allowlist, refuse prod by default, and print a dry-run manifest before the first write; (2) an unbounded `scream` is a token and wall-clock bomb — needs convergence criteria (stop after K consecutive barren rounds) and resumable checkpoints rather than "explore until done"; (3) a finding without a deterministic repro is noise — every finding must carry replayable steps plus seed/state, or it cannot be triaged before the launch it was run for. Spec approved 2026-11-25 (docs/changes/canary-cry/proposal.md; D2/D4 → ADR 0046). P1 (matrix, Tier-0) and P2 (live gate: target refusal, manifest + manifest-sha, `--confirm` check) delivered on their own PRs; P3 (codegen, browser runtime and verdicts for all six patterns at intensity 1, a matching `--confirm` now executes; fixture app and the advisory `cry-e2e` workflow) delivered; P4 (all six patterns at i1-i3, `shout`/`scream` rounds with K=2 barren-round convergence, a checkpoint after every scenario, `--max-wall` PARTIAL stops and `run --resume <run-id> --confirm <sha>`) delivered; P5 (`cry report <run-id>`: findings.json ranked into report.md with a replay command per verdict, Tier-0; the SKILL.md agent layer: drafting flows.json for human confirmation, skill composition, the human-only gate pause before `--confirm`, Playwright MCP triage that never produces a verdict; AGENTS.md and README entries) delivered. All five phases shipped.
- **Blockers:** —
- **Plan:** docs/changes/canary-cry/plans/2026-11-25-canary-cry-p1-plan.md
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#608

### canary-judomaster — incident to regression test

- **Status:** planned
- **Spec:** docs/changes/614-canary-judomaster/proposal.md
- **Summary:** Ideation rank 9 (score 3.00) from docs/ideation/bop-themed-canary-skills-2026-07-21.md. Turn a production failure (stack trace, repro, incident record) into a failing regression test that pins the defect - using the failure's own force. Directly serves the STRATEGY.md headline metric (escaped-defect ratio) by converting escapes into permanent coverage. Accepted risk to handle in spec: it needs structured incident input most orgs lack in machine-readable form (in practice you get a Slack thread and a screenshot), so it demos well then sits unused - ship a degraded path that accepts a pasted stack trace alone. Medium effort / medium confidence. Next: /harness:brainstorming to spec.
- **Blockers:** —
- **Plan:** docs/changes/614-canary-judomaster/plans/2026-09-29-canary-judomaster-plan.md
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#614

### canary-ivy — suite overgrowth and pruning

- **Status:** done
- **Spec:** docs/changes/615-canary-ivy/proposal.md
- **Summary:** Ideation rank 10 (score 2.00) from docs/ideation/bop-themed-canary-skills-2026-07-21.md. Detect metastasized suites: duplicated fixtures, tests covering nothing not already covered, and runtime creep over time. PREMISE NEEDS RESHAPING BEFORE SPEC - the objection is severe enough to invalidate the current framing. Accepted risk to handle in spec: recommending test DELETION is the most dangerous advice a test tool can give, because a "redundant by coverage" test may be the only one asserting the behavior that breaks - line coverage does not capture assertion intent, and this directly contradicts canary's own target problem (coverage overlap is not equivalent proof). Reframe toward runtime/duplication reporting without deletion recommendations, or drop. Medium effort / medium confidence. Premise reshaped by ADR 0039 (report only, never a deletion recommendation); shipped as the report-only canary-ivy skill.
- **Blockers:** —
- **Plan:** docs/changes/615-canary-ivy/plans/2026-11-27-canary-ivy-plan.md
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#615

### canary-harley — property-based and fuzz test generation

- **Status:** planned
- **Spec:** docs/changes/616-canary-harley/proposal.md
- **Summary:** Ideation rank 11 (score 2.00) from docs/ideation/bop-themed-canary-skills-2026-07-21.md. Generate property-based tests (fast-check, Hypothesis) with shrinking rather than example-based cases - input-level chaos, distinct from canary-cry's user-flow exploration and from canary-edge-case-discovery's reasoning about named cases. Accepted risk to handle in spec: property-based testing needs an INVARIANT, and articulating the invariant is the entire hard part - generating framework boilerplate around a weak or wrong property produces confident nonsense that shrinks to a meaningless minimal case. The real output should be a proposed invariant the human confirms, with codegen downstream of that confirmation. Medium effort / medium confidence. Next: /harness:brainstorming to spec.
- **Blockers:** —
- **Plan:** docs/changes/616-canary-harley/plans/2026-11-27-canary-harley-plan.md
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#616

### canary-hawk-dove — gate threshold auto-tuner

- **Status:** planned
- **Spec:** docs/changes/618-hawk-dove-outcome-labels/proposal.md
- **Summary:** Ideation rank 13 (score 1.00) from docs/ideation/bop-themed-canary-skills-2026-07-21.md. Balance aggression against noise by tuning gate thresholds from the historical false-positive vs. escaped-defect record - the recurring "erodes trust" worry across the guardian items, solved with data instead of guesswork. Accepted risk to handle in spec: it requires ground-truth labels on past findings (was this finding real?) that nobody records, so without them it tunes on noise and produces a confidently wrong threshold - it is blocked behind both a history substrate and a labeling ritual humans will not reliably perform. High effort / low confidence; treat as a stretch item. Labeling spike done: the labels-first slice ships as the canary-hawk-dove skill (append-only outcome-label ledger, ADR 0025 derived labels, one-command explicit labels and escapes, a per-gate count report). The tuner itself is deferred.
- **Blockers:** the tuner needs at least 30 adjudicated (real + noise) labels per gate before any threshold means anything (ADR 0025 floor); label capture now exists, the labels themselves do not yet
- **Plan:** docs/changes/618-hawk-dove-outcome-labels/plans/2026-11-27-hawk-dove-outcome-labels-plan.md
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#618

### canary-batgirl — developer and team quality scorecard

- **Status:** done
- **Spec:** docs/changes/619-canary-batgirl/proposal.md
- **Summary:** Ideation rank 14 (score 1.00) from docs/ideation/bop-themed-canary-skills-2026-07-21.md. Streaks, badges, and rank derived from canary audit scores, recognizing sound and stable code. Serves STRATEGY.md track 5 (Quality made legible); the track legitimizes the goal but does not resolve the objection, which is why confidence stays low. Accepted risk to handle in spec - THE SHARPEST IN THE BATCH: Goodhart's law points this at canary itself. Scoring engineers on canary metrics makes them optimize the score, and the cheapest way to raise almost any coverage-derived score is to write more assertion-free tests - so a naive reward system would actively MANUFACTURE canary's own target problem. Safe only if it scores things that are expensive to fake (escaped-defect ratio, coverage-verified finding share) and never anything a developer can inflate by adding green. Medium effort / low confidence. Next: /harness:brainstorming to spec.
- **Blockers:** — (history substrate EXISTS: agent/history/, 2026-06-10; the Goodhart objection remains the real gate, not a missing store)
- **Plan:** docs/changes/619-canary-batgirl/plans/2026-11-27-canary-batgirl-plan.md
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#619

### Audit evidence export — control-mapped evidence pack

- **Status:** planned
- **Spec:** docs/changes/855-audit-evidence-export/proposal.md
- **Summary:** Issue #855. Bundle what canary already produces as a byproduct — batwoman closure verification (the "proof, not assurance" re-test artifact), the katana deleted/skipped-test ledger, run history, ci-ready scores — into one time-windowed evidence pack with each item mapped to the control it supports (NIST SP 800-40 Rev. 4, ISO/IEC 27001:2022 A.8.8, CIS Control 7, SOC 2 CC7.1/CC8.1). JSON for GRC tooling plus a human-readable report. STRATEGY track 5 (quality made legible) aimed at auditors and procurement reviewers instead of engineers. Accepted risk to handle in spec: a control with zero backing evidence must render as NO EVIDENCE, never be omitted — an evidence pack that drops its empty rows is a false-green handed to an auditor. The mapping is an aid, not an attestation, and the report says so. Next: /harness:brainstorming to spec.
- **Blockers:** —
- **Plan:** docs/changes/855-audit-evidence-export/plans/2026-11-27-audit-evidence-export-plan.md
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#855

### Load scenario composer — multi-population load with SLO thresholds

- **Status:** backlog
- **Spec:** —
- **Summary:** Issue #858. Compose several actor populations (public submitters, staff consoles, partner integrations, background jobs) into one run as parallel k6 scenarios, with SLOs as thresholds (p99 of a user-visible latency, not just error rate), attachable network-degradation profiles, and named templates (single large event, many concurrent events, upload flood, mass reconnect). Fills the gap between write-test's one-scenario-at-a-time generation and real surge load. Accepted risk to handle in spec: the traffic model is the deliverable — every population states the source of its numbers, and a threshold whose metric was never emitted fails as an abstention. Shares its degradation vocabulary with #592 (canary-misfit, route-layer injection); pairs with #856. Next: /harness:brainstorming to spec.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#858

### Canary QA site — versioned contract and embeddable site kit

- **Status:** planned
- **Spec:** docs/changes/canary-qa-site/proposal.md
- **Summary:** Issue #1151. Two-layer versioned QA data contract (`canary.run/1` per-run/per-test, `canary.assessment/1` per assessed metric) feeding a static `canary.site/1` feed; seven framework-free embeddable panels (a summary count row joined the original six in the visual pass); skills `canary-starling` (feed), `canary-barda` (standalone site), `canary-vixen` (embed). Abstention is a first-class value (null ≠ 0, absent ≠ empty), scope is always explicit, no composite health score. Dogfooded on the Vercel `canary` project via an Actions deploy (Git integration stays off per #787). Five phases, one PR each, merged serially; phase 2 landed the reporter's `canary.run/1` run file, `canary-starling` and ci-ready measures. Phase 3 landed the site kit (six panels, tokens, ADR 0036) and `canary-barda`. Ideation: docs/ideation/a-qa-site-offered-as-an-add-on-2026-10-05.md (#1147). Next: docs/changes/qa-site-showcase/proposal.md (proposed) — one reporting standard across projects, feature matrix, needs attention, a two-site picker (canary and demo) and the deploy; its phase 6 replaces phase 5 here.
- **Blockers:** the deploy phase needs repo secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` (human).
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1151

### canary-blackalice — review a QA tool from the seats of the people who use it

- **Status:** planned
- **Spec:** docs/changes/canary-blackalice/proposal.md
- **Summary:** Issue #1524. A skill that reviews a QA tool from six personas' seats: manual tester, SDET, QA lead, developer, PM/owner, and external client viewer. It maps the tool's capabilities against a generic job catalog, plus an overlay that lives in the tool's own repo, then walks the 5–8 highest-risk jobs live. Every result surface is checked against Q1–Q4: plain language, loud states (failure, all-green and not-run each unmistakable), glance then drill-down, and trace and history for RCA. The output is a ledger-first `canary.tool-review/1` report (walked / mapped / not-assessed / not-applicable) with no composite score, and issues are filed only for the findings a human ticks. It has a deterministic, LLM-free core plus an agent layer. Four phases, one PR each, merged serially. Dogfoods first on the canary QA site's demo scope (row above), then on TestTracker, whose overlay and report stay in its own repo.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1524

### Manual case review — advice while you write or upload a case

- **Status:** in-progress
- **Spec:** docs/changes/case-review/proposal.md
- **Summary:** Issue #1884. A "Review cases" page in the canary site, behind `canary-barda --case-review`: someone writes a manual test case or opens a CSV file and sees advice on missing steps, missing or filler expected results, and repeated cases. Runs in the browser, saves nothing, advice only. The rules are one shared module exported as `canary-test-cli/case-review`. Four phases, one PR each, merged serially. Phase 1 (the rules) is merged; phase 2 reads and writes CSV files. Phase 1 measured similar-wording matching, which missed its targets, so only identical cases and shared titles are flagged; reworded duplicates wait for the AI step.
- **Blockers:** phase 4 needs #1879 merged and its Vercel secrets set (human).
- **Plan:** docs/changes/case-review/plans/2026-12-21-phase-3-page-plan.md
- **Assignee:** @ahhrealmonster
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1884

### siren detects its own stale installed hook copy

- **Status:** backlog
- **Spec:** —
- **Summary:** install-siren copies hooks into ~/.claude/hooks, so merged siren fixes never reach a machine until someone reinstalls; the session siren should report its own divergence from the marketplace copy with a remedy that clears it, `--verify` must not print healthy over DIVERGENT lines, and the fc1112 provenance doc should say copies, not symlinks.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1632

### least-privilege permissions blocks for the remaining workflows

- **Status:** backlog
- **Spec:** —
- **Summary:** Four workflows (docs-lint, harness-quality, harness, validate-plugin) still declare no top-level `permissions:` block and rely on the repo's read default; add minimal blocks and generalise the workflow-hygiene test so every workflow must declare one.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1267

### canary dev-pipeline orchestrator for dev-time skills

- **Status:** planned
- **Spec:** docs/changes/666-canary-dev-pipeline/proposal.md
- **Summary:** Add an advisory dev pipeline that orchestrates the Canary skills useful while writing code (edge-case discovery, gap analysis), alongside the validation-shaped canary-test-pipeline and never acting as a gate.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#666

### voice pack overlay HTML brand-styling hook

- **Status:** backlog
- **Spec:** —
- **Summary:** Give overlays a clean way to inject brand styling into HTML output, split from #340, once an HTML report producer exists to consume the shipped `reportBranding()` hook.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1033

### craft backend absent reads as clean

- **Status:** backlog
- **Spec:** —
- **Summary:** craft-fleet is unconductable and security_craft abstains at 0 files because no craft backend has produced a run, yet both read as clean; surface the zero denominator as a failure instead of a pass.
- **Blockers:** upstream harness#2234
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1108

### judomaster structured intake adapters

- **Status:** backlog
- **Spec:** —
- **Summary:** Extend canary-judomaster beyond the pasted-stack-trace MVP with intake adapters for postmortem records, SARIF and pasted pen-test findings, plus the review follow-ups the MVP deferred.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1138

### cassandra import inference false-positive shapes

- **Status:** backlog
- **Spec:** —
- **Summary:** Cassandra's import inference misreports three shapes on canary's own suites (structural tests, a fixture used as a script handle, describe.each targets); teach it each shape so the remaining VAC-002/VAC-003 false positives clear.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1231

### cassandra VAC-001 stops flagging determinism tests

- **Status:** backlog
- **Spec:** —
- **Summary:** VAC-001 reports two independent calls with identical arguments as a self-comparison, so determinism and referential-identity tests read as vacuous; treat separate call evaluations as distinct values.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1233

### unset core.hooksPath is reported

- **Status:** backlog
- **Spec:** —
- **Summary:** A clone that skipped `git config core.hooksPath .githooks` runs a stale pre-commit copy or none, and nothing reports it; detect the unset hooks path and say so.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1240

### claude-code harness commands drift repaired

- **Status:** backlog
- **Spec:** —
- **Summary:** The generated `agents/commands/claude-code/harness/` commands drifted like the gemini-cli half fixed in #1249 (5 missing, mission-briefing hand-edited); regenerate them and guard the drift.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1269

### history migrate keeps colliding untimestamped runs

- **Status:** backlog
- **Spec:** —
- **Summary:** `canary history migrate` gives untimestamped v1 entries for one commit the same run_id, so the idempotent push drops one while the command still reports it migrated; derive distinct ids and report the true count.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1298

### PatternHealer reports correct lines and keeps blank lines

- **Status:** backlog
- **Spec:** —
- **Summary:** PatternHealer's whitespace groups cross newlines, so it reports a blank line as the change line and deletes or inserts blank lines around a healed call; anchor the groups to one line.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1310

### enumerateTests finds every test declaration

- **Status:** backlog
- **Spec:** —
- **Summary:** enumerateTests misses template-literal titles, `.only`/`.skip` modifiers and Python `async def` tests, so the previous test absorbs their bodies and assertions; recognise all three declarations.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1312

### static linter quoted triple-backtick no longer blanks code

- **Status:** backlog
- **Spec:** —
- **Summary:** `blankMultilineStrings` counts a quoted triple-backtick as a string delimiter and blanks the real code after it, silencing FLAKE-001, LINT-005 and FLAKE-003; track quote state when counting delimiters.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1313

### katana check mode for unledgered static skips

- **Status:** backlog
- **Spec:** —
- **Summary:** Add a katana check mode that fails when a static `test.skip`/`describe.skip` has no ledger row, so a test switched off without provenance no longer leaves CI green.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1319

### baseline ratchet mode for vacuity-check savant blackhawk

- **Status:** backlog
- **Spec:** —
- **Summary:** vacuity-check, savant and blackhawk run advisory forever and nothing notices when their finding counts grow; add a committed-baseline ratchet mode that fails on new findings.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1322

### quarantine for suites that are not test files

- **Status:** done
- **Spec:** docs/changes/1323-quarantine-non-test-units/proposal.md
- **Summary:** Katana's ledger and skip detectors assume a test is a function in a test file; support quarantining API collections, mobile flows and data-driven flows so those skips stop being invisible.
- **Blockers:** —
- **Plan:** docs/changes/1323-quarantine-non-test-units/plans/2026-12-21-plan.md
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1323

### katana warns on a stale critical-areas.json

- **Status:** backlog
- **Spec:** —
- **Summary:** Katana degrades when critical-areas.json is missing but not when it is stale, so a months-old map reports 0 findings on reshaped areas; warn or abstain when the file is stale.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1325

### katana sees deleting an area's only executing test

- **Status:** backlog
- **Spec:** —
- **Summary:** Deleting the only test that executes a critical area reads as covered when other tests mock it through a barrel, and the saturation detector stays quiet; count only executing coverage.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1333

### queryFlaky keys tests by file

- **Status:** backlog
- **Spec:** —
- **Summary:** `queryFlaky` groups by test name only, so same-named tests in different files merge into a fabricated alternating flake; key the accumulator by file and name.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1350

### guardian sticky comment found for any token identity

- **Status:** backlog
- **Spec:** —
- **Summary:** Guardian's sticky comment is recognised only when posted as github-actions[bot], so any other token stacks a new copy every run; let the production path supply the posting identity.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1352

### testtracker push fails or chunks oversized payloads

- **Status:** backlog
- **Spec:** —
- **Summary:** A testtracker push over MAX_BODY_BYTES silently drops its catalog and still exits 0; fail or chunk the payload instead of degrading unseen.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1355

### requirement traceability from test to user story

- **Status:** backlog
- **Spec:** —
- **Summary:** Link tests to user stories and product-board items so a story marked ready for QA with no test, issue or PR behind it becomes visible.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1357

### Tier-0 scanners honour gitignore and survive large trees

- **Status:** backlog
- **Spec:** —
- **Summary:** savant, blackhawk and vacuity-check walk gitignored paths, so nested worktrees inflate counts about 27 times, and vacuity-check overflows the stack on a large subtree; skip ignored paths and walk iteratively.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1362

### cassandra VAC-003 accepts absence-is-the-behaviour guards

- **Status:** backlog
- **Spec:** —
- **Summary:** VAC-003's dominant false positive is a guard whose absence is the behaviour under test (0 of 30 sampled were vacuous by mutation); stop reporting those as absence-only.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1363

### cassandra VAC-003 counts throwing queries as observations

- **Status:** backlog
- **Spec:** —
- **Summary:** VAC-003 counts only `expect` calls, so a throwing `findBy*`/`getBy*` query or `.not.toBeNull()` is not seen as a positive observation; count them as presence checks.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1364

### cassandra VAC-002 subprocess and await-import blind spots

- **Status:** backlog
- **Spec:** —
- **Summary:** The two VAC-002 blind spots named in #705, child-process gate scripts and `(await import(x)).default` targets, still fire on 9.3.0; recognise both as touching the target.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1365

### cassandra VAC-002 recognises type-level tests

- **Status:** backlog
- **Spec:** —
- **Summary:** Type-level tests using `satisfies`, `expectTypeOf` or `import type` are reported as never touching their target; treat a referenced imported type as the target.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1366

### vacuity-check ignores phantom tests in comments

- **Status:** backlog
- **Spec:** —
- **Summary:** vacuity-check parses a phantom test out of a `//` comment such as `it ("Done"` and reports an unreproducible finding; skip comments when enumerating tests.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1367

### knowledge-pipeline reads ADRs with a folded title

- **Status:** backlog
- **Spec:** —
- **Summary:** `harness knowledge-pipeline` silently skips an ADR whose frontmatter `title:` prettier folded onto two lines, so the decision count stays flat with no warning; parse folded titles or report the skip.
- **Blockers:** upstream harness bug (knowledge-pipeline folded-title parse)
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1379

### mutation job closes its ADR 0038 gaps

- **Status:** backlog
- **Spec:** —
- **Summary:** The #486 mutation job still misses its spec where ADR 0038 records the gaps (no sticky comment section, no abstained report on crash, not diff-scoped, all-timeout runs); close each gap.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1380

### cassandra VAC-002 follows targets registered in setup helpers

- **Status:** backlog
- **Spec:** —
- **Summary:** A route registered in a beforeEach setup helper and driven through `app.inject` is reported as never touched; follow targets registered in setup into the test.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1388

### savant SV001 ignores declarations inside template literals

- **Status:** backlog
- **Spec:** —
- **Summary:** SV001 reports a declaration inside a template literal, the source of a child-process script, as a module-level mutable; skip template-literal contents.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1389

### savant SV004 ignores step-order comments inside one test

- **Status:** backlog
- **Spec:** —
- **Summary:** SV004 reports a comment narrating the order of steps inside a single test as cross-test order coupling; only flag names and comments that refer to other tests.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1390

### CHANGELOG Unreleased gate for user-facing PRs

- **Status:** backlog
- **Spec:** —
- **Summary:** Every release finds `[Unreleased]` missing most user-facing PRs and fills it by hand at cut time; add a gate so the gap shows up on the PR instead.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1418

### canary-unquarantine release step in the engine

- **Status:** backlog
- **Spec:** —
- **Summary:** Quarantine has a producer in the engine (katana's ledger) and no release step; add canary-unquarantine so a row is removed once its test passes live.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1455

### manhunter counts stale and unlinked quarantine rows

- **Status:** backlog
- **Spec:** —
- **Summary:** canary-manhunter's quarantine section does not yet count the stale, unlinked and unledgered rows the canary-unquarantine audit classifies; read the audit classes and count them.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1458

### guardian ingests npm coverage for npm diffs

- **Status:** backlog
- **Spec:** —
- **Summary:** The PR guardian reads only `ts/coverage/lcov.info`, so an `npm/` diff gets no coverage tier; upload and ingest `npm/coverage/lcov.info` too.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1464

### release publishes to next and promotes to latest

- **Status:** backlog
- **Spec:** —
- **Summary:** Build ADR 0044: publish every `v*` tag under `next`, promote stable tags to `latest` only after bin verification, and pin the npm upgrade step.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1477

### ci-ready flakiness drops deleted tests

- **Status:** backlog
- **Spec:** —
- **Summary:** ci-ready's flakiness check keeps scoring deleted tests until they age out of the history window, failing PRs that never touched them; score only tests that still exist.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1500

### CHANGELOG passes prettier check on main

- **Status:** backlog
- **Spec:** —
- **Summary:** CHANGELOG.md on main fails `prettier --check` at lines 39-41 of the siren entry; reflow the paragraph to prettier's 80-column wrap.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1502

### release Move latest tag tells a lost race from other push failures

- **Status:** backlog
- **Spec:** —
- **Summary:** The release workflow's Move latest tag step reports every rejected push, including auth and network failures, as a lost race; distinguish a real race from other failures.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1504

### ci-ready flakiness ignores quarantine releases and single retries

- **Status:** backlog
- **Spec:** —
- **Summary:** ci-ready counts quarantine releases and single retries as flips, so a history with zero failures scores red; stop counting those as flakiness.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1523

### katana follows registry-loaded files and renames

- **Status:** backlog
- **Spec:** —
- **Summary:** Katana falsely abstains on files tests load through a directory-scanned registry and counts renames as removals; follow registry loads and pair renames.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1528

### refresh-arch-baseline and workflow-hygiene follow-ups

- **Status:** backlog
- **Spec:** —
- **Summary:** Close the non-exploitable follow-ups from the #1537 security review, starting with refresh-arch-baseline spending the label opt-in when its push was skipped.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1540

### history record keeps an all-files-fail-to-load vitest run

- **Status:** backlog
- **Spec:** —
- **Summary:** `countVitestResults` counts only assertion results, so a vitest report where every file fails to load makes `canary history record` abstain and store nothing; record the load failures.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1551

### ticket-update five more misleading outcomes

- **Status:** backlog
- **Spec:** —
- **Summary:** Fix five more `canary ticket-update` outcomes that mislead, starting with a dry run that prints "Would post comment" and exits 0 for an unrecognised ticket key the real run rejects.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1552

### guardian lexer residual misreads

- **Status:** backlog
- **Spec:** —
- **Summary:** After the regex-aware `stripComments`, the guardian lexer still misreads a few shapes, including a regex read as division whose `/*` hides the lines after it; fix each residual case.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1553

### critical-areas score has one name

- **Status:** backlog
- **Spec:** —
- **Summary:** The mission briefing reads `rank_score` from critical-areas.json while every other consumer reads `risk_score`; settle on one field name across all readers.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1557

### katana reads the generated critical-areas.json by default

- **Status:** backlog
- **Spec:** —
- **Summary:** Katana has no default for `--critical-areas`, so the map `canary critical-areas` writes is ignored unless the flag is passed; default to `.canary/critical-areas.json`.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1558

### unquarantine settle commit built in a private index

- **Status:** backlog
- **Spec:** —
- **Summary:** `canary-unquarantine verdict --apply` checks out an untrusted PR branch and runs git in it with the operator's credentials; build the settle commit in a private index so the trial tree is never checked out.
- **Blockers:** redesign deferred by the human
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1560

### critical-areas landing follow-ups

- **Status:** backlog
- **Spec:** —
- **Summary:** Finish what #1550 landed without: the skipped soundness review, a re-run outcome_eval after the fixes, the docs-ratchet restamp and the other recorded gaps.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1564

### guardian type-only detector multi-line template and quadratic scan

- **Status:** backlog
- **Spec:** —
- **Summary:** The guardian's type-only detector keeps quote state per line, so a multi-line template can get runtime code proven type-only, and it is quadratic on empty statements; track quotes across lines and scan linearly.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1565

### guardian mutation report wording and crash handling

- **Status:** backlog
- **Spec:** —
- **Summary:** The guardian mutation report claims unmeasured coverage ("Tests covered these added lines") and a crash reads as surviving mutants; reword the claim and report a crash as a crash.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1568

### site-kit typecheck turns on noImplicitAny

- **Status:** backlog
- **Spec:** —
- **Summary:** Turn on `noImplicitAny` for `tsconfig.site-kit.json` and JSDoc the kit to clear its 365 errors, most of them implicit-any parameters.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1593

### canary-blackhawk: BH003 timeZone exemption accepts unpinned values and commented-out pins

- **Status:** backlog
- **Spec:** —
- **Summary:** BH003's toLocale* exemption from PR #1657 accepts any timeZone key (undefined, process.env.TZ, resolvedOptions().timeZone, variables) and matches pins inside comments/strings; exempt only string-literal zones on blanked argument text.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1659

### guardian mutation report: test names autolink and abstainReason posts raw text

- **Status:** backlog
- **Spec:** —
- **Summary:** ts/src/guardian/mutation-text.ts still posts test names that GitHub autolinks (#N, @user, URLs) and an unescaped abstainReason (report path + raw error) into the PR comment; route both through mdCode/mdText and break autolinks, test-first with hostile inputs.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1673

### siren check 0 calls a differing hook copy 'older' and hides check 3's stale-clone finding

- **Status:** backlog
- **Spec:** —
- **Summary:** hooks/canary-session-siren.sh check 0 (#1662) words a cmp -s difference as 'older' and suppresses check 3's stale-clone finding, so its remedy can install a stale clone over a newer copy; word it 'differs from', run/report check 3 first, add a stale-clone test.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1670

### cassandra: VAC rules now scan .skip test bodies that LINT-006 exempts

- **Status:** backlog
- **Spec:** —
- **Summary:** Since #1665 enumerates .skip tests, scanAllBlocks in ts/src/core/vacuity-scanner.ts scans skipped bodies LINT-006 exempts; decide (a) exempt skipped blocks with a test, or (b) keep scanning by design and document it. Canonical for the skip decision (also raised as #1666 item 2).
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1669

### vacuity-scanner: jsDeclarationStart doesn't know .only/.skip/backtick declarations

- **Status:** backlog
- **Spec:** —
- **Summary:** jsDeclarationStart in ts/src/core/vacuity-scanner.ts only matches it(/test( with a quote title, so wrapped .only/.skip or backtick-titled declarations fall back to bodyStart and the annotationFor pragma walk starts on the wrong line; widen the keyword regex and accept backticks. Scope narrowed to item 1 (item 2 tracked in #1669).
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1666

### cassandra VAC-002: module-scope let reassigned in a hook is not read as a target

- **Status:** backlog
- **Spec:** —
- **Summary:** VAC-002 target resolution does not follow a module-scope let reassigned in a hook (let mod; beforeAll(() => { mod = await import(...) })), so tests using it can be misreported vacuous or miss a real VAC-002; failing fixture first, then follow hook assignments.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1672

### siren: check 0 infers 'behind origin' from inequality and drops the cannot-verify reason

- **Status:** backlog
- **Spec:** —
- **Summary:** hooks/canary-session-siren.sh check 0 (and check 3's wording) reads any head mismatch as 'behind origin', so an ahead or diverged clone gets a pull remedy that can never clear it, and a failed git ls-remote is silently dropped; check ancestry, state the cannot-verify reason, add red-first cases to ts/test/install-siren.test.ts.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1682

### guardian: allow-mutant reason and mutator name still render through mdText (autolinks survive)

- **Status:** backlog
- **Spec:** —
- **Summary:** ts/src/guardian/mutation-report.ts renders the author-written allow-mutant reason (:229) and the mutator name (:287) with mdText, which leaves GitHub autolinks (@user, #N, URLs) live in the sticky comment; render both with mdCode, red-first with a hostile reason.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1680

### cassandra: VAC-002 counts a comment mention of a one-level name as invoking the target

- **Status:** backlog
- **Spec:** —
- **Summary:** helperVerdict in ts/src/core/vacuity-scanner.ts reads the raw block body, comments included, so a comment word matching a one-level helper name satisfies VAC-002; pass the comment-stripped body, require member access or a call for value bindings, and reconcile the 'in a hook' wording.
- **Blockers:** Serialize behind PR #1679 (same file, ts/src/core/vacuity-scanner.ts).
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1681

### briefing: mission-briefing sticky stacks under a non-default token identity

- **Status:** backlog
- **Spec:** —
- **Summary:** postCharter in ts/src/briefing/comment.ts upserts its sticky with no identity, so under an App token or PAT it posts a new comment every run (same class as #1352); pass the identity from the CANARY_GUARDIAN_LOGIN / CANARY_GUARDIAN_APP_SLUG variables that PR #1677 adds, read at the briefing CLI edge.
- **Blockers:** Serialize behind PR #1677 (adds the identity parameter to upsertStickyComment).
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1678

### guardian: a misconfigured sticky identity stacks comments silently (strict login match, no degradation notice)

- **Status:** backlog
- **Spec:** —
- **Summary:** isAuthoredBy in ts/src/guardian/pr-comment.ts compares logins with strict ===, so a missing, differently-cased or @-prefixed CANARY_GUARDIAN_LOGIN misses the sticky and stacks copies with no notice; normalise the login, emit a degradation notice from createComment's author, use || over ?? for an empty login, and document the one-time extra comment.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1685

### cassandra: skip-form gaps — describe.skip bodies scanned, xit / it.skip.each unrecognised, abstain docs overstated

- **Status:** backlog
- **Spec:** —
- **Summary:** Tests inside describe.skip still draw VAC-001/VAC-002, xit and it.skip.each are not enumerated as declarations in ts/src/core/static-linter.ts so a vacuous body is charged to the preceding real test, and SKILL.md plus the CHANGELOG overstate when a hook-assigned name abstains (direct call only, not a method call).
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1686

### cassandra: isComment misses trailing // and /* comments, so VAC-002 can still count a comment mention as invoking

- **Status:** backlog
- **Spec:** —
- **Summary:** isComment in ts/src/core/vacuity-scanner.ts only recognises lines starting with #, // or *, so a target name in a trailing // comment or a /* */ line still counts as invoked for VAC-002; red-first test, then share one comment definition with the ~1368 helper.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1691

### siren: check 3 says 'checkout missing' when $MKT exists but has no .git

- **Status:** backlog
- **Spec:** —
- **Summary:** Check 3 in hooks/canary-session-siren.sh reports the marketplace checkout as missing when $MKT is present but not a git clone; name that case separately with its own remedy (re-clone or remove the stale directory) and keep the truly-missing message, with a test for each.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1692

### siren: the 'no readable HEAD' branches of checks 0 and 3 have no test

- **Status:** backlog
- **Spec:** —
- **Summary:** The no-readable-HEAD (*) branches of siren checks 0 and 3 in hooks/canary-session-siren.sh are unexercised; add tests in ts/test/install-siren.test.ts that assert the "freshness unverifiable" finding for each and fail if the branch is removed. Same file as #1692, so land serially.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1693

### canary-cry: give an unexpected exception its own exit code

- **Status:** backlog
- **Spec:** —
- **Summary:** canary-cry's CLI maps any unexpected exception to exit 1, which `--strict` also uses for a state-verified corruption now that `run` has shipped. Pick a distinct crash code, record it in SKILL.md's exit-code table, and pin it with a test that forces a command to throw. cli.mjs is at 299/300 perf lines.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1716

### Vendored 9.7.0 savant/katana/contracts defects from the downstream review

- **Status:** backlog
- **Spec:** —
- **Summary:** Ten review findings on code a downstream consumer vendors byte-identical, so they must be fixed here: savant restoration.mjs over-broad covers(), katana ledger.mjs indent churn, dropped v1 tickets, lost concurrent rows and truncate-then-write, and contracts validate.mjs/document.mjs TTY and EAGAIN hangs, UTF-16 refusal and a stale ADR reference.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1718

### cassandra VAC-002: comment model misreads four code shapes

- **Status:** backlog
- **Spec:** —
- **Summary:** Four comment-handling gaps in ts/src/core/vacuity-scanner.ts give false or hidden VAC-002 findings; one failing-first test per gap, with #1697's comment behaviour unchanged. Same file as #1703, so land this first and serially.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1704

### cassandra: it.each run-on, unrecognised skip forms and surviving mutants

- **Status:** backlog
- **Spec:** —
- **Summary:** Follow-ups from the fc1124c review: non-skipped it.each not split as a declaration, xit.each/describe.skip.each/tagged-template .each skip forms, an untested closingParenOf fail-safe, two surviving mutants, and a Python trailing # that #1697 may already cover (verify by probe first).
- **Blockers:** cassandra VAC-002: comment model misreads four code shapes
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1703

### deep siren: name a marketplace dir with no .git as present but not a clone

- **Status:** backlog
- **Spec:** —
- **Summary:** hooks/canary-deep-siren.sh still reports "checkout missing" when $MKT exists without .git; port #1698's session-siren remedy and add a test in ts/test/install-siren.test.ts for the present-but-not-a-clone case.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1700

### Ingest reporter: remove the legacy `TESTTRACKER_*` env aliases

- **Status:** backlog
- **Spec:** —
- **Summary:** Breaking removal of the `TESTTRACKER_*` aliases promised for one release in 9.1.0. A build lane stops at the issue's step 1 until the human confirms the consumer suites have moved to `CANARY_INGEST_*`; then pick the release vehicle, change the alias tests to an inert-with-warning legacy env, and update the wiki and CHANGELOG.
- **Blockers:** Human confirmation that consumer suites have migrated to `CANARY_INGEST_*`
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1713

### permission-matrix: reject own-tenant/probe cells on placeholder-free paths; per-placeholder ids; request bodies

- **Status:** backlog
- **Spec:** —
- **Summary:** permission-matrix accepts own-tenant and existence-probe cells on placeholder-free paths, which can never fail or never pass (a false green). Reject them, and add per-placeholder ids and request bodies for non-GET cells. Intake fc1130.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1791

### history redaction: an in-repo path is hidden as `<token>` when the checkout directory name looks like a token

- **Status:** backlog
- **Spec:** —
- **Summary:** The token redactor rewrites a token-like checkout directory name before in-repo paths are made repo-relative, so stored error_text paths are mangled and the #1566 test depends on the checkout path. Intake fc1130.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1793

### heal-test --pattern: a multi-line sleep/wait is skipped silently and the CLI reports nothing to fix

- **Status:** backlog
- **Spec:** —
- **Summary:** A sleep/wait call that spans lines gets 0 changes and 0 skipped notes, and the CLI prints "No auto-fixable patterns found". Report it as skipped, and also fix the stale golden-fixture header and a provenance wording nit. Intake fc1130.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1743

### fix(canary-ivy): 'no series grew' is shown when nothing was assessed, plus reader gaps (#1778 follow-ups)

- **Status:** backlog
- **Spec:** —
- **Summary:** canary-ivy prints "no series grew" when no series had enough runs to assess, which reports an abstention as a negative. Print a not-assessed line instead, and close the reader and test gaps that came out of the #1778 review. Intake fc1130.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1781

### session siren check 6: fires in non-canary repos under a canary headline; wrong 'uncommitted hook code' claim; untested branch; stale hook comment

- **Status:** backlog
- **Spec:** —
- **Summary:** Session siren check 6 (hooksPath / pre-commit drift) alarms in non-canary repos, makes a false claim about uncommitted hook code, and has an untested branch. Work it as one unit with #1700 (deep siren, also under hooks/); the clump was agreed at the fc1130 intake. Intake fc1130.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1745

### ci-ready coverage-depth: credit areas reached only through a testkit or measured coverage

- **Status:** backlog
- **Spec:** —
- **Summary:** ci-ready scores an area at depth 0 when tests reach it only through a testkit, even at 99.8% measured line coverage. Credit a minimum depth from lcov coverage (lane's pick of the three options), or from declared testkit reach. Intake fc1130.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1764

### cassandra VAC-001: identical pure-call comparisons are no longer reported; track an advisory channel

- **Status:** backlog
- **Spec:** —
- **Summary:** Since PR #1737, VAC-001 skips call expressions on both sides, so true positives over pure calls are lost. Add an advisory channel for identical call-expression comparisons, and fix the keyword-parenthesised nit. Intake fc1130.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1746

### canary-katana map freshness: round-trip date validation, stale-aware dogfood notice, raw generated in --json, release-note callout

- **Status:** backlog
- **Spec:** —
- **Summary:** Four review nits from PR #1739: strict ISO dates should round-trip (2026-02-30 is accepted today), the dogfood notice should know about stale maps, --json should emit the parsed generated instant, and the release notes need a --strict exit-3 callout. Intake fc1130.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1747

### Drop the canary- prefix from plugin slash commands (/canary:ivy) by renaming skill folders

- **Status:** backlog
- **Spec:** —
- **Summary:** Rename the 35 plugin skill folders to drop the canary- prefix, so the commands read /canary:ivy, and keep name: canary-x as the alias. This touches about 588 path references, and ratchet identities need a deliberate restamp. Sequence it after the roadmap-fleet-2026-11-27 lanes land. Intake fc1130.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1773

### baseline mode: file keys are cwd-relative, so a baseline breaks when run from another directory

- **Status:** backlog
- **Spec:** —
- **Summary:** canary-savant/blackhawk baseline file keys are relative to the caller's cwd (ts/src/core/scan-baseline.ts normalizeFile), so a baseline written from the repo root reads all-NEW + all-FIXED from a workspace dir and --update-baseline refuses the fix as growth. Key files relative to the git top-level (as history record does per ADR 0029), falling back to the baseline file's directory. Intake fc1201.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1801

### docs(skills): canary-setup-harness BASELINE step omits the supply-chain audit sidecar the ledger now reads

- **Status:** backlog
- **Spec:** —
- **Summary:** canary-setup-harness SKILL.md BASELINE step regenerates the security ledger without first running scripts/supply_chain_audit.mjs and committing the .harness/security/supply-chain.json sidecar, so the ledger's supply-chain field reads "not measured". Add the step (human-authored; docs-fleet parked it from PR #1797). Intake fc1201.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1800

### ci(refresh-arch-baseline): decide how the refresh commit should start the required checks

- **Status:** backlog
- **Spec:** —
- **Summary:** Build ADR 0047: the refresh-arch-baseline `push` job pushes the refresh commit with a per-run GitHub App installation token so the required checks start on the refreshed head without a second human push; the #1615 remedy comment stays as the fallback. Build tracker since adr-fleet fc1201 moved the route from adr to roadmap. Intake fc1202b.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1616

### supply-chain audit: remaining false-0 routes and hygiene after #1621

- **Status:** backlog
- **Spec:** —
- **Summary:** #1621 (c269994f) pinned the npm config the audit runs under (`--no-offline --include=dev --no-workspaces`) and marks a lockfile with no sibling manifest as not measured. Still open: a registry answering 200 `{}` reads as a measured 0 (catching it needs a known-vulnerable probe, which may not be worth it); the "never writes audit results into the harness timeline" test runs only the renderer; canary-setup-harness tells adopters to copy harness-security.yml without scripts/supply_chain_audit.mjs; precommit-ledger-scope.test.ts still says "exactly one data input"; security_ledger.mjs accepts negative counts and a mismatched total; bun.lockb and deno.lock are not in the lockfile list. Rerouted from security to roadmap on 2026-11-25. Intake fc1202b.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1567

### security ledger: supply-chain line does not say Python dependencies are unaudited

- **Status:** backlog
- **Spec:** —
- **Summary:** The security ledger's supply-chain line covers npm lockfiles only (requirements-dev.txt is not a lockfile), but reads as covering the whole supply chain. Either audit Python too or have the line name what it covered. Rerouted from security to roadmap on 2026-11-25. Intake fc1202b.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1555

### chore(plugin): agents/skills/canary:*.md slash-command files are loaded by nothing

- **Status:** backlog
- **Spec:** —
- **Summary:** agents/skills/canary:generate.md, canary:init.md and canary:migrate.md are flat files that neither the plugin's commands/ scan nor the claude-code skills path loads since #1204, so they are dead. Delete or relocate them so the plugin surface matches what loads. Rerouted from cleanup to roadmap on 2026-12-01. Intake fc1202b.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1217

### chore(harness): harness skill appends to .harness/learnings.md must wrap at 80 columns once docs-lint covers the file

- **Status:** backlog
- **Spec:** —
- **Summary:** Since #1815 the required docs-lint check runs MD013 on .harness/learnings.md, but harness skills append each learning as one unwrapped bullet, so the next long append turns docs-lint red on an unrelated PR. Build the canary-side guard (rewrap only newly appended lines before commit, with a test), the human's pick at the fc1202b CONFIRM gate; making the upstream harness writer wrap is out of this row's scope. Intake fc1202b.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1820

### scan-config: INJ-ENC-001 false positives on AGENTS.md prose (upstream scanner)

- **Status:** backlog
- **Spec:** —
- **Summary:** Re-measured on CLI 14.1.1 at 28887f5b, the 37 INJ-SUS-001/002 hits and the SEC-PTH-001 hit this issue was filed for now report 0, but `harness scan-config` raises 3 high INJ-ENC-001 false positives on ordinary AGENTS.md prose (lines 471, 492, 1364). This tracks an upstream scanner false positive, not a canary vulnerability; the canary-side work is to report it upstream and keep the AGENTS.md scan readable without suppressing the rule. Rerouted from security to roadmap on 2026-12-02. Intake fc1202b.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1060

### critical-areas: non-blocking findings from the #1550 review

- **Status:** backlog
- **Spec:** —
- **Summary:** Remaining correctness and docs items from the #1550 review, now that its security items have landed (#1622, showPath) or split out (#1729): declared symbols are lost silently when the existing map cannot be read, `--root` on a bare repo or inside `.git` gives a misleading message, the symlink-to-file and 0444-to-0644 replacement is undocumented, and partial-clone lazy fetch could be disabled with `GIT_NO_LAZY_FETCH=1` as hardening. Rerouted from security to roadmap on 2026-12-02. Intake fc1202b.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1575

### fix(blackhawk): BH003 exempts a keyword-named method call like obj.return(5).toLocaleString()

- **Status:** backlog
- **Spec:** —
- **Summary:** BH003's keyword-before-paren exemption also matches a keyword-named method after a dot, so obj.return(5).toLocaleString() is silently exempt; add '.' to the excluded class.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1841

### chore(hooks): learnings-wrap fidelity nits N1–N4

- **Status:** backlog
- **Spec:** —
- **Summary:** learnings-wrap.mjs collapses inline-code space runs, wraps indented code, mishandles CRLF, and leaves --only/-a commit modes untested; one test per shape, then fix or document.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1849

### ci(roadmap): merge-triggered reconciler for Closes #N roadmap rows

- **Status:** backlog
- **Spec:** —
- **Summary:** No workflow reconciles the roadmap on merge, so a PR that closes an issue leaves its External-ID-linked roadmap row stale until a manual groom.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1836

### critical-areas: generated map never reaches katana's 0.7 alarm line

- **Status:** backlog
- **Spec:** —
- **Summary:** canary critical-areas writes a map where no area reaches katana's risk_score >= 0.7 alarm line (max 0.55 on a large consumer repo), so removing an area's last test is never CRITICAL and katana silently abstains; calibrate scores, exclude generated files, keep pinned entries, or warn when 0 areas clear the line. Overlaps item 5 of #1564.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P1
- **External-ID:** github:bop-clocktower/canary#1867

### ingest reporter: warn on unknown_features / unknown_level from the TestTracker push

- **Status:** backlog
- **Spec:** —
- **Summary:** The TestTracker ingest reporter reads only collected_count from the POST /runs response and drops unknown_features and unknown_level, so a mistyped feature slug or level is lost while the run logs as a clean ingest; log a warn naming them (matching the collected_count mismatch message), with an optional strict mode that fails the push.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1861

### history record: store test tags from Playwright JSON reports

- **Status:** backlog
- **Spec:** —
- **Summary:** canary history record writes tags: [] for every test even when the Playwright JSON report lists tags (G3 of closed #1125 never landed), so canary-starling's QA-site tag groups stay empty for recorded runs; store tags and redact free-text `reason:` tags on write as the ingest reporter does. ts/src/history is at its size ceiling, so this needs a paydown or a seam outside it.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1874

### site-kit: side-effect-free entry for SPA hosts

- **Status:** backlog
- **Spec:** —
- **Summary:** canary-site.js calls define() and loadFeed() on import and panel.js keeps one feed per document in a module global, so in a single-page app that switches scopes a remounted panel can show the previous scope's data; add an entry with no import side effects where the host sets each panel's feed and a panel never falls back to a page-wide feed. Part of #1151 phase 4 (canary-vixen).
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1901

### canary-katana: resolve the diff base without assuming main

- **Status:** backlog
- **Spec:** —
- **Summary:** katana's resolveBase always prefers origin/main, so a repo integrating on another branch (develop -> uat -> main) re-reports deletions already merged to its integration branch; honour BASE_REF, GITHUB_BASE_REF and origin/HEAD before the built-in list, with no new mainline hardcoded. Open PR #1860 addresses it.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P2
- **External-ID:** github:bop-clocktower/canary#1858

### npm: export the site kit and feed validator

- **Status:** backlog
- **Spec:** —
- **Summary:** npm/package.json exports only reporter, vitest-sequencer, project-shapes and case-review, so the site kit and the feed validator are reachable only by a deep path; add typed exports for ./site-kit, ./site-kit/tokens.css and ./contracts so a bundled Vite app (TestTracker) can import them under script-src 'self'. Depends on the #1151 cross-record rules that block release.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1900

### contract: let a re-emitting producer say unknown

- **Status:** backlog
- **Spec:** —
- **Summary:** The run contract requires run.finished_at and results[].duration_ms, so a store that re-emits runs with those fields unknown (TestTracker stores both as nullable) must invent a value or drop the run; allow null for both with readers rendering a dash, document how a re-emitting store fills producer, and cover it with a fixture.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1903

### site-kit: print stylesheet and per-panel export

- **Status:** backlog
- **Spec:** —
- **Summary:** The site kit has no @media print rule and lists collapse to 10 rows, so a printout drops rows silently, and only case-review has a download; add a print stylesheet that shows every row and a per-panel CSV/JSON export so a panel can stand as a report.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1902

### katana diff mode: record a unit moved into a quarantine folder

- **Status:** backlog
- **Spec:** —
- **Summary:** A git mv of an API collection or mobile flow into a quarantine folder records nothing in katana's diff mode because a pure rename has no hunks, so capture waits for --check --record; record such a rename whose content sniffs as a unit as a skipped row with unit set, in the same row shape. Follow-up to #1323.
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1894

### case-review page: keep the draft on edit, allow cancel, close two browser-test gaps

- **Status:** backlog
- **Spec:** —
- **Summary:** On the case-review page, Edit on a written case replaces an unsaved draft without asking, an edit cannot be cancelled, and nothing shows the form is editing; also cover criterion 19 (duplicate-title note on blur) and keyboard use of the column select controls in the Chromium browser-e2e suite, which today only happy-dom tests. Follow-up from PR #1891 (#1884).
- **Blockers:** —
- **Plan:** —
- **Assignee:** —
- **Priority:** P3
- **External-ID:** github:bop-clocktower/canary#1892

## Engine and Platform

## Product Surface Gaps

### Say what a result ran against

- **Status:** planned
- **Spec:** docs/changes/ran-against/proposal.md
- **Summary:** Label a run or test live, fake-backend or mocked; canary disputes a live label when the test file has a mock, and the coverage report shows how many journeys passed live.
- **Blockers:** —
- **Plan:** docs/changes/ran-against/plans/2026-12-28-ran-against-plan.md
- **Assignee:** —
- **Priority:** P2
- **External-ID:** —
