# Plan: QA site showcase, phase 1 — contract fields and reporter

Issue: [#1151](https://github.com/bop-clocktower/canary/issues/1151) · Spec:
[proposal.md](../proposal.md), phase 1 · Date: 2026-12-19 · Branch:
`feat/1151-reporting-standard` off `main` once the spec is merged · **Tasks:** 8
· one pull request

## Goal

A test suite can describe its tests in plain words, every CI run says what the
suite does and does not report, and the site contract can carry the fields later
phases need. A suite that changes nothing sends the request it sends today.

## Planning decisions

| #   | Decision                                                                                                                                                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | New reporter code goes in one leaf, `npm/src/reporters/ingest/entry/reporting.ts`. `ingest.ts` is at 295 lines and `redact.ts` at 293, against a 300-line budget, so each gains only a call. |
| P2  | The standard's item keys are an `enum` in `site.v1.schema.json`. The schema is the one list; later phases test their copy against it. Criterion 28 then needs no hand-written rule.          |
| P3  | Two cross-field rules are needed (a real `expires_on`, unique slugs and prefixes). They go in a new `site-rules.mjs`, because `rules.mjs` is at 258 lines.                                   |
| P4  | `canary testtracker push` prints the reporting line too. Most unit suites report through it, so leaving it out would hide the gaps the line exists to show.                                  |
| P5  | A description goes on results only, never on the `collected` catalog, whose entries have no `annotations` field.                                                                             |
| P6  | The 500-character cap belongs to the reporter. The contract does not enforce it, so another producer's longer text is not a reason to refuse a feed.                                         |

## Tasks

Each task is test first: write the test, see it fail for the stated reason, then
implement.

### Task 1 — contract: run fields

- **Test** `agents/skills/test/contracts-showcase-fields.test.ts`: the existing
  valid run fixture still passes unchanged (criterion 1). A run with `level`,
  `features: []`, `features: ["a"]` and `description` passes. Refused, naming
  the path: `features: "a"`, `features: [""]`, `features: null`, `level: 3`,
  `description: ""`.
- **Implement** `run.v1.schema.json`: `run.level`, `results[].features`,
  `results[].description`. None is added to a `required` list.

### Task 2 — contract: site fields and rules

- **Test**, same file: the existing valid site fixture passes unchanged. A feed
  with every new field passes. Refused, naming the path: `expires_on` of
  `2026-02-30` (criterion 6) and of `soon`; a repeated feature slug; a repeated
  tag prefix; a `not_applicable` entry with no reason, a blank reason, or an
  unknown item (criterion 28); `sample: "yes"`.
- **Implement** `site.v1.schema.json` (`suites[].level`, `features`,
  `tag_groups`, `not_applicable`, `sample`, `register[].expires_on`);
  `site-rules.mjs`; a date check in `field-checks.mjs` that reuses `isRealDay`;
  one call from `rules.mjs`.

### Task 3 — reporter: descriptions

- **Test** `npm/scripts/__tests__/ingest-reporting.test.js`, through the real
  reporter hooks: a `description` annotation reaches the request as one
  `{type, description}` annotation. Newlines become spaces, the first of two
  wins, and a blank one sends no key. A credential placed across character 500
  leaves no fragment (criterion 2). The catalog carries none (P5).
- **Implement** `descriptionNote(annotations)` in `reporting.ts`: one line, then
  redact, then cut. Spread it into `resultEntry`. `redactEntry` also redacts
  `annotations`, so secrets named in the caller's environment are covered.

### Task 4 — reporter: run file

- **Test**, in `ingest-run-record.test.js`: `level`, `features` and
  `description` reach the file. No `features` means no key, and `[]` stays `[]`
  (criterion 5). A `counts` annotation never becomes a description. The output
  passes `validateDocument`.
- **Implement** `toRunRecord` and `toResult`.

### Task 5 — case links

- **Test**, in `ingest-reporting.test.js`: `@case:ABC-1` arrives as `case:ABC-1`
  in the request and in the run file (criterion 4). It passes before any change,
  so prove it can fail by breaking the tag mapping once, then restore it.
- **Implement**: nothing.

### Task 6 — the reporting line

- **Test**, in `ingest-reporting.test.js` and
  `testtracker-push-features.test.js` (criterion 29): the counts match the
  request; no level reads `level not set`; `features: []` counts as reported;
  zero results reads `0/0`; a filtered run reads `full test list no`. The exit
  code is unchanged, and a formatter that throws does not stop the push.
- **Implement** `reportingLine(payload)` in `reporting.ts`. Log it from
  `deliver` and print it after the JUnit denominator. With `--dry-run`, it goes
  before the JSON, as the denominator does.

### Task 7 — nothing changes for a suite that opts out

- **Test** (criterion 3): the request from a reporter run with none of the new
  inputs deep-equals one captured from `main` before Task 3. Capture it first,
  as a fixture made from invented test names.

### Task 8 — docs, ADR and gates

- `docs/specs/canary-run-contract.md` and `canary-site-feed-contract.md`,
  including the line that says `expiry` is not carried. Extend the executable
  valid fixtures only by adding a second one.
- `docs/wiki/Ingest-Reporter.md`: descriptions, `@case:`, the reporting line.
- ADR A, _the suite says what it covers_, and its row in the decisions index.
- `CHANGELOG.md` under Unreleased.
- Four gates in `ts/` and `agents/skills/`; `npm test` in `npm/`; then
  `harness validate`, `check-arch`, `check-perf` and the entropy ratchet, from a
  fresh worktree. No ceiling is raised.

## Order

```text
7 (capture fixture) ─► 1 ─► 2
                       └──► 3 ─► 4 ─► 5 ─► 6 ─► 7 (assert) ─► 8
```

## Risks

- **A dashboard that refuses unknown annotation types.** The `annotations` field
  already goes out with a free-form `type` (#1864), so a new type adds no new
  field. The wiki states the type name.
- **Payload size.** 500 characters on thousands of tests can approach the 4 MB
  cut. `fitPayload` already drops the catalog first and says so. Phase 1 adds no
  new cut.
- **Suites that already use a `description` annotation** start sending it. That
  is the feature, and the changelog says so.
