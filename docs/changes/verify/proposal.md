---
status: proposed
date: 2026-12-31
keywords:
  - verify
  - critical-journey
  - proof
  - ran-against
  - time-limit
  - proof-first
inputs:
  - docs/changes/proof-first/proposal.md
  - docs/changes/ran-against/proposal.md
  - docs/changes/wildcat/proposal.md
  - docs/changes/manual-tests/proposal.md
  - docs/changes/tester-workflows/proposal.md
---

# `canary verify`: prove the journeys that matter

## Overview

### Problem

A green test run doesn't say whether sign-in or checkout works in the running
app. In the `anti-kragle` pilot, 328 tests passed and none used a real backend.
`coverage-map` can report which journeys passed live, but nothing runs them for
a PR or fails when one has no proof.

### Goals

1. A team can mark the few journeys that must always work.
2. One command runs them against a running app and fails when one isn't proved.
3. On a PR, it runs only the journeys the change can affect. When it can't tell,
   it runs them all.
4. A PR can't drop, unmark or relabel its way past a journey it breaks. What it
   can still do is listed under [what this can't catch](#what-this-cant-catch).
5. No result reads as proof when nothing was proved.
6. No login value reaches the output.

### Assumptions

- The app is already running, and the team's tests know its address.
- The checkout has enough git history to find where the PR left the base branch.
  In CI that means a full fetch.
- The test command accepts file paths at the end, as Playwright and Vitest do.

### Not in this change

- Starting, deploying or resetting the app.
- Creating logins or test data.
- Writing tests, or an AI that drives a browser.
- Counting a manual pass as proof. The manual tests spec covers those results.
- Results per environment. That is #2161.
- Mobile.

## Decisions made

The [proof-first spec](../proof-first/proposal.md) settled that journeys come
from `.canary/coverage.json`, are read from the base branch, and pass only on a
live pass. This spec adds:

| #   | Decision                                                               | Why                                                                                          |
| --- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| D1  | `verify` runs the team's own test command                              | The suite already knows how to start the app and sign in. A second way to run it would drift |
| D2  | A change maps to a journey through the journey's `paths`               | The team already writes them. Following imports can't see a route, a queue or a database     |
| D3  | A changed file that no journey claims runs every critical journey      | A wrong guess the other way is a false green. It costs time, and the report names the file   |
| D4  | Canary never holds a login. It checks that the named variables are set | Secrets stay in CI. A missing one gives a clear message instead of a failed sign-in          |
| D5  | One live pass is needed, and any failed test in the journey fails it   | One passing test shouldn't hide a broken one beside it                                       |
| D6  | A journey still running at the time limit is not proved                | Stopping early is not a pass                                                                 |
| D7  | The run command comes from the PR, and the requirements from the base  | A PR has to be able to move its tests. It must not be able to lower the bar                  |

### Alternatives considered

| Option                                     | For                         | Against                                                          |
| ------------------------------------------ | --------------------------- | ---------------------------------------------------------------- |
| Read saved results instead of running      | Fast, no app needed         | An old pass says nothing about this change                       |
| Map changes by imports                     | Nothing to write down       | Misses API calls and config, so it can skip a journey it affects |
| Always run every critical journey on a PR  | Simple, nothing is skipped  | Slow on every PR, and teams switch slow checks off               |
| Canary runs Playwright with its own config | Same setup in every project | Ignores the team's login setup, fixtures and projects            |

## Technical design

### Command

```text
canary verify [--base <ref>] [--list] [--json]
```

- `--base` is for PRs. Without it, every critical journey runs. Use that on
  `main` or nightly.
- `--list` prints which journeys would run and why, and runs nothing.

### Config

```json
{
  "schema": "canary.coverage-config/1",
  "journeys": [
    {
      "id": "checkout",
      "critical": true,
      "paths": ["src/checkout/**", "e2e/checkout/**"]
    }
  ],
  "verify": {
    "command": ["npx", "playwright", "test"],
    "report": "test-results/results.json",
    "ranAgainst": "live",
    "env": ["E2E_USER", "E2E_PASSWORD"],
    "minutes": 10,
    "unrelated": ["docs/**", "**/*.md"]
  }
}
```

| Field        | Meaning                                                                      | On a PR, read from         |
| ------------ | ---------------------------------------------------------------------------- | -------------------------- |
| `critical`   | This journey has to be proved. Default `false`                               | Base                       |
| `paths`      | Code and tests that belong to the journey. This field exists today           | Base, plus any the PR adds |
| `command`    | Program and arguments. The test files are added at the end. No shell is used | PR                         |
| `report`     | Where that command writes its results, in any format `coverage-map` reads    | PR                         |
| `ranAgainst` | The label for the run, by the "ran against" rules                            | The weaker of base and PR  |
| `env`        | Names of variables the tests need. Names only, never values                  | Base, plus any the PR adds |
| `minutes`    | Time limit for the whole run. Default 10                                     | Base                       |
| `unrelated`  | Files that can't affect any journey                                          | Base                       |

- A journey from a template is marked by declaring its `id` with
  `"critical": true`. If `journeys` points to another file, that file is read
  from the base branch too.
- "Base" means the commit where the PR left the base branch, the same one its
  changes are measured from.
- Everything else that shapes a journey also comes from the base: `extends`,
  templates, `notApplicable`, `noUi` and `ignore`.
- `coverage-map` ignores `verify` and `critical` when it grades. Its numbers
  don't change.
- If the base has no critical journey or no `verify` block, the PR exits 3. So
  the first PR that adds this config exits 3, and it takes effect once merged.
  Make `verify` a required check only after that.
- These are config errors and exit 2: a missing `command` or `report`, a
  `minutes` that isn't above zero, and a journey that is both critical and
  `notApplicable`.
- When a PR changes any of these fields, the report says which.

### Which journeys run

First match wins, for the whole change:

1. No `--base`: all critical journeys.
2. A lockfile, test config or the coverage config changed: all of them. That
   includes files and templates the coverage config points to. `canary check`
   already has the list for the first two.
3. A changed file matches no journey's `paths` and isn't in `unrelated`: all of
   them. The report names the file.
4. Otherwise: the critical journeys whose `paths` match a changed file.

A critical journey with no `paths` runs on every PR, because canary can't tell
what affects it. Deleted files count as changed, and so do both names of a moved
file.

A file that matches only journeys that aren't critical runs nothing. The team
said where that file belongs.

If no critical journey is affected, `verify` runs nothing, says "not needed for
this change", lists the journeys it left out and exits 0. It never prints that
they passed.

### Which tests run

The `api` and `ui_e2e` test files that belong to those journeys. `coverage-map`
places a file by the journeys named in past results, then by `paths`, then by
its deployable. There are no results before the run, so `verify` uses only the
last two. A critical journey with no such file is not proved. The report says it
has no test to run.

### Running

1. Check that every name in `env` is set and not empty. If one isn't, print the
   names, run nothing and exit 3.
2. Run the command once, with all the files. Pass the environment through. If it
   can't be started, say so and exit 2.
3. At the time limit, stop the command and everything it started.
4. Read the report. It counts only if it changed after the command started, so
   an older file is never read as this run's result. If it is missing, old or
   unreadable, nothing is proved.
5. Match results to the files that were asked for. A file with no result is
   named. Results from other files are listed and prove nothing. If the time
   limit was hit, no journey is proved, because some reports leave out the tests
   that were never reached.

Playwright reads each file argument as a pattern, so special characters in a
path need escaping. If a path still doesn't match, step 5 names the file.

Text copied from the tests goes through the redaction canary already uses.
Values of the variables in `env` are removed as well, however short, and also
when they are written for a URL, JSON, HTML or base64.

### Verdicts

| Verdict    | When                                                                                           |
| ---------- | ---------------------------------------------------------------------------------------------- |
| Proved     | At least one test passed live, and none failed                                                 |
| Failed     | A test failed, whatever its label                                                              |
| Not proved | Anything else: only mocked, disputed or unknown results, all skipped, no tests, time limit hit |

- Labels follow the "ran against" rules, including the check for mocks in the
  test file. Canary can only lower a label. That check reads JavaScript,
  TypeScript and Python. Files in other languages keep their label and are
  listed as unchecked.
- `verify.ranAgainst` labels the whole run. A test's own label still applies,
  and the weaker one wins.
- A mocked pass beside a live one doesn't block the journey. It is counted.
- A test that passed on a retry counts as a pass, and the report says so.
- Skipped tests are listed by name, so a journey can't go quiet unnoticed.
- If the command fails but every test in the report passed, the run fails. The
  report gives the command's exit code.

```text
2 of 3 critical journeys proved

FAILED      none
NOT PROVED  checkout   3 passed, all mocked
PROVED      sign-in    2 passed live
            search     1 passed live, 1 skipped: "filters by price"

Ran all 3: src/lib/http.ts belongs to no journey
```

### Exit codes

| Code | Meaning                                                                                                         |
| ---- | --------------------------------------------------------------------------------------------------------------- |
| 0    | Every journey that had to run is proved, or none was needed for this change                                     |
| 1    | At least one is failed or not proved                                                                            |
| 2    | Usage error, a config that can't be read or isn't valid, or a command that can't be started                     |
| 3    | Nothing could be checked: no journey is marked critical, a variable isn't set, or the base has no usable config |

CI has to treat 3 as a failure. Otherwise a PR can get past a journey by making
the check impossible to run.

`canary check` falls back to scanning everything when the base is missing.
`verify` can't, because it would have to trust the PR's own list of journeys.

### Login and test data

The team's suite handles both, and the guide covers:

- signing in once and reusing the session
- a test account used only for this
- tests that make their own data with a unique name, so two PRs can run at once
- never running a test that writes data against production

A PR from a fork gets no secrets, so a journey that needs a login exits 3 there.
The guide says to run those after merge. It also says never to use
`pull_request_target` for this, because that gives a stranger's code the
secrets.

### What this can't catch

- **A wrong `live` label.** If the app itself is set up with a fake backend, the
  test file looks clean.
- **A weakened test.** A PR can edit a journey's test so it checks less.
  `canary check` catches some of these.
- **A faked run.** The command and report path come from the PR, so a PR can
  point them at a script that writes a passing report. The report says when
  either one changed, so a reviewer can look.
- **Wrong `paths`.** If a file is listed under the wrong journey, the right one
  is skipped on the PR. The full run on `main` or nightly is the backstop.
- **An old deployment.** Canary doesn't know which commit the app is running.
  Start `verify` after the deploy finishes.
- **What the tests don't check.** "Proved" means the tests passed live. It
  doesn't mean the journey has no bugs.

## Integration points

- **Reused:** change detection and the test-setup list from `canary check`, and
  config, test placement and labels from `coverage-map`.
- **New:** reading the config and templates from a commit, a label for a whole
  run, choosing journeys, running with a time limit, and verdicts. The current
  test runner stops only the process it started, so a dev server or browser
  could be left running. Stopping the rest works differently on Windows, so
  phase 2 tests it there too.
- **Registrations:** both `entropy.entryPoints` lists and the gate registry.
- **Docs:** a guide for `verify`, the config table in the `coverage-map` guide,
  the README command table and `CHANGELOG.md`.
- **ADR:** journeys are read from the base branch, already planned in the
  proof-first spec. It also records what a PR may change (D7).
- **Test run plans:** the tester workflows spec can use `critical` once phase 1
  is merged.

## Success criteria

1. If no journey is marked critical, then `verify` exits 3 and says so. (Goal 5)
2. When a PR removes a critical journey, unmarks it or narrows its `paths`,
   `verify --base` still requires it. This also holds when `journeys` points to
   another file. (Goal 4)
3. When a PR changes `ranAgainst` from `mocked` to `live`, the run counts as
   mocked. (Goal 4)
4. When a changed file matches one journey, only that journey runs. When another
   changed file matches none, all of them run and the report names that file.
   (Goal 3)
5. When only files in `unrelated` changed, `verify` exits 0, says no journey was
   needed and doesn't say any passed. (Goals 3, 5)
6. If the base commit can't be read, then `verify` exits 3 and runs nothing.
   (Goal 4)
7. A journey whose only passes are mocked, disputed or unknown is not proved,
   and the run exits 1. (Goals 2, 5)
8. A journey with one live pass and one failed test is failed. (Goal 2)
9. If every test in a journey is skipped, or it has no `api` or `ui_e2e` test,
   then it is not proved. (Goal 5)
10. If a report from an earlier run is on disk and the command writes none, then
    nothing is proved. (Goal 5)
11. At the time limit, `verify` stops the command and its child processes, and
    journeys without results are not proved. (Goal 5)
12. If a variable in `env` isn't set, then `verify` names it, starts nothing and
    exits 3. (Goal 5)
13. No value of a variable in `env` appears in the text or JSON output. (Goal 6)
14. A PR that moves a journey's tests and updates `paths` and `command` can
    pass. (Goal 4)
15. `--list` starts no process and names the reason for each journey. (Goal 3)
16. Adding `critical` and `verify` to a config doesn't change any `coverage-map`
    number. (Keeps today's behavior)
17. A deliberate break in a critical journey of the canary site fails `verify`,
    and undoing it passes. (Goal 2)
18. When a PR changes the coverage config, or a file or template it points to,
    every critical journey runs. (Goal 4)
19. When a PR unmarks a critical journey and makes it `notApplicable`, or
    changes the template it comes from, `verify --base` doesn't use that change.
    (Goal 4)
20. A critical journey with no `paths` runs on every PR. (Goal 3)
21. A chosen file with no result in the report is named, and a result from any
    other file proves nothing. (Goal 5)
22. When a PR changes `command` or `report`, the report says so. (Goal 4)

## Implementation order

We stop after each phase to look at the results.

1. **Choose:** the config fields, reading them from the base branch, and
   `--list`.
2. **Run:** the command, time limit, verdicts and exit codes.
3. **Canary site:** two or three journeys with no login, such as opening the
   landing page and a report. Run on PRs against the built site, and after each
   deploy against the public one. Advisory at first.
4. **`anti-kragle`:** cloud backup, which its tests missed. This needs a test
   database and a login, so it gets its own approval.

## Settled in review

1. **A PR can change the run command.** Taking it from the base would stop a
   faked run, but a PR couldn't move or rename its tests in one step. The report
   says when the command changed.
2. **One command.** A journey tested by both Playwright and an API runner needs
   two. `verify` names the files it didn't run, and teams can wrap both in a
   script. A list of commands can come when a real project needs it.
3. **The base is where the PR left the base branch.** A journey marked critical
   since then isn't required until the PR is updated. Using the newest commit
   would fail PRs for tests they don't have yet.
4. **The time limit is 10 minutes.** It was a guess. The canary site's three
   journeys take about 5 seconds, on a build and on the public site, so it holds
   there. `anti-kragle`'s journeys log in and use a database, so check it again
   in phase 4.
5. **A PR that affects no critical journey exits 0.** Exit 3 would block every
   docs PR wherever `verify` is a required check.
