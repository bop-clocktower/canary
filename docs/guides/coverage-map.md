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

Exit 0 prints the map. Exit 2 names every invalid manifest, template or runs
entry. Exit 3 means the root does not exist, or no journeys and no deployables
were found: nothing was mapped, and that is not a pass.

## What it reads

- **Deployables** come from framework markers anywhere in the checkout
  (`next.config.*`, an Expo `app.json`, a module-federation webpack config,
  `serverless.*`, `sanity.config.*`, and more). A `package.json` with `bin` is a
  `cli`; any other `package.json` with no stronger marker is a `package`.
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

`ignore` leaves deployables a glob matches (by directory, such as committed
fixture or example apps) out of the unmapped count. Each entry needs a `path`
and a `reason`; one without a reason fails validation and names the entry.
Ignored deployables are still listed, with their reasons, and counted as
`ignored` in the JSON denominator. Nothing is ignored by default.

Globs are repo-relative: `**` spans directories, `*` and `?` stay within one
segment. Braces (`{a,b}`), brackets (`[0-9]`), backslashes and a leading `./` or
`/` fail validation and name the glob, rather than silently matching nothing.

## Templates

Phase 1 reads templates from
`.canary/coverage-templates/<namespace>/<name>.json` (template
`<namespace>:<name>`, schema `canary.coverage-template/1`) with a `match`
(`kinds`, `paths`) and `journeys` (`id`, `name`, `ui`). When a deployable
matches a template the manifest does not extend, the report suggests it and
never applies it.

## Reading the report

- Every count prints first: journeys, deployables (unmapped, ignored,
  unclassified), endpoints, test files and unplaced items.
- A cell reads `files (n)` when test files exist for that journey and depth,
  `gap` when none do, `na` for `ui_e2e` and `a11y` on a `ui: false` journey, and
  `unknown (no catalog adapter)` for `manual`.
- A deployable is `unmapped` when no journey lists it and no test inside it is
  placed on a journey. `package` deployables are exempt. Ignored ones read
  `ignored` and are listed under `Ignored (n)` with their rule and reason.
- `Unplaced` lists test files with no journey, no depth, or a deployable two
  journeys share, and run results naming a file not in the tree.
- Endpoints (Next.js route handlers and OpenAPI paths) are listed and counted.
  Whether a test reaches each is graded in a later phase.

`--json` prints `canary.coverage-preview/0`. The stable `canary.coverage/1`
schema comes with run-based grading.
