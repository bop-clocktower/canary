---
type: business_rule
domain: decisions
source: authored
---

# Architecture Decision Records

Short, dated decision records for choices that shape Canary's architecture. Each
ADR captures _what_ was decided, _why_, and _what changes downstream_.

These files live at `docs/knowledge/decisions/` because that is the only path
the harness knowledge pipeline reads decisions from — it is hardcoded and does
not consult `docsDir`. While they sat in `docs/adr/` the graph never saw them
and the pipeline reported `0 decisions`, which reads as _this repo records no
decisions_ rather than as _the extractor looked elsewhere_. Filed upstream as
[harness-engineering#1330](https://github.com/Intense-Visions/harness-engineering/issues/1330);
the move is the local fix.

## Format

- Filename: `NNNN-title-in-kebab-case.md`, where `NNNN` is a 4-digit sequence
  (`0001`, `0002`, …).
- Status: `proposed`, `accepted`, `superseded by NNNN`, `retired`, or
  `rejected`. `retired` means it was accepted, no longer applies, and nothing
  replaced it. Keep the file, and say why in a note above Context.
- Sections: Context, Decision, Consequences, Alternatives Considered.
- **YAML frontmatter with `number` and `title`.** The ingestor requires both and
  skips the file **silently** when either is missing — no error, no warning, and
  the ADR simply never appears in the graph. `date`, `status`, and `source` are
  optional and carried as metadata.
- **Keep the `title:` line within 80 columns.** prettier (run on commit) folds a
  longer value onto a continuation line. That is valid YAML, but the ingestor
  reads frontmatter one line at a time, so a bare `title:` yields no title and
  the ADR is skipped silently (#1735; upstream
  [harness-engineering#2703](https://github.com/Intense-Visions/harness-engineering/issues/2703)).
  Shorten the title rather than fight the formatter.
  `ts/test/adr-ingestable.test.ts` fails on a folded title.
- The `**Status:**` / `**Date:**` bold lines stay. A second parser matches on
  them, and they are what a human reads first.

Each file also carries `<!-- markdownlint-disable-file MD025 -->` above its
`# ADR NNNN` heading. markdownlint treats a frontmatter `title:` as a top-level
heading, so without it the real heading is reported as a duplicate H1. The
directive is per-file and per-rule deliberately — the repo's `protect-config.js`
hook forbids weakening `.markdownlint.json`, and this is metadata colliding with
a heading heuristic, not a rule worth relaxing repo-wide.

## Verifying an ADR actually landed

Adding the file is not the same as adding the node:

```bash
harness graph scan .
harness knowledge-pipeline        # `decisions` count must move
```

A count that does not move means the frontmatter was rejected, however well the
file reads.

## When to write one

- A change reshapes how a major part of the system works (skill discovery, LLM
  access pattern, plugin layout).
- A decision will be referenced by future PRs as the rationale for follow-on
  work.
- The reasoning is non-obvious from the diff alone.

Not every PR needs an ADR. Day-to-day refactors and bug fixes don't.

## Index

| #                                                                          | Title                                                                                 | Status             |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------ |
| [0001](0001-host-llm-generation-for-agents.md)                             | Host-LLM generation for agents (no API key path)                                      | accepted           |
| [0002](0002-self-heal-as-slash-command.md)                                 | Self-heal as a slash command (`/oracle-heal-test`)                                    | accepted           |
| [0003](0003-deprecate-oracle-generate.md)                                  | Deprecate `oracle generate` CLI + the GitHub Action                                   | superseded by 0005 |
| [0004](0004-remove-keyed-paths-at-v3.md)                                   | Remove the keyed CLI surface at v5.0.0                                                | accepted           |
| [0005](0005-remove-llm-abstraction-layer.md)                               | Remove LLM abstraction layer — implementation record (v5.0.0)                         | accepted           |
| [0006](0006-otel-test-side-tracing.md)                                     | Test-side-only OTel tracing (Phase 1, SUT-side deferred)                              | accepted           |
| [0007](0007-guardian-agent-capability-boundary.md)                         | Guardian agent capability boundary (agentless-in-CI, agent-at-desk)                   | accepted           |
| [0008](0008-guardian-canary-owned.md)                                      | Guardian ownership — a canary skill that harness leverages                            | accepted           |
| [0009](0009-exit-3-reserved-for-abstained.md)                              | Exit 3 is reserved CLI-wide for "abstained"                                           | accepted           |
| [0010](0010-conformance-registry-as-gate-registry.md)                      | The conformance registry is the canonical gate list                                   | accepted           |
| [0011](0011-required-status-checks.md)                                     | Required status checks are declared in the repository                                 | accepted           |
| [0012](0012-entropy-ratchet.md)                                            | The entropy scan is ratcheted against a triaged baseline                              | accepted           |
| [0013](0013-history-store-async-interface.md)                              | The history store presents one async contract                                         | accepted           |
| [0014](0014-harness-check-wiring-register.md)                              | Every harness check is wired or its decline is recorded                               | accepted           |
| [0015](0015-skill-capability-vocabulary.md)                                | Skill capability is three axes, not a tier                                            | accepted           |
| [0016](0016-two-meanings-of-persona.md)                                    | "Persona" means two unrelated things, and batwoman uses both                          | accepted           |
| [0017](0017-probe-registry-named-gaps.md)                                  | A probe registry with named gaps                                                      | accepted           |
| [0018](0018-rehearsal-fixtures-for-detectors.md)                           | Every detector is rehearsed against a planted defect                                  | accepted           |
| [0019](0019-typescript-7-migration-and-skills-typecheck.md)                | TypeScript 7 migrates by workspace; /agents/skills gets a typecheck first             | accepted           |
| [0020](0020-test-orchestrator-split-detect-execute.md)                     | Canary detects, harness test-fleet executes                                           | accepted           |
| [0021](0021-huntress-folds-into-cry.md)                                    | Targeted pursuit is a canary-cry mode; canary-huntress stays reserved                 | accepted           |
| [0022](0022-repo-hygiene-branches-now-worktrees-later.md)                  | harness-repo-hygiene is the branch cleanup path; worktree pruning waits               | accepted           |
| [0023](0023-leak-gate-pull-request-target.md)                              | Leak gate runs on pull_request_target and never executes head code                    | accepted           |
| [0024](0024-guardian-coverage-scope-non-ts-trees.md)                       | Guardian coverage scope for non-ts trees                                              | accepted           |
| [0025](0025-adjudication-without-reactions.md)                             | Guardian adjudication without reactions                                               | accepted           |
| [0026](0026-trustworthy-gate-metric-disclosed-partial.md)                  | Trustworthy-gate metric is kept and disclosed as partial                              | retired            |
| [0027](0027-brand-registry-codegen-stamping.md)                            | Brand registry with codegen stamping and a drift gate                                 | retired            |
| [0028](0028-flair-scope-cascade-provenance.md)                             | Six-scope flair cascade with per-value provenance                                     | retired            |
| [0029](0029-repo-relative-test-file-history-join-key.md)                   | Repo-relative test_file is the history join key                                       | accepted           |
| [0030](0030-history-schema-v3-replay-context.md)                           | History schema v3 records replay context additively                                   | accepted           |
| [0031](0031-voice-never-touches-machine-output.md)                         | Voice never touches machine-readable output                                           | accepted           |
| [0032](0032-single-os-ci-accepted-deliberately.md)                         | Single-OS CI is accepted deliberately, and must be disclosed                          | accepted           |
| [0033](0033-waypoint-sink-abstention.md)                                   | The waypoint sink stays unconfigured, and the abstention is recorded                  | accepted           |
| [0034](0034-route-labels-are-canarys-half-of-the-issue-fleet-contract.md)  | A route:* label family is canary's half of the issue-fleet contract                   | accepted           |
| [0035](0035-versioned-two-layer-qa-data-contract.md)                       | QA results travel in a versioned two-layer contract                                   | accepted           |
| [0036](0036-pillars-no-composite-health-score.md)                          | QA health is shown as pillars, never one composite score                              | accepted           |
| [0037](0037-mutation-report-counts-only-what-stryker-tested.md)            | The mutation report counts only what Stryker tested, and all of it                    | accepted           |
| [0038](0038-mutation-advisory-exit-criterion.md)                           | Mutation findings are advisory until a measured exit criterion                        | accepted           |
| [0039](0039-canary-ivy-report-only.md)                                     | canary-ivy reports suite overgrowth and never recommends deleting a test              | accepted           |
| [0040](0040-gen-data-schema-first-shape-source.md)                         | gen-data shapes come from a schema first; the compiler API is opt-in                  | accepted           |
| [0041](0041-gen-data-no-model-in-value-path.md)                            | No model sits in gen-data's value path                                                | accepted           |
| [0042](0042-bin-verification-gates-latest-not-github-release.md)           | Bin verification gates the latest advance, not the GitHub Release                     | accepted           |
| [0043](0043-route-roadmap-issues-get-a-roadmap-row-at-routing.md)          | `route:roadmap` issues get a roadmap row at routing time                              | accepted           |
| [0044](0044-npm-latest-dist-tag-waits-for-bin-verification.md)             | The npm `latest` dist-tag waits for bin verification                                  | accepted           |
| [0045](0045-tool-review-ledger-first-contract.md)                          | `canary.tool-review/1` is a ledger-first review contract                              | accepted           |
| [0046](0046-live-target-skills-confirmed-manifest-no-replay-no-finding.md) | Live-target skills run behind a confirmed manifest; no replay, no finding             | accepted           |
| [0047](0047-refresh-commit-pushes-with-per-run-app-token.md)               | The refresh commit pushes with a per-run GitHub App token                             | accepted           |
| [0048](0048-tool-review-unowned-checks-live-in-the-cli.md)                 | Unowned tool-review checks live in the CLI; the contract stays `canary.tool-review/1` | accepted           |
| [0049](0049-guardian-abstention-stays-green-and-loud.md)                   | The required guardian check stays green, and loud, when it abstains                   | accepted           |
| [0050](0050-sub-branding-adrs-parked-with-revival-trigger.md)              | Sub-branding ADRs 0027 and 0028 are parked until a revival trigger                    | retired            |
| [0051](0051-shared-skill-escaping-helper.md)                               | One shared skill hardening module, held to `ts/src` by one corpus                     | accepted           |
| [0052](0052-the-suite-says-what-it-covers.md)                              | The suite says what it covers; silence and "none" stay different                      | accepted           |
| [0053](0053-one-reporting-standard-every-shape.md)                         | One reporting standard, and every panel tested against every project shape            | accepted           |
| [0054](0054-case-review-local-advisory-one-rule-set.md)                    | Manual case review is local, advisory and has one rule set                            | accepted           |
| [0055](0055-core-skill-override-must-be-declared.md)                       | A layered skill that replaces a bundled skill must declare it                         | accepted           |
| [0056](0056-one-depth-vocabulary-coverage-not-health.md)                   | One depth vocabulary; a cell measures coverage, not health                            | accepted           |
| [0057](0057-what-a-result-ran-against.md)                                  | What a result ran against is a claim canary can only lower                            | accepted           |
| [0058](0058-check-fails-only-on-changed-files.md)                          | `check` fails only on findings in changed files                                       | accepted           |
| [0059](0059-check-runs-the-shipped-detectors.md)                           | `check` runs the shipped detectors instead of porting them                            | accepted           |
| [0060](0060-verify-reads-its-bar-from-the-base.md)                         | `verify` reads its bar from the base commit                                           | accepted           |
