---
status: approved
date: 2026-12-28
keywords:
  - proof-first
  - check
  - audit
  - verify
  - proof
  - ci-cost
inputs:
  - STRATEGY.md (Intent, Proof, Real use)
  - docs/changes/ran-against/proposal.md (PR #2146)
---

# Proof first: three commands that say what was proved

**Keywords:** proof-first, check, audit, verify, proof, ci-cost

**Renamed 2026-12-28.** This was the "v12" spec. Breaking fixes made the next
release 12.0.0 before any of this was built, so the spec no longer names a
version.

**Pilot changed 2026-12-28.** The pilot is now `anti-kragle`, a small public
app. Its question is "does it work against the real thing?" instead of "where is
the waste?". The first read-only run is in
[What the pilot found](#what-the-pilot-found).

## Overview

### Problem

Canary has 41 top-level commands and 43 skills. A new user can't tell which ones
matter. The useful detectors are split between the engine and four skills, each
with its own way to run. None of them says where CI time goes or whether a user
journey was ever tested for real.

### Who it's for

Teams of up to about 15 who build web and API apps in JS/TS with AI agents, and
may have no more than one tester. People outside the team open PRs too, so a
finding has to make sense to someone who doesn't know the repo. The size comes
from one team, so treat it as a starting guess.

### Goals

1. `canary check` finds tests that can't be trusted, on the files a PR changed.
2. `canary audit` shows what CI time buys, and what runs more than once.
3. `canary verify` proves the journeys that matter against a running app.
4. Everything the harness calls today keeps working.
5. A new user meets three commands, not 40 names.

### Not in this change

- Deleting tests, or writing a diff that deletes them. `STRATEGY.md` says we
  don't tell people to delete tests. Canary shows the evidence and a person
  decides.
- A single health score.
- An AI browser runner. `verify` uses Playwright and plain HTTP.
- New support for Python, PHP or mobile. What works today stays.
- A new dashboard. The canary site already shows our results.

### Later

- **Mobile end-to-end tests.** An adapter for Maestro flows inside these three
  commands, once these are out and stable. Not a separate mobile agent. This
  spec adds no mobile hooks. Setup and build time will need their own optional
  fields, so `duration_ms` keeps meaning test time only.

## Decisions made

| #   | Decision                                                                      | Why                                                                                                                       |
| --- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| D1  | "Ran against" labels come first                                               | `audit` and `verify` both need to know what a result proved                                                               |
| D2  | The team sets the label and canary can only lower it                          | Decided in the "ran against" spec. A test hook can see a mock, but can't prove a backend is real                          |
| D3  | `check` fails only on files the PR changed                                    | Failing a PR for old findings elsewhere teaches people to ignore the check                                                |
| D4  | When `check` can't tell what changed, it scans everything                     | A narrower scan that guesses wrong is a false green. It prints the reason, and what fails the run is set out below        |
| D5  | `audit` reports wait time and machine time separately                         | Splitting a suite across machines cuts the wait and can raise the cost                                                    |
| D6  | `audit` ranks and never edits                                                 | It has to be right about waste before anyone acts on it                                                                   |
| D7  | `verify` uses the journeys in `.canary/coverage.json`                         | Canary already reads them there. A second journeys file would drift                                                       |
| D8  | `verify` reads the journeys from the base branch                              | Otherwise a PR could remove the journey it breaks                                                                         |
| D9  | Work lands on `main` in small PRs, with no long-lived branch                  | Our merge queue and post-merge checks run on `main`. New commands can ship in a minor release                             |
| D10 | Old commands print a notice and still work                                    | Other tools call them. Removal needs its own decision                                                                     |
| D11 | `check` runs the detectors we already ship. It doesn't port the skill scripts | Skill scripts can't import engine code (ADR 0010, ADR 0051), so a port means two copies or losing the skills' own options |

### Alternatives considered

| Option                                | For                       | Against                                                             |
| ------------------------------------- | ------------------------- | ------------------------------------------------------------------- |
| Start again from an empty repo        | Clean start               | Throws away tested detectors, and breaks every caller               |
| Cut the old commands and skills first | Simple surface right away | We have no usage numbers yet, so we'd be guessing                   |
| Port the detectors into the engine    | One process, one language | About 7,000 lines to move, and the skills' own options have no home |

## Technical design

### `canary check`

```text
canary check [path] [--base <ref>] [--only <names>] [--baseline <file>]... [--json]
```

| Name            | Finds                                          | Comes from             |
| --------------- | ---------------------------------------------- | ---------------------- |
| `vacuity`       | Tests that pass without proving anything       | `canary vacuity-check` |
| `isolation`     | Tests that depend on each other or their order | `canary-savant`        |
| `time-dep`      | Tests that depend on the clock or timezone     | `canary-blackhawk`     |
| `removed-tests` | Tests deleted or skipped without a record      | `canary-katana`        |

- With `--base`, only findings in changed files can fail the run. The rest are
  one line: "14 older findings in files this PR didn't change". Without it, the
  whole path is scanned. A deleted or renamed test file counts as changed.
- If the base can't be found, it scans everything, says why, and any finding
  that isn't in a baseline fails the run.
- If the test setup changed (lockfile, test config, `tsconfig`), it also scans
  everything and says why. The base is known, so only findings in changed files
  fail the run.
- `--baseline` takes the baseline files we have today and can be given more than
  once. Each file already names the tool that wrote it
  (`ts/src/core/scan-baseline.ts`), so `check` matches it to its detector. A
  file no detector owns is a usage error.
- `removed-tests` has no baseline. Its record is the ledger,
  `.canary/quarantine.json`, and `check` never writes to it. Deleted tests can
  only be seen with a base. Without one it checks skipped tests, and says so.
- Exit codes: 0 clean, 1 new findings, 2 a usage error or a baseline file that
  can't be read, 3 nothing could be checked. Zero tests scanned is 3, never 0.
- Each finding says what is wrong, why it matters and what to do, with no
  codenames.
- Two parts are new, and each gets its own PR: following TypeScript path
  aliases, and failing on a quarantine entry whose date has passed. With
  `--base`, an expired entry fails the run only when its test file changed, by
  the same rule as any other finding.
- What it can't catch: a PR that breaks an unchanged test by editing the code or
  helper it uses. That finding shows up as an older one. A full scan on `main`
  catches it.

`vacuity` calls the engine's own scanner, the one behind `canary vacuity-check`.
`canary-cassandra` is a wrapper around that same scanner, so running it too
would only repeat the work. The other three are skill scripts: `check` starts
each as its own process, reads its `--json` output and merges the results. That
costs up to three extra processes per run. All of them stay usable on their own,
with all their options.

- It always runs the copy that ships with canary, never one from an overlay or
  the repo. Otherwise a PR could replace the detector that checks it (ADR 0055).
- If a detector crashes or its output can't be read, `check` names it and exits
  3, unless another detector has a new finding. Then it exits 1. It never drops
  a detector quietly.
- One detector is wired in per PR. #1982 and #1986 are fixed with `vacuity`,
  because both are wrong answers in it.

### `canary audit`

```text
canary audit <folder> [--compare <folder>] [--json]
```

The folder holds one folder per CI run, and each run holds one folder per job:

```text
results/
  run-101/
    jobs.json
    unit-tests/results.xml
    e2e-shard-1/run.json
```

- The result files are `canary.run/1` files or JUnit reports. They don't name
  their CI job, so the folder does.
- `jobs.json` is optional. It is the job list GitHub's API returns for one
  workflow. One commit starts several workflows, so a run's folder can hold
  several lists (`jobs*.json`), and they are added up. The
  [hand count](./audit-hand-count.md) showed why: every repeat in this repo is
  between two workflows. Other CI systems can come later.
- A job in `jobs.json` with no matching folder keeps its time and is listed as
  having no results. A folder with no matching job is listed as untimed. Neither
  is dropped.
- Canary makes no network calls and needs no CI minutes. The guide shows how to
  download both.

It reports:

1. **Time:** wait time and machine time for the whole pipeline and for each job.
   Without `jobs.json` it reports test time only, and says so.
2. **Repeats:** the same test run by more than one job in the same CI run, with
   the time the extra runs took. Retries, shards and different browsers are not
   repeats. A repeat with a different "ran against" label is listed apart,
   because it can prove something different.
3. **What the time bought:** test time by label, with unknown as its own row.
4. **Before and after:** with `--compare`, the same numbers for both folders of
   runs. It prints how many runs are in each set, and gives no verdict on fewer
   than five.

It can't see work hidden inside a step, such as an app built twice by one
script. The report says so.

If no results can be read, it says that nothing was measured. It never prints
"no repeats" for an empty input. If a report doesn't name the browser, the
report says that browser runs may be listed as repeats. Run files from canary's
reporter do name it, in a `project:` tag.

### `canary verify`

This part gets its own spec before any code. What is settled here:

- It runs the critical journeys from `.canary/coverage.json`, as that file
  stands on the base branch. If that file points to another one with
  `journeys.from`, that one is read from the base branch too. Marking a journey
  as critical is a new optional field, and removing the mark in a PR has no
  effect on that PR.
- With no critical journeys, it exits 3 and says none are marked. That is never
  a pass.
- A journey passes only on a live pass, by the "ran against" rules. A mocked,
  disputed or unknown result makes it "not proved", and the run fails.
- On a PR it runs the journeys the change can affect. All of them run on `main`
  or nightly.

Still open for that spec: how a change maps to a journey, how login and test
data work, and the time limit on a PR.

### Contracts

Changes are additive and wait for the slice that needs them. The label field is
`ran_against`, from the "ran against" spec. We don't add `proof_source`:
`canary.assessment/1` already has `evidence.tier` with a `heuristic` value, and
two fields with the same word would confuse readers. Test cost uses the existing
`duration_ms`.

### Old commands

The notice goes to stderr, once per run. Stdout and the exit code don't change,
so `--json` output still parses.

### Assumptions

- Node 20 or later, and a git checkout.
- `--base` needs the base commit. A shallow CI checkout may not have it, and the
  guide shows how to fetch it.
- The files given to `canary audit` are on disk already, in the folder layout
  above.

### Where we prove it

| Step | Target                                               | What it has to show                                                         |
| ---- | ---------------------------------------------------- | --------------------------------------------------------------------------- |
| 1    | The canary site and this repo's own CI               | Every command works in public, on our own results                           |
| 2    | `anti-kragle`, read-only (first run done, see below) | Whether passing tests mean the app works against the real thing             |
| 3    | `anti-kragle` again, as an advisory check            | Findings get acted on, and the breaks its tests missed in step 2 are caught |

The canary site is a weak test of labels, because most of its suites are unit
tests. It is a good test of `verify`: a real public page with no login.

`anti-kragle` is a weak test of `audit`, because we found little waste in its
tests. `audit` is proved on this repo's own CI instead. Before we trust it, we
count the repeated runs there by hand and compare.

### What the pilot found

We ran canary 12.0.0 on `anti-kragle` at commit `579078b` on 2026-12-28. The
three new commands don't exist yet, so this used the commands we ship today plus
checks by hand. We didn't touch the app's hosted database.

**The tests pass, and that says little about the app.**

| Measure                  | Result                           |
| ------------------------ | -------------------------------- |
| Tests passing            | 328, none against a real backend |
| Line coverage, core      | 96%                              |
| Line coverage, web       | 31%                              |
| Deliberate breaks caught | 9 of 17                          |

A deliberate break is a small change that makes the app wrong on purpose. The
tests stayed green when the collection was never saved, when deletes were never
queued for sync, and when notes and quantity were left out of the backup.

**Bugs found.** The first six are in the app, the last is in its install:

1. Cloud backup is rejected by a database built from the repo's own migrations.
   The save names a unique constraint that no migration creates. The hosted
   database may have been changed by hand, so it could behave differently.
2. Imported Pick-a-Brick parts disappear on reload.
3. Sets restored from the cloud don't show, and the next edit wipes them from
   local storage.
4. Adding a set you already own resets its notes and quantity.
5. The app says "Backed up" when the cloud read failed and nothing was sent.
6. The LDraw export writes every part as `3024`.
7. A clean `npm ci` fails because the lockfile doesn't match.

Work on these in `anti-kragle` is in progress.

#### What canary got right

- It ranked the risky files usefully.
- `ci-ready` said the repo is not ready, and named the main screens with no
  tests.
- It skipped flakiness and runtime when it had no data, and said so.

#### What canary missed

- All seven bugs.
- A test that asserts the wrong value. It expects `3024` for every part, so
  correcting the export makes the suite fail.
- A mocked call the real schema rejects. The backup test checks the call on a
  mock and passes.

#### Where canary was misleading

- `critical-paths` passed with "0 of the top 5 area(s) uncovered". It read a
  risk list from 2026-06-21 and gave no warning about its age. `App.tsx` has 0%
  line coverage. It ranks 6th in that list and 3rd in a fresh one.
- `FLAKE-002` raised two critical findings, and both were false. Its advice
  names a Playwright call, but these are Vitest unit tests.
- `vacuity-check`, run on the scripts tests, said "All 25 run test(s) passed"
  when it had skipped 9 of the 25.

**Not checked:** `canary-savant` was not run, so the pilot says nothing about
tests that depend on each other. `canary-blackhawk` was not run either.

### Proposed follow-ups

These come from the pilot. The three misleading results are fixed. The other two
are not built or approved, and are not part of the three commands until someone
decides so.

| Proposal                                                                                     | Pilot finding behind it                          | Status       |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------ |
| Warn when the risk list is old                                                               | `critical-paths` passed on a list six months old | Built        |
| Show skipped tests in the `vacuity-check` result                                             | 9 of 25 skipped, reported as passed              | Built        |
| Stop `FLAKE-002` flagging awaited timers in unit tests, and drop the Playwright advice there | Two false critical findings                      | Built        |
| Flag a mocked backend call that nothing checks against the real schema                       | The cloud backup call                            | Not approved |
| Offer deliberate breaks as a check on whether the tests notice                               | 8 of 17 breaks went unnoticed                    | Not approved |

## Integration points

### Entry points

- New commands: `canary check`, `canary audit`, `canary verify`
- `action.yml`: today it only fails with a removal notice. It becomes a thin
  wrapper around `canary check` in the last slice

### Registrations required

- New engine modules in both `entropy.entryPoints` lists
- The gate registry, for each command that can pass or fail

### Documentation updates

- `README.md` leads with the three commands
- One guide per command, each with a "what this can't catch" section
- `CHANGELOG.md`, with a table from old names to new ones

### Architectural decisions

Three ADRs: `check` fails only on changed files, `check` runs the shipped
detectors instead of porting them, and journeys are read from the base branch.

### Knowledge impact

New terms: repeat, wait time, machine time, not proved.

## Success criteria

1. When a PR changes one test file, `canary check --base` doesn't fail on a
   finding in any other file, and prints how many older findings there are.
   (Goal 1)
2. If the base can't be found, then `canary check` scans everything, says why
   and fails on any finding not in a baseline. If only the lockfile changed, it
   scans everything, says why and doesn't fail on a finding in an unchanged
   file. (Goal 1)
3. If no tests were scanned, then `canary check` exits 3. (Goal 1)
4. For each detector, `canary check --only` reports the same findings as running
   that detector on its own. (Goals 1, 4)
5. When one test ran in three jobs of one CI run, `canary audit` lists it once,
   with the time of the two extra runs. Two shards of one suite, or two
   browsers, list nothing. (Goal 2)
6. When a suite is split across machines, `canary audit --compare` shows a
   shorter wait and the change in machine time as two numbers. (Goal 2)
7. On this repo's own CI results, `canary audit` lists the same repeated runs as
   a count made by hand first. (Goal 2)
8. If a critical journey has only mocked or unknown results, then
   `canary verify` fails and names it. (Goal 3)
9. If a PR removes a critical journey from `.canary/coverage.json`, then
   `canary verify` still requires it on that PR. (Goal 3)
10. The existing test for the commands the harness calls passes with no edits to
    its expectations, in every slice. (Goal 4)
11. The README's first screen names three commands and no codenames, and
    `canary --help` lists those three first. (Goal 5)
12. If a baseline file can't be read, then `canary check` exits 2 and names the
    file. (Goal 1)
13. A test that imports its target through a `tsconfig` path alias gets the same
    findings as one that uses a relative path. (Goal 1)
14. If a quarantine entry's date has passed, then a full `canary check` exits 1
    and names the test and the date. (Goal 1)
15. If `canary audit` can read no results, then it says nothing was measured and
    lists no repeats. With `--compare` and fewer than five runs in a set, it
    prints the numbers and no verdict. (Goal 2)
16. If no journey is marked critical, then `canary verify` exits 3. (Goal 3)
17. An old command prints its notice on stderr, and its stdout and exit code are
    the same as before. (Goal 4)
18. A baseline file written by `canary-savant` today works with `canary check`
    unchanged. A file that no detector owns exits 2. (Goals 1, 4)
19. If a detector crashes and no other detector has a new finding, then
    `canary check` exits 3 and names it. (Goal 1)
20. When the repo has its own skill named `canary-savant`, `canary check` still
    runs the shipped one. (Goal 1)
21. If a job in `jobs.json` has no results folder, then `canary audit` still
    counts its time and lists it as having no results. (Goal 2)

## Implementation order

We stop after each slice to look at the results.

1. **Labels:** build the "ran against" spec and label our own suites.
2. **`canary audit`:** run it on this repo and compare it with a count made by
   hand.
3. **`canary check`:** `vacuity`, `isolation`, `time-dep`, `removed-tests`, one
   PR each. Then path aliases and quarantine dates.
4. **`canary verify`:** its own spec, then the canary site, then the pilot.
5. **Cuts and release:** gather usage first, then write the exact keep and
   archive list for approval. Rewrite the README, bring back the Action and cut
   the release.
