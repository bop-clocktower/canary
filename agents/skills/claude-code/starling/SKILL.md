---
name: canary-starling
description:
  QA site feed composer. Composes a validated canary.site/1 feed from the
  run-history store, canary.run/1 run files, the katana quarantine ledger and a
  `canary ci-ready --json` report. An absent input becomes a not-assessed
  assessment naming what is missing, never an omitted row and never a zero. A
  feed that fails validation is never written; a feed with zero runs abstains.
  Writes only, never deploys.
cli: scripts/cli.mjs
requires: [node>=20]
---

# Canary Starling

> If `canary` is not on the PATH, put `npx -y -p canary-test-cli@latest` in
> front of each `canary` command here. It runs the same CLI without installing
> it.

A QA page that reads "0 flaky, all suites green" over a feed that carried no
runs says the opposite of the truth. `canary-starling` composes the one
`site.json` the canary QA site loads, validates it against the
[`canary.site/1`](../../../../docs/specs/canary-site-feed-contract.md) contract
before writing it, and names every input it could not use.

## What this is not

- **Not a deployer.** No hosting, upload, credentials or network. It writes one
  file to `--out`; publishing it is the site workflow's job.
- **Not a metric engine.** Starling owns no metric math. Every assessment value
  is the `measure` a `canary ci-ready --json` check already carries; a check
  that measured nothing stays `not-assessed` with that check's own reason.
- **Not a scope guesser.** Scope (`id`, `env`) comes only from
  `canary-site.config.json`. Without it, starling refuses (exit 1).

## Invocation

```bash
canary skills run canary-starling -- \
  --config canary-site.config.json \
  --history test-results/reports/history-v2.jsonl \
  --ci-ready ci-ready.json --out site/site.json

# Add canary.run/1 files (from the reporter's runFile) or canary.assessment/1
# files as positional RECORD arguments:
canary skills run canary-starling -- \
  --config canary-site.config.json --out site/site.json \
  test-results/run-s1of2.json test-results/run-s2of2.json

# Usage and the full flag list (exits 0):
canary skills run canary-starling -- --help
```

| Flag         | Default                   | Meaning                                                    |
| ------------ | ------------------------- | ---------------------------------------------------------- |
| `--config`   | required                  | `canary-site.config.json`: scope and declared suites       |
| `--out`      | required                  | where `site.json` is written (only when it validates)      |
| `--history`  | —                         | run-history JSONL store                                    |
| `--ledger`   | `.canary/quarantine.json` | katana ledger; default missing = dark, explicit = exit 1   |
| `--ci-ready` | —                         | a `canary ci-ready --json` report                          |
| `--strict`   | off                       | exit 3 when the feed carries zero runs                     |
| `RECORD ...` | —                         | `canary.run/1` / `canary.assessment/1` files, each checked |

## `canary-site.config.json`

```json
{
  "scope": { "id": "canary", "env": "ci" },
  "suites": ["ts-engine", "e2e"]
}
```

`scope.id` and `scope.env` are required. Omit `suites` and the feed says "none
declared" (`suites: null`); an empty list declares zero suites.

Everything else is optional. A value of the wrong type is an error that names
its key; a repeated slug or prefix, or an unknown standard item, is refused by
the feed validator. An unknown key is ignored and named on stderr:

```json
{
  "scope": { "id": "shop", "env": "ci" },
  "suites": ["nightly", { "suite": "checkout-e2e", "level": "e2e" }],
  "features": [{ "slug": "cart", "name": "Cart" }],
  "featureMap": { "tests/cart/**": ["cart"] },
  "tagGroups": [{ "prefix": "case", "label": "Manual cases" }],
  "notApplicable": [{ "item": "quarantine", "reason": "No skipped tests." }]
}
```

| Key              | Meaning                                                                          |
| ---------------- | -------------------------------------------------------------------------------- |
| `suites[].level` | Used when the suite's run carries no level                                       |
| `features`       | The declared feature list, so a page can show a feature with no tests            |
| `featureMap`     | Glob to slug or slugs, first match wins, as in the ingest reporter               |
| `tagGroups`      | Tag prefixes to group tests by, e.g. `case` for `case:ABC-1`                     |
| `notApplicable`  | Reporting-standard items that do not apply here, each with a reason a page shows |

What a run or test ran against (`live`, `fake-backend`, `mocked`) comes from the
run history as recorded. A run whose test list is dropped keeps its weakest
label, so it never claims more than its tests did.

`featureMap` fills in only results that carry no `features` key. What a suite
says about its own tests wins, including `[]` ("covers no feature").

## What goes into the feed

- **Runs**: history rows and RECORD run files, the newest 30 LOGICAL runs per
  `(scope, suite)`: the shard files of one run (`<id>-s1of2`, `<id>-s2of2`) are
  one run, timed by its last shard. Per-test `results` ride only on every shard
  of each suite's newest run. Pass one source per suite (the history store OR
  the reporter's run files): the same run from both is counted twice.
- **Flaky tests**: each test counted once, with `flaky_runs` over the
  `window_runs` (logical runs) that carried per-test results.
- **Assessments**: the five ci-ready metrics (`coverage-depth`, `flakiness`,
  `assertion-quality`, `critical-paths`, `suite-runtime`), plus any RECORD
  assessment files, keeping only the latest `observed_at` per
  `scope.id + scope.env + source + metric`. Starling's own `not-assessed` rows
  only fill a key no real record holds.
- **Tags**: a history row's tags, without a leading `@`, as the ingest reporter
  writes them. A `reason:<text>` tag is left out, because the history store does
  not redact it. `canary history record` does not store tags yet, so tag groups
  need `canary.run/1` files or a history writer that fills `tags`.
- **Register**: katana ledger rows, with no author. A ledger `expiry` becomes
  `expires_on`.

## Honest degradation

- **Left-out history rows**: a row with no real ISO timestamp (`2026-02-30` is
  refused, not rolled over to March), no `duration_ms`, a malformed count,
  neither `tests` nor any count, a test outside passed/failed/flaky/skipped, or
  a `test_file` the contract's `repo-relative` rule refuses is left out and
  named on stderr, never given an invented value. Starling uses the validator's
  own timestamp and path checks, so it never writes a feed the validator
  refuses.
- **Left-out partial runs**: a sharded logical run with fewer distinct shard
  indices than its `shard.total` (a "re-run failed jobs" attempt that reran one
  shard, or a shard that never uploaded) measured part of the suite. It is left
  out of the feed and the flaky window and named on stderr, so it never stands
  in as the suite's newest run (#1200).
- **Dark ledger**: the default ledger path missing is named on stderr and
  carried in the feed as a `not-assessed` assessment (`source: canary.katana`,
  `metric: register`) with that reason, so `register: []` beside it reads as
  unread, not empty (#1199). A ledger that was read and is empty gets no marker.
  Ledger rows with no real date, commit or reason, or with a file that is not
  repo-relative, are left out and named.
- **Unreadable expiry**: a ledger `expiry` that is not a real `YYYY-MM-DD` date
  becomes `expires_on: null` and is named on stderr. The row itself stays.
- **Not-assessed metrics**: with no `--ci-ready`, a report with no valid
  `observed_at` (treated as absent, and named on stderr), or a check that
  skipped or measured nothing, each metric is a `not-assessed` assessment whose
  `reason` names the missing input.
- **Feed warnings**: a feed that breaks one of the contract's cross-record
  checks (for example the latest run came from a history row with no per-test
  rows, so its `results` are `null`) is still written. Each is named on stderr
  as `feed warning:` and the exit code does not change.
- **Zero runs**: `ABSTAINED` on stdout; the feed is still written, and exits 3
  under `--strict`.
- **Invalid input**: a RECORD file that is not a valid run or assessment record,
  or a composed feed that fails validation, is printed error by error and
  nothing is written. An unwritable `--out` is named and exits 1.

## Exit codes

`0` written · `1` read error or invalid feed · `2` usage · `3` under `--strict`
when the feed carries zero runs.
