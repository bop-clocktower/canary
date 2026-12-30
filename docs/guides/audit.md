# canary audit

Where does CI time go, and which tests ran more than once? `canary audit` reads
results you have downloaded and answers both. It makes no network calls, calls
no model and needs no CI minutes. It never says a test should go: some repeats
are there on purpose, and you know which.

## Run it

```bash
canary audit results/
canary audit results/ --json
canary audit results-after/ --compare results-before/
```

| Exit | Meaning                                                              |
| ---- | -------------------------------------------------------------------- |
| 0    | The audit was printed. Repeats are evidence, not a failure           |
| 2    | A folder doesn't exist, or a job list can't be read                  |
| 3    | No test result was read, so nothing was measured. That is not a pass |

On exit 3 the job times are still printed when there are any.

## The folder

One folder per CI run, and one folder per job inside it:

```text
results/
  pr-101/
    jobs-quality.json
    jobs-guardian.json
    unit-tests/results.xml
    e2e-shard-1/run.json
```

- **Results** are JUnit reports or `canary.run/1` files, at any depth in the job
  folder. They don't name their CI job, so the folder does. Name it after the
  job; case and punctuation don't count, so `unit-tests` is "Unit tests".
- **`jobs*.json`** is GitHub's job list. It is optional. One list covers one
  workflow, and a commit usually starts several, so put every workflow's list in
  the same folder. If two workflows have a job with the same name, name the
  folder after both, such as `nightly-unit-tests`.
- A job with no results folder keeps its time and shows `no results`. A folder
  with no job shows `untimed`. Neither is dropped.

## Get the files from GitHub

For one commit, list its workflow runs, then fetch each one's jobs and results:

```bash
gh run list --commit <full sha> --json databaseId,workflowName,event
gh api --paginate --slurp "repos/<owner>/<repo>/actions/runs/<run id>/jobs" \
  > results/pr-101/jobs-<run id>.json
gh run download <run id> --dir results/pr-101
```

`gh run download` makes one folder per artifact, so name each artifact after its
job. With only one artifact, use `--name <artifact>` and
`--dir results/pr-101/<artifact>`. Keep the runs of one event together: a commit
that ran on a PR and again on `main` is two CI runs.

Other artifacts in the folder, such as coverage files, are listed as not used.

## What it reports

- **Wait time:** from the first job being asked for to the last one finishing.
  It is what a person waits for. A CI run with a re-run job has none, because a
  re-run starts when someone clicks.
- **Machine time:** every job's time added up. Splitting a suite across machines
  usually cuts the wait and can raise this, so the two are never merged.
- **Test time:** every test's time added up. Tests that run side by side are
  added too, so it can be longer than the job.
- **Repeats:** a test that more than one job of the same CI run ran, with the
  time of the extra runs. The longest run counts as the one you needed. Retries,
  shards of one suite and different browsers are not repeats.
- **Same test, different label:** listed apart, because a run against a live
  system can prove something a mocked one can't. See
  [what a result ran against](./coverage-map.md#what-a-result-ran-against).
- **What the test time ran against:** test time by label. JUnit has no label, so
  it counts as `unknown`.

With several CI runs, the times are the usual (median) run. The time of repeats
and the time by label add up every run.

### Before and after

`--compare` prints the same numbers for both folders. With five or more CI runs
on each side it also says `shorter`, `longer` or `no clear change`. It uses the
Mann-Whitney test at 5%, which one very slow run can't decide. With fewer runs
it prints the numbers and no verdict.

## What this can't catch

- **Work hidden inside a step.** If one script builds the app twice, audit sees
  one long job.
- **The browser in a JUnit report.** JUnit doesn't name it, so the same test in
  two browsers may be listed as a repeat. The report says so. Files from
  canary's reporter do name it.
- **Shards in a JUnit report.** It doesn't name those either. A test every shard
  runs, such as a setup test, is listed as a repeat.
- **Two packages with the same file path and test name.** They read as one test,
  so it is listed as a repeat when it isn't one. The report says so.
- **Whether a repeat is worth it.** A second run under coverage may be exactly
  what you want.
- **What isn't tested.** Audit only sees tests that ran. Ask
  [`canary coverage-map`](./coverage-map.md) about gaps.
- **Jobs that hadn't finished** when you fetched the list. They are left out and
  named.

## How it works

| File                                          | What it does                             |
| --------------------------------------------- | ---------------------------------------- |
| [`cli.ts`](../../ts/src/audit/cli.ts)         | The command and its exit codes           |
| [`folder.ts`](../../ts/src/audit/folder.ts)   | Reads the folders, notes unused files    |
| [`listing.ts`](../../ts/src/audit/listing.ts) | Lists a folder's reports and folders     |
| [`jobs.ts`](../../ts/src/audit/jobs.ts)       | Reads job lists, matches folders to jobs |
| [`results.ts`](../../ts/src/audit/results.ts) | Reads JUnit and `canary.run/1`           |
| [`times.ts`](../../ts/src/audit/times.ts)     | Wait, machine and test time              |
| [`repeats.ts`](../../ts/src/audit/repeats.ts) | Finds repeats                            |
| [`compare.ts`](../../ts/src/audit/compare.ts) | Before and after, and the verdict        |
| [`report.ts`](../../ts/src/audit/report.ts)   | Builds the `canary.audit/1` JSON         |
| [`render.ts`](../../ts/src/audit/render.ts)   | Prints it for a person                   |
| [`types.ts`](../../ts/src/audit/types.ts)     | Shared shapes                            |

The design is in the
[proof-first spec](../changes/proof-first/proposal.md#canary-audit).
