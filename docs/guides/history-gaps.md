# canary history gaps

Report which run-history consumers the store on disk actually feeds, field by
field, with denominators.

The run-history store (`test-results/reports/history-v2.jsonl`, written by
`canary history record`) has many readers: `analyze`, `ci-ready`, `order`,
`rewind`, canary-screech and `history flaky`. Each reads particular fields. A
reader whose field no run carries still runs, still prints a report, and is
still wrong: canary-screech over a store with no `area` recommends `investigate`
for every break, and `analyze common-failures` puts every failure in one `other`
bucket. `history gaps` (canary-clocktower, #610) names those readers.

## Usage

```bash
canary history gaps --help
```

<!-- canary:illustrative -->

```bash
canary history gaps --path test-results/reports/history-v2.jsonl --json
```

`--path` defaults to `test-results/reports/history-v2.jsonl`. The command reads
the local NDJSON store only. When `CANARY_HISTORY_DB_URL` is set, the remote
store is named as skipped in the summary line, never silently ignored.

`--json` carries the same facts as the text: `consumers` (each with its
`coverage`), `skipped` (every entry left out of the denominator, with its
reason), and, on an abstention, `reason` and `darkByAbstention` (the consumer
ids that went dark with the store).

## Exit codes

| Code | Meaning                                                                    |
| ---- | -------------------------------------------------------------------------- |
| 0    | Every measured consumer is fed.                                            |
| 1    | At least one consumer is dark or partial, or the store cannot be parsed.   |
| 2    | Usage error.                                                               |
| 3    | Abstained: the store does not exist, or exists with zero runs. Not a pass. |

A missing store and an empty store are both abstentions, with different reasons:
`store not found: <path>` and `store is empty: <path> (0 runs)`. The store
reader returns nothing for both, so the command checks existence itself — a
typo'd path must read as a typo'd path.

## Statuses

Each consumer lists its required fields as `carried/applicable`:

| Status       | Rule                                                          |
| ------------ | ------------------------------------------------------------- |
| `fed`        | Every applicable row carries every required field.            |
| `partial`    | Some rows carry each field, but not all.                      |
| `dark`       | No row carries at least one required field.                   |
| `unmeasured` | A required field has no applicable rows. Rendered as skipped. |

`unmeasured` is never `fed`. `failure_category` only means something on a failed
or flaky test, so a store with no failures has no denominator for it: the
failure-category consumer is unmeasured, not clean. When one requirement is
unmeasured, the whole consumer is unmeasured, even if another requirement is
dark.

Each denominator is the rows the named consumer reads. canary-screech counts a
test as failing only when it failed outright, so its `area` and
`failure_category` denominators leave flaky tests out. `failure-categories` and
`rewind` count failed and flaky tests.

An opt-in consumer that is dark names the flag that feeds it, for example
`order-ttff: dark (fed only by history record --order-plan)`. It is listed as
skipped, not as a finding: not using the flag is a choice, not a writer defect.
A `partial` opt-in consumer is still a finding, because the flag was used on
some runs and those runs did not carry what it should have written.

## Consumers

| id                   | Surface                                | Requires (denominator)                                                                                            |
| -------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `screech-range`      | canary-screech culprit range, timeline | `branch`, `commit_sha`, `timestamp`, numeric `failed` (runs)                                                      |
| `screech-cluster`    | canary-screech owning area, clusters   | `area`, `failure_category` (failed tests, flakes excluded)                                                        |
| `ci-ready-runtime`   | `canary ci-ready` suite runtime        | `duration_ms` greater than 0 (runs)                                                                               |
| `flaky-retry`        | `history flaky`, `analyze flaky`       | `reporter_format` Playwright or JUnit (runs)                                                                      |
| `flaky-area`         | `history flaky` area column            | `area` (tests)                                                                                                    |
| `failure-categories` | `analyze common-failures`              | `error_text`, `failure_category` (failed tests)                                                                   |
| `order`              | `canary order`                         | `test_file`, `duration_ms` (tests)                                                                                |
| `rewind`             | `canary rewind`                        | `commit_sha` not `local`, `reporter_format` Vitest or Playwright (runs); repo-relative `test_file` (failed tests) |
| `order-ttff`         | `canary order --report`                | `order` with both TTFF estimates (runs), opt-in `--order-plan`                                                    |

The `rewind` row lists the fields whose absence makes rewind refuse to replay.
`replay` and `start_index` only change how faithful a replay is: without them
rewind still runs and reports the seed or file order as not restored. They are
not requirements here.

`analyze area-health` is not in the table. Its engine never computes a row
(`analysis/engine.ts` hard-codes an empty set), so it is dark whatever the store
carries, and no field a writer fills can change that. `analyze spikes` is not in
the table either: it counts failure rates, not categories, so no gap here
affects it.

## How `history record` fills `area` and `failure_category`

Since #1125, `canary history record` fills both fields at record time through an
enricher in `ts/src/analysis/enrich/`, which the engine registry injects into
the recorder (`ts/src/history` has no arch headroom, #1074).

- **`area`** is the `path` of the critical area in `.canary/critical-areas.json`
  (the canary-critical-areas output, read from the working directory) whose file
  stem matches the test file's, with any `.test` or `.spec` marker stripped.
  When several areas match, the one sharing the most trailing directories with
  the test file wins, then the higher `risk_score`. A test no area matches has
  no `area`, and `flaky-area` reads `partial`. When no test in the run matches
  any area, `record` prints a `note:` as well.
- **When the file is absent or unusable**, no test gets an `area` and `record`
  prints `note: area not recorded: <reason>` on stderr. The exit code does not
  change. `flaky-area` and `screech-cluster` then read `dark`, which is the
  truth: no area was recorded.
- **`failure_category`** is set on failed and flaky tests that carry error text,
  using canary-fail-fast's vocabulary (`schema`, `auth`, `server`, `client`,
  `timeout`, `network`, `other`). A failure with no error text gets no category:
  writing `other` with no evidence would make `failure-categories` read `fed`
  when it is not. Stack frame lines (indented `at …`) are ignored, so a frame
  name such as vitest's `runWithTimeout` never makes an assertion a `timeout`
  (#1947). Python tracebacks get the same treatment (#2048): in a pytest
  traceback only the lines that start with `E` are read, elsewhere each
  `File "…", line N, in …` frame and the source lines under it are dropped, and
  pytest's `where …` introspection lines are dropped in both. So `assert 4 == 5`
  in `fetch_with_timeout` stays `other`. `error_text` keeps the first 2000
  characters, so a long pytest traceback can lose its lines that start with `E`;
  its source lines are then read, and can still mislead.
- **`error_text`** is redacted before it is stored or pushed (#1566), with the
  same rules the ingest reporter applies to failure text (emails, JWTs, named
  secrets from `CANARY_INGEST_REDACT_ENV`, bare credentials; see
  [Ingest Reporter](../wiki/Ingest-Reporter.md#redaction)), including PEM
  private keys, URL userinfo, secret `key=` parameters, bearer tokens and AWS
  keys (#1741). ANSI escapes (7- and 8-bit) and other invisible code points
  (bidi overrides, zero-width and C1 controls, line separators) are stripped,
  keeping newlines and tabs, and an absolute path is rewritten repo-relative
  when it lies under the working directory, or to `<path>/<file name>` when it
  does not. A path that ends at a directory -- the home directory or a prefix of
  it, anything directly under `home`/`Users`, any two-segment path, or a name
  with no extension -- becomes a bare `<path>`, so no account name is kept
  (#1742). Redaction runs before the 2,000-character cut, and `history push`
  re-applies it, so rows recorded before the fix are redacted on their way to
  the remote store. `CANARY_INGEST_REDACT=0` turns it off. `failure_category` is
  computed from the redacted text.
- **Legacy rows are only partly protected.** Rows recorded before #1566 were cut
  raw at 2,000 characters. A secret that straddled that old cut is now a leading
  fragment too short for any rule, so `history push` still sends it. Those rows
  also stay raw on disk in `history-v2.jsonl`, and local readers (`analyze`,
  `rewind`, clocktower, MCP) show them as stored. Delete or re-record a store
  that may hold such rows before pushing it.
- **`tags`** has no automatic writer. It stays in the schema for callers of the
  store API, and nothing reads it yet.

## Known gaps (2026-09-29)

What `history gaps` reports on a store written by today's `history record`:

| ID  | Gap                                                                              | Disposition                                                                                                                                                                       |
| --- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1  | `area` was declared and read (screech, `history flaky`), but no reader wrote it. | fixed in [#1125](https://github.com/bop-clocktower/canary/issues/1125): mapped from `.canary/critical-areas.json`; without the file `record` prints a `note:` and leaves it unset |
| G2  | `failure_category` was declared and read, but never written.                     | fixed in [#1125](https://github.com/bop-clocktower/canary/issues/1125): categorised from the error text of failed and flaky tests                                                 |
| G3  | `tags` is declared and pushed, but never written.                                | opt-in: no automatic writer, and nothing reads it ([#1125](https://github.com/bop-clocktower/canary/issues/1125))                                                                 |
| G4  | canary-test-reporter did not say that `history record` persists the same report. | fixed in #610                                                                                                                                                                     |
| G5  | canary-signal is not on `main`, so it cannot be wired yet.                       | add a consumer row                                                                                                                                                                |
| G6  | The Vitest reader cannot emit `flaky`, so `flaky-retry` is dark for Vitest-only. | known (#604), surfaced                                                                                                                                                            |
| G7  | `analyze area-health` computes no rows, whatever the store carries.              | structural, not a field gap                                                                                                                                                       |
| G8  | The Playwright reader kept `error_text` for failures but not for flakes.         | fixed in [#1125](https://github.com/bop-clocktower/canary/issues/1125): a flake keeps its last failing attempt's error                                                            |

The full analysis and its design decisions are in the
[proposal](../changes/610-canary-clocktower/proposal.md).

## Source

- [consumers.ts](../../ts/src/analysis/clocktower/consumers.ts) — the consumer
  table; the one place to update when a consumer or writer changes.
- [gaps.ts](../../ts/src/analysis/clocktower/gaps.ts) — per-requirement coverage
  and the status rule.
- [render.ts](../../ts/src/analysis/clocktower/render.ts) — text output.
- [cli.ts](../../ts/src/analysis/clocktower/cli.ts) — the command and its exit
  contract, mounted from the engine registry.
- [enrich.ts](../../ts/src/analysis/enrich/enrich.ts) — the record-time enricher
  `history record` calls (#1125), including the abstention note.
- [area.ts](../../ts/src/analysis/enrich/area.ts) — test file to critical area.
- [failure-category.ts](../../ts/src/analysis/enrich/failure-category.ts) — the
  categoriser, ported from canary-fail-fast and pinned to it by a parity test.
