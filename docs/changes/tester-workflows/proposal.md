---
status: proposed
date: 2026-12-31
keywords:
  - workflows
  - test-gaps
  - test-suite
  - run-plan
  - sdet
  - proof-first
inputs:
  - STRATEGY.md
  - docs/changes/proof-first/proposal.md
  - docs/changes/wildcat/proposal.md
  - docs/changes/1913-feature-skill-map/report.md
  - docs/changes/manual-tests/proposal.md
---

# Three workflows for a tester

## Overview

### Problem

A tester does three jobs again and again: find what isn't tested, write the
missing tests, and decide what runs when. Canary has commands and skills for
parts of each job, but nobody is told which to use, in what order, or what one
step hands to the next. The one skill that joins several of them,
`canary-test-pipeline`, starts from risky files. It doesn't start from what the
product should do.

### Goals

1. Each job has one place to start.
2. Each workflow hands its result to the next one, with nothing retyped.
3. Commands decide what is a gap and when it is closed. AI only suggests and
   writes.
4. No workflow breaks when a skill is renamed, merged or archived.
5. All three work without harness.

### Not in this change

- Any code. Each workflow needs its own plan and approval.
- New detectors, scores or test writers.
- Editing CI, merging PRs or deleting tests.
- Running many agents at once. See [Later](#later).

## The three workflows

```text
  Find the gaps ──── ranked gaps ────▶ Build the suite
        ▲                                    │
        │                               tests with keys
  never runs                                 │
        │                                    ▼
        └──────────────────────────── Plan the runs
```

A person can start at any of the three. A new suite starts at the first one.

There is no saved hand-off file. Each workflow runs the command again, so it
never works from an old list.

### 1. Find the gaps

**Question:** what should be tested and isn't?

| Step | What happens                                                        | Decided by |
| ---- | ------------------------------------------------------------------- | ---------- |
| 1    | Read the journeys, cases and results. Say what couldn't be read     | Command    |
| 2    | List the gaps, in the order below                                   | Command    |
| 3    | Suggest cases nobody has written down, kept apart from the gap list | AI         |
| 4    | Pick which gaps to fill, and which to leave out with a reason       | Person     |

A gap is one of these, first match wins:

1. a level the case needs that has no test
2. a level whose tests are all skipped or blocked
3. a level only proved against a mock
4. a journey with no test at a depth it needs

Order, with no combined score:

1. gaps in a journey marked critical
2. then by place in the `critical-path` set
3. then by the risk rank of the files, from `canary critical-areas`
4. then by key

A gap that can't be placed by a rule says so and moves to the next one. An
`unstated` level is listed under "can't tell", never as a gap or as tested.

**Ends with:** the ranked list, and what couldn't be checked.

### 2. Build the suite

**Question:** how do we prove this behavior?

It takes one gap at a time.

| Step | What happens                                                             | Decided by   |
| ---- | ------------------------------------------------------------------------ | ------------ |
| 1    | Write down the expected behavior, or read it from the case               | Person or AI |
| 2    | Confirm it, and give a new case a key with `canary cases new`            | Person       |
| 3    | Pick the lowest level that can prove it. Set up the suite if none exists | Person       |
| 4    | Write one test, with its `@case:` tag and level                          | AI           |
| 5    | Run it. Then break what it checks, see it fail, and undo the break       | Command      |
| 6    | Run `canary cases check` and `canary check` on the new test              | Command      |
| 7    | List the gaps again. The gap must be gone                                | Command      |
| 8    | Open a PR. Never merge it                                                | Person       |

- Expected behavior comes first. A test written from the code alone only proves
  that the code does what it does.
- If step 5 can't be done, the PR says "not seen failing".
- If the test passes but the gap is still listed, the gap stays open and the
  workflow says why. A mocked test doesn't close a gap that needs a live one.
- A case that can't be automated gets a manual case instead, from the skill in
  phase 2 of [the manual tests spec](../manual-tests/proposal.md).

**Ends with:** a PR per gap, or per small group of gaps in one area.

### 3. Plan the runs

**Question:** what should run when, and what are we paying for twice?

| Step | What happens                                                           | Decided by |
| ---- | ---------------------------------------------------------------------- | ---------- |
| 1    | Show where CI time goes and what runs more than once: `canary audit`   | Command    |
| 2    | Show what no moment runs: `canary run-plan check`                      | Command    |
| 3    | Suggest changes, each with the time saved and the proof lost or gained | AI         |
| 4    | Choose, and edit `.canary/run-plan.json`                               | Person     |
| 5    | Run `canary run-plan check` again                                      | Command    |
| 6    | Hand cases that never run back to the first workflow                   | Command    |

- `audit` already works without keys, so steps 1 and 3 are useful before a repo
  has any cases.
- It never says a test should go. A costly level can move to another moment, but
  it never leaves the full suite.
- Someone still has to change CI by hand. The workflow lists what to change.

**Ends with:** a checked run plan and a list of CI changes to make.

## Does this rely on anything we may cut?

No skill is deprecated today. But slice 5 of proof-first will write a keep and
archive list, so a skill that isn't on it yet is **undecided**, not safe. The
workflows call commands for every decision, and treat skills as helpers that can
be swapped.

| Part                                     | Today                       | How the workflows use it                                  |
| ---------------------------------------- | --------------------------- | --------------------------------------------------------- |
| `canary audit`                           | Built, part of the pivot    | Required                                                  |
| `canary critical-areas`                  | Built                       | Optional. Without it, that ordering rule is skipped       |
| `canary check`                           | Built, part of the pivot    | Required. It includes the `vacuity-check` scan            |
| `canary init`                            | Built                       | Required for a new suite                                  |
| `canary coverage-map gaps`               | Specced, not built          | Required. See [What has to change](#what-has-to-change)   |
| `canary cases`                           | Specced, not built          | Required for keys and levels                              |
| `canary run-plan`                        | Specced, not built          | Required for steps 2, 5 and 6 of "Plan the runs"          |
| `canary verify`                          | Pivot, needs its own spec   | Not used yet                                              |
| `canary-critical-areas` skill            | Undecided. Audit: merge it  | Not used. The command does this                           |
| `canary-write-test` command              | Harness calls it by name    | The default test writer. Any writer works                 |
| `canary-edge-case-discovery`             | Undecided                   | Optional, for suggested cases                             |
| `canary-failure-impact`                  | Undecided                   | Not used                                                  |
| `canary-ci-ready`, `canary-fleet-health` | Undecided, being reworked   | Not used. Both restate a flake rule that is getting moved |
| `canary-mission-briefing`                | Undecided                   | Not used                                                  |
| `canary-test-pipeline`                   | Undecided                   | Replaced by "Build the suite". See W6                     |
| Quarantine skills and `history flaky`    | Being merged (#1912, #1925) | Not used                                                  |

"Any writer works" is a rule, not a hope: steps 5 to 7 judge the test, and they
don't know who wrote it. If a helper is missing, the workflow says which one and
does the step in plain prompting.

## Decisions

| ID  | Decision                                                                   | Why                                                                                                                                        |
| --- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| W1  | Three workflows, not one                                                   | People start at different points, and each ends with something useful                                                                      |
| W2  | Each is one skill: `find-test-gaps`, `build-test-suite`, `plan-test-runs`  | Plain names with no `canary-` prefix, as #1773 plans                                                                                       |
| W3  | Commands decide, skills help                                               | It's the strategy's rule, and it keeps the workflows safe from the keep and archive list                                                   |
| W4  | "Find the gaps" and "Build the suite" are how coverage-map's phase 5 ships | That phase already plans a gap list and a chain that fills one gap. Two chains would drift apart                                           |
| W5  | No saved hand-off file                                                     | A saved list goes out of date                                                                                                              |
| W6  | `canary-test-pipeline` isn't extended. We propose it for archive           | Three of its five skills aren't used here, and it ends on a readiness score instead of a closed gap. The call is made in slice 5, not here |
| W7  | Start as plain steps for one person                                        | We need to see it work on one area before running it on many                                                                               |

### Alternatives considered

- **Extend `canary-test-pipeline`.** This was the first idea. It would tie the
  new workflows to five skills whose future isn't decided.
- **One skill with three modes.** Fewer names, but a vague description, and the
  agent has to guess the mode. We chose three skills on 2026-12-31. We'd only
  look at this again if slice 5 needs the count lower.
- **A guide and no skills.** Cheapest. But people would still run each step by
  hand, and nothing would carry a gap to its test.

## What has to change

- **`coverage-map gaps --json`:** already specced in phase 5 of
  [coverage-map](../wildcat/proposal.md). It gains the case gaps and the order
  above. Each gap names its case key and level, or its journey and depth. The
  change is additive.
- **Coverage-map's one-gap chain:** `/canary:coverage-map` points to
  `build-test-suite` instead of having its own chain.
- **A `critical` mark on a journey:** the `canary verify` spec adds this field.
  Until then that ordering rule is skipped, and the output says so.
- **Naming registry:** three rows, added before the first skill is built.
- **Docs:** one guide page that shows the picture above and says where to start.

## Success criteria

Commands and files, tested in the engine:

1. `gaps --json` lists a case level with no test, a level whose tests are all
   skipped, a level with only mocked passes, and a journey with no test at a
   needed depth. Each has its own kind.
2. The same repo and results always give the same gaps in the same order.
3. If critical areas or a run plan is missing, `gaps` still lists every gap and
   names the ordering rule it skipped.
4. An `unstated` level is never listed as a gap or as tested.
5. If no journeys and no cases can be read, `gaps` exits 3.
6. Adding a live, tagged, passing test at the missing level removes that gap and
   no other. A mocked one doesn't remove a gap that needs a live pass.
7. A test reads the three skills and fails if a required step names a skill, or
   a command canary doesn't have.

Shown on a real repo, by a person:

1. "Find the gaps" on one area gives a list the tester agrees with. We record
   the ones they reject and why.
2. "Build the suite" closes three of those gaps, and each test was seen failing.
3. "Plan the runs" finds at least one case that never runs, or shows that every
   case does.
4. All three finish with no harness installed.

## Order of work

| Order | Build           | What you get                                     | Needs                                                            |
| ----- | --------------- | ------------------------------------------------ | ---------------------------------------------------------------- |
| 1     | Find the gaps   | A ranked list of what isn't tested               | Phase 1 of the manual tests spec, and `coverage-map gaps`        |
| 2     | Build the suite | A PR that closes a gap, with proof that it does  | 1                                                                |
| 3     | Plan the runs   | What never runs, and what runs twice for nothing | Phase 3 of the manual tests spec. `canary audit` is already here |

Stop after each one and look at the results. None of them is approved to build
yet.

`canary check` is built. Whether these go before `canary verify` is a separate
choice.

## Later

"Build the suite" could run one agent per area, once it works for one person.
Harness has a fleet that could take the same gap list. The other two are quick
reads, so running many at once wouldn't help.

## Open questions

1. Is replacing `canary-test-pipeline` right, or does someone still use it on
   its own? We need the usage numbers from slice 5.
2. Should "Build the suite" group small gaps into one PR by default?
