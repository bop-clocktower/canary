# canary coverage-map

A user journey is something a person comes to your app to do, like signing in or
paying. The config and the report call it a `journey` for short.

Is every user journey covered at every depth? `coverage-map` (codename
`wildcat`, [spec](../changes/wildcat/proposal.md), #1857) answers per journey,
not per file. This guide covers phases 1 and 2: discovery, journeys, and the
report graded from test results. The PR ratchet (`baseline`, `check`) and gap
hand-off arrive in later phases. A cell measures coverage, not health: whether a
test at that depth ran, not whether it passed
([ADR 0056](../knowledge/decisions/0056-one-depth-vocabulary-coverage-not-health.md)).

## Run it

```bash
canary coverage-map report
canary coverage-map report --root path/to/repo --json
canary coverage-map report --runs test-results/run.json
canary coverage-map report --results test-results/vitest.json test-results/junit.xml
canary coverage-map report --now 2026-12-22T00:00:00Z
```

From a canary source checkout, build first and run the built CLI from `ts/`
(`npx tsx src/cli.ts` only builds the command, so it prints nothing and exits
0):

```bash
npm run build
node bin/canary.js coverage-map report --root <dir> --config <path relative to --root> --results <report>
```

Exit 0 prints the map. Exit 2 names every invalid manifest, extended template or
runs entry, or a `--config` file that does not exist. Exit 3 means the root does
not exist, or there are no journeys and no deployables to map: nothing was
mapped, and that is not a pass. An exempt `package` and an ignored deployable do
not count, so a repository whose only marker is a root `package.json` abstains.
The abstention prints `Abstained — verified zero items; this is not a pass.`,
then why and the first fix step. With `--json`, stdout still holds valid JSON
(`schema`, `"checked": 0`, `"abstained": true`, `reason`, `firstStep` and
`denominator`), with the same denominator fields as a mapped payload (all zero
when the root does not exist), and the notice goes to stderr. `abstained` is
true exactly when the exit code is 3; a mapped payload carries `checked`
(journeys plus deployables to map) and `abstained: false`.

Exit 2 also names a waiver that lacks `reason` or `issue`, names no journey,
waives an `na` cell or an excluded journey, a bad `window`, and a `--now` that
is not a date-time. Exit 3 also covers `--results` or `--history` naming sources
that all read cleanly with 0 results when no `--runs` file or default history
store held a result either: nothing was graded. Results from those other sources
grade cells, so the report prints instead.

Paths: an absolute path is used as-is. A relative `--root`, `--runs`,
`--results` and `--history` resolve against the working directory; a relative
`--config` and a manifest's `journeys.from` resolve against `--root`. The report
and the JSON name a result source relative to `--root` when it is under it, else
relative to the working directory, never by an absolute path.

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
  anywhere, even under a root app. A `package.json` with no `name` inside
  another package is folded into it (#1988). `vendor` and `third_party` are
  skipped only at the root or directly under a package root. A stub with no
  `bin`, `main` or `exports` inside another deployable that is not a `package`
  (a Playwright folder or a `{"type": "module"}` file inside an app) is folded
  into it: its files count for that deployable, and the report lists and counts
  every folded directory. Workspace config is never read, so an app outside the
  workspace still shows. The table is data: `ts/src/coverage-map/markers.json`.
  A directory whose only marker no rule recognises is `unclassified`.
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

`critical` on a journey and a top-level `verify` block are read only by
[`canary verify`](./verify.md). A journey can't be both critical and
`notApplicable`. Neither field changes this report.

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

## Results and grading

- **Results** come from `--runs` (`canary.run/1`; status and the run's
  `started_at`), `--results` (Vitest or Playwright JSON, JUnit XML, read by the
  same readers as `canary history record`), and the local history store
  `test-results/reports/history-v2.jsonl` (or `--history <file>`). The remote
  store is never read. A report with no start time of its own is undated, never
  dated by the file's modification time (a cached report keeps a new one): its
  results can make a cell `stale`, never `covered`, and the sources line names
  it (`with no timestamp, so never fresh`). History rows are keyed from the git
  top-level, so they are rebased to `--root`; a row outside `--root` joins
  nothing. A result whose path cannot be made relative to the root joins no test
  file and is counted as unjoinable. A result dated after `--now` is ignored.
- **Cell states:** `covered` (a result ran inside the window; pass, fail or
  blocked), `stale` (it ran, not inside the window), `skipped` (results exist,
  none ran), `waived` (a manifest waiver), `na` (`ui_e2e` and `a11y` on a
  `ui: false` journey), `gap` (no test file), `unknown` (named in the cell: a
  result source that could not be read, test files with no result, or `manual`
  with no catalog adapter) and `excluded`.
- **A failure is a marker:** `covered + failure (1 fresh, 1 failing)`
  (`slo-breach` for `perf`). Each cell counts test files: `tests`, `fresh`,
  `failing`, `blocked`.
- **Window:** 14 days per depth; set `"window": { "manual": "30d" }` in the
  manifest. `--now` grades as of a fixed time.
- **Waivers:** `"waivers": [{ "journey", "depth", "reason", "issue" }]`. A
  waived cell counts toward "every depth" and shows its issue; in the JSON it
  also names a result source it could not read. A waiver on a cell that is
  covered anyway is listed so it can be removed.
- **Static level:** `files` when test files exist; `wired` when a GitHub Actions
  job on `pull_request`, `push` or `schedule` runs them (directly or through
  `npm`/`pnpm`/`yarn`/`turbo`/`nx`/`lerna` scripts); `unknown` when another CI
  system, a reusable workflow or a workflow that does not parse might. A job or
  step with a literal `if: false` (or `${{ false }}`) never runs, so it wires
  nothing. `pnpm <bin>` or `yarn <bin>` with no such script runs the binary
  where `-C`/`--cwd` points, or in each package a filter or `-r` selects. Runner
  include and exclude globs are not read.
- **Headline:** `N of M journeys covered at every depth`, then the same count
  leaving `manual` out. With no live journey it abstains; it never reads
  `0 of 0`.

### What a result ran against

A mocked test and a live run both make a cell `covered`. A label tells them
apart ([ADR 0057](../knowledge/decisions/0057-what-a-result-ran-against.md)):

| Label          | Meaning                                                                  |
| -------------- | ------------------------------------------------------------------------ |
| `live`         | The real app and its real backend, in any environment, a laptop included |
| `fake-backend` | The real app, with a stand-in answering for its backend                  |
| `mocked`       | Parts of the code under test were replaced inside the test               |
| no label       | Unknown                                                                  |

There are four ways to set one:

- `canary history record <report> --suite <name> --ran-against live`
- the Playwright reporter's `ranAgainst` option, for its run file
- `CANARY_RAN_AGAINST`, when that option isn't set
- a `ran-against` annotation on one Playwright test, which is the only label
  read from a raw `--results` report

When a run and a test both have a label, the weaker wins: `live`, then
`fake-backend`, then `mocked`. A test label that isn't one of the three is
unknown.

A journey **passed live** when one of its `api` or `ui_e2e` test files has a
live result inside the window and that file's newest live run had no failure. A
newer mocked run doesn't cancel it. `unit`, `perf` and `a11y` don't count. The
label never changes a cell's state.

Canary checks each `live` result by reading its test file. A mock there makes
the result **disputed**, and it stops counting. It looks for `vi.mock` and
`jest.mock`, Playwright's `fulfill` and `routeFromHAR` (`route_from_har` in
Python), an import of `msw` or `nock`, and Python's `patch`,
`monkeypatch.setattr`, `responses` and `requests_mock`. A route that only blocks
or passes a request through is not a mock.

What the check can't catch:

- **A wrong `live` label with no mock in the test file.** Imports aren't
  followed, so a mock in a shared fixture, a setup file or a config is missed.
  So is a base URL that points at a fake server.
- **Code that changed since the run.** The check reads today's file. If a mock
  was removed after the run, the old result reads as live until the next run or
  until it leaves the window.
- **A live test that fakes one outside service.** It reads as disputed, even
  when the rest is real.
- **Languages other than JavaScript, TypeScript and Python.** The label stands,
  and the report lists the file as not checked.

`canary history push` doesn't carry the label, because the remote store has no
column for it.

## Reading the report

- Every count prints first: files listed (and tracked files skipped in
  dependency directories such as `node_modules` or `vendor`), journeys,
  deployables (mapped, unmapped, exempt and ignored, which add up to the total)
  and the directories folded into an enclosing deployable (not part of that
  total), unclassified directories (not ignored and ignored), endpoints, test
  files (unplaced and in ignored directories), manifest globs (and how many
  matched nothing), and the runs and results read.
- The report opens with the headline, then every count, then the grading counts:
  cells graded (live journeys x applicable depths), results read (one count,
  from the `--runs` files and from the other sources; on placed test files;
  unjoinable), sources read and unreadable, CI workflows, jobs, off-trigger
  jobs, unreadable configs and wired test files, and the window per depth. A
  cell reads its state, then its static level and test-file count:
  `stale (last run 2026-12-01) · files (2)`.
- Under the headline, `N of M journeys passed live`, then the results on the
  journeys' test files in the window by label, every disputed file (placed on a
  journey or not) with the line of its first mock, and any file whose label
  could not be read, checked or used. With no label anywhere it says
  `No result says what it ran against` and how to add one, and
  `headline.passedLive` is `null` in the JSON.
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

`--json` prints `canary.coverage/1`: the headline, the graded cells (each with
`tests`, `fresh`, `failing`, `blocked` and `ranAgainst`, its test files by
label), the grading counts, `gaps`, the commit, and every list above.
`unmappedEndpoints` and each gap's `suggestion` are `null` until later phases
grade them.

## Source map

Where each part lives, for contributors. ADR 0056 records the grading rules, and
ADR 0057 the labels.

### Command and build

- [cli.ts](../../ts/src/coverage-map/cli.ts): the `canary coverage-map` command
  and its exit codes
- [build.ts](../../ts/src/coverage-map/build.ts): everything `report` reads from
  one root
- [types.ts](../../ts/src/coverage-map/types.ts): the shared vocabulary
- [json.ts](../../ts/src/coverage-map/json.ts): the JSON-object guard every
  reader shares

### Inputs

- [inputs/repo.ts](../../ts/src/coverage-map/inputs/repo.ts): the repo's files
  and the deployables found in them
- [inputs/source.ts](../../ts/src/coverage-map/inputs/source.ts): reads a config
  file from disk or from a commit
- [inputs/tree.ts](../../ts/src/coverage-map/inputs/tree.ts): the file list
  discovery reads
- [inputs/discover.ts](../../ts/src/coverage-map/inputs/discover.ts): deployable
  discovery
- [markers.ts](../../ts/src/coverage-map/markers.ts): the deployable marker
  table
- [inputs/manifest.ts](../../ts/src/coverage-map/inputs/manifest.ts):
  `.canary/coverage.json`
- [inputs/waivers.ts](../../ts/src/coverage-map/inputs/waivers.ts): waivers and
  the freshness window
- [inputs/journeys.ts](../../ts/src/coverage-map/inputs/journeys.ts): one
  journey list from templates, the manifest and runs
- [inputs/templates.ts](../../ts/src/coverage-map/inputs/templates.ts): journey
  templates
- [inputs/runs.ts](../../ts/src/coverage-map/inputs/runs.ts): `canary.run/1`
  files as a journey source
- [inputs/endpoints.ts](../../ts/src/coverage-map/inputs/endpoints.ts): endpoint
  finders
- [glob.ts](../../ts/src/coverage-map/glob.ts): repo-relative globs

### Attribution

- [attribute.ts](../../ts/src/coverage-map/attribute.ts): which journeys a test
  file belongs to
- [depth.ts](../../ts/src/coverage-map/depth.ts): which depth a test file counts
  at
- [map.ts](../../ts/src/coverage-map/map.ts): the map at the `files` level
- [grade.ts](../../ts/src/coverage-map/grade.ts): cells at the `files` level

### Results

- [results/collect.ts](../../ts/src/coverage-map/results/collect.ts): every
  result source for one report
- [results/reports.ts](../../ts/src/coverage-map/results/reports.ts): Vitest,
  Playwright and JUnit report files
- [results/history.ts](../../ts/src/coverage-map/results/history.ts): the local
  run-history store
- [results/rows.ts](../../ts/src/coverage-map/results/rows.ts): result rows
  joined to test files
- [results/mock-check.ts](../../ts/src/coverage-map/results/mock-check.ts): the
  check on `live` labels

### CI wiring (`wired`)

- [ci/workflows.ts](../../ts/src/coverage-map/ci/workflows.ts): GitHub Actions
  workflows
- [ci/shell.ts](../../ts/src/coverage-map/ci/shell.ts): a `run:` script as the
  commands it runs
- [ci/scripts.ts](../../ts/src/coverage-map/ci/scripts.ts): package scripts
  behind a CI command
- [ci/runners.ts](../../ts/src/coverage-map/ci/runners.ts): which test files a
  runner command reaches
- [ci/wired.ts](../../ts/src/coverage-map/ci/wired.ts): the `wired` level

### Grading and output

- [grading/types.ts](../../ts/src/coverage-map/grading/types.ts): the grading
  vocabulary
- [grading/cell.ts](../../ts/src/coverage-map/grading/cell.ts): one cell's state
- [grading/ran-against.ts](../../ts/src/coverage-map/grading/ran-against.ts):
  results by label, and which files passed live
- [grading/grade-map.ts](../../ts/src/coverage-map/grading/grade-map.ts): every
  cell and the headline
- [report/denominator.ts](../../ts/src/coverage-map/report/denominator.ts): the
  report's counts
- [report/grid.ts](../../ts/src/coverage-map/report/grid.ts): the graded grid
- [report/ran-against.ts](../../ts/src/coverage-map/report/ran-against.ts): what
  the results ran against
- [report/render.ts](../../ts/src/coverage-map/report/render.ts): the Markdown
  report
- [report/export.ts](../../ts/src/coverage-map/report/export.ts):
  `canary.coverage/1`
