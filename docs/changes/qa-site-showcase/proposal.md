---
status: proposed
date: 2026-12-19
keywords:
  - qa-dashboard
  - feature-matrix
  - needs-attention
  - tag-groups
  - ingest-reporter
  - site-picker
  - demo-data
  - vercel-dogfood
inputs:
  - docs/changes/canary-qa-site/proposal.md (contract, site kit, phases 1–3b)
  - docs/changes/canary-blackalice/proposal.md (sub-project 2, demo scope)
---

# QA site showcase — feature matrix, needs attention, and a two-site picker

## Overview

The QA site pipeline exists ([#1151]): a validated `canary.site/1` feed, a
builder and seven panels. It has no public site, no data that fills every panel,
and it cannot answer the two questions people open a QA dashboard for: _what
should I worry about?_ and _which features are tested, and at what level?_

There is a deeper problem behind both. A team with many projects finds that each
one reports slightly different things, so a dashboard feature gets built around
the project that reports the most and looks empty or wrong for the rest. The fix
is a standard: one definition of what a project can report, a visible list of
what each one does report, and a test that every panel works for every kind of
project.

This change adds all three, then publishes a site with two entries: canary's own
test data, and a labelled demo.

### Goals

1. **Standardize across projects.** The same fields, the same rules and the same
   panels for every project. Differences are visible as data, never built in as
   code, and a panel that works for only one kind of project fails a test.
2. Improve what canary's reporter sends to a consumer's existing dashboard, with
   **no required new configuration**. This ships first, so it pays off before
   the site does.
3. Show what canary reporting gives a consumer, using a demo that fills every
   panel.
4. Dogfood it on canary's own test data.

### Non-goals

- Login, a server, a database, or adding sites through the page.
- A composite health score (ADR 0036).
- Claiming shared test accounts, storing release evidence, or anything else that
  needs shared writable state. A consumer's own dashboard is the right home.
- Company-specific content of any kind. Tag groups are generic; the meaning of a
  tag belongs to the consumer.
- Time windows on tag groups ("live, with no run"). They need dates the tests do
  not carry. Revisit once tag groups are in use.
- Per-test pages with error text and stack traces. The suggested next slice.
- `canary-vixen` (the embed skill). It stays phase 4 of the original spec.
- Changing any consumer's dashboard, or upgrading a consumer's reporter version.

### Assumptions

- Runtime: Node at the repo's pinned version; the kit runs in current evergreen
  browsers, as today.
- All timestamps are ISO 8601 with an offset. A quarantine expiry is a calendar
  date, read as the end of that day in UTC.
- A feed stays loadable in one fetch under the existing limits (30 runs per
  suite, results only on each suite's latest run).

## What exists already

| Need                          | Today                                                        | Gap                                                         |
| ----------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------- |
| Features and level per test   | The reporter sends both to a dashboard (#1649)               | `canary.run/1` drops both                                   |
| Plain-words test description  | Not sent                                                     | Reporter and contract                                       |
| Link to a manual test case    | A `@case:ABC-1` tag already goes out as the tag `case:ABC-1` | Convention is undocumented and untested; no code change     |
| Quarantine expiry             | Recorded in the `canary-katana` ledger as `expiry`           | The register contract does not carry it                     |
| Tags from the history store   | The store keeps tags                                         | `canary-starling` replaces them with `[]`                   |
| More than one site in a build | `canary-barda` builds one feed into one directory            | No picker                                                   |
| Demo data                     | Test fixtures only                                           | No generated demo; a fixed one goes dark after 7 days (D15) |

## Decisions

| #   | Decision                                                                                                                                                          | Why                                                                                                                                    |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | Every contract field added here is **optional**, inside `canary.run/1` and `canary.site/1`. Absent means "not reported".                                          | Readers already tolerate unknown fields, so every v1 feed stays valid and old readers keep working.                                    |
| S2  | **The suite says** what it covers. `features` and `level` come from the reporter; a glob map in `canary-site.config.json` fills in only where a run says nothing. | A mapping kept away from the tests goes stale and leaves the grid blank. The fallback exists because history rows carry neither field. |
| S3  | Unmapped tests are always shown and counted, in a last row named "Unmapped".                                                                                      | A grid that hides them looks complete when it is not.                                                                                  |
| S4  | With no features reported at all, the matrix shows one setup line, not a grid of blanks.                                                                          | A grid reading "not tested" everywhere is false: the tests exist, the mapping does not.                                                |
| S5  | A suite whose latest run is dark, cancelled or missing shards adds nothing to matrix or tag-group counts, and is named.                                           | Old green must not read as current green.                                                                                              |
| S6  | Needs attention is a list of reasons, each linking to its source. It has no score and no "all clear" verdict.                                                     | Same reasoning as ADR 0036. An empty list says what was measured and how many measures were not.                                       |
| S7  | Tag groups are configured by prefix (`["promo"]`). One mechanism covers promotions, releases, campaigns and tickets.                                              | The pattern is reusable; the content is not canary's.                                                                                  |
| S8  | Lists show 10 rows, then a native `<details>` with the rest and the full count.                                                                                   | Overviews stay about one screen. Nothing is dropped silently.                                                                          |
| S9  | The picker is static: one directory and one feed per site. Nothing is shared between sites at run time.                                                           | It gives the client-picker experience without tenancy, so there is no isolation to get wrong.                                          |
| S10 | `sample: true` is a property **of the feed**, and the page banner follows from it.                                                                                | A copied demo feed cannot lose its label.                                                                                              |
| S11 | Demo data is generated at build time from a fixed seed and the build's clock.                                                                                     | Same shape every build, with dates that stay fresh. The generator lives in the repo's `scripts/` and is not shipped to npm.            |
| S12 | The site rebuilds **daily** and on manual dispatch, running canary's suites itself. This supersedes D14 (rebuild after `dogfood.yml`).                            | A quiet week would otherwise turn both sites dark. It also adds no time to pull requests.                                              |
| S13 | **One reporting standard**, a short fixed list. Each item is _reported_, _partly reported_, _not reported_ or _does not apply_ (declared with a reason).          | A difference between projects becomes a visible row with a fix, instead of a blank panel nobody can explain.                           |
| S14 | **Every panel is tested against every project shape**, from one shared set of made-up shapes. A panel with no shape coverage fails the suite.                     | A panel built around one project cannot merge.                                                                                         |
| S15 | Nothing branches on a project's name. Renaming a scope changes its label and nothing else.                                                                        | A special case for one project is how the differences started.                                                                         |

## Standardizing across projects

### The reporting standard

| Item                           | Reported when                     | If it is missing, the page says                  |
| ------------------------------ | --------------------------------- | ------------------------------------------------ |
| Declared suites (`suites`)     | `suites` is declared              | A suite that never reported cannot be noticed    |
| Level (`level`)                | Every suite has a level           | Add `level` to the reporter                      |
| Features (`features`)          | Tests carry `features`            | Add a `featureMap`, or `feature` annotations     |
| Full test list (`collected`)   | A run carries `collected`         | Tests that did not run cannot be counted         |
| Descriptions (`descriptions`)  | Tests carry `description`         | Add `description` annotations                    |
| Quarantine list (`quarantine`) | A ledger was read                 | Skipped tests are not tracked                    |
| Quality measures (`measures`)  | At least one measure was assessed | Run `canary ci-ready --json` and pass its report |

- **Partly reported** gives the count, such as "features on 310 of 412 tests".
  There is no percentage grade and no total.
- **Does not apply** is declared in `canary-site.config.json` as
  `"notApplicable": [{ "item": "quarantine", "reason": "…" }]`. The reason is
  required and shown. If the data is there anyway, the item is _reported_: data
  beats a declaration.
- An item is judged from each suite's latest run.

It appears in three places:

1. **`<canary-reporting>`**, a panel with one row per item.
2. **The picker**, as a table with projects across and items down, so the
   differences between projects can be read in one look.
3. **The reporter's own log**, as one line at the end of a run. It needs no site
   and no setup, so a project sees its gaps in CI:

```text
reporting: level e2e · features 310/412 · descriptions 0/412 · full test list yes
```

### Project shapes

A shared set of made-up `canary.run/1` and site inputs, generated from a fixed
seed, one per way a project can look:

| Shape          | What is different about it                                       |
| -------------- | ---------------------------------------------------------------- |
| `full`         | Reports every item in the standard                               |
| `unit-only`    | One level, thousands of tests, no browser suite                  |
| `browser-only` | Several browser projects and shards, no unit tests               |
| `junit`        | Pushed from JUnit XML by a non-JavaScript suite: no descriptions |
| `tag-driven`   | Organized by campaign tags, with no declared features            |
| `sparse`       | One suite, one run, nothing else reported or declared            |
| `empty`        | Declared suites, zero runs                                       |

A single test file runs every registered panel against every shape. For each
pair it asserts that the panel renders content or gives a reason; that no number
comes from a missing value; and that no text names another shape. Panels are
read from the kit's registry, so a new panel is covered without anyone
remembering to.

The shapes live in `agents/skills/lib/contracts/shapes/`, which ships in the npm
package. A consumer can load them to test its own dashboard pages the same way;
converting them to that dashboard's input format is the consumer's code.

## Technical design

```text
 spec files ──► canary reporter ──┬──► consumer dashboard   (same request as today,
   @case tag, feature,            │                          plus description notes)
   description annotation         └──► canary.run/1 file
                                             │
 history store, ledger, ci-ready ────────────┤
 canary-site.config.json ────────────────────┤
                                             ▼
                                     canary-starling ──► canary.site/1
                                                              │
                 scripts/demo-feed.mjs ──► canary.site/1 ─────┤
                                                              ▼
                                      canary-barda --sites ──► /  /canary/  /demo/
```

### Contract additions (all optional)

| Layer    | Field                   | Type                        | Meaning                                                                               |
| -------- | ----------------------- | --------------------------- | ------------------------------------------------------------------------------------- |
| run      | `run.level`             | string or null              | The suite's level, as the suite wrote it. Not checked against a vocabulary.           |
| run      | `results[].features`    | string[]                    | Absent: the suite said nothing. `[]`: the test covers no feature, which is an answer. |
| run      | `results[].description` | string or null              | What the test checks, in plain words. At most 500 characters.                         |
| site     | `suites[].level`        | string or null              | The declared level, used when the run carries none.                                   |
| site     | `features`              | `{slug, name}[]` or null    | The declared feature list. Lets the matrix show a feature with no tests.              |
| site     | `tag_groups`            | `{prefix, label}[]` or null | Which tag prefixes to group by.                                                       |
| site     | `not_applicable`        | `{item, reason}[]` or null  | Standard items that do not apply to this project, and why.                            |
| site     | `sample`                | boolean                     | The data is invented. Absent means false.                                             |
| register | `expires_on`            | `YYYY-MM-DD` or null        | When the quarantine should be revisited.                                              |

New cross-field rules in `rules.mjs`: `expires_on` must be a real date; feature
slugs and tag-group prefixes are unique; a `not_applicable` item must be one of
the standard's items. Feature and tag values are non-blank under the existing
`non-blank` rule.

### Reporter

- **Description.** A Playwright annotation
  `{ type: 'description', description: '…' }` becomes `results[].description` in
  the run file, and one `{type, description}` entry in the `annotations` list
  already sent to the dashboard (#1864). The first one wins. It is trimmed to
  one line, redacted, then cut to 500 characters, in that order, as `tagText`
  does. No annotation sends nothing.
- **Case links.** Documented as `@case:<CODE>`, with a test that it arrives as
  the tag `case:<CODE>` in both outputs. Never inferred from a title.
- **Run file.** `toRunRecord` carries `level`, `features` and `description`.
- **Reporting line.** One log line per run, as shown above. It is information,
  never a warning or a failure.
- A suite that adopts none of this sends exactly the request it sends today.

JUnit reports have no description field, so `canary testtracker push` sends
none. It already accepts a level and a feature map.

### Feed (`canary-starling`)

`canary-site.config.json` gains optional keys. Every existing config stays
valid:

```json
{
  "scope": { "id": "canary", "env": "ci" },
  "suites": ["plain-name", { "suite": "ts-engine", "level": "unit" }],
  "features": [{ "slug": "guardian", "name": "PR guardian" }],
  "featureMap": { "ts/**/guardian/**": ["guardian"] },
  "tagGroups": [{ "prefix": "case", "label": "Manual cases" }],
  "notApplicable": [{ "item": "quarantine", "reason": "No skipped tests." }]
}
```

- `featureMap` is first-match-wins, the rule the reporter uses. It applies only
  to results with no `features` key. An invalid map is an error, not a warning:
  this file is read by a build, not a test run.
- History rows keep their tags instead of `[]`.
- A ledger `expiry` that is not a real `YYYY-MM-DD` date becomes
  `expires_on: null`, and the row is named in the CLI's notes.

### Panels

**`<canary-attention>`.** One rule per source, most serious first:

| Order | Item                                          | Links to                         |
| ----- | --------------------------------------------- | -------------------------------- |
| 1     | Latest run failed: N of M tests               | The run's `ci_url`, else a panel |
| 2     | Assessment is `critical`                      | Measures panel                   |
| 3     | Declared suite has never reported             | Suites panel                     |
| 4     | Suite is dark, with the last run's age        | Suites panel                     |
| 5     | Latest run is cancelled or missing shards     | The run's `ci_url`, else a panel |
| 6     | Quarantine is past `expires_on`               | Register panel                   |
| 7     | Assessment is `degraded`                      | Measures panel                   |
| 8     | N flaky tests in a suite (one item per suite) | Flaky panel                      |

A panel link is written only when that panel is on the page; otherwise the item
is plain text. An empty list reads "Nothing needs attention in N suites
measured", followed by how many measures were not assessed. With zero suites
measured it abstains.

**`<canary-feature-matrix>`.** Rows are features, columns are levels, cells are
passed / total from each suite's latest run.

```text
                 Unit        Integration   E2E        Levels
 Checkout        41/42 ✗     12/12 ✓       3/3 ✓      3 of 3
 Gift cards      18/18 ✓     —             —          1 of 3
 Returns         —           —             —          0 of 3
 Unmapped        207/207 ✓   —             2/2 ✓      (not a feature)

 Not counted: nightly-e2e (dark, last run 12d ago).
```

- A suite's level is `run.level`, else the declared level, else "Unspecified",
  which is its own column.
- Columns run unit, integration, contract, e2e, performance, then any other
  level alphabetically. A level no suite reports has no column.
- Rows: failing first, then fewest levels covered, then name. "Unmapped" is last
  and sits outside the 10-row limit.
- A test with two features counts in both rows; the caption gives the number of
  distinct tests. Tests with `features: []` are counted in the caption.
- Skipped and interrupted tests count neither for nor against a cell, the rule
  the pass-rate panel already uses. A cell where nothing ran reads "not run",
  which is not the same as "—" (no tests).
- A slug missing from the declared list is shown and marked "not declared".
- State is text and symbol as well as color. Headers are real `<th scope>`
  cells.

**`<canary-tag-groups>`.** One table per configured prefix: key, passed / total,
suites, last run. Failing groups first. It states that it lists only tags seen
in each suite's latest run, so a key with no tests cannot appear. With no
configuration it is left off the page by the builder.

**Existing panels.** The register shows expiry and marks expired rows. Every
list uses the shared 10-row helper. The flaky and failures panels show a test's
description when there is one.

**Page order** follows the reader's questions, not the data source:

1. _Did the tests pass?_ verdict
2. _What needs attention?_ attention
3. _How is each suite?_ suites
4. _What is tested?_ feature matrix, tag groups
5. _What is unreliable or switched off?_ flaky and skipped tests
6. _How good are the tests?_ test quality
7. _What does this project not measure?_ the reporting standard

### Picker (`canary-barda --sites`)

`--sites <file>` replaces `--feed`; passing both, or neither, is a usage error.

```json
[
  { "slug": "canary", "title": "Canary", "feed": "canary.site.json" },
  { "slug": "demo", "title": "Demo shop", "feed": "demo.site.json" }
]
```

- Output: `/index.html` (the picker), `/sites.json`, `/kit/`, and one complete
  site in each `/<slug>/`, with a link back.
- A slug is lowercase letters, digits and hyphens, unique, and not `kit`.
- Every feed is validated before anything is written. One invalid feed builds
  nothing, and the error names the feed.
- `sites.json` holds, per site, its slug, title, a trimmed `canary.site/1` feed
  (the latest run per suite, with only the tests and register rows its verdict
  reads) and its standard items, worked out at build time by the panel's own
  function. The card therefore uses the same dark and shard rules as the panels,
  against the reader's clock.
- Below the cards, a table lists the reporting standard with one column per
  site.
- A card shows suites passing out of suites declared, the last run, and what was
  not measured. No score. A sample site carries a "Sample data" label.
- Single-feed builds are unchanged, apart from the new panels.

A page built from a feed with `sample: true` opens with a banner: "Sample data.
This shop and its tests are invented."

### Demo feed

`scripts/demo-feed.mjs --out <file> [--now <iso>]` writes a feed for scope
`{ "id": "demo", "env": "showcase" }`: a made-up birdhouse shop with suites at
four levels and 30 runs each. It contains at least one of every state a panel
can show: passing, failing with an error message, flaky, dark, never reported,
cancelled, missing a shard, an expired and a current quarantine, an untested
feature, unmapped tests, a tag group, and a measure that was not assessed.

### Canary's own feed and the deploy

`site-deploy.yml` runs daily and on dispatch, never on pull requests:

```text
 run each suite, record it to the site's own history cache
   ts-engine (unit) · skills (unit) · reporter (unit) · skills-e2e (e2e)
   ─► canary-starling ─► refuse if invalid or zero runs
 demo-feed ─► validate
   ─► landing-bundle (site root) ─► canary-barda --sites (reports/)
   ─► leak check over the output (0 files = fail)
   ─► vercel deploy --prebuilt --prod
```

- A failing suite is recorded and published as failing. Only a suite that wrote
  no report is skipped; its last run then ages on the page and turns dark.
- Without the `VERCEL_*` secrets the deploy step does not run. The job says "NOT
  DEPLOYED" in its summary and fails, so a missing secret never looks like a
  successful deploy.
- The history store carries no test list or descriptions, so canary's own page
  lists both as _not reported_. That is the standard working, not a defect. The
  demo shows them reported.
- The original spec's phase 5 preconditions still hold, including the check for
  a `Vercel` commit status. The Git integration stays off.

## Integration points

### Entry points

- `canary-test-cli/reporter`: description annotation, run-file fields.
- `canary-starling`: new optional config keys. `canary-barda`: `--sites`.
- `scripts/demo-feed.mjs`; `.github/workflows/site-deploy.yml`.

### Registrations required

- `canary-site.js` `PANELS` and `page.mjs` `PANEL_TAGS`, which a test holds
  equal.
- `harness.config.json`: both `entryPoints` arrays, for the demo script.
- `.github/required-checks.json`: classify `site-deploy.yml`.
- `schedule-watchdog.yml`: add the new cron; a test fails without it.
- Repo secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`: a human
  step, needed only for the last phase.

### Documentation updates

- `docs/specs/canary-run-contract.md` and `canary-site-feed-contract.md`,
  including the line that says `expiry` is not carried.
- `docs/wiki/Ingest-Reporter.md`: descriptions, `@case:` and the reporting line.
- `docs/wiki/QA-Site.md` (new): a five-minute setup, then the optional extras.
- `AGENTS.md` skills section; the two skills' `SKILL.md`; `README.md`.

### Architectural decisions

- **ADR A: the suite says what it covers** (S1–S4). Optional v1 fields, reporter
  first, config map as fallback, unmapped always visible. Other dashboards will
  read these fields, so the rule needs a record outside this spec.
- **ADR B: one reporting standard, and every panel tested against every project
  shape** (S13–S15). It binds every panel written after this one.

### Knowledge impact

- Concepts: _feature matrix_, _unmapped_ (known test, unknown feature), _sample
  feed_, _tag group_, _reporting standard_, _project shape_.

## Success criteria

Contract and reporter:

- **1.** Every existing valid contract fixture still validates, unchanged.
- **2.** When a Playwright test has a `description` annotation, the run file and
  the dashboard request shall both carry it, redacted and at most 500
  characters. A planted credential that crosses the cut shall leave no fragment.
- **3.** When a suite uses none of the new inputs, its dashboard request shall
  be identical to the one sent before this change.
- **4.** When a test is tagged `@case:ABC-1`, its tags shall contain
  `case:ABC-1`.
- **5.** A result with no `features` shall have no `features` key in the run
  file; a glob mapped to `[]` shall write `[]`.
- **6.** If `expires_on` is `2026-02-30`, the validator shall refuse the feed.

Feed:

- **7.** `featureMap` shall fill results with no `features` key and shall never
  change one that has it, including `[]`.
- **8.** A tag recorded in the history store shall reach the feed.
- **9.** A ledger row with an unreadable `expiry` shall stay in the register
  with `expires_on: null` and be named in the notes.

Panels:

- **10.** For each row of the attention table, a planted case shall produce that
  item, in that order.
- **11.** With zero suites measured, the attention panel shall abstain and shall
  not say that nothing needs attention.
- **12.** With no features reported, the matrix shall render no table and shall
  say how to report them.
- **13.** With any unmapped test, the matrix shall show the "Unmapped" row even
  when more than 10 features exist.
- **14.** The results of a dark, cancelled or shard-incomplete run shall not
  change any matrix or tag-group count, and the suite shall be named.
- **15.** With 11 or more rows, a list shall show 10 and a control stating the
  total, which works from the keyboard.
- **16.** No panel or card shall show a composite score (ADR 0036).

Picker and demo:

- **17.** `--sites` with two feeds shall build a picker and two complete sites;
  with one invalid feed it shall write nothing and name that feed.
- **18.** A site built from a `sample: true` feed shall show the banner, and its
  card the label, with no extra flag.
- **19.** The demo feed shall pass the validator, and a test shall find each
  state listed under "Demo feed" in it.
- **20.** Two demo builds with the same `--now` shall be byte-identical. With
  `--now` set to the build time, only the suite meant to be dark shall be dark.
- **21.** The built picker and both sites shall render in a real browser at
  390px and 1280px wide, with no horizontal page scroll and no console error.

Deploy:

- **22.** When a suite fails, the site shall still publish and show the failure.
- **23.** When the secrets are missing, or a feed has zero runs, the workflow
  shall fail without deploying.
- **24.** The leak check shall pass over the built output and report how many
  files it checked.

Standardizing:

- **25.** Every panel in the kit's registry shall run against every project
  shape. A test shall register a planted panel that renders nothing for one
  shape and confirm the suite fails, naming the panel and the shape.
- **26.** Renaming a feed's scope shall change only the places its label
  appears, in every panel and for every shape.
- **27.** For each standard item, planted feeds shall produce _reported_, _not
  reported_ and _does not apply_, and _partly reported_ where the item is
  counted per test or per suite.
- **28.** If a `not_applicable` entry has no reason or names an unknown item,
  the validator shall refuse the feed.
- **29.** At the end of a run the reporter shall log one reporting line whose
  counts match the request it built, and the line shall never change the exit
  code.
- **30.** The picker's table shall show the same state for each item as that
  site's own panel.

Every phase: build, typecheck, format check and tests pass in `ts/` and
`agents/skills/`, and no ratchet baseline or ceiling is raised.

## Implementation order

One pull request per phase, merged one at a time.

| Phase | What                                                                             | Criteria    | Useful on its own                                                       |
| ----- | -------------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------- |
| 1     | Contract fields and rules, ADR A, reporter descriptions and reporting line, docs | 1–6, 28, 29 | Yes: dashboards get descriptions, and every project sees its gaps in CI |
| 2     | Feed config keys, tags and expiry                                                | 7–9         | Yes: richer feeds                                                       |
| 3     | Project shapes, the shape test over today's seven panels, reporting panel, ADR B | 25–27       | Yes: fixes one-project assumptions before new panels are added          |
| 4     | Attention and matrix panels, tag groups, 10-row helper, page order               | 10–16       | Yes: any consumer's site                                                |
| 5     | Picker, demo feed, banner                                                        | 17–21, 30   | Yes: the showcase runs locally                                          |
| 6     | Canary's own data and the deploy                                                 | 22–24       | The public site. Needs the `VERCEL_*` secrets                           |

Phase 6 here replaces phase 5 of the original spec. If phase 4 grows past one
reviewable pull request, tag groups split out first.

[#1151]: https://github.com/bop-clocktower/canary/issues/1151
