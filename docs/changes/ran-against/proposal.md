---
status: approved
date: 2026-12-28
keywords:
  - ran-against
  - proof
  - live-run
  - mock-detection
  - coverage-map
  - run-history
inputs:
  - STRATEGY.md (Proof)
  - brainstorming session 2026-12-28 (the team labels, canary checks)
---

# Ran against: every result says what it ran against

**Keywords:** ran-against, proof, live-run, mock-detection, coverage-map,
run-history

## Overview

### Problem

A mocked test and a live run look the same in canary's results. `coverage-map`
marks a cell `covered` when a test ran inside the window
(`ts/src/coverage-map/grading/cell.ts:138`), whatever it ran against. A journey
can read as covered when nothing ever touched the real system.

### Goals

1. A result can say what it ran against. One that doesn't say is unknown.
2. Unknown never counts as a live pass.
3. A live label that the test's own code contradicts doesn't count either.
4. The coverage report shows live passes next to coverage.

### Labels

| Label          | Meaning                                                                  |
| -------------- | ------------------------------------------------------------------------ |
| `live`         | The real app and its real backend, in any environment, a laptop included |
| `fake-backend` | The real app, with a stand-in answering for its backend                  |
| `mocked`       | Parts of the code under test were replaced inside the test               |
| no label       | Unknown                                                                  |

`disputed` is not a label anyone can set. Canary reports it when a `live` label
meets a mock in the test file.

### Not in this change

- Watching the run to see what it really talked to. It can come later and use
  the same labels.
- Guessing a label from a URL, an environment name or a suite name.
- Failing a build. This change only reports.
- Labels on manual tests, and labels in the remote history store.
- A way to accept a disputed test. We'd want to see real disputes first.

## Decisions made

| #   | Decision                                                                           | Why                                                                                                                      |
| --- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| D1  | The team labels, canary checks                                                     | Only the team knows what the run pointed at. Reading code alone can find a mock but can't prove there wasn't one         |
| D2  | The label belongs to the run, not to a file pattern                                | The same file can run mocked on a PR and live at night. A pattern would give both the same label                         |
| D3  | A Playwright test can carry its own label. If the run has one too, the weaker wins | A test marked `live` must not turn a mocked PR run into live proof. Order: `live`, `fake-backend`, `mocked`              |
| D4  | Canary can dispute a `live` label. It never raises one                             | A wrong dispute costs a look. A wrong `live` hides a gap                                                                 |
| D5  | The mock check runs when the report is built, and is not stored                    | A better check later re-judges old results without rewriting history                                                     |
| D6  | `covered` keeps its meaning. Live passes are a second number                       | ADR 0056 says a cell measures coverage, not health. Changing it would turn every unlabelled repo's report red on upgrade |
| D7  | The number is called "passed live", not "proven"                                   | One live test passing doesn't prove everything a journey should do. "Proven" needs the Intent track                      |

### Alternatives considered

| Option                                  | For                                  | Against                                                                    |
| --------------------------------------- | ------------------------------------ | -------------------------------------------------------------------------- |
| Canary watches the run                  | Hardest to fool                      | Needs work per test runner, and starts with Playwright only                |
| Canary reads the code and picks a label | No setup                             | Can't tell a live run from one whose mock it doesn't recognize             |
| `covered` requires a live pass          | One number, and it is the strict one | Breaks every existing report, and unit tests could never count as coverage |

## Technical design

### Where the label comes from

| Source                                    | How                                                         |
| ----------------------------------------- | ----------------------------------------------------------- |
| `canary history record`                   | `--ran-against <label>`                                     |
| The canary Playwright reporter's run file | Option `ranAgainst`, else `CANARY_RAN_AGAINST`              |
| One Playwright test                       | Annotation `{ type: 'ran-against', description: 'mocked' }` |
| Raw reports passed with `--results`       | The Playwright annotation only. Everything else is unknown  |

A label outside the three:

- `history record` exits 1, names the valid labels and records nothing.
- The reporter warns and leaves the label out. It never fails the test run.
- A bad annotation, or a bad label in a file canary reads, counts as unknown
  with a warning. It does not fall back to the run's label, because the test
  tried to say something different.

### Where the label is kept

Every new field is optional. A result with no label of its own takes its run's
label, and is unknown when the run has none.

- **History:** `ran_against` on `RunRecord` and `TestResultRecord`
  (`ts/src/history/record.ts:51`, `:65`). The schema version stays 3. The
  optional `order` field was added the same way (`record.ts:95`), and a bump
  would make older builds refuse the file (ADR 0030).
- **Remote history store:** it has no column for this, as with `reporter_format`
  (`ts/src/history/schema.ts:153`). `history record` prints a note when a label
  is given and the run goes to a remote store.
- **`canary.run/1`:** `run.ran_against` and `results[].ran_against`. The
  contract already tolerates unknown fields.
- **Dashboard payload:** unchanged. The label goes in the run file only. The
  reporter builds that file from the payload, so it has to carry the label
  beside it. When it merges rows that share a title, the weaker label wins.

A test whose own label was not valid is stored as `null`, so readers don't give
it the run's label. A missing field means the test said nothing.

Each record stores what the team said. Readers apply D3, so the rule lives in
one shared function in the engine.

### The mock check

It looks in the test file of each `live` result for:

- Vitest and Jest: `vi.mock`, `vi.doMock`, `jest.mock`, `jest.doMock`
- Playwright: `.fulfill(` and `routeFromHAR(` (`route_from_har(` in Python). A
  `page.route` that only blocks or passes a request through is not a mock.
- MSW and nock: an import of either package
- Python: `patch(`, `monkeypatch.setattr`, `responses` and `requests_mock`

A hit disputes every `live` result in that file and names the pattern and line.
Commented-out lines don't count. The Vitest, Jest and Python patterns build on
the ones in `ts/src/analysis/judomaster/resolve.ts`.

If the test file can't be read, its `live` results are unknown, and the report
says why.

### What the report shows

A journey **passed live** when at least one of its `api` or `ui_e2e` test files
has a live result inside the window, and that file's newest live run had no
failures. Disputed results don't count. A newer mocked run doesn't cancel an
older live one, because they answer different questions. A flaky pass counts as
a pass, as it does for coverage today. A skipped result never ran, so it counts
toward nothing here.

`unit` is left out because unit tests are meant to be isolated. `perf` and
`a11y` are left out because they don't check that a behavior is right.

Example, with made-up numbers:

```text
9 of 12 journeys covered at every automated depth
2 of 12 journeys passed live
Results in the window: 40 live, 6 disputed, 120 mocked, 300 unknown

Disputed:
  tests/checkout.spec.ts:14  labelled live, but uses route.fulfill
```

`canary.coverage/1` gains `headline.passedLive` and, on each cell, a
`ranAgainst` count of test files by label. A file with results under two labels
counts once under each. The "Results in the window" line counts single results.
`passedLive` is `null` when there are no journeys, as the other headline numbers
are. When no result carries a label, the report says "no result says what it ran
against" and how to add one. It does not print a bare 0.

### What this can't catch

- **A wrong `live` label with no mock in the test file.** The check doesn't
  follow imports, so a mock in a shared fixture, a setup file or a config is
  missed. So is a base URL that points at a fake server.
- **Code that changed since the run.** The check reads today's file. If a mock
  was removed after the run, the old result reads as live until the next run or
  until it leaves the window.
- **A live test that fakes one outside service.** It reads as disputed, even
  when the rest is real.

The guide has to say all three plainly.

### Assumptions

- `coverage-map` runs in a checkout that holds the test files.
- A run points at one kind of system. A mixed Playwright run uses annotations.
  Other runners split the run or leave it unlabelled.

## Integration points

### Entry points

- `canary history record --ran-against`
- Reporter option `ranAgainst` and `CANARY_RAN_AGAINST`
- Playwright annotation `ran-against`
- `canary coverage-map report`, with no new flag

### Registrations required

- `agents/skills/lib/contracts/run.v1.schema.json` and `records.d.mts`, which a
  test holds equal
- New engine modules in both `entropy.entryPoints` lists

### Documentation updates

- `docs/specs/canary-run-contract.md`: the two new fields
- The coverage-map and reporter docs: the labels, how to set them and what the
  check misses
- `CHANGELOG.md`

### Architectural decisions

One ADR: what a result ran against is a claim by the team, canary can only lower
it, and it is separate from coverage. It extends ADR 0056 and replaces none of
it.

### Knowledge impact

New terms: ran against, passed live, disputed.

## Success criteria

1. When `history record` gets `--ran-against live`, the stored run carries
   `ran_against: "live"`. Without the flag the field is absent. (Goal 1)
2. If the label is not one of the three, then `history record` exits 1, names
   the valid labels and writes nothing. (Goal 1)
3. A history file written before this change reads with no error, and its
   results count as unknown. (Goals 1, 2)
4. A test annotated `live` in a run labelled `mocked` counts as mocked. A test
   annotated `mocked` in a run labelled `live` counts as mocked. (Goal 2)
5. A journey whose only passing results are unknown, mocked or `fake-backend` is
   not in `passedLive`. (Goal 2)
6. A `live` result whose test file calls `route.fulfill` is reported as disputed
   with its file and line, and is not in `passedLive`. The same file with only
   `route.abort` is not disputed. (Goal 3)
7. If the test file of a `live` result can't be read, then the result counts as
   unknown and the report names the file. (Goal 3)
8. A live pass followed by a newer mocked run still counts as passed live. A
   live pass followed by a newer live failure does not. (Goal 4)
9. For the same inputs with no labels, every existing field of
   `canary.coverage/1` is identical before and after the change. (Goal 4)
10. The existing test for the commands harness calls passes with no edits to its
    expectations. (Goal 1)
11. When the reporter option and `CANARY_RAN_AGAINST` disagree, the run file
    carries the option's label. If the label is not valid, then the reporter
    warns, leaves it out and the test run's result is unchanged. (Goal 1)
12. A test with a label that isn't valid, in a run labelled `live`, counts as
    unknown and the report warns. (Goal 2)
13. When no result has a label, the report says so and how to add one, and
    prints no "passed live" number. (Goal 4)
14. When a label is given and the run goes to a remote store, `history record`
    prints a note that the label was not kept. (Goal 1)

## Implementation order

1. **Record it:** the labels, `history record`, and the reporter's run file.
2. **Show it:** the mock check, then the coverage report. Ships with step 1, so
   a `live` label is never reported unchecked.
3. **Use it here:** label canary's own suites, and fix what the report gets
   wrong before asking anyone else to try it.
