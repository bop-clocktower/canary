---
name: canary-test-reporter
description:
  Playwright JSON results → Markdown + JSON test report. Summarises passed,
  failed, flaky, and skipped counts with a per-failure error block and a summary
  table. Exits non-zero when any test failed so the CI step fails on real
  failures. Complements canary-fail-fast (which aborts early); this skill
  summarises the full run at the end.
cli: scripts/cli.mjs
requires: [node>=20]
---

# Canary Test Reporter

> If `canary` is not on the PATH, put `npx -y -p canary-test-cli@latest` in
> front of each `canary` command here. It runs the same CLI without installing
> it.

Turn a Playwright JSON results file into a human-readable **Markdown** report
and/or a machine-readable **JSON** artifact. Designed to run after the
Playwright step in CI (`if: always()`) and upload both files as job artifacts.

## Invocation

```bash
# Markdown to stdout:
canary skills run canary-test-reporter -- --results test-results/results.json

# Markdown to file:
canary skills run canary-test-reporter -- \
  --results test-results/results.json \
  --markdown-out test-results/report.md

# JSON to file:
canary skills run canary-test-reporter -- \
  --results test-results/results.json \
  --json-out test-results/report.json

# Both at once (recommended for CI):
canary skills run canary-test-reporter -- \
  --results test-results/results.json \
  --markdown-out test-results/report.md \
  --json-out test-results/report.json

# Usage and the full flag list (exits 0):
canary skills run canary-test-reporter -- --help
```

**Exit codes:**

| Code | Meaning                                                                                              |
| ---- | ---------------------------------------------------------------------------------------------------- |
| `0`  | At least one test executed and none failed                                                           |
| `1`  | A test failed, or the results file is missing or unreadable                                          |
| `2`  | Usage error: `--results` missing, or an unknown flag                                                 |
| `3`  | Abstained: no test executed — none listed, or every one skipped (#1934) or of unknown status (#2074) |

Flaky tests never affect the exit code, and neither do skipped tests while at
least one test executed. An abstention still writes every report it was asked
for, then prints `ABSTAINED: 0 of N tests executed` to stderr: a run that
checked nothing is not a pass. Both reports carry the same reason, so an
uploaded report does not depend on stderr: the Markdown as a quoted `Abstained`
line under the counts, the JSON as `summary.abstained` and
`summary.abstention_reason`.

A test of unknown status (no `status`, or `unknown`) counts as not executed, in
this skill and in `canary-fail-fast` alike: a run of only such tests abstains,
and beside real results the real results decide. If one of its attempts failed,
the test did run, and it counts as a failure (or as flaky, if a retry passed).

**Voice footer (#340).** When a run has failures or flakes, the Markdown ends
with one voiced line in Black Canary's voice, under an attribution line:

```text
---

_Voice: Black Canary · garnish only; CANARY_NO_FLAVOR=1 hides it_
> Red means stop. Find the line, fix the line.
```

It is garnish: the JSON report and the exit code are byte-for-byte the same with
it on or off, no annotation carries it, and a passing run gets none. Turn it off
with `CANARY_NO_FLAVOR=1` (or `NO_FLAVOR=1`) or `--no-flavor`. Lines come from
`voice-lines.json` in this skill, a copy of the repo's `voice/lines.json` (see
ADR 0031).

## Output formats

### Markdown

````text
# Test Report

**2 failed** · **1 flaky** · **14 passed** · **1 skipped** · 18 tests · 12.4s

## Failed (2)

### suite \> spec \> test title
`tests/auth.spec.ts:42`

```
Expected: 401
Received: 200
```

## Flaky (1)

- `tests/search.spec.ts:17` — search \> autocomplete \> debounce

## Summary

| Status | Count |
| --- | --- |
| Passed | 14 |
| Failed | 2 |
| Flaky | 1 |
| Skipped | 1 |
| **Total** | **18** |
````

### JSON

```json
{
  "version": 1,
  "generated_at": "2026-07-13T20:07:00Z",
  "summary": {
    "total": 18,
    "passed": 14,
    "failed": 2,
    "flaky": 1,
    "skipped": 1,
    "duration_ms": 12400,
    "unknown": 0,
    "checked": 17,
    "abstained": false,
    "abstention_reason": null
  },
  "results": [
    {
      "title": "suite > spec > test",
      "status": "failed",
      "file": "tests/auth.spec.ts",
      "line": 42,
      "duration_ms": 1823,
      "error": "Expected: 401\nReceived: 200"
    }
  ]
}
```

The `version` field pins the contract for downstream tooling. `results` includes
**all** tests so external tools can compute their own views; a `status` is
`passed`, `failed`, `flaky`, `skipped` or `unknown`. `summary.checked` is the
number of tests that executed. The Markdown shows an `Unknown status` section
and count only when there is such a test.

Test titles, files and error text are the suite's, so a pull request's (ADR
0051, issue 1965). A title becomes its heading through the shared `md`, so it
cannot add a heading, link or mention; a location sits in a code span; and the
error sits in a fence one backtick longer than any run inside it. Markdown
punctuation in a title is escaped, so `a > b` reads `a \> b` raw and renders
unchanged.

## CI wiring (GitHub Actions)

```yaml
- name: Run Playwright
  run:
    npx playwright test --reporter=json --output-file=test-results/results.json

- name: Test report
  if: always()
  run: |
    canary skills run canary-test-reporter --allow-executable-skills -- \
      --results test-results/results.json \
      --markdown-out test-results/report.md \
      --json-out test-results/report.json

- name: Upload test report
  if: always()
  uses: actions/upload-artifact@v4
  with:
    name: test-report
    path: test-results/report.*
```

## Persisting runs

This skill renders a report; it writes nothing to run history. The same
Playwright JSON is persisted by `canary history record`, which appends one run
to `test-results/reports/history-v2.jsonl` for the cross-run consumers
(`history flaky`, `analyze`, `ci-ready`, `order`, `rewind`, canary-screech):

<!-- canary:illustrative -->

```bash
canary history record test-results/results.json --suite e2e
```

Run `canary history gaps` afterwards to see which of those consumers the
recorded fields actually feed — see [canary-clocktower](../clocktower/SKILL.md).

## Related skills

- `canary-fail-fast` — aborts the run early and emits `::error` annotations; use
  with this skill for complete CI coverage (abort fast + summarise at end)
