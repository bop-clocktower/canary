---
status: proposed
date: 2026-12-31
keywords:
  - manual-tests
  - test-case
  - case-key
  - test-level
  - coverage-plan
  - run-plan
inputs:
  - STRATEGY.md (Intent, Proof, Real use)
  - docs/changes/wildcat/proposal.md (journeys, depths, catalog adapter)
  - docs/changes/ran-against/proposal.md (what a result ran against)
  - docs/changes/case-review/proposal.md (rules for a usable manual case)
---

# Test cases with keys, eight levels, and what runs when

## Overview

### Problem

Canary can say which journeys have tests. It can't say which **cases** do. Three
parts are missing:

1. **No case.** `@case:ABC-1` is documented as a link to a manual case, but it's
   only passed along as a tag. Nothing checks that the case exists.
2. **Levels get merged.** `coverage-map` reads integration and contract tests as
   `api`, and component tests as `unit`. It doesn't recognize system, system
   integration or acceptance at all. One contract test can make a journey look
   integration-tested.
3. **No plan for what runs when.** Nothing records which cases run on a PR,
   overnight or at a release, so nobody can see what is run for nothing or never
   run.

### Goals

1. Every case has a key the repo owns. Tests, manual steps and results link by
   that key, never by title.
2. All eight levels are visible for every case. A level is tested, left out with
   a reason, or missing.
3. Manual steps are written from the automated tests, live in the repo, and are
   reviewed in the same PR.
4. The plan for what runs when is a file canary can check.

### Not in this change

- Sending anything to a test-case catalog. Core prints a file; a company overlay
  maps it to its own catalog.
- Recording manual runs. That is the catalog adapter in the `coverage-map` spec
  (P6). Its results will link by the same key.
- Checking that a requirement exists on a board (#1357). A case stores its
  requirement link so that work can use it.
- Skipping tests in CI. Phase 3 shows what could be reused; a person decides.
- A coverage score or percentage gate (ADR 0036).

## Words

| Word           | Meaning                                                                                         |
| -------------- | ----------------------------------------------------------------------------------------------- |
| Area           | One product area. The same id as a `coverage-map` journey                                       |
| Test set       | All the cases in one area                                                                       |
| Case           | One thing that must be true                                                                     |
| Level          | How much of the system a test covers. One of eight                                              |
| Type           | What quality it checks: functional, visual, accessibility, performance, security, compatibility |
| Platform       | Where it runs, such as web or mobile. Never an area                                             |
| Coverage set   | Cases picked for a purpose, such as smoke. It never holds cases of its own                      |
| Coverage plan  | What runs at each moment, and where                                                             |
| Test plan      | What to test for one ticket or release                                                          |
| Test execution | One run in one environment                                                                      |

Level, type, platform, manual or automated, and environment are separate facts.
None of them stands in for another.

## Decisions

| #   | Decision                                                                       | Why                                                                                                                                |
| --- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| M1  | The repo owns the key. A catalog's code is stored beside it as `external`      | A catalog gives a code only after a case is sent, so a new case would have no key. The key also survives a change of catalog       |
| M2  | A test links to a case with `@case:<KEY>`, and that tag is the only link       | The tag exists and already arrives in results. A renamed or moved test keeps its link                                              |
| M3  | A case file doesn't list its automated tests                                   | Canary finds them by tag. A second list would drift                                                                                |
| M4  | A key is never reused                                                          | Old results would point at the wrong case                                                                                          |
| M5  | The eight levels are kept as their own field, beside the six depths            | Other tools read the depth ids (ADR 0056), so those don't change                                                                   |
| M6  | Canary never guesses a level from the test runner                              | One runner can run unit, component, integration and contract tests. A guess would hide the gap this change is meant to show        |
| M7  | A test that ran against a fake can't count as end to end or system integration | Same rule as ADR 0057: canary can lower a claim, never raise it                                                                    |
| M8  | Every test has a case, even when a person can't do it by hand                  | "Can't be done by hand" becomes a reason on the case, so there is no separate list matched by file or title                        |
| M9  | The engine reads and checks cases. The skill writes them                       | Checks must be repeatable. Skill scripts can't import engine code (ADR 0010, ADR 0051), and the checks need the engine's level map |
| M10 | Names of areas, actors, member types and platforms come from the repo's config | Canary is public and has no company content                                                                                        |

### Alternatives considered

| Option                                   | Against                                                                                   |
| ---------------------------------------- | ----------------------------------------------------------------------------------------- |
| Link by file and title                   | Breaks on a rename, and a partial title can match the wrong test                          |
| Use the catalog's code as the key        | New cases have none, and the repo would depend on one catalog                             |
| Random keys                              | No clashes between branches, but nobody can say or remember them                          |
| Replace the six depths with eight levels | Breaks everything that reads `canary.coverage/1`, and drops performance and accessibility |

## Phase 1: keys and levels

### The key

`<PREFIX>-<number>`, for example `HAB-003`. Each area has one prefix, set in
config. The pattern is `^[A-Z][A-Z0-9]{1,9}-[0-9]{3,}$`.

- `canary cases new <area>` gives the next number: one more than the highest
  ever used, counting retired keys.
- A deleted case leaves its key in `retired` in the config, with a reason.
- Two branches can pick the same number. The check fails on the duplicate when
  the second one is brought up to date, and that branch takes the next number.
  This costs a small edit now and then.

### The tag in each runner

| Runner     | Where the key goes                                      |
| ---------- | ------------------------------------------------------- |
| Playwright | `tag: '@case:HAB-003'`, or in the title                 |
| Vitest     | In the test's title                                     |
| Pytest     | A comment on the line above the test: `# @case:HAB-003` |
| Maestro    | `tags: [case:HAB-003]`                                  |
| Postman    | In the request or folder name                           |

Canary reads the tags from the source, so the check needs no test run. A tag
built from a variable can't be read. It's counted and reported, never ignored.

Reports that carry tags or titles also link results by key. Pytest comments and
Maestro tags may not reach a JUnit report, so those results link through their
test file, and only when every tag in that file names the same case. Otherwise
the result is counted as unlinked. The plan for this phase must check what each
runner's report really holds.

### The case file

One Markdown file per case, under the folder named in config:

```markdown
---
key: HAB-003
title: A check-in adds the daily reward to the balance
area: habits
requirement: https://example.com/prd/habits#daily-reward
platforms: [web, mobile]
external: { catalog: TRK-008 }
left_out:
  - level: contract
    reason: The habits service has no other consumer.
steps_from: { file: e2e/habits-checkin.spec.ts, level: end_to_end }
read: [e2e/pages/habits.ts]
needs_review: []
---

**What this shows you:** how a daily habit pays.

**Actor:** Member · **Member type:** any

| #   | Do                                            | Expect                            |
| --- | --------------------------------------------- | --------------------------------- |
| 1   | Call test: [Sign in](../sign-in/sign-in.md)   |                                   |
| 2   | Steps: [Open Habits](../steps/open-habits.md) |                                   |
| 3   | Check in to a habit you haven't done today    | The balance goes up by its reward |
```

- `no_manual: <reason>` replaces the steps when a person can't do the case.
- `manual_only: <reason>` is required when no automated test has the key.
- `external` can hold one code per catalog.

Phase 1 needs only `key`, `title`, `area` and `left_out`. The rest belongs to
phase 2.

### The eight levels

| Id                   | What it covers                                 | ISTQB name            |
| -------------------- | ---------------------------------------------- | --------------------- |
| `unit`               | One function or class alone                    | Component             |
| `component`          | One part of a screen alone                     | No separate level     |
| `integration`        | A few parts of one app together                | Component integration |
| `contract`           | The agreed shape of data between two services  | Not a level           |
| `system`             | One whole app, with other services faked       | System                |
| `system_integration` | Real services together, with no full user path | System integration    |
| `end_to_end`         | A whole user path on real services             | Not a level           |
| `acceptance`         | It does what the business and users asked for  | Acceptance            |

ISTQB's "component" is our `unit`. The guide must say so, because people trained
on ISTQB will read it the other way.

**Where a test's level comes from**, first match wins:

1. `levels` in `.canary/coverage.json`, a list of globs, because it's the more
   specific: `{ "paths": ["**/*.contract.test.ts"], "level": "contract" }`.
2. The `level` its suite sends with results (ADR 0052).
3. Nothing. The level is `unstated`, and the report counts it.

Accepted spellings: the ids above, with a hyphen or a space in place of `_`,
plus `e2e`, `browser-e2e` and `ui_e2e` for `end_to_end`. `api` stays `unstated`,
because it could be integration, contract or system integration. `manual`,
`perf` and `a11y` aren't levels, so they are `unstated` too.

**Depths don't change.** `unit`, `component`, `integration`, `contract` and
`e2e` keep the depth they have today. The three levels `coverage-map` doesn't
recognize today take their depth from the runner's evidence, and so does the
`end_to_end` spelling. Files with those levels move from `unplaced` to a cell,
so a repo already sending them can see its numbers go up. The changelog must say
so.

**What it ran against.** An `end_to_end` or `system_integration` result labeled
`mocked` or `fake-backend` doesn't count at that level. The report lists it as
"says end to end, ran against a fake". A result with no label counts, marked
"not stated". A result canary disputes also counts, marked "disputed".

### The state of a level

For each case and level:

| State      | When                                                                        |
| ---------- | --------------------------------------------------------------------------- |
| `tested`   | A test with the key exists at that level                                    |
| `left out` | The case gives a reason                                                     |
| `missing`  | Neither                                                                     |
| `unknown`  | The key is on a test whose level is `unstated`, and nothing else settles it |

`tested` means a test exists, not that it passed. A test whose newest result ran
against a fake, as above, leaves its level `missing`, with that reason shown.
With results, the report adds the last run, what it ran against, and pass, fail
or blocked. **Blocked** means the setup was missing. It's never counted as a
fail or a pass.

Acceptance is the one level a manual case can fill on its own. A case fills it
with `accepts: true` when its steps are the acceptance check. Manual steps never
fill any other level.

`tested` and `left out` together are a contradiction, and fail the check.

### Commands

```text
canary cases check  [area] [--json]
canary cases report [area] [--json]
canary cases new    <area>
```

All three are Tier-0. `report` prints cases by level, in critical path order
when phase 3's plan exists. `check` exits 0 when clean, 1 on problems, 2 on a
usage or config error, and 3 when it found no cases. It always prints how many
cases, tagged tests and untagged tests it read.

| `check` fails on                                   | `check` only reports                                                |
| -------------------------------------------------- | ------------------------------------------------------------------- |
| Two cases with the same key                        | `missing` and `unknown` levels                                      |
| A tag naming a key that doesn't exist              | Tests with no key                                                   |
| A tag naming a retired key                         | A test with two keys: split it                                      |
| A `left_out` with no reason, or for a tested level | Two tests of one case at the same level, app and platform: keep one |
| A key that doesn't fit its area                    | A tag it couldn't read                                              |

If a tag holds an `external` code, the message names the right key. A repo with
no `.canary/cases.json` is unaffected: its `@case:` tags pass through as they do
now.

### In `coverage-map`

- `canary.coverage/1` gains an optional `levels` object on each journey, with
  the test file count and newest run at each level. Nothing is renamed or
  removed.
- A waiver names a `depth` or a `level`, exactly one. It still needs a reason
  and an issue.
- The headline number stays the same.

### Config: `.canary/cases.json`

```json
{
  "schema": "canary.cases-config/1",
  "dir": "docs/testing/manual",
  "steps": "docs/testing/manual/steps",
  "areas": [{ "id": "habits", "prefix": "HAB" }],
  "retired": [{ "key": "HAB-002", "reason": "Merged into HAB-003" }],
  "actors": ["Member", "Agent"],
  "memberTypes": ["any", "new", "with history"],
  "platforms": ["web", "mobile"],
  "forbiddenWords": []
}
```

Each area id must be a journey `coverage-map` knows, or the check fails.
`forbiddenWords` holds the environment and client names a case must not use.

## Phase 2: the `manual-tests` skill

The skill writes and updates cases, one area at a time. It never changes an
automated test except to add a key, and it asks before replacing steps a person
wrote.

### Walking an area

1. Run `canary cases report <area>`. Start with the critical path.
2. Read each test, its helpers, the screen's code and the requirement.
3. Find cases nobody wrote down, and split any that say two things.
4. For each of the eight levels, name the test, or give the reason it's left
   out, or leave it missing. Never invent a reason to clear a gap.
5. Write the manual steps from the test closest to what a person does.
6. List same-level duplicates for a person to remove.
7. Check that each case is in every plan that needs it (from phase 3).
8. Report the counts and everything in `needs_review`.

### Rules for the steps

| Rule                                                                              | Checked by |
| --------------------------------------------------------------------------------- | ---------- |
| The last step says what to expect                                                 | `check`    |
| Every case names an actor and member type from config                             | `check`    |
| No environment, client or member name                                             | `check`    |
| At most 80 characters to do and 60 to expect                                      | `check`    |
| `Call test:` links to a whole case, `Steps:` links to a part, with no loops       | `check`    |
| Parts have no key and are never counted                                           | `check`    |
| One case proves one thing                                                         | The skill  |
| Say what the person is trying to do, not which control they press                 | The skill  |
| Quote only words the app shows                                                    | The skill  |
| Set up inside the steps when a tester can                                         | The skill  |
| Never send the tester back and forth                                              | The skill  |
| Don't guess. Put it in `needs_review`, and do the same when a test uses fake data | The skill  |

The case-review page already has a last-step rule in the skills library, which
the engine can't import. One shared set of examples tests both, so they can't
disagree.

### Noticing changes

`canary cases stamp <area>` records a hash for each file the steps depend on:
the `steps_from` test and everything in `read`. When one changes, `check` names
the file once, then the cases to look at. If the test moved, it finds the new
file by key.

- A changed file is a report by default. `--strict` makes it fail, for repos
  that want the PR to stop.
- A shared helper can flag many cases that didn't really change. Grouping by
  file keeps that readable but doesn't remove it.
- Stamp only after reading the steps again. Canary can't tell if someone did.

### More commands

```text
canary cases stamp  <area>
canary cases expand <file>
canary cases export <area>
```

`expand` prints a case with its called steps filled in. `export` prints
`canary.cases/1` JSON with those steps filled in and sends nothing. An overlay
turns that into its catalog's format, using `external` to tell a new case from
an update.

## Phase 3: what runs when

This phase needs its own plan and approval. This section fixes what it must do.

`.canary/run-plan.json` holds two lists:

- **Sets:** a name and its case keys, such as `smoke`, `critical-path` and
  `regression`. `critical-path` is in order, and that order is also the reading
  order for new people.
- **Moments:** a name (such as PR, merge, nightly, promotion, release or after
  deploy), an environment, and which sets, levels, areas and platforms run.
  `areas` can be `changed`.

`canary run-plan check` reports:

- a case and level that no moment runs
- a set naming a key that doesn't exist
- a moment that writes to an environment marked read-only. Production is always
  marked read-only. A case that writes says `writes: true`; one that doesn't say
  is reported, never assumed safe
- the same case and level running twice on the same code and environment, with
  the test time it used

It pairs what is run for nothing with what is never run, in one report. A pass
can be reused only for the same commit, environment, level and ran-against
label. Unknown never matches.

Two limits hold whatever the plan says: a costly level moves to another moment
and never leaves the full suite, and canary doesn't edit CI.

A **test plan** for a ticket or release is a list of keys picked from the
changed areas. `mission-briefing` already writes a charter for one PR and can
list those keys. It doesn't need a new format.

## Every part of the process

| Part                                                       | Where it's covered                          |
| ---------------------------------------------------------- | ------------------------------------------- |
| Test set, case, area, platform                             | Phase 1, config and case file               |
| Match by key                                               | Phase 1                                     |
| Eight levels, each with a test or a reason                 | Phase 1                                     |
| Types kept apart from levels                               | Phase 1; `perf` and `a11y` stay as depths   |
| One test, one case; no same-level doubles                  | Phase 1, `check`                            |
| Missing setup is red, and apart from a broken app          | Phase 1, `blocked`; see Limits              |
| A test never names an environment, client or member        | Phase 2 for cases; see Limits for test code |
| Actor and member type                                      | Phase 2                                     |
| Manual steps written from automated tests, in the same PR  | Phase 2                                     |
| Handwritten manual cases only when they can't be automated | Phase 1, `manual_only`                      |
| Whole tests kept apart from parts of tests                 | Phase 2                                     |
| Walking an area                                            | Phase 2                                     |
| Critical path first, and as reading order                  | Phase 3; phase 2 uses it                    |
| Smoke, critical path and regression sets                   | Phase 3                                     |
| What runs when, CI cost, environment, reuse                | Phase 3                                     |
| Production is read-only                                    | Phase 3                                     |
| Test plan for a ticket or release                          | Phase 3, through `mission-briefing`         |
| Test execution                                             | Exists: `canary.run/1`                      |
| Manual results                                             | `coverage-map` P6, by key                   |

## Limits

- A key proves a link, not that the test checks the case. `canary-cassandra`
  finds some tests that prove nothing; the rest needs a person.
- A level is what the team says it is. Canary only disputes it when the
  ran-against label disagrees.
- Canary reads environment and client names in case files, not in test code.
- `blocked` shows only where a runner or adapter reports it. Most runners report
  missing setup as a fail or a skip.
- Adding keys to an existing suite is manual work, and it's the main cost of
  adopting this. `check` only reports untagged tests, so a repo can go one area
  at a time.
- This adds one or two top-level commands while the proof-first spec wants
  fewer. They're for teams that keep cases, and the first-run docs won't list
  them.

## Integration

- **CLI:** `canary cases`, then `canary run-plan`, in `ts/src/cli-commands.ts`.
  Code goes in `ts/src/cases/`. Level names go in `ts/src/coverage-map/`, beside
  the depths.
- **Skill:** public id `manual-tests`. Claim it, and a codename, in
  `docs/naming-registry.md` before phase 2 starts.
- **ADR:** one new record, "Level is its own field beside depth", extending
  ADR 0056. Another for the repo-owned key.
- **Docs:** a new `docs/guides/test-cases.md` with the words, the levels and the
  ISTQB note. `docs/wiki/Ingest-Reporter.md` changes `@case:` from a catalog
  code to the repo's key.
- **Dashboards:** one that groups by `case:` will show the repo's key. The
  export has both codes, so it can match them.

## Success criteria

### Phase 1

1. Renaming or moving a tagged test keeps its link, with no edit to the case.
2. Each row in the "fails on" column has a test that exits 1, and each in the
   "only reports" column has one that exits 0 and prints it.
3. No cases found exits 3 and says so.
4. A case with tests at three levels, reasons for two and nothing for three
   shows 3 tested, 2 left out and 3 missing.
5. Every level id and accepted spelling is tested. An unknown one is counted,
   not dropped.
6. A `mocked` end-to-end result doesn't count as end to end.
7. Existing `coverage-map` tests pass unchanged, except those that expect a
   newly recognized level to be unplaced.
8. A repo with no `.canary/cases.json` gets the same `@case:` output as before.

### Phase 2

1. Each rule marked `check` has a passing and a failing example.
2. Changing one shared file prints that file once, with every case that uses it.
3. `expand` stops on a loop and names it.
4. `export` makes no network call and leaves out parts.
5. On one real area, someone who doesn't know the feature can follow a case
   without asking for help.

### Phase 3

1. A case and level in no moment is always listed.
2. A write case planned for a read-only environment is always listed.
3. A pass with a different commit, environment, level or label is never offered
   for reuse.
4. The first report on a real repo is checked by hand before anyone acts on it.

## Order of work

| Phase | What you can do after it                                                    | Depends on |
| ----- | --------------------------------------------------------------------------- | ---------- |
| 1     | See each case at eight levels, linked by key                                | Nothing    |
| 2     | Write and maintain manual cases, and drop any repo-local copy of this skill | Phase 1    |
| 3     | See what runs for nothing and what never runs                               | Phase 1    |

A repo that already has manual cases linked by title moves over one area at a
time: give each case a key, tag its tests, move the catalog code to `external`,
then delete the title links.
