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

### Where this fits

This is the Intent track in `STRATEGY.md`: link tests to expected behaviors. It
extends `coverage-map` (#1857), which already finds tests and grades their
results. Its later phases need cases: phase 5 lists gaps, and phase 6 reads
manual results, which will link by the same key.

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

| #   | Decision                                                                                                     | Why                                                                                                                                |
| --- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| M1  | The repo owns the key, in a format it picks. A catalog's code can be the key, or sit beside it as `external` | Teams already have formats. The repo records and checks every key, so a key survives a change of catalog                           |
| M2  | A test links to a case with `@case:<KEY>`, and that tag is the only link                                     | The tag exists, and a renamed or moved test keeps it. Canary's own readers drop tags today, so phase 1 changes them                |
| M3  | A case file doesn't list its automated tests                                                                 | Canary finds them by tag. A second list would drift                                                                                |
| M4  | A key is never reused                                                                                        | Old results would point at the wrong case                                                                                          |
| M5  | The eight levels are kept as their own field, beside the six depths                                          | Other tools read the depth ids (ADR 0056), so those don't change                                                                   |
| M6  | Canary never guesses a level from the test runner                                                            | One runner can run unit, component, integration and contract tests. A guess would hide the gap this change is meant to show        |
| M7  | A test that only ever ran against a fake can't count as end to end or system integration                     | Extends ADR 0057, which marks a cell but never changes its state. Canary can still only lower a claim                              |
| M8  | Every test has a case, even when a person can't do it by hand                                                | "Can't be done by hand" becomes a reason on the case, so there is no separate list matched by file or title                        |
| M9  | The engine reads and checks cases. The skill writes them                                                     | Checks must be repeatable. Skill scripts can't import engine code (ADR 0010, ADR 0051), and the checks need the engine's level map |
| M10 | Names of areas, actors, member types and platforms come from the repo's config                               | Canary is public and has no company content                                                                                        |

### Alternatives considered

| Option                                       | Against                                                                                      |
| -------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Link by file and title                       | Breaks on a rename, and a partial title can match the wrong test                             |
| Make the catalog's code the key for everyone | New cases have none until the catalog issues it. A team can still choose this with `pattern` |
| Random keys                                  | No clashes between branches, but nobody can say or remember them                             |
| Replace the six depths with eight levels     | Breaks everything that reads `canary.coverage/1`, and drops performance and accessibility    |

## Phase 1: keys and levels

### The key

The repo sets its own format in `.canary/cases.json`, one of two ways:

| Setting   | Example        | Key       | Who gives the next key  |
| --------- | -------------- | --------- | ----------------------- |
| `format`  | `{area}-{n:3}` | `HAB-003` | `canary cases new`      |
| `format`  | `TC-{n}`       | `TC-1042` | `canary cases new`      |
| `pattern` | `^QA-[0-9]+$`  | `QA-5512` | The tool that owns them |

`{area}` is the area's prefix and `{n:3}` is a number padded to three digits.
With neither setting, the format is `{area}-{n:3}`. Setting both is a config
error.

Three rules hold for every format, because matching depends on them: a key is
unique, is never reused, and has no spaces or commas.

- With `format`, the config stores the last number used in each series.
  `canary cases new` raises it, and `check` fails on a key above it. So deleting
  the newest case never frees its number.
- A deleted case leaves its key in `retired` in the config, with a reason.
  `check` fails on a number with no case and no `retired` entry. Otherwise
  someone could write a new case under the old number. An entry with `from` and
  `to` keys can cover a range, for a repo whose existing keys have gaps.
- Two branches can pick the same number. They conflict in the config or fail the
  duplicate check, and the second one takes the next number. This costs a small
  edit now and then.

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

**Linking results needs reader changes.** Tags reach `canary.run/1`, but the
rows `coverage-map` builds from it drop titles and tags, and the Playwright
report reader doesn't read tags. Run history has test names but no tags. Phase 1
carries titles and tags through all three. Older history rows without tags link
by title, or count as unlinked.

A result that has a key but names no file still links to its case. Today such a
row is dropped before anything reads its title, which is likely for Postman.
`coverage-map` still leaves it out of the map, because it can't place it.

A pytest comment never reaches a report, and a Maestro tag may not. Those
results link through their test file, only when the report names that file and
every tag in it names the same case. Anything else is counted as unlinked.
Maestro results name the report instead of the flow, so they stay unlinked until
a real report shows another way.

### The case file

One Markdown file per case, under the folder named in config:

```markdown
---
key: HAB-003
title: A check-in adds the daily reward to the balance
area: habits
type: functional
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
- `manual_only: <reason>` is expected when no automated test has the key. A
  missing one is reported, so a repo can adopt this one area at a time.
- `accepts: true` says the manual steps are the acceptance check.
- A `left_out` entry can name one `platform`. Without it, it covers them all.
- `external` can hold one code per catalog.
- `type` is one of `functional`, `visual`, `accessibility`, `performance`,
  `security` or `compatibility`. It's optional, and a case without one is
  counted as "type not stated". It never changes a level or a depth.

Phase 1 requires `key`, `title` and `area`, and reads `type`, `platforms`,
`left_out`, `no_manual`, `manual_only`, `accepts` and `external`. The rest
belongs to phase 2.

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

1. Its own tag, `@level:contract`, written where its key goes. A file that mixes
   levels needs this, because the next two cover whole files and runs.
2. `levels` in `.canary/coverage.json`, a list of globs:
   `{ "paths": ["**/*.contract.test.ts"], "level": "contract" }`. The first glob
   that matches wins, and files matched by globs that disagree are counted.
3. The `level` its suite sends with results (ADR 0052).
4. Nothing. The level is `unstated`, and the report counts it.

The globs belong to the repo that owns the tests, so they count as the suite's
own map in ADR 0052, not a site's. When a tag or glob disagrees with what the
suite sent, the report lists the file and both levels.

**Where a test's platform comes from.** A glob can also carry `app` and
`platform`. `platform` can be a list, for code the platforms share. A case with
one platform or none doesn't need it.

Accepted spellings: the ids above, with a hyphen or a space in place of `_`,
plus `e2e`, `browser-e2e` and `ui_e2e` for `end_to_end`. `api` stays `unstated`,
because it could be integration, contract or system integration. `manual`,
`perf` and `a11y` aren't levels, so they are `unstated` too.

**Depths don't change.** `unit`, `component`, `integration`, `contract` and
`e2e` keep the depth they have today, and `end_to_end` gets the same depth as
`e2e`. `system`, `system_integration` and `acceptance` aren't recognized today,
so they take their depth from the runner's evidence. Files with a newly
recognized level move from `unplaced` to a cell, so a repo already sending them
can see its headline number go up. The changelog must say so.

**What it ran against.** An `end_to_end` or `system_integration` result labeled
`mocked` or `fake-backend` doesn't count at that level. The report lists it as
"says end to end, ran against a fake". At the other six levels a fake is normal
and changes nothing. A result with no label, or one canary doesn't know, counts
and is marked "not stated". A result canary disputes also counts, marked
"disputed".

### Two answers for each level

Each case and level gets two answers, and one per platform when the case lists
more than one. They stay apart because having a test and proving something are
different facts.

**Is there a test?** Read from the repo's files. The first row that applies:

| Answer      | When                                                                              |
| ----------- | --------------------------------------------------------------------------------- |
| `left out`  | The case gives a reason                                                           |
| `automated` | A test with the key is there, and isn't skipped in the source                     |
| `manual`    | Acceptance only: the case has `accepts: true`                                     |
| `skipped`   | Every test there is skipped in the source                                         |
| `unknown`   | A test with the key might be there: its level isn't stated, or its platform isn't |
| `missing`   | None of these                                                                     |

When results are given, a level the suite sent can place a test that was
`unknown`. It never changes the exit code.

**What did it prove?** Read from results inside the window `coverage-map`
already uses. The first row that applies:

| Answer                | When                                                    |
| --------------------- | ------------------------------------------------------- |
| `failed`              | A test there failed                                     |
| `passed`              | A test there passed                                     |
| `only against a fake` | `end_to_end` and `system_integration` only: see below   |
| `blocked`             | A test there couldn't run because its setup was missing |
| `skipped`             | Every test there was skipped                            |
| `no results`          | Nothing in the window, or no results were given         |

Each test counts once, by its newest result. At `end_to_end` and
`system_integration`, a run against a fake is set aside when the same test also
ran against something else. If it never did, the fake run is used, even beside a
newer skip, and it reads `only against a fake` whether it passed or failed. So a
newer mocked run doesn't cancel an older live one, as in the ran-against spec.

A level counts as **tested** when it's `automated` or `manual`, unless its proof
is `only against a fake`. It counts as **proved** only when it `passed`. The
report shows both counts, and always lists blocked tests, whatever the level's
answer is.

These examples are also the test cases for the two tables:

| Example                                                     | Is there a test? | What did it prove?    | Tested |
| ----------------------------------------------------------- | ---------------- | --------------------- | ------ |
| Unit test that passed, in a suite labeled `mocked`          | `automated`      | `passed`              | Yes    |
| System test that passed on `fake-backend`                   | `automated`      | `passed`              | Yes    |
| End-to-end test that only ever ran `mocked`                 | `automated`      | `only against a fake` | No     |
| End-to-end live pass at 02:00, mocked run at 09:00          | `automated`      | `passed`              | Yes    |
| Two end-to-end tests: one skipped live, one passed `mocked` | `automated`      | `only against a fake` | No     |
| One blocked test beside one skipped in its run              | `automated`      | `blocked`             | Yes    |
| One blocked test beside one that passed                     | `automated`      | `passed`, one blocked | Yes    |
| One test passed, another failed                             | `automated`      | `failed`              | Yes    |
| Only test is skipped in the source                          | `skipped`        | `skipped`             | No     |
| `accepts: true` and no automated acceptance test            | `manual`         | `no results`          | Yes    |
| `left_out: contract`, but the suite sent a contract result  | `left out`       | `passed`, conflict    | No     |
| Test with a key and no level, no results                    | `unknown`        | `no results`          | No     |
| Test exists, no results given                               | `automated`      | `no results`          | Yes    |

**Blocked** means the setup was missing, such as a seed account. It's shown in
red, apart from failures, and never counted as a pass or a fail. `canary.run/1`
has no such status, so phase 1 adds an optional `blocked` reason to a result
whose status stays `skipped`, and the same optional field in run history. In
Playwright the test skips itself with a `blocked` annotation that holds the
reason, and canary's reporter and report reader carry it.

- `coverage-map` keeps reading these results as `skipped`. Its own `blocked`
  outcome counts as having run, so using it here would make a blocked test look
  covered.
- When the reporter merges one title from several Playwright projects, it keeps
  the reason only if the merged result is still a skip.

Acceptance is the one level a manual case can fill on its own, with
`accepts: true`. It fills every platform the case lists. Manual steps never fill
any other level.

### Commands

```text
canary cases check  [area] [--runs|--results|--history <files>] [--json]
canary cases report [area] [--runs|--results|--history <files>] [--json]
canary cases new    <area>
```

The three flags work as they do in `coverage-map`, except that neither command
reads the default history file by itself. With none of them, the output says
"results: not read". Every failing rule uses only files in the repo, so the same
code always gives the same exit code. Results change the report only.

All three are Tier-0. `report` prints cases by level, in critical path order
when phase 3's plan exists. `check` exits 0 when clean, 1 on problems, 2 on a
usage or config error, and 3 when it found no cases or read no test files. It
always prints how many cases, test files, tagged tests and untagged tests it
read.

`check` fails on:

- two cases with the same key
- a tag naming a key that doesn't exist, or a retired one
- a key that doesn't fit the format, or its area when the format has `{area}`
- a key above the last number used
- a number with no case and no `retired` entry, when the repo uses `format`
- a platform, level or type name canary or the config doesn't know, in a case or
  a glob
- a `left_out`, `manual_only` or `no_manual` with a blank reason
- a `left_out` for a level that has a test, skipped or not
- `manual_only` when a test has the key
- `no_manual` together with `manual_only` or `accepts`
- `accepts` together with a `left_out` for acceptance

`check` only reports:

- levels that are `missing`, `skipped` or `unknown`
- levels proved `only against a fake`, and every blocked test
- a `left_out` level that results show a test for
- a case with no `platforms` when the config lists more than one
- tests with no key, and tags it couldn't read
- a test with two keys: split it
- two tests of one case at the same level, app and platform: keep one. Tests
  count as doubles only when both state their platform, or the case has one
- a case with no test and no `manual_only`
- a level that disagrees with what the suite sent
- an area that isn't a journey `coverage-map` knows
- results that link to no case

If a tag holds an `external` code, the message names the right key. A repo with
no `.canary/cases.json` is unaffected: its `@case:` tags pass through as they do
now.

### In `coverage-map`

- `canary.coverage/1` gains an optional `levels` object on each journey, with
  the test file count and newest run at each level. Nothing is renamed or
  removed.
- Waivers still name a depth. A level's reason goes in the case's `left_out`.
- The headline is worked out the same way as today. Its value can go up when
  newly recognized levels are placed.

### Config: `.canary/cases.json`

```json
{
  "schema": "canary.cases-config/1",
  "dir": "docs/testing/manual",
  "steps": "docs/testing/manual/steps",
  "key": { "format": "{area}-{n:3}" },
  "areas": [{ "id": "habits", "prefix": "HAB", "last": 3 }],
  "retired": [{ "key": "HAB-002", "reason": "Merged into HAB-003" }],
  "actors": ["Member", "Agent"],
  "memberTypes": ["any", "new", "with history"],
  "platforms": ["web", "mobile"],
  "forbiddenWords": []
}
```

`prefix` is needed only when the format has `{area}`. A format without it keeps
one `last` number, inside `key`. Each area id should be a journey `coverage-map`
knows.

`forbiddenWords` holds the environment and client names a case must not use. To
keep client names out of the repo, `forbiddenWordsFile` names a file outside it.
When the list is empty or can't be read, the output says "names: not checked".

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
changed areas. `canary run-plan list <area...>` prints them. It doesn't need a
new format.

## Every part of the process

| Part                                                       | Where it's covered                                            |
| ---------------------------------------------------------- | ------------------------------------------------------------- |
| Test set, case, area, platform                             | Phase 1, config and case file                                 |
| Match by key                                               | Phase 1                                                       |
| Eight levels, each with a test or a reason                 | Phase 1                                                       |
| Types kept apart from levels                               | Phase 1, `type` on the case; `perf` and `a11y` stay as depths |
| One test, one case; no same-level doubles                  | Phase 1, `check`                                              |
| Missing setup is red, and apart from a broken app          | Phase 1 for Playwright; see Limits for the rest               |
| A test never names an environment, client or member        | Phase 2 for cases; see Limits for test code                   |
| Actor and member type                                      | Phase 2                                                       |
| Manual steps written from automated tests, in the same PR  | Phase 2                                                       |
| Handwritten manual cases only when they can't be automated | Phase 1, `manual_only`, reported when missing                 |
| Whole tests kept apart from parts of tests                 | Phase 2                                                       |
| Walking an area                                            | Phase 2                                                       |
| Critical path first, and as reading order                  | Phase 3; phase 2 uses it                                      |
| Smoke, critical path and regression sets                   | Phase 3                                                       |
| What runs when, CI cost, environment, reuse                | Phase 3                                                       |
| Production is read-only                                    | Phase 3                                                       |
| Test plan for a ticket or release                          | Phase 3, `canary run-plan list`                               |
| Test execution                                             | Exists: `canary.run/1`                                        |
| Manual results                                             | `coverage-map` P6, by key                                     |

## Limits

- A key proves a link, not that the test checks the case. `canary-cassandra`
  finds some tests that prove nothing; the rest needs a person.
- A level is what the team says it is. Canary only disputes it when the
  ran-against label disagrees.
- Canary reads environment and client names in case files, not in test code.
- `blocked` works only for Playwright tests that use the annotation. Other
  runners report missing setup as a fail or a skip.
- Pytest and Maestro results may not link to a case. They're counted as
  unlinked, and the test's key still comes from its source.
- Putting a key or level in a title can change the test's identity, so its flake
  history starts again and its quarantine entries need updating. This affects
  Vitest and Postman most. Playwright's `tag` option leaves the title alone.
- With `pattern`, canary can't see that a deleted key was never retired, because
  it doesn't know which keys were issued.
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
- **Readers:** result rows carry titles and tags, and the Playwright report
  reader reads tags and the `blocked` annotation. `canary.run/1` gains the
  optional `blocked` reason. Run history gains optional `tags` and `blocked`.
- **Conformance registry:** rows for `cases check` and `run-plan check`, as ADR
  0010 requires.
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
2. Each item under "fails on" has a test that exits 1, and each under "only
   reports" has one that exits 0 and prints it.
3. Finding no cases exits 3 and says so. So does reading no test files.
4. A case with tests at three levels, reasons for two and nothing for three
   shows 3 tested, 2 left out and 3 missing.
5. Every level id and accepted spelling is tested. An unknown one is counted,
   not dropped.
6. Each row of the examples table is a test, and gives the answers shown.
7. Existing `coverage-map` tests pass unchanged, except those that expect a
   newly recognized level to be unplaced.
8. A repo with no `.canary/cases.json` gets the same `@case:` output as before.
9. One real report each from Playwright, Vitest and Postman links its results to
   their keys. One each from pytest and Maestro links them or counts them as
   unlinked. A result with a key and no file still links.
10. A file with a tagged unit test for one case and a tagged contract test for
    another shows each case at its own level only.
11. A web and mobile case with only a web test shows mobile as `missing`. If
    that test states no platform, it shows `unknown`.
12. A Playwright test with a `blocked` annotation shows as blocked with its
    reason in `canary cases`, and as skipped in `coverage-map`.
13. Deleting the newest case and running `canary cases new` gives a new number.
14. Deleting a case without retiring its key fails `check`.
15. A `format` with an area, a `format` without one, and a `pattern` each accept
    a good key and reject a bad one.
16. `check` gives the same exit code with and without results.

### Phase 2

1. Each rule marked `check` has a passing and a failing example.
2. Changing one shared file prints that file once, with every case that uses it.
3. `expand` stops on a loop and names it.
4. `export` makes no network call and leaves out parts.
5. An empty or unreadable list of forbidden names prints "names: not checked".
6. On one real area, someone who doesn't know the feature can follow a case
   without asking for help.

### Phase 3

1. A case and level in no moment is always listed.
2. A write case planned for a read-only environment is always listed.
3. A pass with a different commit, environment, level or label is never offered
   for reuse.
4. `canary run-plan list` prints every key in the areas it's given.
5. The first report on a real repo is checked by hand before anyone acts on it.

## Order of work

| Phase | What you can do after it                                                    | Depends on |
| ----- | --------------------------------------------------------------------------- | ---------- |
| 1     | See each case at eight levels, linked by key                                | Nothing    |
| 2     | Write and maintain manual cases, and drop any repo-local copy of this skill | Phase 1    |
| 3     | See what runs for nothing and what never runs                               | Phase 1    |

A repo that already has manual cases linked by title moves over one area at a
time: give each case a key, tag its tests, move the catalog code to `external`,
then delete the title links.
