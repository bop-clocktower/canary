# canary verify

Which of the flows your team can't afford to break does this PR touch, and which
tests can prove they still work? `canary verify --list` answers that from your
coverage config. It runs nothing, makes no network calls and calls no model.

**It can only list for now.** Running the tests and giving each journey a
verdict comes next, in the [verify spec](../changes/verify/proposal.md). Until
then `canary verify` without `--list` is a usage error.

## Run it

```bash
canary verify --list --base origin/main
canary verify --list --base origin/main --json
canary verify --list
```

Use `--base` on a PR. Without it, every critical journey is listed.

| Exit | Meaning                                                              |
| ---- | -------------------------------------------------------------------- |
| 0    | The list was printed. That says nothing about the tests              |
| 2    | A usage error, or a config that can't be used                        |
| 3    | No journey is marked critical, or the base can't be used. Not a pass |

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
journey with no such file is listed as having no test to run.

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
- run: npx canary verify --list --base "origin/$GITHUB_BASE_REF"
```

Don't use a partial clone (`filter: blob:none`). The base's config may be
missing from it, `verify` doesn't fetch, and the exit code is 3.

## What this can't catch

- **A journey nobody marked.** It only knows the ones in the config.
- **Code that affects a journey from outside its `paths`,** when that code
  matches another journey's `paths` or `unrelated`.
- **A PR that changes the command to one that proves less.** The list says the
  command changed. A person has to read it.

## How it works

| File                                                      | What it does                                   |
| --------------------------------------------------------- | ---------------------------------------------- |
| [`cli.ts`](../../ts/src/verify/cli.ts)                    | The command and its options                    |
| [`plan.ts`](../../ts/src/verify/plan.ts)                  | Reads both configs and builds the list         |
| [`config.ts`](../../ts/src/verify/config.ts)              | Reads the critical journeys from one config    |
| [`settings.ts`](../../ts/src/verify/settings.ts)          | Reads and checks the `verify` block            |
| [`combine.ts`](../../ts/src/verify/combine.ts)            | Decides whose version of each field counts     |
| [`choose.ts`](../../ts/src/verify/choose.ts)              | Picks the journeys a change needs              |
| [`tests.ts`](../../ts/src/verify/tests.ts)                | Finds each journey's tests                     |
| [`render.ts`](../../ts/src/verify/render.ts)              | Prints the list, and builds the JSON           |
| [`source.ts`](../../ts/src/coverage-map/inputs/source.ts) | Reads a config file from disk or from a commit |

The reasons behind it are in
[ADR 0060](../knowledge/decisions/0060-verify-reads-its-bar-from-the-base.md).
