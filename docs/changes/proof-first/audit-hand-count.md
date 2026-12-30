# Repeated runs in this repo's CI, counted by hand

Counted on 2026-12-29 from the job logs, before `canary audit` was written, so
criterion 7 of the [spec](./proposal.md) has something to be checked against.
Times are what the test runner printed for the whole suite.

| Event                     | Engine suite                                                         | npm suite                                      | Skills suite |
| ------------------------- | -------------------------------------------------------------------- | ---------------------------------------------- | ------------ |
| PR (`28567166`)           | 3 jobs: TS engine (127 s), PR Guardian (102 s), Fleet health (125 s) | 2 jobs: npm package (38 s), PR Guardian (31 s) | 1 job (52 s) |
| Merge queue (`5eaba16a`)  | 2 jobs: TS engine (101 s), PR Guardian, merge queue (147 s)          | 2 jobs: npm package (40 s), PR Guardian (50 s) | 1 job (62 s) |
| Push to main (`b7b31a64`) | 2 jobs: TS engine (137 s), Fleet health (97 s)                       | 1 job (25 s)                                   | 1 job (50 s) |

The engine suite had 11,739 tests (11,698 on main), the npm suite 1,044 and the
skills suite 6,108.

| Event        | Wait time | Machine time | Jobs                 |
| ------------ | --------- | ------------ | -------------------- |
| PR           | 6.9 min   | 28.5 min     | 22, one not finished |
| Merge queue  | 3.8 min   | 16.8 min     | 13                   |
| Push to main | 3.0 min   | 20.0 min     | 22                   |

The PR Guardian repeat is deliberate: it needs the coverage report, and
`guardian.yml` says why.

## What the count changed

- Every repeat is between two workflows, and GitHub's job list covers one. So a
  CI run's folder takes several job lists.
- Only the skills job uploaded results, in a format audit doesn't read. The six
  jobs that run a suite now upload JUnit, named after the job.

## What audit found

Run on 2026-12-29 on the CI of the PR that adds it (`aaf641ee`), the first
commit with uploaded results.

| Suite  | By hand | Audit                                                              |
| ------ | ------- | ------------------------------------------------------------------ |
| Engine | 3 jobs  | The same 3 jobs, 11,711 tests, 4 min 37 s of extra test time       |
| npm    | 2 jobs  | 1 job. PR Guardian's engine step failed, so its npm step never ran |
| Skills | 1 job   | 1 job, plus 15 tests wrongly listed as repeats                     |

- The 15 are in `jsx-text.test.ts`. The engine and the skills each have a file
  with that path and those test names. The report now says this can happen.
- Reading the results turned up a test that always fails in Fleet health, where
  the job hides failures. The job's own `CANARY_ORDER_PLAN` leaked into
  `order-vitest-sequencer.test.ts`. The test now clears it.
