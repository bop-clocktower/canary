# Canary name registry

The one place a `canary-*` name is minted.

Before you name a skill, a roadmap row, or an issue, add a row to the table
below. That row is the claim. Everything else — the roadmap, the tracker, the
shipped skill directory — is downstream of it.

`ts/test/bop-name-registry.test.ts` fails when the surfaces disagree with this
file, so a name minted anywhere else is a red test rather than a silent
collision discovered months later.

## Why this file exists

Birds of Prey names were minted independently by three surfaces that never read
each other: roadmap rows, GitHub issue titles, and the skills that actually
ship. The same name was claimed twice on three separate occasions. The second
occurrence was diagnosed correctly and written down _inside one of the colliding
surfaces_ — the `canary-cassandra` roadmap row still carries the sentence "the
collision was possible because roadmap rows and tracker issues both mint Birds
of Prey names and neither reads the other" — and a third collision followed
sixteen days later.

A comment inside one of the colliding surfaces is not a check. This file is
paired with one.

See [issue #754](https://github.com/bop-clocktower/canary/issues/754).

## How to claim a name

One edit:

1. Add a row to the table, alphabetically, with status `reserved`.
2. If a tracker issue exists, put its number in the `Issue` column. If the name
   also gets a roadmap row, the row's `External-ID` must carry the same number —
   the check compares them.
3. When the skill ships under `agents/skills/claude-code/<name>/`, change the
   status to `shipped`.

Retiring a name: change its status to `retired` and leave the row in place
forever. A retired name must not reappear on any surface — `oracle` is the
standing example, and the check enforces it.

## The tiebreak when two claims collide

**The better thematic fit keeps the name.** This is precedent, not preference:
both prior collisions resolved that way. `canary-cassandra` stayed with
vacuous-test detection because Cassandra Cain reads the fake; `canary-manhunter`
stayed with the release dossier because a prosecutor assembling a case file is
what a dossier is. The later claimant renames.

First-come-first-served is explicitly _not_ the rule. A name that fits its
subject is worth more than the order two people happened to type it in.

## Collision history

| When       | Collision                                                                                                                          | Resolution                                                    |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 2026-08-07 | Issue #460 and a roadmap row both claimed `canary-cassandra`                                                                       | #460 renamed to `canary-shiva`; the roadmap row kept the name |
| 2026-08-23 | A closure-verification detector was scoped as `canary-manhunter`; roadmap row #611 already held it for the release quality dossier | The new work renamed to `canary-batwoman`; #611 kept the name |

`canary-batwoman` shipped under that second resolution (#749, Phases 1-5). It
has no roadmap row, no issue, and no shipped skill — the rename was agreed and
then recorded nowhere, which is the same failure in a smaller form.

## The registry

Status is one of `shipped` (a directory exists under
`agents/skills/claude-code/`), `reserved` (claimed, not built), or `retired`
(used once, never to be reused). `Codename` is the internal Birds of Prey name
used in ADRs, change directories, roadmap rows and issues (#1773); the public id
stays descriptive. `—` means none is assigned.

| Name                         | Status   | Issue | Claim                                                                      | Codename  |
| ---------------------------- | -------- | ----- | -------------------------------------------------------------------------- | --------- |
| `canary-add-framework`       | shipped  | —     | Add a testing framework to the registry end-to-end                         | —         |
| `canary-barda`               | shipped  | 1151  | QA site builder (static site from a validated canary.site/1 feed)          | —         |
| `canary-batgirl`             | shipped  | 619   | Team quality scorecard (team-level only, no composite)                     | —         |
| `canary-batwoman`            | shipped  | 749   | Closure-verification detector (renamed out of the 2026-08-23 collision)    | —         |
| `canary-blackalice`          | reserved | 1524  | QA tool review from six personas' seats (job catalog, Q1–Q4, ledger-first) | —         |
| `canary-blackhawk`           | shipped  | —     | Temporal-dependency linter for test files                                  | —         |
| `canary-cassandra`           | shipped  | 612   | Vacuous-test detection                                                     | —         |
| `canary-ci-ready`            | shipped  | —     | Suite CI-readiness analysis                                                | —         |
| `canary-clocktower`          | shipped  | 610   | Run-history gap analysis                                                   | —         |
| `canary-company-knowledge`   | shipped  | —     | Scaffold the org-specific `.canary/company.json` pointer file              | —         |
| `canary-critical-areas`      | shipped  | —     | Risk-based test prioritisation                                             | —         |
| `canary-cry`                 | shipped  | 608   | Pre-launch exploratory "try to break it" sweep                             | —         |
| `canary-dev-pipeline`        | shipped  | 666   | Advisory dev-time brief over the working diff (never a gate)               | —         |
| `canary-edge-case-discovery` | shipped  | —     | Edge-case surfacing across six categories                                  | —         |
| `canary-fail-fast`           | shipped  | —     | Loud, early failure surfacing for Playwright runs                          | —         |
| `canary-failure-impact`      | shipped  | —     | Downstream blast radius of an undetected failure                           | —         |
| `canary-fleet-health`        | shipped  | —     | Fleet-wide test health summary across suites                               | —         |
| `canary-generate-test`       | shipped  | —     | Batch test generation through the classify → recommend → generate pipeline | —         |
| `canary-harley`              | shipped  | 616   | Invariants proposed from a signature; seeded property tests on confirm     | —         |
| `canary-hawk-dove`           | shipped  | 618   | slice: outcome labels and report; tuner deferred, #618                     | —         |
| `canary-huntress`            | reserved | 617   | Targeted regression pursuit                                                | —         |
| `canary-instrument`          | shipped  | —     | OpenTelemetry instrumentation of a Playwright run                          | —         |
| `canary-ivy`                 | shipped  | 615   | Suite overgrowth report (never a deletion list, ADR 0039)                  | —         |
| `canary-judomaster`          | shipped  | 614   | Incident to regression test                                                | —         |
| `canary-katana`              | shipped  | —     | Quarantine ledger for deleted and newly-skipped tests                      | —         |
| `canary-manhunter`           | shipped  | 611   | Release quality dossier                                                    | —         |
| `canary-misfit`              | shipped  | 592   | E2E resilience injection                                                   | —         |
| `canary-mission-briefing`    | shipped  | 593   | PR diff to human test charter                                              | —         |
| `canary-pr-guardian`         | shipped  | —     | Per-diff test-guardian orchestrator                                        | —         |
| `canary-promote-test`        | shipped  | 477   | Move a generated test into the committed suite                             | —         |
| `canary-question`            | shipped  | 613   | Test-defect vs product-defect evidence brief (never a verdict)             | —         |
| `canary-review-and-merge`    | shipped  | —     | Review before the push, then commit, PR and merge                          | —         |
| `canary-rewind`              | shipped  | 461   | Time-travel run debugging                                                  | —         |
| `canary-savant`              | shipped  | —     | Order-dependence and isolation detector                                    | —         |
| `canary-screech`             | shipped  | 591   | Broken-main siren (cross-run, branch-level)                                | —         |
| `canary-setup-harness`       | shipped  | —     | Configure the Harness Engineering guardrails in a project                  | —         |
| `canary-shadow`              | shipped  | —     | Differential parity testing between a baseline and a candidate             | —         |
| `canary-shiva`               | shipped  | 460   | Predictive test ordering                                                   | —         |
| `canary-ship`                | retired  | —     | Renamed to `canary-review-and-merge`                                       | —         |
| `canary-signal`              | shipped  | 609   | QA impact digest (emit-only; every metric carries its denominator)         | —         |
| `canary-starling`            | shipped  | 1151  | QA site feed composer (validated canary.site/1; absences not-assessed)     | —         |
| `canary-strix`               | shipped  | 799   | Company/consumer identifier leak scan (files + commit authorship)          | —         |
| `canary-sweep`               | shipped  | 594   | Component-level dedup for axe-core a11y findings (post-processor)          | —         |
| `canary-test-pipeline`       | shipped  | —     | Multi-phase test intelligence orchestrator                                 | —         |
| `canary-test-reporter`       | shipped  | —     | Playwright JSON results to Markdown and JSON reports                       | —         |
| `canary-unquarantine`        | shipped  | 1455  | Release half of quarantine: audit katana ledger rows against their tickets | —         |
| `coverage-map`               | reserved | 1857  | Journeys x depths coverage map: every journey covered at every depth       | `wildcat` |
| `oracle`                     | retired  | —     | The pre-rename product name. Never reuse.                                  | —         |

## What the check does and does not cover

The check reads two surfaces offline: `### canary-*` rows in `docs/roadmap.md`
and directories under `agents/skills/claude-code/`. Every name it finds must
appear exactly once above, and a `shipped` row must have a real directory.

The tracker is reached transitively, not directly: a test cannot call the GitHub
API, so the check compares each registry row's `Issue` against the matching
roadmap row's `External-ID` instead. An issue that mints a name without a
roadmap row is therefore still invisible to the check — the mitigation is that a
name worth an issue is worth a registry row, and this file is the first thing
the naming convention points at.

Two things deliberately do _not_ count as minting a name:

- Launchd job labels and other identifiers that merely contain the string
  `canary-` (issue #758's scheduled deep-siren job is the live example). They
  are not skills and do not consume a skill name.
- Roadmap headings that mention an existing skill in prose rather than claiming
  it (for example "Gate canary-promote-test on structured test-craft verdicts").
  Only a heading that _begins_ with the name is a claim.
