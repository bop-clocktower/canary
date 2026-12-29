---
project: canary
version: 1
created: 2026-10-05
---

# Site Feed Contract (canary.site/1)

> The single static feed a QA site page loads: declared scopes and suites,
> recent [canary.run/1](canary-run-contract.md) records, distinct flaky tests,
> the latest [canary.assessment/1](canary-assessment-contract.md) per identity
> key, and a register of skipped or removed tests. It is the composed layer of
> the canary QA data contract ([#1151]). A producer builds it; a page only reads
> it.
>
> Validate a file against this contract with
> `node agents/skills/lib/contracts/validate.mjs --layer site <file>`.

## Shape

```json
{
  "contract": "canary.site/1",
  "generated_at": "2026-10-05T15:00:00Z",
  "scopes": [{ "id": "canary", "env": "ci" }],
  "suites": [
    { "scope": { "id": "canary", "env": "ci" }, "suite": "ts-engine" }
  ],
  "runs": [
    {
      "contract": "canary.run/1",
      "scope": { "id": "canary", "env": "ci" },
      "producer": {
        "name": "canary-starling",
        "version": "0.1.0",
        "channel": "ci"
      },
      "run": {
        "id": "9001-1",
        "suite": "ts-engine",
        "branch": "main",
        "commit_sha": "a8be94e6",
        "started_at": "2026-10-04T10:00:00Z",
        "finished_at": "2026-10-04T10:04:00Z",
        "ci_url": null,
        "status": "passed",
        "shard": null
      },
      "totals": {
        "passed": 2,
        "failed": 0,
        "flaky": 0,
        "skipped": 0,
        "timed_out": 0,
        "interrupted": 0,
        "total": 2
      },
      "results": null,
      "collected": null
    },
    {
      "contract": "canary.run/1",
      "scope": { "id": "canary", "env": "ci" },
      "producer": {
        "name": "canary-starling",
        "version": "0.1.0",
        "channel": "ci"
      },
      "run": {
        "id": "9002-1",
        "suite": "ts-engine",
        "branch": "main",
        "commit_sha": "0ba2dd68",
        "started_at": "2026-10-05T10:00:00Z",
        "finished_at": "2026-10-05T10:04:00Z",
        "ci_url": null,
        "status": "passed",
        "shard": null
      },
      "totals": {
        "passed": 1,
        "failed": 0,
        "flaky": 0,
        "skipped": 0,
        "timed_out": 0,
        "interrupted": 0,
        "total": 1
      },
      "results": [
        {
          "title": "history > trims to the newest runs",
          "file": "ts/test/history-trim-windows.test.ts",
          "status": "passed",
          "duration_ms": 412,
          "retries": 0,
          "area": null,
          "tags": [],
          "error": null
        }
      ],
      "collected": null
    }
  ],
  "flaky": [
    {
      "scope": { "id": "canary", "env": "ci" },
      "suite": "ts-engine",
      "title": "history > trims to the newest runs",
      "file": "ts/test/history-trim-windows.test.ts",
      "flaky_runs": 3,
      "window_runs": 30
    }
  ],
  "assessments": [
    {
      "contract": "canary.assessment/1",
      "scope": { "id": "canary", "env": "ci" },
      "source": "canary.ci-ready",
      "metric": "flakiness",
      "status": "healthy",
      "value": 0.012,
      "unit": "ratio",
      "reason": null,
      "evidence": { "tier": "heuristic", "denominator": 412 },
      "observed_at": "2026-10-05T14:10:00Z",
      "sources": ["history-v2.jsonl@0ba2dd68"],
      "verified_by": null,
      "verified_at": null
    }
  ],
  "register": [
    {
      "scope": { "id": "canary", "env": "ci" },
      "title": "legacy > old login flow",
      "file": "tests/legacy.spec.ts",
      "kind": "skipped",
      "reason": "chore: quarantine the legacy login flow",
      "recorded_at": "2026-09-30T12:00:00Z",
      "commit": "0ba2dd68",
      "cause": "obsolete",
      "issue": null
    }
  ]
}
```

The machine-readable contract is
[site.v1.schema.json](../../agents/skills/lib/contracts/site.v1.schema.json);
the document above is the executable fixture
[site.valid.json](../../agents/skills/test/fixtures/contracts/site.valid.json).

## Fields

Every field in this table is **required**. The ones a feed may leave out are
under [Optional fields](#optional-fields).

| Field          | Type                    | Nullable | Notes                                                                                                                                                                                                                       |
| -------------- | ----------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contract`     | string                  | no       | Exactly `canary.site/1`.                                                                                                                                                                                                    |
| `generated_at` | string                  | no       | ISO 8601 date-time with an offset. When the producer built the feed.                                                                                                                                                        |
| `scopes`       | `{id, env}[]`           | no       | The scopes the feed covers.                                                                                                                                                                                                 |
| `suites`       | `{scope, suite}[]`      | yes      | The **declared** expected suites (D12). `null` = none declared, which is not the same as `[]`; without a declaration a page cannot say a suite was never reported.                                                          |
| `runs`         | `canary.run/1[]`        | no       | The last 30 runs per suite (D15), counted as logical runs: a run's shard records are one run. Per-test `results` are carried only on the shards of each suite's latest run; older runs carry `results: null` (not carried). |
| `flaky`        | object[]                | no       | One row per **distinct** flaky test over the history window (D13): `scope`, `suite`, `title`, `file`, `flaky_runs` and `window_runs`, both integers `>= 1`.                                                                 |
| `assessments`  | `canary.assessment/1[]` | no       | The latest assessment per identity key (`scope.id + scope.env + source + metric`).                                                                                                                                          |
| `register`     | object[]                | no       | Skipped or removed tests as visible debt. See the register mapping below.                                                                                                                                                   |

Every nested record is validated against its own layer's schema and rules: a run
inside `runs[]` is a full `canary.run/1` record, and errors name it by position
(`runs[1].totals.total`, `assessments[0].verified`).

### Optional fields

**Absent and `null` both mean "not declared"**, so a feed without them is
complete.

| Field                   | Type                | Nullable | Notes                                                                                                                                                      |
| ----------------------- | ------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `suites[].level`        | string              | yes      | Non-empty when set. The declared level, used when the suite's run carries none.                                                                            |
| `features`              | `{slug, name}[]`    | yes      | The declared feature list, so a page can show a feature that has no tests. Slugs are unique.                                                               |
| `tag_groups`            | `{prefix, label}[]` | yes      | The tag prefixes to group tests by, e.g. `case` for `case:ABC-1`. Prefixes are unique; what one means belongs to the producer.                             |
| `not_applicable`        | `{item, reason}[]`  | yes      | Reporting-standard items that do not apply to this project. `item` is one of the seven below; `reason` is required and non-blank, because a page shows it. |
| `sample`                | boolean             | no       | `true` = the data is invented, and a page must say so. Absent = `false`.                                                                                   |
| `register[].expires_on` | string              | yes      | `YYYY-MM-DD`: the day to revisit the quarantine, read as the end of that day in UTC. `null` = no date recorded, or one that could not be read.             |

**The reporting standard** is the fixed list of what a project can report:
`suites`, `level`, `features`, `collected`, `descriptions`, `quarantine` and
`measures`. The `enum` in the schema (`$defs/standardItem`) is the one copy of
it.

The executable fixture that carries every optional field is
[site.optional-fields.valid.json](../../agents/skills/test/fixtures/contracts/site.optional-fields.valid.json).

## Every scope is `{id, env}`

Every `scope` in the feed, on `scopes[]`, `suites[]`, `runs[]`, `flaky[]`,
`assessments[]` and `register[]`, is the full `{id, env}` object (D2). A bare
string such as `"scope": "canary"` is refused with the path of the field, for
example `suites[0].scope`. Implicit scope is how a handoff once resolved to the
wrong tenant.

## The register

A register row mirrors a `canary-katana` ledger row. Every field below is
required except `expires_on`; `cause` and `issue` are `string | null`, where the
ledger writes an empty string. "Age" is not stored: a page derives it from
`recorded_at`.

**An unread ledger is marked, not inferred (#1199).** `register: []` alone
cannot tell "the ledger was read and is empty" from "no ledger was read". When
no ledger was read, the producer adds a `not-assessed` assessment to
`assessments[]` with `source: "canary.katana"`, `metric: "register"` and the
reason. An empty register **without** that marker was read and is genuinely
empty; a reader shows "not assessed" with the reason when the marker is present.
`register` keeps its array shape, so v1 readers are unaffected.

| Ledger column | Register field | Notes                                                       |
| ------------- | -------------- | ----------------------------------------------------------- |
| (scope)       | `scope`        | `{id, env}`; the ledger is per repo, the feed is per scope. |
| `test`        | `title`        | Non-empty.                                                  |
| `file`        | `file`         | Non-empty and repo-relative.                                |
| `kind`        | `kind`         | Non-empty, e.g. `skipped` or `removed`.                     |
| `reason`      | `reason`       | Non-empty: the subject of the commit that made the change.  |
| `date`        | `recorded_at`  | ISO 8601 date-time with an offset.                          |
| `commit`      | `commit`       | Non-empty.                                                  |
| `cause`       | `cause`        | Non-empty or `null`.                                        |
| `issue`       | `issue`        | Non-empty or `null`.                                        |
| `expiry`      | `expires_on`   | Optional. A real `YYYY-MM-DD` date, or `null`.              |
| `author`      | not carried    | Refused if supplied (rule `register-no-author`).            |

**A register row carries no author field.** The ledger records who made each
change; the register row defines no field for it. Because unknown fields are
otherwise tolerated (D3), rule **`register-no-author`** refuses a `who` or
`author` key on any register row, even with a `null` value. That is the whole of
the enforcement: the validator does not inspect free-text values, so a producer
remains responsible for keeping personal identity out of every other field (a
commit subject in `reason`, a `verified_by` on a nested assessment, which should
name a role or handle, never an email address). The ledger's `marker` column is
not carried in v1.

## Conventions (frozen)

- **Version (D3)** and **scope (D2)** follow
  [canary.run/1](canary-run-contract.md#conventions-frozen).
- **Abstention is a value (D4).** `suites: null` (none declared) is not
  `suites: []` (declared, and empty); `results: null` on an older run is not
  `results: []`.
- **Nested rules apply in place.** The run rules (`counts-safe`,
  `totals-match-results`, `totals-sum`, `real-dates`, `repo-relative`) and the
  assessment rules (`status-shape`, `verified-derived`, `verification-pair`,
  `real-dates`) apply to every nested record, with the record's position as the
  path prefix. `non-blank` applies to every `minLength: 1` string in the feed.
- **Rule `register-no-author`.** A register row carrying a `who` or `author` key
  is refused, whatever its value.
- **Rule `real-dates`.** `generated_at` and every register row's `recorded_at`
  name a real instant, as in the run contract. `expires_on` names a real day:
  `2026-02-30` is refused.
- **Rule `unique-keys`.** A `features[].slug` or `tag_groups[].prefix` is
  declared once. The error names the repeat and where it was first declared.
- **Rule `repo-relative`.** Every `flaky[].file` and `register[].file` is
  repo-relative, as in the run contract.

## Cross-record warnings

These checks compare records with each other. v1 shipped without them (first in
v9.1.0), so they are **warnings**: the feed stays valid and the validator still
exits `0`, because an error would refuse feeds that used to pass. They run only
on a feed with no errors.

- **Rule `scope-listed`.** Every run's `scope` is listed in `scopes[]`. Warns at
  `runs[i].scope`.
- **Rule `latest-has-results`.** Each suite's latest run carries its `results`
  (not `null`). The latest is the logical run with the newest `finished_at` in
  that scope and suite, and every shard of it is checked. Warns at
  `runs[i].results`.
- **Rule `flaky-in-window`.** `flaky_runs <= window_runs` on every `flaky[]`
  row. Warns at `flaky[i].flaky_runs`.

The validator prints them and `canary-starling` names them on stderr when it
writes a feed. `canary-barda` builds from a feed with warnings and does not
repeat them.

## Validating

```bash
node agents/skills/lib/contracts/validate.mjs --layer site site.json
```

Exit codes, error and warning shape, and `--json` output are the same as for
[canary.run/1](canary-run-contract.md#validating). For a site feed, `checked`
counts the feed plus its nested runs, assessments, flaky rows and register rows:
the fixture above reports `1 + 2 + 1 + 1 + 1 = 6`. `scopes[]` and `suites[]`
entries are keys that records refer to, not records, so they are not counted.
Refusing a feed with zero runs is the deploy workflow's job (D14), not the
validator's.

## Consumers

`canary-starling` writes the feed and `canary-barda` builds a site from it. To
test another reader, load the made-up projects from
`canary-test-cli/project-shapes`: each gives a valid feed for one way a project
can look.

The format is generic: it names scopes, suites, test titles, repo-relative files
and counts, with no project-, employer- or client-specific content.

[#1151]: https://github.com/bop-clocktower/canary/issues/1151
