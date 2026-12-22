---
status: approved
date: 2026-12-21
issue: 1857
keywords:
  - coverage-map
  - member-journeys
  - test-depth
  - coverage-not-health
  - deployable-completeness
  - ratchet
  - repo-shapes
  - feature-adapter
  - gap-hand-off
  - journey-templates
  - endpoint-completeness
inputs:
  - brainstorming session 2026-12-21 (decisions D1–D13 below)
  - canary #1857 (coverage-map; trial on a consumer monorepo), absorbed here
  - a consumer QA dashboard's depth model, decided 2026-12-21
  - a consumer case study (an admin console shipped with no browser tests), kept
    in the private overlay
  - canary #1773 (descriptive public ids, BoP codenames)
  - STRATEGY.md#tracks (Coverage evidence fidelity)
---

# coverage-map (wildcat): every journey covered at every depth

## Overview

### Problem

Canary can tell whether a _file_ has tests (`canary-critical-areas`) and how
deep an _area's_ assertions go (`canary ci-ready` coverage-depth,
`ts/src/core/ci-ready.ts`). It cannot answer the question a team actually asks:
**is each feature (member journey) covered at every depth?**

In a consumer monorepo that gap let an admin console micro-frontend
(`console/admin`) run in every environment with about 190 unit tests and no
browser or live test. Three causes stacked up:

- the July coverage-gap sweep ranked untested files by churn and ran only once,
  before the console was rebuilt;
- workspace-scoped tooling never saw `console/`, which sits outside the pnpm and
  turbo workspace, and the #1857 trial script scanned only
  `apps|packages|services|studio`, so it had the same blind spot;
- later "coverage gap" sessions triaged filed issues, so an unfiled gap could
  not appear.

### Goal

One answer, in any repo shape: **"N of M journeys covered at every depth"**,
with the grid behind it.

- **Rows** are journeys (features), taken from what the suites declare, a repo
  journey map, or a catalog adapter.
- **Columns** are depths, in two groups, with the same ids a consumer QA
  dashboard uses:
  - _Does it work?_ `unit`, `api` (API or integration, contract tests included),
    `ui_e2e`, `manual`;
  - _Member experience_ `perf` (holds up under load, within its SLO) and `a11y`.
- **A cell answers coverage, not health.** A failing test still covers its
  depth; the failure is a marker on the cell.
- **Completeness:** every deployable found in the tree must map to at least one
  journey, and every endpoint (API route, dataflow DAG) must be reached by some
  journey's tests, so a declared catalog cannot hide either. Journey templates
  make the journeys every product has (login, member lookup) required.
- **Enforcement:** a static ratchet on PRs plus a scheduled report.
- **Next step:** every gap carries a suggestion and can hand off to test
  creation.

### Non-goals

- Device and environment as depths. They are tags on a result (`device`, `local`
  or `deployed`), never columns.
- Line or branch coverage percentages as a gate. A measured-versus-on-disk file
  count is shown for information only (from the #1857 trial).
- A composite score (ADR 0036). The headline is a count with its denominator.
- Auto-filing issues, or writing tests for a gap nobody picked.
- Judging test quality. `canary-cassandra` and `canary-review-test` do that, and
  the hand-off runs them.

### Assumptions

- Runtime: Node.js at the version Canary's `ts/` package pins; the CLI reads the
  local filesystem.
- It runs inside a git checkout. The default branch comes from `origin/HEAD`, or
  `--default-branch`.
- Run history comes from Canary's existing store (default
  `test-results/reports/history-v2.jsonl`, or `CANARY_HISTORY_DB_URL`).
- Manual results exist only in a test-case catalog (a test-management tool or a
  QA dashboard). Without a catalog adapter the `manual` column reads `unknown`.

### Success in one line

Run against the case-study monorepo with no configuration, the report lists
`console/admin` as an **unmapped deployable**. With that repo's journey map, the
console's journeys show `ui_e2e` as a **gap**.

## Decisions

| #   | Decision                                                                                                                                                                                                                                                                                                                                        | Rationale                                                                                                                                                                                         |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Rows are journeys (features). Deployables found in the tree are a completeness check: a deployable no journey maps to is listed as `unmapped`.                                                                                                                                                                                                  | The question is per journey. A journey list is declared, and declared lists hide things; discovery makes the hidden deployable visible.                                                           |
| D2  | Columns are six depths in two groups (`unit`, `api`, `ui_e2e`, `manual` / `perf`, `a11y`), with the ids a consumer QA dashboard already uses. Device and environment are tags, not depths.                                                                                                                                                      | The first tier list mixed level, environment, platform and quality attribute. One vocabulary lets Canary, test-case catalogs and dashboards exchange results.                                     |
| D3  | A cell measures coverage, not health: `covered`, `stale`, `skipped`, `waived`, `na`, `gap`, plus `unknown` when a source cannot be read and `excluded` for a template journey dropped by decision. A failure is a marker.                                                                                                                       | Mixing pass/fail into coverage hides the gap behind a red cell, and a red cell behind a gap.                                                                                                      |
| D4  | Every depth is required, except `ui_e2e` and `a11y` on a journey declared to have no UI (`na`). Anything else lowered needs a waiver with `reason` and `issue`.                                                                                                                                                                                 | One simple rule instead of per-kind profiles; the only true exception is "no UI". Lowering the bar stays visible and owned.                                                                       |
| D5  | The PR gate is static: each journey × automated depth must be at least `wired` (test files exist and a CI job runs them). The scheduled report grades the run-based states.                                                                                                                                                                     | A PR has no run history and no token; static evidence works for every reporter, every CI timing and every repo shape. Freshness belongs to the scheduled report.                                  |
| D6  | Deployables are found from framework markers anywhere in the tree, never from workspace config. An optional manifest links test-only repos and polyrepos.                                                                                                                                                                                       | Workspace-scoped discovery is how `console/` hid.                                                                                                                                                 |
| D7  | A test's journey comes from the suite first (ADR 0052 `features`), then the repo's journey map, then a catalog adapter. A result with no journey or no depth is counted as `unplaced`.                                                                                                                                                          | The suite is the source; nothing vanishes silently.                                                                                                                                               |
| D8  | A Tier-0 core command plus a read-only catalog adapter API. A company overlay supplies the adapter for its own test-case catalog; a QA dashboard reads `canary.coverage/1`.                                                                                                                                                                     | Keeps the generic part free of one company's catalog, and gives `manual` a source.                                                                                                                |
| D9  | No composite score, no auto-filed issues, no percentage gate.                                                                                                                                                                                                                                                                                   | ADR 0036 and Goodhart: a score invites assertion-free tests.                                                                                                                                      |
| D10 | Each gap carries a deterministic suggestion. One gap hands off through the skill; a batch goes to `harness:test-fleet` through the `canary.coverage/1` gap export.                                                                                                                                                                              | Reuses the fleet machinery. Done is the cell at `wired` with the new tests passing in that PR's own results, not "tests added".                                                                   |
| D11 | Public id `coverage-map` (CLI `canary coverage-map`, `/canary:coverage-map`); codename `wildcat`, used in ADRs, change dirs, roadmap rows and issues (canary #1773).                                                                                                                                                                            | Enterprise-readable command, Birds of Prey theme kept internal.                                                                                                                                   |
| D12 | Journey templates: the manifest's `extends` pulls in required journeys from a template the overlay ships (for example `acme:member-app`, `acme:admin-console`). A template journey can be dropped only as `notApplicable` with `reason` and `issue`. The report suggests a template for a matching deployable; it never applies one on its own. | Some journeys every product has (login, member lookup, account adjustment) should not depend on someone remembering to declare them. Auto-applying would bring the declared-list blind spot back. |
| D13 | Endpoint completeness: for `service` and `web` deployables, Canary lists endpoints (Next.js route handlers and OpenAPI paths in core; dataflow DAG rules through an overlay finder). Each must be reached by at least one journey's tests, or it is an `unmapped endpoint`.                                                                     | Backend code such as dataflow DAGs sits under journeys and never shows as its own row; this makes an unreached DAG or route visible, one level below unmapped deployables.                        |

## Technical Design

### Pipeline

```text
discover deployables ─┐
load journeys ────────┼─▶ attribute tests ─▶ grade cells ─▶ map ─┬─ report (md + json)
read CI config ───────┤   (journey, depth)   (states,           ├─ check (static ratchet)
read results/history ─┘                      window)             └─ gaps (suggestions)
            catalog adapter (journeys + manual results) ─┘
```

### CLI

All subcommands are Tier-0: no LLM import, no secrets.

| Command                               | Output                                                                                                                                         | Exit                                                                   |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `canary coverage-map report [--json]` | The map as Markdown, or `canary.coverage/1`. Always prints the denominators: journeys, deployables, endpoints, cells graded, unplaced results. | 0; 3 (`EXIT_ABSTAINED`) when there are no journeys and no deployables. |
| `canary coverage-map baseline`        | Writes `.canary/coverage-baseline.json` (committed).                                                                                           | 0; 3 when nothing was graded. An empty baseline is never written.      |
| `canary coverage-map check`           | Compares the static grade with the baseline.                                                                                                   | 0 clean; 1 regression; 3 abstained (nothing graded, or no baseline).   |
| `canary coverage-map gaps --json`     | One record per `gap`, `stale`, `skipped` or `unmapped` item, with its suggestion.                                                              | 0; 3 when nothing was graded.                                          |

### Deployable discovery (completeness check)

Walk the tree, honouring `.gitignore` and skipping `node_modules`, build output
and vendored code. A directory with a framework marker is a deployable:

| Kind      | Markers                                                                                            |
| --------- | -------------------------------------------------------------------------------------------------- |
| `web`     | `next.config.*`, `vite.config.*` with an `index.html`, `remix.config.*`, `astro.config.*`          |
| `mobile`  | `app.json` / `app.config.*` with `expo`; `android/` + `ios/` with a React Native dependency        |
| `mfe`     | `webpack.config*` or `internals/webpack/` with module federation, or a host marker an overlay adds |
| `service` | `*.dag.ts`, `serverless.*`, a `Dockerfile` with a server entry, `vercel.json` functions            |
| `cms`     | `sanity.config.*`                                                                                  |
| `package` | `package.json` with `main` or `exports` and no app marker; `pyproject.toml` / `go.mod` libraries   |

A nested marker starts its own deployable. An unrecognised marker gives an
**`unclassified`** row. A deployable is **mapped** when a journey lists it or a
test inside it is attributed to a journey; otherwise it is **`unmapped`**, a
finding in the report and in `check`. `package` deployables are exempt from the
mapping rule: shared code is covered through the journeys that use it. The
marker table is data (`ts/src/coverage-map/markers.json`).

### Journeys

A journey has an `id`, a `name`, `ui: true | false` and, optionally,
`deployables` and `paths` (globs of the code it covers). Sources, in order:

1. **The suite:** `features` on a test or run (`canary.run/1`, ADR 0052).
2. **The repo journey map:** `.canary/coverage.json` `journeys`, inline or as a
   pointer to an existing file such as `scripts/test-areas.json` or
   `scripts/feature-catalog.json`.
3. **A catalog adapter**, which also supplies manual results.

A journey named by a test but missing from every list is still shown, marked
`undeclared`.

### Journey templates

A template is a named list of journeys (`id`, `name`, `ui`, and the depths that
apply). The manifest's `extends` adds every journey in the listed templates as a
required journey:

- a template journey no test reaches shows every applicable depth as `gap`;
- the repo can mark one `notApplicable` only with `reason` and `issue`
  (validation fails otherwise); its whole row then reads `excluded`, shown apart
  and not counted, so an importer can tell "no UI here" (`na`) from "journey
  dropped by decision" (`excluded`);
- a repo journey with the same `id` merges with the template one, so a repo can
  add `paths` or `deployables` to it.

Core ships the mechanism and no company content. A company overlay ships its
templates, for example `acme:member-app` (login, …) and `acme:admin-console`
(member lookup, account adjustment, …). Their full lists come from feature
owners in the overlay, not from this spec. When discovery finds a deployable
that matches a template (for example an admin-console MFE the overlay
recognises), the report suggests `extends` for it and does not apply it.

### Endpoint completeness

For `service` and `web` deployables, endpoint finders list what the deployable
exposes:

- **core:** Next.js route handlers (`app/**/route.ts`, `pages/api/**`) and
  OpenAPI paths (`openapi.json` / `.yaml` in the tree);
- **overlay:** finders for runtimes core does not know, for example an
  interpreted dataflow runtime whose rules are `.dag.ts` files. Such a finder
  maps each rule to its endpoint URL and may report DAG node coverage as an
  informational measure, because v8 cannot see interpreted DAGs. The
  `EndpointFinder` interface is exported next to `CatalogAdapter`.

An endpoint is **reached** when a test calls it: a URL in a Newman collection or
a Playwright `request`, with collection variables resolved the way the
collection runner resolves them, or a unit test that loads the rule or handler.
Reached endpoints list the depths that reach them (for a DAG, typically `unit`
from the DAG harness, `api` deployed from Newman, `perf` from SLO routes). An
endpoint nothing reaches is an **`unmapped endpoint`**. Grading stays per
journey: an endpoint adds no row to the headline. Backend-only flows
(eligibility ingest, an offline feed) are journeys with `ui: false`.

A consumer's own endpoint-coverage scripts keep running until the overlay finder
reports the same counts on the same commit; they retire after that.

### Depth attribution

The suite is the source: a result's `level` wins, normalised through one alias
table (`integration`, `contract` → `api`; `e2e`, `browser-e2e` → `ui_e2e`;
`performance` → `perf`; `accessibility` → `a11y`; `component` → `unit`). With no
level, Canary falls back to the runner:

| Evidence                                                                         | Depth    | Tag               |
| -------------------------------------------------------------------------------- | -------- | ----------------- |
| vitest / jest / pytest in-process, including Testing Library components          | `unit`   |                   |
| supertest, Newman, Playwright `request`, pytest or vitest against a real DB/HTTP | `api`    | local or deployed |
| Playwright / Cypress page tests                                                  | `ui_e2e` | local or deployed |
| Maestro, Detox, Appium                                                           | `ui_e2e` | `device`          |
| k6, Artillery, Lighthouse CI                                                     | `perf`   | local or deployed |
| axe-core (`@axe-core/*`, `jest-axe`, `expectAccessible`)                         | `a11y`   |                   |
| catalog adapter manual results                                                   | `manual` |                   |

`local` vs `deployed` comes from the base URL (a local `webServer` or
`localhost`, versus a deployed environment). A result with no journey or no
depth is **`unplaced`** and counted.

### Cell states

| State      | Meaning                                                                         | Counts toward "every depth" |
| ---------- | ------------------------------------------------------------------------------- | --------------------------- |
| `covered`  | At least one result at this depth ran (pass, fail or blocked) within the window | yes                         |
| `stale`    | It ran once, not within the window                                              | no                          |
| `skipped`  | Results exist but none ran                                                      | no                          |
| `waived`   | No evidence; a waiver with `reason` and `issue`                                 | yes, shown apart            |
| `na`       | `ui_e2e` or `a11y` on a journey with `ui: false`                                | not counted                 |
| `gap`      | Nothing at all                                                                  | no                          |
| `unknown`  | A source could not be read (named in the cell)                                  | no                          |
| `excluded` | Every cell of a template journey marked `notApplicable` (reason and issue)      | not counted, shown apart    |

A failing result keeps the cell `covered` and adds a **failure marker** (for
`perf`, an SLO breach). The window defaults to 14 days per depth, set in the
manifest. A journey is **covered at every depth** when each applicable depth is
`covered` or `waived`.

### Static levels and the PR gate

`check` grades only what a PR can prove without history or a token:

- **`files`:** test files attributed to the journey and depth exist.
- **`wired`:** a CI job on `pull_request`, `push` or `schedule` runs those tests
  (its runner command, config file or package script), read from
  `.github/workflows/*.yml` first. Another CI system, or a job Canary cannot
  read, makes the cell `unknown` and names the file.

`check` exits 1 when:

- a new journey has an automated depth below `wired` that is neither `na` nor
  waived;
- a cell the baseline records at `wired` falls below it;
- a new deployable is `unmapped`;
- a new endpoint is an `unmapped endpoint`.

`manual` is not part of the PR gate; it is graded only in the scheduled report.
Gaps already in the baseline do not fail `check`. Raising the baseline after a
gap is filled is a normal `baseline` commit.

`check` reads the baseline from the **base branch**, not from the PR. If the
PR's own `.canary/coverage-baseline.json` lowers any cell against the base
branch's copy, `check` exits 1 unless that cell has an entry in the baseline's
`lowered` list with `reason` and `issue`. A PR cannot lower its own bar
silently.

### Manifest (optional)

`.canary/coverage.json`:

```json
{
  "schema": "canary.coverage-config/1",
  "extends": ["acme:member-app", "acme:admin-console"],
  "notApplicable": [
    {
      "journey": "acme:admin-console/account-adjustment",
      "reason": "<why>",
      "issue": "<url>"
    }
  ],
  "journeys": { "from": "scripts/test-areas.json" },
  "noUi": ["partner-feed-ingest"],
  "waivers": [
    {
      "journey": "admin-member-lookup",
      "depth": "ui_e2e",
      "reason": "Live staff login needs an SSO broker not yet in test",
      "issue": "https://github.com/acme/app/issues/123"
    }
  ],
  "window": { "manual": "30d" },
  "links": [
    {
      "repo": "acme/web-tests",
      "path": "tests/",
      "deployable": "web"
    }
  ]
}
```

A waiver missing `reason` or `issue` fails validation. A link whose repo or path
cannot be resolved reads **`broken`**.

### Catalog adapter API

```ts
interface CatalogAdapter {
  name: string;
  listJourneys(): Promise<Journey[] | Abstained>;
  manualResults(window: Window): Promise<Result[] | Abstained>;
}
```

It is read-only. An adapter that cannot reach its source returns `Abstained`,
which renders as `unknown`. The first adapter is expected from a company overlay
wrapping its test-case catalog.

### `canary.coverage/1`

One schema for the map and the gap export, versioned like `canary.run/1` (ADR
0035). A QA dashboard can read it with no translation.

```json
{
  "schema": "canary.coverage/1",
  "generatedAt": "2026-12-21T00:00:00Z",
  "commit": "<sha>",
  "depths": ["unit", "api", "ui_e2e", "manual", "perf", "a11y"],
  "headline": { "coveredEveryDepth": 9, "journeys": 14 },
  "denominator": {
    "journeys": 14,
    "deployables": 12,
    "unmapped": 1,
    "endpoints": 170,
    "unmappedEndpoints": 12,
    "unplaced": 3
  },
  "journeys": [
    {
      "id": "admin-member-lookup",
      "ui": true,
      "deployables": ["console/admin"],
      "cells": {
        "unit": {
          "state": "covered",
          "static": "wired",
          "lastRun": "2026-12-20",
          "tests": 42,
          "fresh": 40,
          "failing": 1,
          "blocked": 0
        },
        "ui_e2e": { "state": "gap", "static": "none" },
        "manual": { "state": "unknown", "source": "no catalog adapter" }
      }
    }
  ],
  "deployables": [{ "id": "console/admin", "kind": "mfe", "mapped": true }],
  "gaps": [
    {
      "journey": "admin-member-lookup",
      "depth": "ui_e2e",
      "suggestion": {
        "framework": "playwright",
        "scaffold": "canary init playwright --dir console/admin",
        "starterCases": [
          "Search finds a member",
          "Member page shows the balance"
        ]
      }
    }
  ]
}
```

### Gap suggestions and hand-off

- **Suggestion (Tier-0):** the framework comes from the `canary-pick-framework`
  rules; the scaffold is `canary init <framework> --dir <deployable>` (a new
  `--dir` flag; `canary init` today scaffolds only in the current directory,
  `ts/src/cli.ts`); starter cases come from the deployable's routes and the
  journey's name. Every gap carries at least one starter case or says why none
  was found.
- **One gap (skill):** `/canary:coverage-map` lists the gaps, asks which to
  fill, and for each one the human picks runs `canary-init` →
  `canary-write-test` → `canary-cassandra` + `canary-review-test`, then opens a
  PR. It never merges.
- **A batch (Harness):** `gaps --json` is the queue for `harness:test-fleet`. A
  fleet PR is done only when `check` on its branch shows the cell at `wired` and
  that PR's own result files show the new tests passed. The intake is filed on
  harness-engineering; this spec defines only the export.

### Scheduled report

`action.yml` gains an input `coverage-map: report | check`. `report` mode, on a
schedule, updates one summary per repo (an issue or the job summary) with the
headline, the grid, gaps, `stale`/`skipped`/`unknown` cells and unmapped
deployables. It reads results from formats Canary already parses
(`ts/src/history/formats/`: Playwright, Vitest, JUnit for Jest and Newman) and
`canary.run/1` when present. It never files a gap issue.

### File layout

```text
ts/src/coverage-map/
  cli.ts          # report | baseline | check | gaps
  discover.ts     # markers → deployables, mapped/unmapped
  journeys.ts     # suite, manifest, adapter sources
  attribute.ts    # result → (journey, depth, tags)
  wired.ts        # CI config parse
  grade.ts        # states and window
  ratchet.ts      # baseline compare
  gaps.ts         # suggestions
  adapter.ts      # CatalogAdapter contract
ts/src/coverage-map/markers.json
agents/skills/claude-code/coverage-map/SKILL.md, skill.yaml
docs/guides/coverage-map.md
```

## Integration Points

### Entry Points

- CLI `canary coverage-map report | baseline | check | gaps`, and a new
  `--dir <path>` option on `canary init`.
- Skill `agents/skills/claude-code/coverage-map/`, invoked as
  `/canary:coverage-map` (no `canary-` prefix, per #1773).
- GitHub Action input `coverage-map` in `action.yml`.
- Schemas `canary.coverage/1` and `canary.coverage-config/1`.
- `CatalogAdapter`, exported from the Canary package.

### Registrations Required

- `docs/naming-registry.md`: public id `coverage-map`, codename `wildcat`. Needs
  the `codename` column from #1773; if that has not landed, P1 adds the column.
- The CLI command registry (`ts/src/cli-commands.ts`) and the skills listing.
- Company overlays: ship journey templates (D12), endpoint finders (D13) and a
  `CatalogAdapter` (D8), through the overlay mechanism they already use for
  skills (`.canary/skills/`).
- harness-engineering (separate issue): `harness:test-fleet` accepts a
  `canary.coverage/1` gap queue, with the done rule in D10.
- QA dashboards read `canary.coverage/1`.
- Consumers commit `.canary/coverage-baseline.json` and add the `check` step:
  one monorepo first (P3), then test-only and polyrepo consumers (P4).

### Documentation Updates

- README and AGENTS.md: "every journey covered at every depth", coverage versus
  health, and a backlog view versus discovery.
- New guide `docs/guides/coverage-map.md`: journeys, depths, repo shapes, the
  manifest, waivers and links.
- `canary-critical-areas` and `canary ci-ready` docs: one line each pointing to
  `coverage-map` for journey × depth questions.

### Architectural Decisions

- D2 and D3 (one depth vocabulary; coverage, not health) warrant an ADR: other
  tools (test-case catalogs, dashboards) depend on the ids and states.
- D8 (core/overlay split and the `CatalogAdapter` contract) warrants an ADR: a
  public interface overlays depend on.
- D10 (the Canary → Harness gap-queue contract) warrants an ADR: an interface
  between two tools.

### Knowledge Impact

- Terms: journey, depth, depth group, cell state (`covered`, `stale`, `skipped`,
  `excluded`, `waived`, `na`, `gap`, `unknown`), failure marker, static level
  (`files`, `wired`), unmapped deployable, unmapped endpoint, journey template,
  unplaced result, gap.
- Relationships: journey → depths → results; deployable → journeys (mapped or
  not).
- Learning: a backlog view is not discovery, a coverage percentage is not depth,
  and a red test is health, not a missing depth.

## Success Criteria

1. When `canary coverage-map report` runs with no configuration on a fixture
   monorepo whose `console/admin` MFE sits outside the workspace config, the
   system shall list `console/admin` as an `unmapped` deployable.
2. When it runs with that fixture's journey map, the console's journeys shall
   show `ui_e2e` as `gap` (or `waived` once declared), and the headline shall
   read "N of M journeys covered at every depth" with both numbers.
3. When discovery runs, the system shall find every directory with a framework
   marker, including those outside any workspace configuration, and print the
   count; an unrecognised marker shall appear as `unclassified`.
4. If a result has no journey or no depth, then the system shall count it as
   `unplaced` and list it.
5. A failing result shall keep its cell `covered` and add a failure marker; a
   cell whose results all skipped shall read `skipped`. Every graded cell in
   `canary.coverage/1` shall carry `tests`, `fresh`, `failing` and `blocked`
   counts.
6. When a depth's last run is older than its window, the cell shall read
   `stale`. If a source cannot be read, then the cell shall read `unknown` and
   name the source.
7. `ui_e2e` and `a11y` shall read `na` only for a journey declared with
   `ui: false`. If a waiver lacks `reason` or `issue`, then validation shall
   fail.
8. If a PR adds a journey with an automated depth below `wired` that is neither
   `na` nor waived, drops a cell the baseline records at `wired`, or adds an
   `unmapped` deployable, then `check` shall exit 1 and name each one. Gaps
   already in the baseline shall not fail `check`. `check` shall read the
   baseline from the base branch; if the PR's baseline lowers a cell without a
   `lowered` entry carrying `reason` and `issue`, then `check` shall exit 1.
9. `check` shall need no run history, artifacts or token. When test files exist
   but no CI job runs them, it shall grade the cell `files`, not `wired`.
10. If `check` grades 0 cells, or runs with no baseline, then it shall exit 3
    and shall not pass.
11. On four fixture repos (monorepo, single-app, test-only linked through the
    manifest, polyrepo with links), `report --json` shall equal each fixture's
    committed expected output. A link whose repo or path is gone shall read
    `broken`.
12. When `gaps --json` runs, every gap shall carry a framework, a
    `canary init <framework> --dir <deployable>` scaffold and at least one
    starter case, or a stated reason none was found.
13. The skill shall create tests only for gaps the human selects; each generated
    test shall pass `canary-cassandra` and `canary-review-test` before its PR
    opens; the tool shall never merge a PR.
14. A fleet PR shall count as complete only when `check` on its branch shows the
    cell at `wired` and that PR's own result files show the new tests passed.
15. The `report`, `baseline`, `check` and `gaps` paths shall import no LLM and
    need no secrets. Without a catalog adapter, `manual` shall read `unknown`,
    never `gap`.
16. When the scheduled `report` runs, the system shall update one summary per
    repo and shall file no gap issue.
17. A QA dashboard that follows the published schema shall render a
    `canary.coverage/1` file with no field renamed.
18. When a manifest `extends` a template, every template journey shall appear;
    one that no test reaches shall show each applicable depth as `gap`. If a
    template journey is marked `notApplicable` without `reason` and `issue`,
    then validation shall fail; with both, its row shall read `excluded`, never
    `na`.
19. When discovery finds a deployable that matches a template not in `extends`,
    the report shall suggest the template and shall not add its journeys.
20. When endpoint finders run, every endpoint shall be listed as reached (with
    the depths that reach it) or as an `unmapped endpoint`, and the report shall
    print the endpoint count. If a PR adds an endpoint that nothing reaches,
    then `check` shall exit 1 and name it; endpoints already unmapped in the
    baseline shall not fail `check`.
21. When an overlay registers an `EndpointFinder`, its endpoints shall appear in
    the report and in `check` exactly like core-found endpoints. If a finder
    throws, then its endpoints shall read `unknown`, not disappear.

## Implementation Order

One PR per phase, merged in order.

| Phase                   | Delivers                                                                                                                                                                                                             | Criteria               |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| P1 Discovery + journeys | Marker discovery, `unclassified` and `unmapped`, journey sources (suite, manifest), depth attribution and aliases, `unplaced`, `extends` and core endpoint finders, `report` at the `files` level, the registry row. | 1, 3, 4, 18, 19        |
| P2 Grading              | `wired` (CI parse), result readers, cell states and window, failure markers, `canary.coverage/1`, the headline; ADR for D2/D3.                                                                                       | 2, 5, 6, 7, 15         |
| P3 Ratchet + Action     | `baseline`, `check`, abstention, waiver validation, the Action input and scheduled report. The first monorepo consumer adopts it.                                                                                    | 8, 9, 10, 16, 20       |
| P4 Repo shapes          | Manifest `links`, `broken`, four fixture repos. Test-only and polyrepo consumers adopt it.                                                                                                                           | 11                     |
| P5 Gaps + hand-off      | `gaps --json`, `canary init --dir`, the skill's one-gap chain; ADR for D10; file the harness-engineering intake issue.                                                                                               | 12, 13                 |
| P6 Catalog adapter      | `CatalogAdapter` and its ADR (D8); `EndpointFinder` and overlay template loading; manual results; a QA dashboard reads the export.                                                                                   | 2 (manual), 14, 17, 21 |

Outside these PRs: #1773 phase 1 (the registry `codename` column) before P1
registers the name, and the harness-engineering test-fleet intake (criterion 14)
after P5.
