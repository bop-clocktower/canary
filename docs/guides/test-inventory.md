# Test inventory (`.canary/test-inventory.json`)

`canary ci-ready` scores three of its five checks from a test inventory:
coverage-depth, assertion-quality and critical-paths. `canary inventory` writes
that inventory. This page covers how to produce the file, the schema, and how
`ci-ready` scores against it.

## Produce it

```console
$ canary inventory --root .
Wrote ./.canary/test-inventory.json: 136 test(s) in 18 file(s).
$ canary ci-ready
```

- `canary inventory [testDir] [--root <dir>] [--json]`
- `testDir` defaults to `--root`. `--root` defaults to the current directory.
- It walks the same files as `review-test` and `vacuity-check`: `test_*.py`,
  `*_test.py` (since #1748) and `*.test|spec.{ts,js,mjs,cjs,mts,cts,tsx,jsx}`
  (component tests included since #1180). It skips `node_modules`, `dist` and
  similar directories, whatever git ignores, and any nested checkout (#1362).
- Exit codes: `0` when the file was written. `3` (abstained) when no test was
  found, in which case **no file is written**. An empty inventory must not look
  like a real input. `1` when `.canary` or the file is a symlink, which is never
  written through.

Run `canary inventory` before `canary ci-ready` wherever the inventory can go
stale, for example as a CI step.

## Schema (version 1)

```json
{
  "schema_version": 1,
  "generated": "2026-09-15T00:00:00.000Z",
  "files": [
    {
      "path": "tests/cart.test.ts",
      "framework": "vitest",
      "targets": ["src/cart"],
      "tests": [
        { "name": "adds an item", "line": 4, "depth": 2 },
        { "name": "cart exists", "line": 9, "depth": 1 }
      ]
    }
  ],
  "skipped": [{ "name": "tests/broken.test.ts", "reason": "unreadable: ..." }]
}
```

| Field                   | Meaning                                                                                                                                                                                                                                                                                 |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema_version`        | Always `1` for this layout. `ci-ready` skips an unknown version and asks you to re-run the producer.                                                                                                                                                                                    |
| `generated`             | ISO timestamp of the run.                                                                                                                                                                                                                                                               |
| `files[].path`          | POSIX path, relative to `--root`.                                                                                                                                                                                                                                                       |
| `files[].framework`     | `vitest`, `playwright` or `pytest`, from the file name.                                                                                                                                                                                                                                 |
| `files[].targets`       | First-party modules the file imports, with the extension stripped and paths relative to `--root`. JS `import`/`require`/`import()` count when relative or through a `tsconfig.json`/`jsconfig.json` path alias; Python `from x.y import` becomes `x/y`, and stdlib modules are ignored. |
| `files[].tests[].name`  | The test's name as written.                                                                                                                                                                                                                                                             |
| `files[].tests[].line`  | 1-based line of the declaration.                                                                                                                                                                                                                                                        |
| `files[].tests[].depth` | Static assertion depth tier (see below).                                                                                                                                                                                                                                                |
| `skipped`               | Files that matched but could not be read, each with a reason.                                                                                                                                                                                                                           |

### Assertion depth

Depth is a **static tier read from source**. It is not runtime coverage.

| Depth | Rule                                                                                                                                                                                                         |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `0`   | No recognised assertion: `review-test`'s LINT-006 vocabulary finds none.                                                                                                                                     |
| `1`   | Every assertion is weak. Weak means an absence (`toBeNull`, `.not.*`, `assert x is None`, ...) or a trivial presence (`toBeDefined`, `toBeTruthy`, `assert x`). This is the vocabulary `vacuity-check` uses. |
| `2`   | At least one shaped assertion, one that pins a value.                                                                                                                                                        |

## How `ci-ready` scores it

"Area depth" is the best test depth among files whose `targets` match an area's
path. Paths are compared with extensions stripped, as path suffixes. When no
test's file imports the area, its depth is 0.

| Check             | Scope                                                                           | pass                 | warn                 | fail                  |
| ----------------- | ------------------------------------------------------------------------------- | -------------------- | -------------------- | --------------------- |
| coverage-depth    | areas in `critical-areas.json`, or every inventory target when there are none   | all areas at depth 2 | some at 1, none at 0 | any at 0              |
| assertion-quality | tests importing a critical area, or every test when there are no critical areas | all tests at depth 2 | a minority at ≤ 1    | a majority at ≤ 1     |
| critical-paths    | the 5 highest-`risk_score` areas                                                | all at depth ≥ 1     | one uncovered        | two or more uncovered |

coverage-depth names the areas at depth 0 in its reason (the first 10, then a
count) and lists every one in the check's `subjects` array in
`canary ci-ready --json` (#1751). Depth counts direct imports only, so an area
reached through a testkit or a subprocess reads 0 even when its measured line
coverage is high — the list says which areas to look at.

critical-paths also reads the list's `generated` date. When the list is more
than 30 days old, or its date is missing or unreadable, a `pass` becomes a
`warn` and the reason says why: the list ranks what was risky when it was
written, so a newer risky area may be missing. Re-run `canary critical-areas` to
clear it. A `fail` stays a `fail`.

Each check reports `skip` with the reason named, and never passes, in these
cases:

- the inventory is missing, not JSON, or an unknown `schema_version`
- it lists 0 tests
- the scope is empty
- for critical-paths, `critical-areas.json` is absent or lists no areas

## How the flakiness check uses it

The flakiness check scores the run history, but the inventory decides which of
its rows still count. Rows from a **deleted test file** retire, so a file that
no longer exists stops failing the check on PRs that never touched it (#1500).

A row retires only when all of these hold:

- its file is not in the inventory (an entry under `skipped` counts as present:
  unreadable is not deleted)
- its file name is one `canary inventory` collects, so a `foo_test.py` next to a
  collected file does not count as deleted
- another stored file in the same directory, in the same suite's window, is in
  the inventory, which is what stops an inventory of `tests/` from retiring a
  live `src/` test
- live files in that directory at least match the missing ones, because deleting
  a file leaves most of its directory behind, and one colliding path from
  another package's inventory is not evidence about a whole directory
- the file did not run after the inventory's `generated` time, because a stale
  inventory cannot list a file newer than itself
- the file is also gone from the working tree (#1561). The stored path must not
  exist as written (absolute, or relative to `--root`), and no test file on disk
  under `--root`, symlinks to files included, may join it the way it would join
  the inventory. Every guard above trusts the inventory, and `.canary/` is
  gitignored, so an inventory written on another branch survives a checkout and
  omits files that are there. Without this guard such an inventory retired a
  live flaky test and read `pass`. It also keeps a same-named file from another
  package, a bare stored name such as Playwright's `a.spec.ts`, and a symlinked
  test (which `canary inventory` does not collect) scored. The disk is walked
  only when one of the other guards would let a file retire.

Retired tests are named in the check's reason, and `canary ci-ready --json`
lists them under `retirement.retired` as `{ suite, file, title, rate, axis }`,
with `retirement.retired_count`. Files that stayed scored are in
`retirement.kept` with the guard that kept them. `retirement.applied` is `false`
when the inventory is missing, unusable or lists no tests, or when no working
tree was checked; every row then scores as before, and the output says
retirement was not applied.

### Renamed files

A file renamed with its tests inside is a deleted file to every guard, so its
old rows retire and the title is scored over the new file's rows alone. A flaky
test moved from `tests/pay.spec.ts` to `tests/payment.spec.ts` can read `pass`
that way. Retirement stands, by decision, but it is not silent: when a retired
title still has rows from a live file in the same suite window, the output says
so,

```text
Flakiness retirement warning: 1 retired test(s) share a title with a live file, so a rename may have taken live history with it (retired tests/pay.spec.ts › charges the card, but the same title exists in tests/payment.spec.ts).
```

and `--json` lists each one under `retirement.title_matches` as
`{ suite, file, title, live_files }`. Two tests can share a title without one
being the other, so this is a warning, not a verdict.

Matching is by file, not by test title, because title matching wrongly retired
23% of live rows on this repo (the inventory cannot see `it.each` or
loop-generated titles). These keep scoring until they age out of the window:

- a test deleted from a file that still exists
- rows with no `test_file` (default-family pytest JUnit output has none);
  counted in `retirement.unmatched_rows`
- the last test file in a directory, or most of a directory deleted at once;
  listed in `retirement.kept` with the reason it stayed

Each of those is a false fail. The guards narrow false greens rather than rule
them out: a renamed file is one, reported above, and history recorded in another
checkout of a package outside `--root` (say, a CI runner's absolute paths) can
only be found on this disk by name. Keeping `canary inventory` current still
matters.
