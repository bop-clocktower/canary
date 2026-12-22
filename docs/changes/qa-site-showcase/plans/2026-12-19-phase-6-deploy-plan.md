# Phase 6: canary's own data and the deploy

Spec: [proposal](../proposal.md), "Canary's own feed and the deploy". Criteria
22–24. Issue #1151.

## Decisions

| #   | Decision                                                                                                                                                                |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Two jobs. `build` runs repo and registry code and never sees the deploy token. `deploy` holds the token, has no checkout and runs one exactly pinned CLI.               |
| D2  | The leak check is a wrapper, `scripts/site-leak-check.mjs`. The repo's scanner calls an empty tree clean, passes without a denylist, and prints what it matched.        |
| D3  | `scripts/node-junit-reporter.mjs` replaces Node's `junit` reporter, which writes no file name. `canary-starling` leaves out a run whose tests have none.                |
| D4  | Two `ts` tests had absolute paths in their titles. The leak check found them. The titles are now relative, so a test also has the same name on every machine.           |
| D5  | History keeps 120 runs: 30 for each of four suites, which is all a feed reads. With 30 days of history the feed stays at 4.6 MB, about 330 KB compressed.               |
| D6  | `site-deploy.yml` has no entry in the required or advisory lists. Those hold pull request checks, and it never runs on one. The `Vercel` status entry names it instead. |

## How it is tested

`ts/test/site-deploy-workflow.test.ts` runs the workflow's own step bodies under
`bash -e`, the shell Actions uses: a failing suite, a missing report, no runs at
all, a leak, each missing secret and a failed deploy.

## Not proven before the first real run

- The deploy itself: no `VERCEL_*` secrets exist yet.
- Whether a CLI deploy posts a `Vercel` status on `main`.
- The `skills-e2e` suite inside this workflow. `cry-e2e.yml` runs the same
  steps.

## When it merges

`schedule-watchdog.yml` is red until the first daily run, because a schedule
with no run on record is an abstention. The daily run is red until the secrets
exist.

## After review

An independent review asked for changes. Fixed, each with a test:

- A suite that broke before its tests ran was left out, so the last good run
  stayed on the page as the latest. `scripts/site-record.mjs` now records one
  failed run whenever a suite exits nonzero and its report does not show a
  failure, or cannot be read. `canary-starling` keeps a run that took 0 ms.
- A report cut off by a timeout no longer stops the other suites or the history.
- Without a denylist under Actions the leak check says so, instead of reporting
  a match. A scanner that crashes is an abstention too.
- A run on another branch fails with NOT DEPLOYED; it used to end green.
- The deploy token is given to two steps, not the job, and not to the step that
  installs the CLI.
- Two tests with the same name in one file stay two tests.
- The steps that need a built engine are tested from `agents/skills`, which has
  one in CI.
