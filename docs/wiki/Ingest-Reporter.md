# Ingest Reporter

A config-driven Playwright reporter shipped from `canary-test-cli` that pushes a
completed run to a QA dashboard's `/api/ingest` endpoint. One reporter,
versioned with Canary, replacing the per-repo reporter copies consumers used to
keep.

> **Renamed.** This was the "TestTracker reporter". The import path
> (`canary-test-cli/reporter`) is unchanged. The old `TESTTRACKER_*` env vars
> still work for one release and print a one-line deprecation notice; rename
> them to the `CANARY_INGEST_*` names below.
>
> **Interim.** This reporter is the precursor to the spec-pure `canary publish`
> command (see [Convergence](#convergence)). Adopt it now; expect to migrate to
> `canary publish` once `canary report` (unified-reporting Phase 2a) ships.

## Requirements

- `canary-test-cli@>=5.15.0` in the repo's devDependencies.
- `@playwright/test >=1.42.0` (already present in any Playwright suite; it is an
  **optional** peer dependency of `canary-test-cli`).

## Usage

Add the reporter to your `playwright.config.ts`, alongside your existing
reporters:

```ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  reporter: [
    ['list'],
    ['html', { open: 'never' }],
    ['json', { outputFile: 'test-results/results.json' }],
    ['canary-test-cli/reporter', { suite: 'consumer-b-api' }],
  ],
});
```

### Options

| Option             | Env fallback                       | Legacy env (deprecated)        | Default        | Purpose                                                                                                                       |
| ------------------ | ---------------------------------- | ------------------------------ | -------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `suite`            | `CANARY_INGEST_SUITE`              | `TESTTRACKER_SUITE`            | — (required)   | Suite name on the dashboard (e.g. `consumer-b-api`, `consumer-a-web`).                                                        |
| `testFilePrefix`   | `CANARY_INGEST_TEST_FILE_PREFIX`   | `TESTTRACKER_TEST_FILE_PREFIX` | `<cwd>/`       | Prefix stripped from absolute test file paths.                                                                                |
| `environment`      | `CANARY_INGEST_ENVIRONMENT`        | `TESTTRACKER_ENVIRONMENT`      | (unset)        | Environment label (`stage`, `uat`, `prod`, …).                                                                                |
| `url`              | `CANARY_INGEST_URL`                | `TESTTRACKER_URL`              | (unset)        | Dashboard base URL; the reporter posts to `<url>/api/ingest/runs`.                                                            |
| `token`            | `CANARY_INGEST_TOKEN`              | `TESTTRACKER_API_TOKEN`        | (unset)        | Ingest token (scope `ingest:runs`).                                                                                           |
| `workflow`         | `CANARY_INGEST_WORKFLOW`           | `TESTTRACKER_WORKFLOW`         | `playwright`   | Free-form workflow label.                                                                                                     |
| `areaMap`          | `CANARY_INGEST_AREA_MAP` (JSON)    | —                              | `{}`           | Glob → product area, first match wins. See [Areas](#areas).                                                                   |
| `featureMap`       | `CANARY_INGEST_FEATURE_MAP` (JSON) | —                              | `{}`           | Glob → dashboard feature slug(s), first match wins. See [Features and level](#features-and-level).                            |
| `level`            | `CANARY_INGEST_LEVEL`              | —                              | (unset)        | The suite's test level, sent as the run's `level`. See [Features and level](#features-and-level).                             |
| `retryDelaysMs`    | —                                  | —                              | `[1000, 4000]` | Waits before each retry of a 5xx, 429 or network error.                                                                       |
| `titleFormat`      | `CANARY_INGEST_TITLE_FORMAT`       | —                              | `legacy`       | `legacy` or `clean`. See [Title format](#title-format).                                                                       |
| `collected`        | `CANARY_INGEST_COLLECTED`          | —                              | `true`         | Send the suite catalog. See [collected](#what-it-sends-besides-results).                                                      |
| `runFile`          | `CANARY_RUN_FILE`                  | —                              | (unset)        | Also write the run as a `canary.run/1` file. See [The `canary.run/1` file](#the-canaryrun1-file).                             |
| `scopeId`          | `CANARY_SCOPE_ID`                  | —                              | (unset)        | `canary.run/1` scope id. Required with `runFile`; never inferred.                                                             |
| `scopeEnv`         | `CANARY_SCOPE_ENV`                 | —                              | (unset)        | `canary.run/1` scope env. Required with `runFile`; falls back to `environment`.                                               |
| `ranAgainst`       | `CANARY_RAN_AGAINST`               | —                              | (unset)        | What the run ran against: `live`, `fake-backend` or `mocked`. Run file only. See [What it ran against](#what-it-ran-against). |
| `quarantineLedger` | `CANARY_INGEST_QUARANTINE_LEDGER`  | —                              | (unset)        | canary-katana ledger to publish quarantine state from. See [Quarantine state](#quarantine-state-from-the-katana-ledger).      |

When both a `CANARY_INGEST_*` var and its legacy name are set, the new name
wins. An empty value counts as unset, so a `${{ secrets.X }}` for a secret that
does not exist yet never hides a working legacy value.

An invalid optional setting (`titleFormat`, `areaMap`, `featureMap`,
`ranAgainst`) falls back to its default with a warning; it never turns pushing
off. Only a missing `suite` disables the reporter, and that is a warning when
`url` and `token` are set.

### Areas

A test's product area comes from, in order:

1. an `area` annotation:
   `test('redeem', { annotation: { type: 'area', description: 'rewards' } }, …)`;
2. the first `areaMap` glob matching its repo-relative file:
   `{ 'tests/**/rewards/**': 'rewards' }` (`**` crosses directories, `*` stays
   within one, `?` is one character). `{a,b}` and `[ab]` are not supported; a
   glob using them gets a warning.

A test matching neither sends **no** area. The reporter never guesses one from a
folder name, so `functional` or `smoke` never shows up as a product area.

### Features and level

A suite can say which of the dashboard's features each test covers, and at which
level the suite tests, so the dashboard can place every result on a feature ×
level matrix without keeping its own copy of the mapping.

A test's `features` come from, in order:

1. its `feature` annotations, one per feature:
   `{ type: 'feature', description: 'rewards' }` in the test's `annotation`;
2. the first `featureMap` glob matching its repo-relative file, with the same
   glob rules as `areaMap`: `{ 'src/billing/**': ['billing'] }`. A bare string
   is one slug.

The difference between the two empty cases is deliberate:

- a test that **no glob matches** sends **no `features` key**. The suite said
  nothing, and the dashboard may fall back to a mapping of its own;
- a glob mapped to **`[]`** sends **`features: []`**. The suite says the test
  covers no feature, which is an answer.

`level` (e.g. `unit`, `integration`, `contract`, `e2e`) is sent on the run as
given. The reporter does not validate either value. The dashboard owns the
vocabulary, and it reports back a slug or level it does not recognise rather
than refusing the run.

### Descriptions

Say what a test checks in plain words, for readers who do not read test code:

```ts
test(
  'redeems points',
  {
    annotation: {
      type: 'description',
      description: 'A member pays part of an order with points.',
    },
  },
  async ({ page }) => {
    /* … */
  },
);
```

The result is sent with one `annotations` entry,
`{ type: 'description', description: '…' }`, and the `canary.run/1` file carries
the same text as `description`. It is redacted, made one line, then cut to 500
characters. The first non-blank one wins. A test without one sends nothing new.
Descriptions go on results only, never on `collected`. JUnit has no field for
them, so `canary testtracker push` sends none.

### What it ran against

Say what the run pointed at with `ranAgainst` or `CANARY_RAN_AGAINST`:

- `live`: the real app and its real backend, in any environment
- `fake-backend`: the real app, with a stand-in answering for its backend
- `mocked`: parts of the code under test were replaced inside the test

One test can carry its own label:

```ts
test(
  'redeems points',
  { annotation: { type: 'ran-against', description: 'mocked' } },
  async ({ page }) => {
    /* … */
  },
);
```

When the run and the test both have one, the weaker wins, so a test marked
`live` in a `mocked` run counts as mocked. An annotation that isn't one of the
three is written as `null`, which reads as unknown.

The label goes in the [`canary.run/1` file](#the-canaryrun1-file) and never in
the push. `canary coverage-map report --runs <file>` reads it to show
[which user journeys passed live](../guides/coverage-map.md#what-a-result-ran-against).

### Links to manual test cases

Tag a test `@case:<CODE>`, for example `@case:ABC-1`, to link it to the manual
case it automates. It is an ordinary Playwright tag, so it arrives as the tag
`case:ABC-1` in the request and in the `canary.run/1` file. A case is never
inferred from a title.

### The reporting line

Each run that is pushed, or that writes a run file, logs one line saying what
the suite does and does not report:

```text
canary ingest: reporting: level e2e · features 310/412 · descriptions 0/412 · full test list yes
```

The counts are taken from the request itself. `features: []` counts as reported,
because it is an answer; a blank level or feature slug does not.
`full test list` is `no` when `collected` was left out (a shard, a filter) or
dropped for size. `canary testtracker push` prints the same line after its
denominator. It is information only: it is never a warning and never changes the
exit code.

### Environment variables

Set these in CI (GitHub Actions secrets):

```text
CANARY_INGEST_URL=https://<your-dashboard-deployment>
CANARY_INGEST_TOKEN=<token>               # per-tenant, scope ingest:runs
```

### Title format

`full_title` is the dashboard's test identity: quarantine entries and flake
history key on it.

- `legacy` (default):
  `chromium > tests/functional/foo.spec.ts > @functional foo > does x @functional`
  — project, file, describe chain and title, exactly as before.
- `clean`: `tests/functional/foo.spec.ts > @functional foo > does x @functional`
  — the legacy title without the project. The project moves to a
  `project:<name>` tag, so a 3-browser suite reports each test **once**, with
  the worst status across browsers and every browser in its tags. Everything in
  the title comes from the test itself, so a test's identity is the same in
  every run, shard and `--grep` subset, and no two tests share one. (Inline
  `@tags` stay: two tests may differ only by a tag.)

**Switching to `clean` changes every test's identity**, which starts fresh
history and orphans existing quarantine entries. Coordinate with the dashboard
(re-keying history) before turning it on; the default stays `legacy` (#1183).

### Tags the reporter adds

On top of the test's own Playwright tags (sent once each, without the `@`):

| Tag                  | When                                                                                                                                                      |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `project:<name>`     | Always: the Playwright project the test ran in.                                                                                                           |
| `dependency`         | The project is another project's `dependencies` target. Often setup, sometimes a real suite (`api` before `e2e`); filter it only if yours are setup-only. |
| `teardown`           | The project is another project's `teardown`.                                                                                                              |
| `fixme`              | The test is `test.fixme`.                                                                                                                                 |
| `reason:<text>`      | A `fixme`/`skip` annotation has a description, often an issue ref (capped at 100 chars). Each distinct reason is its own tag value.                       |
| `interrupted`        | The test was interrupted (see [Status semantics](#status-semantics)).                                                                                     |
| `expected-failure`   | A `test.fail()` test passed on some attempt: sent `failed`, or `flaky` if a retry then failed as expected (see [Status semantics](#status-semantics)).    |
| `quarantined`        | The test was skipped and a katana ledger row backs it (see [Quarantine state](#quarantine-state-from-the-katana-ledger)).                                 |
| `quarantine:<issue>` | The same, with the ticket from that row's `issue` (capped at 100 chars, like `reason:`). Not sent when the row names no issue.                            |

### Quarantine state from the katana ledger

Set `quarantineLedger` (or `CANARY_INGEST_QUARANTINE_LEDGER`, or
`--quarantine-ledger <path>` on
[`canary testtracker push`](#other-runners-junit-xml)) to the
[canary-katana](../../agents/skills/claude-code/katana/SKILL.md) ledger, usually
`.canary/quarantine.json`, to publish which skips are quarantines (#1321):

- **What is tagged.** A **skipped** result that matches a ledger row gets the
  `quarantined` tag, plus `quarantine:<issue>` when the row names one. A match
  uses katana's `(file, test)` identity: the result's `test_file` equals the
  row's `file`, and its `full_title` ends with the row's `test` (the leaf
  title). A skip with no ledger row is **not** published as a quarantine. A
  matching row whose test ran (passed or failed) is not tagged either. Rows are
  matched after they merge by `full_title`, so a test that was skipped in one
  project or report but ran in another is sent with its worst status and no
  quarantine tag. Because the identity is the leaf title, one row tags every
  skipped test in that file with that leaf name (`cart > adds` and
  `math > adds`). Only results carry the tags. The `collected` catalog does not.
- **`file` must be repo-relative on both sides.** katana records the file path
  relative to the repo root. The reporter's `test_file` is the test's path with
  `testFilePrefix` stripped, and that defaults to the working directory. Run
  Playwright from a subdirectory and you must set `testFilePrefix` to the repo
  root, or nothing matches. On the JUnit path, only a report that names each
  test's file can match: vitest does, and so does a `file` attribute (surefire,
  vitest's `addFileAttribute`). `node --test`, Newman, Maestro and a pytest
  report without a `file` attribute fall back to the report's own path, so their
  rows come back as unmatched, unless the row is a unit row (below).
  Parametrized pytest names (`test_x[a]`) do not match katana's `test_x`.
- **Release is implicit.** Nothing is stored. Tags are computed fresh on every
  push, so the push after a row is removed sends no quarantine tag for that
  test. katana's rule still applies: remove the row when the test passes live.
- **Unmatched rows are reported.** The push output names how many ledger rows
  matched no skipped result, and lists every one as `file › test`, so a stale or
  misspelled row is visible and never dropped. `removed` rows (a deleted test
  never produces a result) are counted separately rather than listed.
- **A bad ledger is loud.** A missing or unreadable ledger is a `::warning::`
  under GitHub Actions, and the run is still pushed, without quarantine tags.
  This matches every other reporter config error: a reporter never costs the run
  its results. `canary testtracker push` instead exits `1` and pushes nothing.
- **The ledger is read by katana's own `load()`.** A v1 row's `ticket` therefore
  publishes as its `issue`, just as katana migrates it.
- **Unit rows match by title, in any file (#1323).** A row with `unit`
  (`collection` or `flow`) quarantines a Postman collection or Maestro flow, and
  its `test` is the unit's name. Newman and Maestro results carry the JUnit
  report's path as their file, so such a row matches a skipped result whose
  `full_title` ends with its `test`, whatever the result's file. Only those two
  values make a row a unit: any other `unit` (a typo, an empty string) is an
  ordinary row, which needs its file to match.
- **A wide unit match is reported.** Because a unit row matches by title alone,
  an over-broad name can tag several results. It still tags them all, and the
  summary lists the row and its count, as in
  `1 unit row matched more than one result: <file> › <test> (2 results)`.
- **A unit row that tags a code test file is a suspect match.** When a unit row
  tags a result whose file is a code test file (`.js`, `.ts`, `.mjs`, `.cjs`,
  `.jsx`, `.tsx`, `.py`, `.php`), the row was most likely meant as an ordinary
  row. The tag stays, and the summary names it with the result's file, as in
  `… in a code test file (suspect): <file> › <test> in tests/a.spec.ts`.
- **A parked unit that matches nothing is "quarantined, not run".** A unit in a
  quarantine folder never runs, so producing no result is expected. Such a row
  is listed apart from the unmatched rows, as
  `1 unit quarantined, not run: mobile/pending/login.yaml › Login flow`, but
  only while its `file` is on disk. The file is looked up first relative to the
  directory holding the ledger's `.canary` (a monorepo package, as in
  `packages/api/.canary/quarantine.json`), then relative to the ledger's
  checkout: the nearest directory at or above the ledger that holds a `.git`,
  the same checkout test the ledger reader's lookup uses (#1588). A unit row
  whose file is gone stays in the unmatched list, so a stale row stays visible.
  When no checkout can be found, unit rows stay unmatched too, and the summary
  says so: `no repository root (a .git) above the ledger, …`. A `file` that
  climbs out of the checkout (`../…`) or is absolute is never on disk; a name
  that only starts with `..` (`..fixtures/x.json`) is inside it.
- **A data-driven runner reports a quarantined flow as a skip.** katana does not
  read a runner's own manifest, so a flow that a data-driven test file skips
  because of a `quarantine` field takes a hand-written row with `unit: "flow"`.
  For that row to publish, the runner must report the flow as a **visible
  skip**: a skipped result titled with the flow's name. A runner that silently
  drops the flow produces nothing to tag, and the skip is invisible again. Such
  a row's `file` is the runner's test file, which is always on disk. So once the
  flow runs again, its result is no skip, the row matches nothing, and it is
  listed as "quarantined, not run" until it is removed. Remove the row when you
  lift the flow from the manifest.

**The dashboard has to read the tag.** The ingest schema has no quarantine
field, and the dashboard's quarantine entries key on `full_title`. These are
ordinary tags until the dashboard reads `quarantined` / `quarantine:<issue>`.
Until then a quarantined test shows as a tagged skip, not as "quarantined" in
its UI.

## Redaction

Failure text is redacted before it leaves the run, **on by default** (#1354).
Live-environment suites sign in as real test members, and their failures echo
what a step typed or saw. The dashboard must not receive any of it. The same
pass covers the Playwright reporter, `canary testtracker push`, and the
`canary.run/1` file.

| Field                                                | Rules applied                                                    |
| ---------------------------------------------------- | ---------------------------------------------------------------- |
| `error_message`, `error_stack`, `reason:<text>` tags | emails, JWTs, named secrets, credential shapes, bare credentials |
| `annotations` text (descriptions, counts)            | the same                                                         |
| `full_title` (results and `collected`)               | emails, JWTs, named secrets only (never bare credentials)        |

- **Emails** become `<email>`, and **JWTs** (`eyJ….….…`) become `<token>`.
- **Named secrets.** Set `CANARY_INGEST_REDACT_ENV=MEMBER_PASSWORD,API_KEY` and
  the literal value of each named variable becomes `<secret:NAME>`. Values
  shorter than 6 characters are skipped, because replacing them everywhere would
  shred the text. A value that lies wholly inside a placeholder that is already
  there is left alone, so text redacted twice (the reporter does this) reads the
  same as text redacted once, even when a value is part of its own
  `<secret:NAME>`. A value that overlaps a placeholder and runs past it is still
  redacted, even though that breaks the placeholder: no part of a value is left
  in the text to keep a placeholder whole.
- **Credential shapes** (#1741) become `<token>`: a PEM private key (its END
  line optional, so a cut key still goes), the userinfo of a `scheme://user:pw@`
  URL (host and port kept), the value of an `access_token`, `refresh_token`,
  `id_token`, `client_secret`, `api_key`/`apikey`, `password` or `passwd`
  `key=value` pair, a `Bearer` token holding a digit or 20+ characters (so
  `Bearer undefined` stays readable), an AWS access key ID (`AKIA`/`ASIA` + 16),
  and a 40-character `/`-split AWS secret key mixing upper case, lower case and
  digits. Titles never get these rules.
- **Bare credentials.** A run of 32 or more of `A-Z a-z 0-9 _ - + =` that
  contains both a digit and a letter becomes `<token>`. A long CamelCase
  identifier or a long number survives. A 40-hex git SHA does **not**, because
  many API keys are hex. `/` and `.` end a run, so stack-frame paths survive.
  Titles never get this rule, so `full_title` keeps its shape.
- Text is redacted **before** it is truncated. A credential that straddles the
  4,000 / 8,000 / 500 / 100-character cut never leaves a fragment behind.
- Two titles that redact to the same text, such as one test per member email,
  are sent as **one** row (worst status wins), so the ingest API does not reject
  the run on a duplicate `full_title`.
- `CANARY_INGEST_REDACT=0` (or `false`) turns redaction off. The same switch
  also governs run history (#1566): `canary history record` and
  `canary history push` apply these failure-text rules to `error_text`, and
  additionally strip ANSI escapes (7- and 8-bit) and invisible code points
  (bidi, zero-width, C1 and other controls except newline and tab) and rewrite
  absolute paths outside the working directory to `<path>/<file name>`, or to a
  bare `<path>` when the path ends at a directory such as a home directory
  (#1742).

## What it sends besides results

- **`collected`** — every test Playwright collected, whether or not it ran
  (`full_title`, `test_file`, `tags`, `area`, `features`). It is the denominator
  that lets the dashboard tell "not covered" from "did not run" (#1150). An
  empty suite sends `collected: []`, a real measured zero. A catalog from a
  partial run would shrink the suite's denominator, so it is **left out (and the
  log says why)** when the run is a shard, uses `--grep`/`--grep-invert`, or
  skipped any configured project. Push from `merge-reports` to get a catalog for
  a sharded suite. Playwright does not tell a reporter about `--last-failed` or
  `--only-changed`: set `CANARY_INGEST_COLLECTED=false` on jobs that use them.
  If the dashboard's `collected_count` differs from what was sent, the reporter
  prints a warning.
- **Preflight** — before the tests run, the reporter calls
  `GET <url>/api/ingest/whoami` (5 s limit) and logs the tenant the token writes
  to. A `401`/`403` is a warning at the top of the log; the push is still tried,
  and its own answer is the verdict.
- **Retry** — a `5xx`, `429`, timeout (30 s per attempt) or network error is
  retried (3 attempts in all, honouring `Retry-After` up to 65 s). Ingest is
  idempotent, so a retry cannot double-count. A `4xx` is a payload problem and
  is not retried. A run that is not ingested ends with a warning (and a GitHub
  Actions annotation), never a quiet log line.
- **Size** — error messages and stacks are sent without ANSI colour codes and
  capped (4 KB / 8 KB). If the body would still exceed the ingest limit,
  `collected` is dropped first, then stacks are cut, each with a warning, so a
  night with many failures is not lost to a `413`.
- **Nothing ran** — `playwright test --list`, or a run where every test was
  filtered out, pushes nothing rather than a green run with no results.

## When it pushes (and when it doesn't)

- Pushes **only** when `url` + `token` are set **and** running in CI (`CI=true`
  / `GITHUB_ACTIONS=true`) — **or** when you force it locally with
  `CANARY_INGEST_PUSH=true`.
- Local runs without the force flag → the reporter **no-ops silently**. In CI
  with `url` or `token` missing, it logs one line naming what is missing. It
  never fails a test run: a config or network error is logged (as a warning when
  the run was meant to be pushed) and swallowed.

## Status semantics

| Playwright status | Sent as     | Notes                                                                                                                                                                                                                                         |
| ----------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `passed`          | `passed`    |                                                                                                                                                                                                                                               |
| `failed`          | `failed`    |                                                                                                                                                                                                                                               |
| `timedOut`        | `timed_out` | Counted in `totals.failed` (the ingest totals have no timed-out bucket).                                                                                                                                                                      |
| `interrupted`     | `failed`    | Tagged `interrupted`, error prefixed `interrupted:`. The ingest API has no interrupted status, and `skipped` would drop the test out of the pass-rate denominator and make a cut-short run look clean (#1149). The run itself is `cancelled`. |
| `skipped`         | `skipped`   |                                                                                                                                                                                                                                               |

The table is how a test's attempt reads when the test is **expected to pass**.
Per-test status is decided by Playwright's `test.outcome()` first, which
compares the attempt with what the test expected:

| `test.outcome()` | Sent as                                   | Example                                                                                                                                                                                            |
| ---------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `expected`       | `passed`                                  | A `test.fail()` test that failed, as it should. The run stays green, and its error is not sent.                                                                                                    |
| `unexpected`     | `failed` (`timed_out` if the attempt did) | A `test.fail()` test that passed. Playwright fails the run; the row is tagged `expected-failure` with the error `Expected to fail, but passed.` (Playwright records no error of its own for this). |
| `flaky`          | `flaky`                                   | Failed, then passed on retry (see below).                                                                                                                                                          |
| `skipped`        | `skipped`                                 | `test.skip()`, `test.fixme()`.                                                                                                                                                                     |

An `interrupted` attempt is checked before the outcome: Playwright's
`test.outcome()` ignores interrupted attempts, so an interrupted-only test reads
`skipped`, and it is sent as `failed` as in the table above (#1186).

An attempt that went as expected contributes no error to its row. Without this,
an expected failure's error would show on a `passed` row, become the reason of a
`flaky` row, or be carried into a merged clean-title row whose other copy failed
for a different reason.

> **Upgrading with `test.fail()` tests:** before #1186 these were sent by their
> raw attempt status. After upgrading, dashboard history shows a step for them:
> expected failures move from `failed` to `passed`, and unexpected passes move
> from `passed` to `failed`. The step is the correction, not a change in the
> suite.

### Flaky

Per-test status uses Playwright's `test.outcome()`, not the per-attempt
`result.status` (which is never `flaky`). So a test that **failed then passed on
retry** is reported as `flaky` — visible to SDETs in the per-test results, with
the first unexpected attempt's error preserved so they can see _why_ it flaked.
For a `test.fail()` test the unexpected attempt is the one that passed, so its
reason is `Expected to fail, but passed.`; the expected failure's own error is
never presented as the reason.

At the **run** level a recovered flake is **not** counted as a failure: with no
hard failures, the run status is `flaky` (never `failed`). Clients / management
reading the top line see a non-failing run; the flaky count is the SDET signal.
(If a deployment prefers the run headline to read a flat `passed` when only
flakes occurred, that is a dashboard display choice, not a reporter change.)

## Idempotency

The run is idempotent on the **composite** `(canary_run_id, suite)` (server
arbiter index `(tenant_id, canary_run_id, suite)`). `canary_run_id` is
`GITHUB_RUN_ID` (plus `-GITHUB_RUN_ATTEMPT` when set), so retries within a CI
run dedupe and a manual re-run creates a distinct run. Outside CI it falls back
to a `<sha>-<uuid>` / `local-<uuid>` id.

When Playwright runs a shard (`--shard=2/4`), the shard is appended:
`42-1-s2of4`. Before this, every shard of one workflow run sent the same
`canary_run_id`, so the first shard to push won and every later shard was
answered `duplicate: true` with its results silently discarded (#1148).

`canary_run_id` intentionally does **not** include the suite — the suite is
already part of the dedup key, so different suites in the same workflow run
(`consumer-b-api` + `consumer-b-web`, both `run_id=42`) are distinct records.
The corollary: do not push the **same** suite from several matrix legs that are
not Playwright shards (for example one leg per browser with `--project`), or
they collide on the composite key.

A `duplicate: true` response is logged as a plain re-push only when the stored
run holds as many results as this push sent. If the counts differ, the reporter
prints a warning (and a GitHub Actions `::warning` annotation) saying this
push's results were discarded.

## Sharded suites (merge-reports)

Push once from the `merge-reports` step over the merged blobs:

```bash
npx playwright merge-reports --reporter "canary-test-cli/reporter" ./blob-report
```

with `CANARY_INGEST_URL`, `CANARY_INGEST_TOKEN`, and `CANARY_INGEST_SUITE` set
in that step's environment. This yields exactly one run per suite per CI run.
The run's `started_at`/`finished_at` come from Playwright's merged result, so
they describe the original test run, not the few hundred milliseconds the merge
step takes (#1176).

Do not do both: if the reporter is in `playwright.config.ts` and the push env
vars are set on the shard jobs too, each shard pushes a partial run **and** the
merge step pushes the full one. Set `CANARY_INGEST_URL`/`CANARY_INGEST_TOKEN`
only on the merge step.

Pushing from each shard also works now (each shard lands as its own run,
`…-s1of4`, `…-s2of4`), but the dashboard then shows a sharded suite as several
partial runs. `merge-reports` remains the recommended setup.

## Other runners: JUnit XML

The reporter above is a Playwright reporter. Every other runner reports through
`canary testtracker push`, which reads JUnit XML and sends it through the same
config, payload builder, size budget and push (#1320):

```bash
canary testtracker push --junit <file…> --suite <name> \
  [--workflow <label>] [--no-collected] [--[no-]strict-budget] \
  [--quarantine-ledger <path>] [--level <level>] [--features-map <file>] [--dry-run]
```

One adapter covers each runner's JUnit output:

```bash
# vitest
vitest run --reporter=junit --outputFile=junit.xml
# node --test
node --test --test-reporter=junit --test-reporter-destination=junit.xml
# Newman
newman run collection.json -r junit --reporter-junit-export junit.xml
# Maestro
maestro test flows/ --format junit --output junit.xml

canary testtracker push --junit junit.xml --suite web-unit
```

Pass several reports to push them as one run (`--junit a.xml b.xml`, or repeat
`--junit`). `CANARY_INGEST_URL` and `CANARY_INGEST_TOKEN` are required unless
`--dry-run`, which prints the payload instead. Unlike the reporter, the command
pushes whenever they are set: running it is the request to push.
`CANARY_INGEST_ENVIRONMENT`, `CANARY_INGEST_AREA_MAP`,
`CANARY_INGEST_FEATURE_MAP`, `CANARY_INGEST_LEVEL` and
`CANARY_INGEST_TEST_FILE_PREFIX` work as above. `--level` wins over
`CANARY_INGEST_LEVEL`. `--features-map <file>` reads the feature map from a JSON
file, and wins over `CANARY_INGEST_FEATURE_MAP`; a file that is missing or not a
valid map exits 1 with nothing pushed, since a run pushed without the map it
named would read as a suite that says nothing about features. JUnit reports
carry no annotations, so the map is the only source. `workflow` defaults to
`junit`. The command does not write a `canary.run/1` file.

**Identity.** `full_title` is `file > suite… > classname > name`, from whichever
of those the report carries. A classname that repeats the file (vitest), the
name (Maestro) or the request (Newman), or is node's constant `test`, is left
out. Same-named tests in different files stay separate rows.

| Runner        | `full_title`                              | `test_file`      |
| ------------- | ----------------------------------------- | ---------------- |
| vitest        | `tests/cart/math.test.ts > math > adds`   | the test file    |
| `node --test` | `math > adds` (describe chain, then name) | the JUnit report |
| Newman        | `Users / Get user > Status code is 200`   | the JUnit report |
| Maestro       | `Test Suite > login_flow`                 | the JUnit report |

`node --test` (Node 22) writes no file into its JUnit report, so two files'
top-level `shared name` tests are identical there. The command keeps both,
numbering the later ones `shared name [2]` in report order, and says so in its
output. That identity follows report order; give such tests distinct names or a
`describe` if their history matters. A report with a `file` attribute (vitest's
`addFileAttribute`, surefire) uses it.

**Status.** `<failure>` or `<error>` is `failed`, with the `message` attribute
as `error_message` and the element text as `error_stack` (Maestro writes text
only, which becomes the message). `<skipped>` is `skipped`; node's `type="todo"`
adds a `todo` tag and a skip message adds `reason:<text>`. Inline `@tags` in a
test name become tags, as in the reporter.

**Retries.** Surefire's `<flakyFailure>`/`<flakyError>`/`<rerunFailure>`/
`<rerunError>` count into `retries`, and with no final failure the test is
`flaky`. None of the four runners writes them: vitest reports a test that passed
on `retry` as a plain pass, and `node --test`, Newman and Maestro have no retry
marker in JUnit, so their `retries` is always 0.

**The denominator.** The command prints how many testcases it read from how many
reports and the results it sends by status. `collected` carries every testcase,
so the dashboard has the suite's denominator. Pass `--no-collected` (or
`CANARY_INGEST_COLLECTED=false`) when the reports are a subset of the suite,
such as a shard or a name filter: JUnit cannot say so itself.

**Rolled-up rows say how many tests they stand for (#1864).** A testcase that
stands for many tests, such as one row per feature, can carry its counts as its
own `<property>` values: `total`, `passed`, `failed`, `skipped` and `parked`
(parked tests are a subset of the skipped), or the same keys namespaced as
`canary.count.<key>`, which win over the bare names. The row is then sent with
one `counts` annotation, for example
`312 tests: 300 passed, 2 failed, 10 skipped (1 parked)`, so a green row is
never shown without its denominator. `total` is required, a value that is not a
whole number is left out, and properties on a `<testsuite>` are ignored because
they describe the run, not the case. A testcase without counts sends no
`annotations` key, so a plain JUnit run still reads on TestTracker as a reporter
that sends no notes.

**The size budget.** The body is fitted under 4,000,000 bytes as in the
reporter: `collected` goes first, then stacks are cut to 1 KB. Dropping the
catalog lands the run with its suite unmeasured, so with a strict budget the
command refuses instead (#1355): when fitting would drop `collected` or still
leave the body over budget, it exits `1` before sending anything and names the
measured size, the budget and how to opt out. The strict budget is **on by
default when `CI` is set** (to anything but `false` or `0`) and off otherwise,
where the warn-and-push behaviour stays. `--strict-budget` turns it on outside
CI; `--no-strict-budget` turns it off under CI. Cutting stacks alone is not
refused. With the catalog, the budget holds roughly 7,600 tests; split a larger
run into several suites (chunked push is tracked on #1355). `--dry-run` prints
the unfitted payload and is not checked.

**Quarantine.** `--quarantine-ledger <path>` (or
`CANARY_INGEST_QUARANTINE_LEDGER`) tags quarantined skips as in the reporter;
see [Quarantine state](#quarantine-state-from-the-katana-ledger).

**Exit codes.** `0` pushed (or printed). `1` a report is missing, unreadable or
not JUnit, the `--quarantine-ledger` file is missing or unreadable, the run was
not ingested (a rejected push, or a duplicate whose results were discarded), or
the strict budget refused a lossy fit (nothing was pushed). `2` usage. `3`
abstained: a report holds zero testcases, so nothing was pushed rather than a
smaller, greener run.

## k6 perf reports (`canary testtracker push-perf`)

A k6 run is not a list of pass/fail tests, so it does not go through the ingest
route above. `canary testtracker push-perf` reads the JSON k6's `handleSummary`
writes and sends it to TestTracker's perf-reports route as its own report, with
every threshold kept as an evaluated objective (#1580):

```text
canary testtracker push-perf --k6-summary <file> --client <slug> --suite <slug> --env <env> [options]
  → POST <origin of CANARY_INGEST_URL>/api/v1/tenants/<client>/perf-reports
    Authorization: Bearer <the client's tt_ ingest token, scope ingest:runs>
```

| Flag                   | Meaning                                                                                            |
| ---------------------- | -------------------------------------------------------------------------------------------------- |
| `--k6-summary <file>`  | the `handleSummary` JSON (not `--summary-export` output, which is refused)                         |
| `--client <slug>`      | TestTracker client slug (else `CANARY_INGEST_CLIENT`); must be the client the token belongs to     |
| `--suite <slug>`       | the perf suite, lower-kebab. **No env fallback**: `CANARY_INGEST_SUITE` names a functional suite   |
| `--env <env>`          | environment, e.g. `dev`, `uat`, `prod` (else `CANARY_INGEST_ENVIRONMENT`); never compared across   |
| `--run-ref <ref>`      | idempotency key (default `GITHUB_RUN_ID-GITHUB_RUN_ATTEMPT-GITHUB_JOB` in CI, else `local-<uuid>`) |
| `--generated-at <iso>` | when the run ended, ISO-8601 with `Z` or an offset (default: the file's mtime)                     |
| `--dry-run`            | print the target path and the body instead of pushing; needs no URL or token                       |

`CANARY_INGEST_URL` (only its origin is used) and `CANARY_INGEST_TOKEN` are
required unless `--dry-run`. In CI the body also carries `gitSha`, `gitBranch`
and an `https` `runUrl` from the GitHub Actions environment; an unknown value is
left out, never sent as null.

**Write `handleSummary` data to a file.** In the k6 script:

```js
export function handleSummary(data) {
  return { 'perf-summary.json': JSON.stringify(data) };
}
```

A percentile threshold such as `p(99)<500` is only reported when that percentile
is listed in `options.summaryTrendStats` (k6's default list stops at `p(95)`).
Without it the objective is sent as **unmeasured**, and the command says so and
names `summaryTrendStats`.

**What is sent.** One objective per `metrics[m].thresholds[expr]`: the raw
sub-metric key (`http_req_duration{name:checkout}`), the raw expression, the
observed `values[stat]` and k6's own `ok`, sorted so `--dry-run` output diffs
cleanly. The headline carries `http_reqs` count and rate, `iterations`, the run
duration and the overall p95/p99, each `null` when k6 did not report it.

**Unmeasured is never met.** k6 reports a metric that collected no samples as
zeros and judges its thresholds ok, so a route that never ran would read as
passing. `observedValue` is therefore `null` when the statistic is missing or
non-finite, the expression is not k6 grammar, a Rate has `passes + fails === 0`,
or a Trend or Gauge reports 0 for every value it carries. Measured on k6 v2.2.0,
a Trend with no samples reports 0 for every `summaryTrendStats` stat, and no
real request completes in 0 ms. The rule holds whichever stats are listed, so a
script that keeps only `['p(95)', 'p(99)']` (no `min` or `max`) is still caught.
A Gauge with no samples reports `value`, `min` and `max` as 0. A **Counter is
always measured**: `count: 0` is a real result (an error counter that stayed at
0 passed), and k6 gives no way to tell it from a counter that was never
incremented.

**What TestTracker derives, not canary.** The scenario (the sub-metric's
`scenario` tag, else its `name` tag, else its sorted tags, else `(run)`), the
statistic, comparator and threshold value it trends on, and the report's
verdict. The command never sends them, so a trend key has one spelling.

**The denominator.** Every run prints the thresholds read, the sub-metrics they
sit on, and how many k6 judged ok, not ok and unmeasured. A summary with no
thresholds is still pushed; TestTracker stores it as measured but unjudged,
never as a pass.

**Exit codes and answers.**

| TestTracker answers                  | Meaning                                                                                                                          | Exit               |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| 200 `{ reportId, duplicate: false }` | stored: `canary ingest: perf report <id> ingested.`                                                                              | `0`                |
| 200 `{ reportId, duplicate: true }`  | already stored for this `(suite, environment, runRef)`; this push stored nothing. A warning (and a `::warning` annotation in CI) | `0`                |
| 200 without a numeric `reportId`     | cannot confirm it was stored                                                                                                     | `1`                |
| 400                                  | the body failed the schema (is canary older than the server?)                                                                    | `1`                |
| 401                                  | the token is unknown, revoked or expired, or not a `tt_` ingest token                                                            | `1`                |
| 403                                  | the token lacks `ingest:runs`                                                                                                    | `1`                |
| 404                                  | `--client` is not this token's client (one answer for unknown, by design)                                                        | `1`                |
| 413                                  | the body is over the route's 2 MB limit                                                                                          | `1`                |
| 422                                  | refused the content (zero requests and iterations, or a far-future time)                                                         | `1`                |
| 429, 5xx, network error              | retried with backoff, honouring `Retry-After` (capped at 65 s)                                                                   | `1` if it persists |

**Idempotency.** A report is idempotent on `(suite, environment, runRef)`. The
default `runRef` is `GITHUB_RUN_ID-GITHUB_RUN_ATTEMPT-GITHUB_JOB`, so a retry
within a job dedupes, a re-run attempt is its own report, and two jobs of one
workflow run pushing the same `--suite` and `--env` do not collide. GitHub puts
no matrix value in the environment, and every leg of a matrix job shares
`GITHUB_JOB`, so do not push the same suite and env from several matrix legs on
the default: pass `--run-ref` with the leg in it, for example:

```yaml
run: >-
  canary testtracker push-perf ... --run-ref "${{ github.run_id }}-${{
  github.run_attempt }}-${{ github.job }}-${{ strategy.job-index }}"
```

A duplicate answers with the first report's id even when this push's body
differs, and the answer carries nothing to compare the stored report with. So
every duplicate is printed as a warning (a `::warning` annotation in CI) saying
this push stored nothing, and the command still exits `0`: a harmless retry and
a colliding job look the same. Re-push under a new `--run-ref` to store a
corrected run. A 4xx is never retried. Before sending anything the command also
exits `2` on usage (a missing `--k6-summary`, `--client`, `--suite` or `--env`,
or a suite or environment the server would refuse), `1` when the file is
missing, not JSON or not `handleSummary` data, or when it holds more than 2,000
thresholds or the body would exceed 2 MiB (refused rather than truncated:
dropping objectives would push a run judged on fewer bars than it had), and `3`
(abstained) when the summary holds no metrics or the run made 0 requests and 0
iterations. The token is never printed.

**In CI.** k6 exits `99` when a threshold fails, which is exactly the run you
want reported. Give the push step `if: ${{ !cancelled() }}` so it runs after a
breached threshold, and do not hide a push failure with `continue-on-error`
unless a separate step checks the push's exit code.

## The `canary.run/1` file

With `runFile` set, the reporter also writes the run as a
[`canary.run/1`](../specs/canary-run-contract.md) record — whether or not it
pushes. A sharded run writes one file per shard (`run.json` → `run-s2of4.json`),
with the same shard-aware `run.id` the ingest payload carries. `scopeId` and
`scopeEnv` are required: scope is never inferred, so with either missing the
reporter writes nothing and warns once. The ingest payload is unchanged.

The file is removed when the run begins, so a run that ends up writing nothing
(nothing ran, no scope, a write error) leaves no file rather than the previous
run's. It is written to a temporary file and renamed into place, so a symlink at
the path is replaced, never written through.

**Error text is written verbatim**, the same messages and stacks the ingest
payload sends. Treat the file like test logs: do not upload it as an artifact
from a public workflow unless failure output is safe to publish.

| Ingest row                                          | `canary.run/1`                                  |
| --------------------------------------------------- | ----------------------------------------------- |
| `status: failed` + an error prefixed `interrupted:` | `status: interrupted`                           |
| `status: timed_out`                                 | `status: timed_out`                             |
| no `duration_ms` (never started)                    | `duration_ms: 0`                                |
| run `flaky`                                         | run `passed`, `totals.flaky > 0`                |
| run `timedout` / `interrupted`                      | run `cancelled`                                 |
| `collected` omitted / `[]` / list                   | `collected: null` / `[]` / `{title, file}` list |
| `level`, `features`                                 | the same, and left out the same way             |
| an `annotations` entry of type `description`        | `description`                                   |

Validate a file with
`node agents/skills/lib/contracts/validate.mjs --layer run run.json`.

## Source

- [`npm/src/reporters/ingest.ts`](../../npm/src/reporters/ingest.ts) — the
  reporter's Playwright hooks and the public exports.
- [`ingest/config.ts`](../../npm/src/reporters/ingest/config.ts) — options, env
  resolution (with legacy aliases) and area mapping.
- [`ingest/entry/`](../../npm/src/reporters/ingest/entry/) — the glob rules
  `areaMap` and `featureMap` share (`globs.ts`), feature resolution and the one
  merge rule for features (`features.ts`), result dedupe (`merge.ts`), and
  descriptions and the reporting line (`reporting.ts`).
- [`ingest/payload.ts`](../../npm/src/reporters/ingest/payload.ts) — the wire
  payload, status mapping, dedupe and the size budget.
- [`ingest/describe.ts`](../../npm/src/reporters/ingest/describe.ts) — per-test
  identity, tags, catalog filters and result rows.
- [`ingest/transport.ts`](../../npm/src/reporters/ingest/transport.ts) — the
  POST, retry and log output.
- [`ingest/junit.ts`](../../npm/src/reporters/ingest/junit.ts) — JUnit XML to
  result rows.
- [`quarantine/quarantine.ts`](../../npm/src/reporters/quarantine/quarantine.ts)
  — reading the katana ledger and tagging quarantined skips;
  [`quarantine/units.ts`](../../npm/src/reporters/quarantine/units.ts) — the
  rules for parked-unit rows (#1323).
- [`npm/src/testtracker.ts`](../../npm/src/testtracker.ts) —
  `canary testtracker push` (`--features-map` reading in
  [`testtracker-features.ts`](../../npm/src/testtracker-features.ts)).

## Convergence

This reporter is the **interim** delivery. The canonical design (see the
`unified-reporting.md` spec in `canary-internal`) is a `canary publish` command
that binds to the frozen `test-report.json` envelope produced by `canary report`
(unified-reporting **Phase 2a**). That "QA dashboard live integration" is a
roadmap item **blocked on Phase 2a**, which has not shipped yet.

Migration path once `canary publish` lands:

1. Replace `["canary-test-cli/reporter", …]` in `playwright.config.ts` with a
   post-run CI step: `canary report` → `canary publish`.
2. This reporter is deprecated for one minor release (kept for migration), then
   removed.

**Impedance mismatch the successor must resolve:** the ingest API wants
**per-test rows** (`full_title`, `test_file`, per-test status/tags/area); the
frozen `test-report.json` is **aggregate-first** (summary + area_health +
failures + quarantined). `canary publish` must either extend the envelope with a
per-test array or push from raw Playwright JSON. This interim reporter sidesteps
the issue by reading Playwright's own `onTestEnd` per-test data directly.
