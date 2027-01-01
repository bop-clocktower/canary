# canary verify

Which of the flows your team can't afford to break does this PR touch, and do
they still work? `canary verify` picks those journeys from your coverage config,
runs their tests once and gives each journey a verdict. It calls no model and
makes no network calls of its own. Your tests make theirs.

## Run it

```bash
canary verify --base origin/main
canary verify --list --base origin/main
canary verify
```

Use `--base` on a PR. Without it, every critical journey runs. `--list` shows
which journeys and tests would run, and starts nothing. Add `--json` to either.

```text
2 of 3 critical journeys proved

FAILED      none
NOT PROVED  checkout  3 passed, all mocked
PROVED      sign-in   2 passed live
            search    1 passed live, 1 skipped: "filters by price"

Ran all 3: src/lib/http.ts belongs to no journey
```

| Exit    | Meaning                                                                                   |
| ------- | ----------------------------------------------------------------------------------------- |
| 0       | Every journey that had to run is proved, or this change needs none                        |
| 1       | A journey failed or isn't proved, or the command failed or hit the time limit             |
| 2       | A usage error, a config that can't be used, or a command that can't start                 |
| 3       | Nothing was checked: no critical journey, no usable base, or a variable in `env` not set  |
| 128 + n | `verify` was told to stop by signal n: 130 for Ctrl-C, 143 for SIGTERM. Nothing is proved |

With `--list`, 0 means only that the list was printed.

**Treat 3 as a failure in CI.** Otherwise a PR can get past a journey by making
the check impossible to run.

## Set it up

Mark the journeys that matter and say how to run their tests, in
`.canary/coverage.json`, the same file
[`canary coverage-map`](./coverage-map.md) reads:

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

| Field        | Meaning                                                       | On a PR, read from             |
| ------------ | ------------------------------------------------------------- | ------------------------------ |
| `critical`   | This journey has to be proved. Default `false`                | The base                       |
| `paths`      | Code and tests that belong to the journey                     | The base, plus any the PR adds |
| `command`    | The program and its arguments, as a list. Required            | The PR                         |
| `report`     | The results file the command writes. Required                 | The PR                         |
| `ranAgainst` | `live`, `fake-backend` or `mocked`                            | The weaker of the two          |
| `env`        | Names of the variables the tests need. Never put a value here | The base, plus any the PR adds |
| `minutes`    | Time limit for the whole run. Default 10                      | The base                       |
| `unrelated`  | Files that can't affect any journey                           | The base                       |

- To mark a journey that comes from a template, declare its `id` with
  `"critical": true`.
- A journey can't be both critical and `notApplicable`.
- `coverage-map` ignores `critical` and `verify`. Its numbers don't change.

## Which journeys a PR needs

The first line that matches decides, for the whole change:

1. A lockfile, a test config or the coverage config changed: every critical
   journey. So does a file the coverage config points to.
2. A changed file belongs to no journey and isn't in `unrelated`: every critical
   journey. The list names the file.
3. Otherwise: the critical journeys whose `paths` match a changed file.

A critical journey with no `paths` is needed for every PR. Deleted files count,
both names of a moved file count, and so do uncommitted and untracked files.

A changed submodule affects every critical journey whose `paths` reach into it,
because git says only that it moved. Unless `paths` or `unrelated` cover all of
it, it belongs to no journey.

If the change touches no critical journey, the list says "Not needed for this
change". It never says they passed.

## Which tests prove a journey

API and end-to-end test files. A file belongs to the journeys whose `paths`
match it. If none do, it belongs to the journeys of its deployable. A critical
journey with no such file is listed as having no test to run, and isn't proved.

Python test files aren't recognised as API or end-to-end tests yet, so a journey
tested only with pytest can't be proved.

## What happens in a run

1. Every variable in `env` has to be set and not empty. If one isn't, the names
   are printed, nothing runs and the exit code is 3.
2. The command runs once, with the test files added at the end. No shell is
   used, so `&&`, pipes and `$NAME` don't work in it. Put those in a script.
3. At the time limit, or on Ctrl-C, the command and everything it started are
   stopped. It gets 10 seconds to finish its report first. On Windows it is
   stopped at once, so there may be no report.
4. The report is read. It counts only if the command wrote it during this run.
   Canary checks when the file changed and the start time inside it.
5. Results are matched to the files that were asked for. A file with no result
   is named. Results from any other file are listed and prove nothing.

On Windows, `npx`, `npm` and `node` start as they are. Tools installed as `.cmd`
files, such as `pnpm` and `yarn`, need a shell, so use `npx` or `node` instead.

With Vitest, use its JSON reporter. Its JUnit report doesn't say which file a
test is in, so nothing in it can be matched. In any JUnit report the start time
is optional and often has no time zone. Without a zone, a report can be up to 14
hours old and still pass that check. With no time at all, only the file's own
date is checked.

| Verdict    | When                                                                                  |
| ---------- | ------------------------------------------------------------------------------------- |
| Proved     | At least one test passed live and none failed                                         |
| Failed     | A test failed, whatever its label                                                     |
| Not proved | Anything else: no pass was live, all skipped, no tests, or the run hit its time limit |

"Live" follows the [`coverage-map`](./coverage-map.md) rules for what a test ran
against. `ranAgainst` labels the whole run, a test can carry its own label, and
the weaker one wins. A mock found in a JavaScript, TypeScript or Python test
file lowers a `live` label. Files in other languages are listed as unchecked.

If the command fails but every test in the report passed, the run still fails.

Values of the variables in `env` are replaced with `***` in the text that comes
from the run: test names, errors, the command's output and the names of other
files. That includes a value written for a URL, JSON, HTML or base64. A hash of
it, or a value the tests split up, isn't recognised. List only variables with
distinctive values. A value such as `1` hides every `1` in that text.

## A real example

This repo runs it on its own site, with three journeys: the home page, a guide
and a report.

- [`.canary/coverage.json`](../../.canary/coverage.json) has the journeys.
- [`site-journeys.yml`](../../.github/workflows/site-journeys.yml) builds the
  site on a PR and runs the journeys that PR needs.
- [`site-deploy.yml`](../../.github/workflows/site-deploy.yml) runs all three
  against the public site after each deploy.

## Login and test data

Your suite handles both. What works well:

- Sign in once, save the session and reuse it in every test.
- Use a test account that only this suite uses.
- Have each test make its own data with a unique name, so two PRs can run at
  once.
- Never run a test that writes data against production.

A PR from a fork gets no secrets, so a journey that needs a login exits 3 there.
Run those after merge. Never use `pull_request_target` for this: it gives a
stranger's code your secrets.

## A PR can't lower its own bar

With `--base`, the critical journeys and their rules come from the commit where
the branch left the base. A PR that unmarks a journey, narrows its paths or adds
to `unrelated` changes nothing until it is merged, and the list names each
change under "THIS PR CHANGES".

So the PR that first adds this config exits 3. It takes effect once merged. Make
it a required check only after that.

In CI, fetch the history, or there is no commit to compare with:

```yaml
- uses: actions/checkout@v7
  with:
    fetch-depth: 0
- run:
    npx -y -p canary-test-cli@12 canary verify --base "origin/$GITHUB_BASE_REF"
```

Any exit code but 0 fails that step, 3 included. Start it after the deploy it
tests has finished. Run it without `--base` on `main` or nightly, to catch what
a PR's choice of journeys missed.

Don't use a partial clone (`filter: blob:none`). The base's config may be
missing from it, `verify` doesn't fetch, and the exit code is 3.

## What this can't catch

- **A wrong `live` label.** If the app itself is set up with a fake backend, the
  test file looks clean.
- **A weakened test.** A PR can edit a journey's test so it checks less.
  [`canary check`](./check.md) catches some of these.
- **A faked run.** The command and report path come from the PR, so they can
  point to a script that writes a passing report. The output says when either
  one changed in the config, but not when a script the command runs changed. A
  person has to look.
- **A process that got away.** A background process whose parent has already
  ended isn't found, so it keeps running after the time limit.
- **Wrong `paths`.** If a file is listed under the wrong journey, the right one
  is skipped on the PR.
- **An old deployment.** Canary doesn't know which commit the app is running.
- **A journey nobody marked.** It only knows the ones in the config.
- **What the tests don't check.** "Proved" means the tests passed live. It
  doesn't mean the journey has no bugs.

## How it works

| File                                                      | What it does                                         |
| --------------------------------------------------------- | ---------------------------------------------------- |
| [`cli.ts`](../../ts/src/verify/cli.ts)                    | The command and its options                          |
| [`plan.ts`](../../ts/src/verify/plan.ts)                  | Reads both configs and builds the list               |
| [`config.ts`](../../ts/src/verify/config.ts)              | Reads the critical journeys from one config          |
| [`settings.ts`](../../ts/src/verify/settings.ts)          | Reads and checks the `verify` block                  |
| [`combine.ts`](../../ts/src/verify/combine.ts)            | Decides whose version of each field counts           |
| [`choose.ts`](../../ts/src/verify/choose.ts)              | Picks the journeys a change needs                    |
| [`tests.ts`](../../ts/src/verify/tests.ts)                | Finds each journey's tests                           |
| [`render.ts`](../../ts/src/verify/render.ts)              | Prints the list, and builds the JSON                 |
| [`run.ts`](../../ts/src/verify/run.ts)                    | Runs the command and gathers the verdicts            |
| [`spawn.ts`](../../ts/src/verify/spawn.ts)                | Starts the command, and stops it with all it started |
| [`processes.ts`](../../ts/src/verify/processes.ts)        | Lists the processes a command started                |
| [`report.ts`](../../ts/src/verify/report.ts)              | Reads the results this run wrote                     |
| [`secrets.ts`](../../ts/src/verify/secrets.ts)            | Hides the values of the variables in `env`           |
| [`verdict.ts`](../../ts/src/verify/verdict.ts)            | Gives each journey its verdict                       |
| [`render-run.ts`](../../ts/src/verify/render-run.ts)      | Prints the verdicts, and builds the JSON             |
| [`source.ts`](../../ts/src/coverage-map/inputs/source.ts) | Reads a config file from disk or from a commit       |

The reasons behind it are in
[ADR 0060](../knowledge/decisions/0060-verify-reads-its-bar-from-the-base.md).
