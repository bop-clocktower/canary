# canary coverage-map

Is every journey covered at every depth? `coverage-map` (codename `wildcat`,
[spec](../changes/wildcat/proposal.md), #1857) answers per journey, not per
file. This guide covers phase 1: discovery, journeys and the report at the
`files` static level. Run-based states (`covered`, `stale`), the PR ratchet and
gap hand-off arrive in later phases.

## Run it

```bash
canary coverage-map report
canary coverage-map report --root path/to/repo --json
canary coverage-map report --runs test-results/run.json
```

Exit 0 prints the map. Exit 2 names every invalid manifest, extended template or
runs entry, or a `--config` file that does not exist. Exit 3 means the root does
not exist, or there are no journeys and no deployables to map: nothing was
mapped, and that is not a pass. An exempt `package` and an ignored deployable do
not count, so a repository whose only marker is a root `package.json` abstains.
The abstention prints `Abstained — verified zero items; this is not a pass.`,
then why and the first fix step. With `--json`, stdout still holds valid JSON
(`schema`, `static`, `"checked": 0`, `"abstained": true`, `reason`, `firstStep`
and `denominator`), with the same denominator fields as a mapped payload (all
zero when the root does not exist), and the notice goes to stderr. `abstained`
is true exactly when the exit code is 3; a mapped payload carries `checked`
(journeys plus deployables to map) and `abstained: false`.

Paths: an absolute path is used as-is. A relative `--root` and `--runs` resolve
against the working directory; a relative `--config` and a manifest's
`journeys.from` resolve against `--root`.

The header's `Results read: N (M from R --runs file(s); K from S source(s))`
line is the one count of results read: how many came from the `--runs` files
(and how many files) and how many from the other sources. `runsRead` /
`resultsRead` in the JSON denominator count the `--runs` files and the results
they carried, so a run that named nothing reads apart from no `--runs` at all. A
run with `results: []` is also a stderr warning. A result path is normalised
(`a/../b` and `./` collapse); one that escapes the root (`../x`) is listed as
not in the tree, with a stderr warning saying why.

## What it reads

- **Deployables** come from framework markers anywhere in the checkout
  (`next.config.*`, an Expo `app.json`, a module-federation webpack config,
  `serverless.*`, `sanity.config.*`, and more). A `package.json` with a
  top-level `bin` is a `cli`; any other `package.json` with no stronger marker
  is a `package`. A library (`main` or `exports`) stays its own `package`
  anywhere, even under a root app. A stub with no `bin`, `main` or `exports`
  inside another deployable that is not a `package` (a Playwright folder or a
  `{"type": "module"}` file inside an app) is folded into it: its files count
  for that deployable, and the report lists and counts every folded directory.
  Workspace config is never read, so an app outside the workspace still shows.
  The table is data: `ts/src/coverage-map/markers.json`. A directory whose only
  marker no rule recognises is `unclassified`.
- **Journeys** come from the suite (`features` on `canary.run/1` results,
  [ADR 0052](../knowledge/decisions/0052-the-suite-says-what-it-covers.md)),
  then `.canary/coverage.json`, then templates it `extends`. A journey only a
  test names is shown as `undeclared`.
- **Depths** are `unit`, `api`, `ui_e2e`, `manual`, `perf` and `a11y`. A suite
  level wins (`integration` and `contract` read `api`, `e2e` reads `ui_e2e`);
  otherwise the runner decides (Playwright with `page` is `ui_e2e`, supertest is
  `api`, k6 is `perf`, axe adds `a11y`).

## The manifest

```json
{
  "schema": "canary.coverage-config/1",
  "extends": ["acme:member-app"],
  "notApplicable": [
    {
      "journey": "acme:member-app/points-history",
      "reason": "<why>",
      "issue": "<url>"
    }
  ],
  "journeys": [{ "id": "login", "paths": ["apps/web/e2e/**"] }],
  "noUi": ["partner-feed-ingest"],
  "ignore": [{ "path": "test/fixtures/**", "reason": "Fixture apps" }]
}
```

`journeys` may instead be `{ "from": "<file>" }`, a JSON array of journeys or
`{ "journeys": [...] }`. A `notApplicable` entry without `reason` and `issue`
fails validation; with both, the row reads `excluded` and is not counted. A
template journey cannot be lowered with `noUi`.

`ignore` leaves directories a glob matches (such as committed fixture or example
apps) out of the unmapped and unclassified counts. It matches deployables and
unclassified directories alike. Each entry needs a `path` and a `reason`; one
without a reason fails validation and names the entry. Ignored directories are
still listed, with their reasons, and counted as `ignored` in the JSON
denominator. Nothing is ignored by default.

Globs are repo-relative: `**` spans directories, `*` and `?` stay within one
segment. Braces (`{a,b}`), brackets (`[0-9]`), backslashes, a leading `./` or
`/`, and a trailing `/` fail validation and name the glob. A journey `paths`
entry whose last segment has no wildcard and no `.` (`apps/web/e2e`) names a
directory, which matches no file, so it fails too and suggests
`apps/web/e2e/**`. `ignore` paths and template `match.paths` match directories,
so a literal directory (`apps/legacy`) is valid there.

## Templates

Phase 1 reads templates from
`.canary/coverage-templates/<namespace>/<name>.json` (template
`<namespace>:<name>`, schema `canary.coverage-template/1`) with a `match`
(`kinds`, `paths`) and `journeys` (`id`, `name`, `ui`). When a deployable
matches a template the manifest does not extend, the report suggests it and
never applies it. `match.paths` globs follow the same dialect as manifest globs
and are checked when templates load; a bad one names the template and the glob.
An invalid template the manifest extends fails the report (exit 2); one nothing
extends is a warning on stderr and is skipped.

## Reading the report

- Every count prints first: files listed (and tracked files skipped in
  dependency directories such as `node_modules` or `vendor`), journeys,
  deployables (mapped, unmapped, exempt and ignored, which add up to the total)
  and the directories folded into an enclosing deployable (not part of that
  total), unclassified directories (not ignored and ignored), endpoints, test
  files (unplaced and in ignored directories), manifest globs (and how many
  matched nothing), and the runs and results read.
- A cell reads `files (n)` when test files exist for that journey and depth,
  `gap` when none do, `na` for `ui_e2e` and `a11y` on a `ui: false` journey, and
  `unknown (no catalog adapter)` for `manual`. A `manual` cell with placed tests
  keeps their count: `unknown, files (n)`.
- `Overlapping paths (n)` lists test files that more than one journey's `paths`
  match, with the journeys. Each such file counts for every one of them.
- `Unrecognised levels (n)` lists test files whose suite named a level no alias
  maps, with those levels. Each file is placed at its recognised levels only and
  counted as `unrecognisedLevels` in the JSON denominator. A file whose levels
  are all unrecognised is `unplaced` instead.
- A deployable is `unmapped` when no journey lists it and no test inside it is
  placed on a journey. `package` deployables are exempt. Ignored ones read
  `ignored`. `Ignored (n)` lists every ignored deployable and unclassified
  directory with its rule and reason; those are not counted as unmapped or
  unclassified.
- `Folded into an enclosing deployable (n)` lists each stub directory with the
  deployable it was folded into; `folded` counts them in the JSON denominator
  and the JSON lists them as `folded: [{ id, into }]`.
- `Unplaced` lists test files with no journey, no depth, only unrecognised suite
  levels, or a deployable two journeys share, and run results naming a file not
  in the tree. A test file that would be unplaced inside an ignored directory is
  listed under `Test files in ignored directories` with its rule instead.
- `Globs that matched nothing` lists every journey `paths` entry that matched 0
  files and every `ignore` rule that matched no deployable or unclassified
  directory, so a stale or mistyped entry shows. Both are counted in the JSON
  denominator (`manifestGlobs`, `unmatchedGlobs`).
- Endpoints (Next.js route handlers and OpenAPI paths) are listed and counted.
  Whether a test reaches each is graded in a later phase. A finder that fails is
  listed, so its endpoints read unknown, not absent; an OpenAPI path item that
  is a `$ref` is listed there too, since refs are not followed.
- Warnings (such as an invalid template nothing extends) go to stderr, so stdout
  stays the report or the JSON payload.

`--json` prints `canary.coverage-preview/0`. The stable `canary.coverage/1`
schema comes with run-based grading.
