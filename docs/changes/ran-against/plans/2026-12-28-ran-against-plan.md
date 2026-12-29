# Plan: Say what a result ran against

**Date:** 2026-12-28 | **Spec:** `docs/changes/ran-against/proposal.md` |
**Issues:** none yet | **Tasks:** 17 | **Time:** ~30 min of agent time, local
gates included, CI not | **Integration Tier:** medium

## Criteria to tasks

| Spec criterion                         | Task     |
| -------------------------------------- | -------- |
| 1, 2 flag stored, bad label refused    | 3        |
| 3 older history reads as unknown       | 5        |
| 4 weaker label wins both ways          | 1, 5     |
| 5 unknown, mocked, fake never pass     | 9, 10    |
| 6 `route.fulfill` disputed, abort not  | 2, 8     |
| 7 unreadable test file is unknown      | 8        |
| 8 newer mocked run, newer live failure | 9        |
| 9 existing report fields identical     | 10       |
| 10 harness calls test unedited         | 17       |
| 11 option beats env, bad label warns   | 6, 7     |
| 12 bad test label is unknown, warned   | 4, 5, 11 |
| 13 no labels, no number                | 10, 11   |
| 14 remote store note                   | 3        |

## Goal

A team can say what a run or a test ran against. Canary checks the claim for
mocks, and the coverage report shows how many journeys passed against a live
system.

## Observable truths

1. When `canary history record` gets `--ran-against live`, the stored run shall
   carry `ran_against: "live"`. Without the flag, the field shall be absent.
2. If the label is not `live`, `fake-backend` or `mocked`, then `history record`
   shall exit 1, name all three and write nothing.
3. When a run and a test both have a label, the reader shall use the weaker one.
4. If a test's own label is not valid, then its result shall count as unknown,
   whatever the run says.
5. When a `live` result's test file has a mock, the report shall list it as
   disputed with file, line and pattern, and shall not count it as passed live.
6. If a `live` result's test file can't be read, then the result shall count as
   unknown and the report shall name the file.
7. When no result carries a label, the report shall say so, and
   `headline.passedLive` shall be `null`.
8. The ingest payload shall be the same with and without a label.

## NFR targets

- **Speed:** the mock check reads each live test file once per report.
- **Compatibility:** history schema stays 3, `canary.run/1` and
  `canary.coverage/1` only gain optional fields, and no exit code changes.
- **Ratchets:** no new perf, arch, dead-export or entropy finding. Every touched
  source file stays at or under 300 lines.

## Decisions

1. **The label rule lives in `ts/src/core/ran-against.ts`.** `history` and
   `coverage-map` may both import `core`. Neither may import the other's peers.
2. **The mock patterns move to `ts/src/core/mock-patterns.ts`.** `coverage-map`
   can't import `analysis`, where `resolve.ts` lives.
3. **A Python `patch(` counts only when it isn't a method on something else.**
   `requests.patch(url)` and `client.patch(url)` are HTTP calls. Without this,
   every live API test that sends a PATCH would read as disputed. Judomaster
   shares the pattern, so it also stops reading `x.patch('a.b')` as a mock.
4. **The check matches on the raw source, then drops any hit whose first
   character sits in a comment or string.** `blankNonCode` keeps length, so the
   two line up. Module names in imports stay readable.
5. **Unlabelled rows keep their exact shape.** New row fields are optional and
   omitted, so existing tests and output stay the same.
6. **Cells gain `ranAgainst` in `gradeDepth`, not in `gradeCell`.** The cell
   rules decide coverage, and the label must not touch them.
7. **`passedLive` is also `null` when nothing is labelled.** A tool reading the
   JSON would otherwise see the bare 0 the Markdown avoids.
8. **`--ran-against` is checked by hand.** Commander's `.choices()` exits 2, and
   the spec says 1.
9. **The label list exists twice, in `ts/` and `npm/`.** The npm package can't
   import the engine source. A test holds the two equal.
10. **The reporter keeps labels beside the payload.** `payload.ts`, `merge.ts`
    and `ResultEntry` are untouched, so the dashboard payload can't change.

## Uncertainties

- [ASSUMPTION] A `live` test in a language the check has no patterns for (Java,
  PHP, Ruby) stays `live`, and the report counts those files as not checked. The
  spec doesn't cover this. Counting them as unknown would mean such a team can
  never show a live pass. Reporting nothing would hide that no check ran.
- [ASSUMPTION] Playwright's JSON report carries `annotations` on each test. Task
  4 uses a hand-written report. Task 16 confirms it on a real one, or says it
  couldn't.
- [DEFERRABLE] `history push` copies local runs to a remote store and drops the
  label with no note. The spec only asks for the note on `history record`. The
  guide says so.
- [DEFERRABLE] Canary has no `.canary/coverage.json` of its own. Task 16 uses a
  scratch manifest through `--config` and doesn't commit one.

Nothing is blocking. The code for the label rule, the mock patterns, the mock
check and the live-pass count was tried in a throwaway copy of `ts/`: it
typechecks, and the judomaster, cell and results tests pass beside it. The
history, reporter, grading and report steps haven't been run.

## File map

| Action | File                                                                             |
| ------ | -------------------------------------------------------------------------------- |
| Create | `ts/src/core/ran-against.ts`, `ts/src/core/mock-patterns.ts`                     |
| Create | `ts/src/coverage-map/results/mock-check.ts`                                      |
| Create | `ts/src/coverage-map/grading/ran-against.ts`                                     |
| Create | `ts/src/coverage-map/report/ran-against.ts`                                      |
| Create | `npm/src/reporters/ingest/entry/ran-against.ts`                                  |
| Create | `ts/test/ran-against.test.ts`, `ts/test/history-ran-against.test.ts`             |
| Create | `ts/test/coverage-map-ran-against.test.ts`                                       |
| Create | `npm/scripts/__tests__/ingest-ran-against.test.js`                               |
| Create | `docs/knowledge/decisions/0057-what-a-result-ran-against.md`                     |
| Modify | `ts/src/analysis/judomaster/resolve.ts`                                          |
| Modify | `ts/src/history/{schema,record,run-recorder}.ts`                                 |
| Modify | `ts/src/history/record/cli.ts`, `ts/src/history/formats/playwright-report.ts`    |
| Modify | `ts/src/coverage-map/{build,inputs/runs}.ts`                                     |
| Modify | `ts/src/coverage-map/results/{rows,history,reports}.ts`                          |
| Modify | `ts/src/coverage-map/grading/{cell,grade-map,types}.ts`                          |
| Modify | `ts/src/coverage-map/report/render.ts`                                           |
| Modify | `npm/src/reporters/ingest.ts`, `npm/src/reporters/ingest/{config,run-record}.ts` |
| Modify | `agents/skills/lib/contracts/{run.v1.schema.json,records.d.mts}`                 |
| Modify | `harness.config.json`, `.github/workflows/dogfood.yml`, docs, `CHANGELOG.md`     |

## Skeleton

1. The rule and the patterns (tasks 1 and 2)
2. Record it (tasks 3 to 7)
3. Check it and grade it (tasks 8 to 11)
4. Wire it in and document it (tasks 12 to 15)
5. Use it here, then the gates (tasks 16 and 17)

Tasks 1 to 17 ship in one PR, because a `live` label must never be reported
unchecked.

Run engine tests from `ts/` as `npx vitest run test/<file>`, and npm tests from
the repo root as `npm --prefix npm run test`. Every task ends with
`harness validate` from the repo root.

## Tasks

### Task 1: The labels and the weaker-wins rule

**Depends on:** none | **Files:** `ts/src/core/ran-against.ts`,
`ts/test/ran-against.test.ts`

1. Write the failing test:

   ```ts
   import { describe, expect, it } from 'vitest';
   import { labelOf, ownLabel } from '../src/core/ran-against.js';

   describe('labelOf: the weaker label wins', () => {
     it.each([
       ['live', undefined, { ranAgainst: 'live' }],
       [undefined, 'live', { ranAgainst: 'live' }],
       ['mocked', 'live', { ranAgainst: 'mocked' }],
       ['live', 'mocked', { ranAgainst: 'mocked' }],
       ['live', 'fake-backend', { ranAgainst: 'fake-backend' }],
       [undefined, undefined, {}],
       [null, undefined, {}],
       ['live', null, { badLabel: true }],
       ['live', 'staging', { badLabel: true }],
       ['prod', undefined, { badLabel: true }],
       ['prod', 'live', { badLabel: true }],
     ])('run %s, test %s', (run, own, want) => {
       expect(labelOf(run, own)).toEqual(want);
     });
   });

   describe('ownLabel: every annotation on one test', () => {
     it.each([
       [[], undefined],
       [['live'], 'live'],
       [['live', 'mocked'], 'mocked'],
       [['live', 'nope'], null],
       [[undefined], null],
     ])('%j', (values, want) => {
       expect(ownLabel(values)).toBe(want);
     });
   });
   ```

2. Run it. It fails because the module doesn't exist.
3. Write the module:

   ```ts
   /**
    * What a result ran against: a claim by the team, which canary can only
    * lower (ADR 0057). Ordered strongest first, and the weaker of two wins.
    * `npm/src/reporters/ingest/entry/ran-against.ts` holds a copy of the list;
    * the npm package cannot import the engine, so a test holds them equal.
    */
   export const RAN_AGAINST = ['live', 'fake-backend', 'mocked'] as const;
   export type RanAgainst = (typeof RAN_AGAINST)[number];

   export const isRanAgainst = (v: unknown): v is RanAgainst =>
     (RAN_AGAINST as readonly unknown[]).includes(v);

   const weakerOf = (a: RanAgainst, b: RanAgainst): RanAgainst =>
     RAN_AGAINST.indexOf(a) >= RAN_AGAINST.indexOf(b) ? a : b;

   /** Neither field: nobody said. `badLabel`: somebody said something else. */
   export interface LabelRead {
     ranAgainst?: RanAgainst;
     badLabel?: true;
   }

   /**
    * A result's label from its run's and its own. A stored `null` on the test
    * means its label was not valid, so it never falls back to the run's.
    */
   export function labelOf(run: unknown, own: unknown): LabelRead {
     if (own === null) return { badLabel: true };
     const said = [run, own].filter((v) => v !== undefined && v !== null);
     if (said.length === 0) return {};
     if (!said.every(isRanAgainst)) return { badLabel: true };
     return { ranAgainst: said.reduce(weakerOf) };
   }

   /** One test's annotations as one label: undefined unsaid, null not valid. */
   export function ownLabel(
     values: readonly unknown[],
   ): RanAgainst | null | undefined {
     if (values.length === 0) return undefined;
     return values.every(isRanAgainst) ? values.reduce(weakerOf) : null;
   }
   ```

4. Run it. It passes. Run `harness validate`.
5. Commit: `feat(core): add the ran-against labels and the weaker-wins rule`

### Task 2: Shared mock patterns

**Depends on:** none | **Files:** `ts/src/core/mock-patterns.ts`,
`ts/src/analysis/judomaster/resolve.ts`, `ts/test/ran-against.test.ts`

1. Add the failing test:

   ```ts
   import { findMock } from '../src/core/mock-patterns.js';

   describe('findMock', () => {
     it.each([
       ['a.test.ts', "\nvi.mock('./db');", 'vi.mock', 2],
       ['a.test.ts', "jest.doMock('./db');", 'jest.doMock', 1],
       ['a.spec.ts', 'await route.fulfill({ body });', 'route.fulfill', 1],
       ['a.spec.ts', 'await get().fulfill({ body });', '.fulfill', 1],
       ['a.spec.ts', "await page.routeFromHAR('x.har');", 'routeFromHAR', 1],
       ['a.test.ts', "import { http } from 'msw';", 'msw', 1],
       ['a.test.ts', "import { setupServer } from 'msw/node';", 'msw', 1],
       ['a.test.js', "const nock = require('nock');", 'nock', 1],
       ['test_a.py', "@patch('app.db.get')", 'patch', 1],
       ['test_a.py', "@mock.patch.object(db, 'get')", 'mock.patch', 1],
       [
         'test_a.py',
         "monkeypatch.setattr(db, 'get', f)",
         'monkeypatch.setattr',
         1,
       ],
       ['test_a.py', 'import responses', 'responses', 1],
       ['test_a.py', 'def test_a(requests_mock):', 'requests_mock', 1],
     ])('%s: %s', (file, source, pattern, line) => {
       expect(findMock(source, file)).toEqual({ pattern, line });
     });

     it.each([
       ['a.spec.ts', 'await route.abort();'],
       ['a.spec.ts', '// await route.fulfill({});'],
       ['a.spec.ts', '/*\n vi.mock("./db")\n*/'],
       ['a.spec.ts', "const s = 'vi.mock()';"],
       ['test_a.py', 'r = requests.patch(url)'],
       ['test_a.py', 'r = self.client.patch(url)'],
       ['test_a.py', '# import responses'],
       ['test_a.py', 'responses = [r.get(u) for u in urls]'],
     ])('no mock in %s: %s', (file, source) => {
       expect(findMock(source, file)).toBeNull();
     });

     it('names the first mock in the file', () => {
       const source = "await route.fulfill({});\nvi.mock('./db');";
       expect(findMock(source, 'a.spec.ts')).toEqual({
         pattern: 'route.fulfill',
         line: 1,
       });
     });
   });
   ```

2. Run it. It fails because the module doesn't exist.
3. Write the module:

   ```ts
   /**
    * The calls and imports that mean a test file fakes something. The mock
    * check on `live` results reads them all; judomaster's suspect check builds
    * its own patterns on the two call sources.
    */
   import { blankNonCode } from './string-literals.js';

   export const JS_MOCK_CALL = String.raw`\b(?:vi|jest)\.(?:do)?[mM]ock\(`;
   /** A bare `patch(` only: `requests.patch(url)` is an HTTP call. */
   export const PY_PATCH_CALL = String.raw`(?:\b(?:mock\.patch|mocker\.patch|monkeypatch\.(?:setattr|delattr))|(?<![\w.])patch)\(`;

   const JS: readonly RegExp[] = [
     new RegExp(JS_MOCK_CALL, 'g'),
     /(?:\b\w+)?\.fulfill\s*\(/g,
     /\brouteFromHAR\s*\(/g,
     /\b(?:from|import|require)\s*\(?\s*(['"])(msw|nock)(?:\/[\w./-]+)?\1/g,
   ];
   const PY: readonly RegExp[] = [
     new RegExp(PY_PATCH_CALL, 'g'),
     /\b(?:mock|mocker)\.patch\.\w+\(/g,
     /(?<![\w.])patch\.\w+\(/g,
     /(?<=^[ \t]*)(?:import|from)[ \t]+(responses)\b/gm,
     /\brequests_mock\b/g,
   ];

   const JS_FILE = /\.[cm]?[jt]sx?$/;

   const patternsFor = (file: string): readonly RegExp[] | null =>
     file.endsWith('.py') ? PY : JS_FILE.test(file) ? JS : null;

   /** False for a language with no patterns here: not checked, not clean. */
   export const canFindMocks = (file: string): boolean =>
     patternsFor(file) !== null;

   export interface MockFound {
     pattern: string;
     /** 1-based. */
     line: number;
   }

   /** `vi.mock(` reads `vi.mock`; an import reads as its package. */
   const nameOf = (m: RegExpMatchArray): string =>
     m[2] ??
     (m[1] === undefined
       ? m[0].replace(/\.(?:object|dict|multiple)\(|\s*\($/, '')
       : m[1]);

   /** The first mock in the file that is code, not a comment or a string. */
   export function findMock(source: string, file: string): MockFound | null {
     const code = blankNonCode(source, {
       python: file.endsWith('.py'),
       path: file,
     });
     const hits = (patternsFor(file) ?? [])
       .flatMap((re) => [...source.matchAll(re)])
       // Blanking keeps length, so a hit that starts in code is unchanged there.
       .filter((m) => code[m.index] === source[m.index])
       .sort((a, b) => a.index - b.index);
     const first = hits[0];
     if (first === undefined) return null;
     return {
       pattern: nameOf(first),
       line: source.slice(0, first.index).split('\n').length,
     };
   }
   ```

4. In `resolve.ts`, build the two patterns on the shared sources and drop the
   repeated ones:

   ```ts
   const JS_MOCK = new RegExp(`${JS_MOCK_CALL}\\s*(['"\`])([^'"\`]+)\\1`, 'g');
   const PY_PATCH = new RegExp(`${PY_PATCH_CALL}\\s*(['"])([\\w.]+)\\1`, 'g');
   ```

   In `jsMocks`, use `rest.search(new RegExp(JS_MOCK_CALL))`.

5. Run `ran-against.test.ts` and every `judomaster-*.test.ts`. All pass, with no
   edit to a judomaster test. Run `harness validate`.
6. Commit:
   `refactor(core): share the mock patterns and find a file's first mock`

### Task 3: `history record --ran-against`

**Depends on:** 1 | **Files:** `ts/src/history/schema.ts`,
`ts/src/history/record.ts`, `ts/src/history/run-recorder.ts`,
`ts/src/history/record/cli.ts`, `ts/test/history-ran-against.test.ts`

1. Write the failing tests, using `invokeCanary`, `mkTmp` and `rmTmp` from
   `canary-cli-testkit.js` and the `vitestReport` shape in
   `history-record.test.ts`:
   - `--ran-against live` stores `ran_against: 'live'` on the run, and no
     `ran_against` on its tests.
   - With no flag, `'ran_against' in run` is `false`.
   - `it.each(['staging', 'LIVE', ''])`: exits 1, the output holds `live`,
     `fake-backend` and `mocked`, and the store file doesn't exist.
   - With a fake store and `--db-url`, stderr holds
     `the remote store has no column for it`. With no label, it doesn't.
   - `serializeRun({ ...run, ran_against: 'live' })` and
     `serializeTestResult({ ...row, ran_against: null })` have no `ran_against`
     key, because an unknown column would make every remote write fail.
2. Run them. They fail: commander rejects the option.
3. In `schema.ts`:

   ```ts
   // RunInput
   ran_against?: RanAgainst; // local-only like reporter_format
   // TestResultInput: null = the test's own label was not valid
   ran_against?: RanAgainst | null; // local-only
   // RecordContext
   ranAgainst?: RanAgainst;
   ```

   Replace `serializeLocalTest`, and add the run's line to
   `serializeLocalRecord` after `order`:

   ```ts
   function serializeLocalTest(t: TestResultInput): Record<string, unknown> {
     const { start_index, ran_against } = t;
     return {
       ...serializeTestResult(t),
       ...(start_index === undefined ? {} : { start_index }),
       ...(ran_against === undefined ? {} : { ran_against }),
     };
   }

   ...(run.ran_against === undefined ? {} : { ran_against: run.ran_against }),
   ```

4. In `record.ts`, add `ran_against?: string` to `RunRecord` and
   `ran_against?: string | null` to `TestResultRecord`. Both are `string`,
   because a file on disk can hold anything.
5. In `run-recorder.ts`, stamp it in `buildRunFromReport`:

   ```ts
   const { ranAgainst } = ctx;
   return {
     ...built,
     run: {
       ...built.run,
       reporter_format: shape,
       ...(ranAgainst === undefined ? {} : { ran_against: ranAgainst }),
     },
   };
   ```

6. In `record/cli.ts`, add `ranAgainst?: string` to `RecordOptions` and:

   ```ts
   /** The label, or exit 1 before anything is read or written. */
   function resolveLabel(
     opts: RecordOptions,
     deps: HistoryDeps,
   ): RanAgainst | undefined {
     const label = opts.ranAgainst;
     if (label === undefined || isRanAgainst(label)) return label;
     deps.out(
       `${pc.red('Invalid --ran-against:')} '${text(label)}' is not one of ` +
         `${RAN_AGAINST.join(', ')}. Nothing was recorded.`,
     );
     throw new CliExitError(1);
   }

   /** The remote tables have no such column, as with `reporter_format`. */
   function noteUnkeptLabel(run: KeyedRun, deps: HistoryDeps): void {
     const labelled = [run.run, ...run.results].some(
       (r) => r.ran_against !== undefined,
     );
     if (labelled)
       deps.err(
         `note: what this ran against was not kept; the remote store has no ` +
           `column for it.`,
       );
   }
   ```

   Call `resolveLabel` first in `recordCmd` and pass the result to
   `recordContext`, which spreads `ranAgainst` as it does `runId`. After the
   `--path` note, add `if (remote) noteUnkeptLabel(built, deps);`. Register:

   ```ts
   .option(
     '--ran-against <label>',
     `What this run ran against: ${RAN_AGAINST.join(', ')}.`,
   )
   ```

7. Run the new file and `history-record.test.ts`. Both pass. Run
   `harness validate`.
8. Commit: `feat(history): record what a run ran against`

### Task 4: The Playwright annotation in a raw report

**Depends on:** 3 | **Files:** `ts/src/history/formats/playwright-report.ts`,
`ts/test/history-ran-against.test.ts`

1. Add the failing test: a one-spec Playwright report whose test has
   `annotations`, through `buildRunFromReport('playwright', report, ctx)`.

   | `annotations`                                         | `results[0].ran_against` |
   | ----------------------------------------------------- | ------------------------ |
   | absent, or only `{ type: 'issue', description: '1' }` | key absent               |
   | `ran-against: mocked`                                 | `'mocked'`               |
   | `ran-against: live` and `ran-against: mocked`         | `'mocked'`               |
   | `ran-against: staging`                                | `null`                   |
   | `ran-against` with no description                     | `null`                   |

2. Run it. It fails: the key is always absent.
3. Add `annotations?: { type?: string; description?: string }[];` to `PwTest`.
   In `toResultRow`:

   ```ts
   const own = ownLabel(
     (entry.test.annotations ?? [])
       .filter((a) => a.type === 'ran-against')
       .map((a) => a.description),
   );
   // in the returned row
   ...(own === undefined ? {} : { ran_against: own }),
   ```

4. Run it with `history-record-playwright.test.ts`. Both pass. Run
   `harness validate`.
5. Commit: `feat(history): read the ran-against annotation from Playwright`

### Task 5: Carry the label to the coverage map

**Depends on:** 4 | **Files:** `ts/src/coverage-map/results/rows.ts`,
`ts/src/coverage-map/results/history.ts`,
`ts/src/coverage-map/results/reports.ts`, `ts/src/coverage-map/inputs/runs.ts`,
`ts/test/coverage-map-ran-against.test.ts`

1. Write the failing tests, with the temp-folder helper from
   `coverage-map-results.test.ts`:
   - `readHistory` on a run labelled `mocked` with one test labelled `live`, one
     with no label and one `null` gives `mocked`, `mocked` and `badLabel: true`.
   - A run line with no `ran_against` gives rows with neither key (criterion 3).
   - `readRuns` then `fromRunResults` on a `canary.run/1` file gives the same
     three results.
   - `readReportFile` on a Playwright report annotated `live` gives `live`.
2. Run them. They fail: no row has the field.
3. In `rows.ts`:

   ```ts
   export interface ResultRow extends LabelRead {
     // existing fields, then
     /** Labelled live, but its test file has a mock (mock-check.ts). */
     disputed?: true;
   }
   ```

   `fromRunResults` adds `...labelFields(r)`:

   ```ts
   const labelFields = ({ ranAgainst, badLabel }: LabelRead): LabelRead => ({
     ...(ranAgainst === undefined ? {} : { ranAgainst }),
     ...(badLabel === undefined ? {} : { badLabel }),
   });
   ```

4. In `history.ts`, `rowsOf` adds `...labelOf(run.ran_against, t.ran_against)`.
   In `reports.ts`, the row adds `...labelOf(undefined, r.ran_against)`.
5. In `runs.ts`, `RunResult extends LabelRead`, and `RunFacts` gains
   `ranAgainst: unknown`, set from `isObj(run) ? run.ran_against : undefined`.
   `result` adds `...labelOf(facts.ranAgainst, r.ran_against)`.
6. Run the new file, `coverage-map-results.test.ts` and
   `coverage-map-tier0.test.ts`. All pass with no edits to the last two. Run
   `harness validate`.
7. Commit: `feat(coverage-map): read what each result ran against`

### Task 6: The reporter option

**Depends on:** 1 | **Files:** `npm/src/reporters/ingest/entry/ran-against.ts`,
`npm/src/reporters/ingest/config.ts`,
`npm/scripts/__tests__/ingest-ran-against.test.js`,
`ts/test/ran-against.test.ts`

1. Write the failing tests:

   ```js
   const test = require('node:test');
   const assert = require('node:assert/strict');
   const { reporterModule } = require('./ingest-harness.js');
   const { resolveConfig } = reporterModule;

   test('the ranAgainst option beats CANARY_RAN_AGAINST', () => {
     const env = { CANARY_RAN_AGAINST: 'live' };
     assert.equal(resolveConfig({ suite: 'web' }, env).ranAgainst, 'live');
     const both = resolveConfig({ suite: 'web', ranAgainst: 'mocked' }, env);
     assert.equal(both.ranAgainst, 'mocked');
   });

   test('a label that is not valid warns and is left out', () => {
     const cfg = resolveConfig({ suite: 'web', ranAgainst: 'staging' }, {});
     assert.equal(cfg.ranAgainst, undefined);
     assert.match(cfg.configWarnings.join(), /live, fake-backend, mocked/);
   });
   ```

   In `ts/test/ran-against.test.ts`, hold the two lists equal:

   ```ts
   it('the npm reporter has the same labels', () => {
     const src = readFileSync(
       join(ROOT, 'npm/src/reporters/ingest/entry/ran-against.ts'),
       'utf-8',
     );
     const list = /RAN_AGAINST = \[([^\]]+)\]/.exec(src)?.[1] ?? '';
     const labels = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
     expect(labels).toEqual([...RAN_AGAINST]);
   });
   ```

2. Run both. They fail.
3. Write the first half of the npm module:

   ```ts
   // Ingest reporter: what a run and each test ran against. It goes in the run
   // file only, so it is kept beside the payload and never in it. The list is a
   // copy of ts/src/core/ran-against.ts; ts/test/ran-against.test.ts holds them
   // equal.
   const RAN_AGAINST = ['live', 'fake-backend', 'mocked'] as const;
   export type RanAgainst = (typeof RAN_AGAINST)[number];

   const isRanAgainst = (v: unknown): v is RanAgainst =>
     (RAN_AGAINST as readonly unknown[]).includes(v);

   /** The run's label. One that is not valid warns and is left out. */
   export function resolveRanAgainst(
     raw: string | undefined,
     warnings: string[],
   ): RanAgainst | undefined {
     if (raw === undefined || isRanAgainst(raw)) return raw;
     warnings.push(
       `ranAgainst must be one of ${RAN_AGAINST.join(', ')} (got "${raw}"); leaving it out.`,
     );
     return undefined;
   }
   ```

4. In `config.ts`: `ranAgainst?: string` on `IngestReporterOptions` with a doc
   comment, `ranAgainst?: RanAgainst` on `ResolvedConfig`,
   `ranAgainst: ["CANARY_RAN_AGAINST"]` in `ENV_NAMES`, and
   `ranAgainst: resolveRanAgainst(opts.ranAgainst ?? read("ranAgainst"), configWarnings)`.
5. Run both. They pass. Run `harness validate`.
6. Commit: `feat(reporter): accept what a run ran against`

### Task 7: The label in the run file

**Depends on:** 6 | **Files:** `npm/src/reporters/ingest/entry/ran-against.ts`,
`npm/src/reporters/ingest/run-record.ts`, `npm/src/reporters/ingest.ts`,
`agents/skills/lib/contracts/run.v1.schema.json`,
`agents/skills/lib/contracts/records.d.mts`,
`agents/skills/test/fixtures/contracts/run.optional-fields.valid.json`,
`npm/scripts/__tests__/ingest-ran-against.test.js`

1. Add the failing tests with `runReporter`, a temp `runFile`, `scopeId` and
   `scopeEnv`. Read the file back and validate it with `validateDocument`:
   - Option `live`, one plain test, one annotated `mocked` and one annotated
     `staging`: `run.ran_against` is `live`, and the rows are absent, `mocked`
     and `null`.
   - Two tests with one title. Run `live`, one annotated `mocked`: the merged
     row is `mocked`. No run label, one annotated `live`: the row has no label.
     One annotated `staging`: the row is `null`.
   - The pushed payload is deep-equal with and without `ranAgainst` and the
     annotations' labels (compare `results` and the top-level keys).
   - Option `staging`: the file has no `run.ran_against`, the log has the
     warning, and the push still happens.
2. Run them. They fail: the file has no label.
3. Add the second half of the npm module:

   ```ts
   /** undefined: the test said nothing. null: its label was not valid. */
   type Own = RanAgainst | null | undefined;

   const weakerOf = (a: RanAgainst, b: RanAgainst): RanAgainst =>
     RAN_AGAINST.indexOf(a) >= RAN_AGAINST.indexOf(b) ? a : b;

   function ownLabel(
     annotations: ReadonlyArray<{ type: string; description?: string }>,
   ): Own {
     const said = annotations
       .filter((a) => a.type === 'ran-against')
       .map((a) => a.description);
     if (said.length === 0) return undefined;
     return said.every(isRanAgainst) ? said.reduce(weakerOf) : null;
   }

   /** Two rows with one title. With no run label, one unsaid makes both unknown. */
   function mergeOwn(a: Own, b: Own, run: RanAgainst | undefined): Own {
     if (a === null || b === null) return null;
     if (a === b) return a;
     const [x, y] = [a ?? run, b ?? run];
     return x === undefined || y === undefined ? undefined : weakerOf(x, y);
   }

   export interface RunLabels {
     run?: RanAgainst;
     byTitle: ReadonlyMap<string, Own>;
   }

   /** Each test's own label, kept until the run file is written. */
   export class TestLabels {
     private readonly byId = new Map<string, { title: string; own: Own }>();

     note(
       id: string,
       title: string,
       annotations: ReadonlyArray<{ type: string; description?: string }> = [],
     ): void {
       this.byId.set(id, { title, own: ownLabel(annotations) });
     }

     /** Keyed by the redacted title, which is what the payload's rows carry. */
     forRun(
       run: RanAgainst | undefined,
       env: NodeJS.ProcessEnv = process.env,
     ): RunLabels {
       const byTitle = new Map<string, Own>();
       for (const { title, own } of this.byId.values()) {
         const key = redactTitle(title, env);
         byTitle.set(
           key,
           byTitle.has(key) ? mergeOwn(byTitle.get(key), own, run) : own,
         );
       }
       return { ...(run ? { run } : {}), byTitle };
     }
   }
   ```

4. In `run-record.ts`, add `ranAgainst?: RunLabels` to `RunRecordContext` and a
   last optional `labels?: RunLabels` parameter to `emitRunFile`. The run gets
   `...(ctx.ranAgainst?.run ? { ran_against: ctx.ranAgainst.run } : {})`. Map
   rows with `toResult(r, ctx.ranAgainst?.byTitle.get(r.full_title))`, which
   adds `...(own === undefined ? {} : { ran_against: own })`.
5. In `ingest.ts`, add `private labels = new TestLabels();`, call
   `this.labels.note(test.id, entry.full_title, test.annotations);` after
   `this.results.set`, and pass `this.labels.forRun(this.cfg.ranAgainst)` to
   `emitRunFile`. The file is at 298 lines, so shorten the comment in
   `onTestEnd` by two lines to stay under 300.
6. In the schema, add to `run` (beside `level`) and to the result item (beside
   `features`):

   ```json
   "ran_against": {
     "$comment": "Optional: live, fake-backend or mocked. Not an enum, so a wrong label reads as unknown instead of refusing the file. On a result, null = its label was not valid.",
     "type": ["string", "null"],
     "minLength": 1
   }
   ```

   Add `ran_against?: string | null;` in both places in `records.d.mts`, and
   both fields to the optional-fields fixture.

7. Run `npm --prefix npm run test` and the `contracts-*` tests in
   `agents/skills`. All pass. Run `harness validate`.
8. Commit: `feat(reporter): write what each test ran against to the run file`

### Task 8: The mock check

**Depends on:** 2, 5 | **Files:** `ts/src/coverage-map/results/mock-check.ts`,
`ts/test/coverage-map-ran-against.test.ts`

1. Add the failing tests, calling `checkLabels(rows, read)` with a stub `read`:
   - A live row whose file has `route.fulfill` gets `disputed: true` and one
     dispute `{ file, line, pattern }`. With `route.abort` only, it doesn't.
   - Two live rows on one mocked file give one dispute, and `read` is called
     once.
   - `read` returning `null` drops the label and lists the file as unreadable.
   - A `mocked` row on a mocked file is unchanged, and `read` isn't called.
   - A live `src/test/java/ATest.java` row stays live and is listed in
     `unchecked`.
   - A `badLabel` row counts in `labelled` and its file is in `invalid`.
   - Rows with no label come back equal, with `labelled: 0`.
2. Run them. They fail because the module doesn't exist.
3. Write the module:

   ```ts
   /**
    * Check each `live` claim against its own test file (ADR 0057). Canary only
    * lowers a label: a mock in the file disputes it, and a file that cannot be
    * read leaves it unknown. Imports are not followed.
    */
   import { canFindMocks, findMock } from '../../core/mock-patterns.js';
   import type { ResultRow } from './rows.js';

   export interface LabelCheck {
     /** Rows that carried any label, valid or not, before the check. */
     labelled: number;
     /** One per file: its first mock. */
     disputes: { file: string; line: number; pattern: string }[];
     /** Files of live rows that could not be read: those rows are unknown. */
     unreadable: string[];
     /** Files of live rows in a language with no mock patterns: still live. */
     unchecked: string[];
     /** Files with a row whose label was not one of the three. */
     invalid: string[];
   }

   type Read = (rel: string) => string | null;
   type Verdict = 'live' | 'disputed' | 'unknown';

   const filesOf = (rows: readonly ResultRow[]): string[] =>
     [...new Set(rows.map((r) => r.file))].sort();

   export function checkLabels(
     rows: readonly ResultRow[],
     read: Read,
   ): { rows: ResultRow[]; labels: LabelCheck } {
     const bad = rows.filter((r) => r.badLabel);
     const labels: LabelCheck = {
       labelled: rows.filter((r) => r.ranAgainst).length + bad.length,
       disputes: [],
       unreadable: [],
       unchecked: [],
       invalid: filesOf(bad),
     };
     const live = filesOf(rows.filter((r) => r.ranAgainst === 'live'));
     const verdicts = new Map(live.map((f) => [f, checkFile(f, read, labels)]));
     return { rows: rows.map((r) => lowered(r, verdicts)), labels };
   }

   function checkFile(file: string, read: Read, out: LabelCheck): Verdict {
     if (!canFindMocks(file)) {
       out.unchecked.push(file);
       return 'live';
     }
     const source = read(file);
     if (source === null) {
       out.unreadable.push(file);
       return 'unknown';
     }
     const mock = findMock(source, file);
     if (mock === null) return 'live';
     out.disputes.push({ file, ...mock });
     return 'disputed';
   }

   function lowered(
     r: ResultRow,
     verdicts: ReadonlyMap<string, Verdict>,
   ): ResultRow {
     if (r.ranAgainst !== 'live') return r;
     const verdict = verdicts.get(r.file);
     if (verdict === 'disputed') return { ...r, disputed: true };
     if (verdict !== 'unknown') return r;
     const { ranAgainst: _dropped, ...rest } = r;
     return rest;
   }
   ```

4. Run them. They pass. Run `harness validate`.
5. Commit: `feat(coverage-map): dispute a live label when the test has a mock`

### Task 9: Count labels and live passes

**Depends on:** 8 | **Files:** `ts/src/coverage-map/grading/ran-against.ts`,
`ts/src/coverage-map/grading/cell.ts`,
`ts/test/coverage-map-ran-against.test.ts`

1. Add the failing tests for `passedLive(files, rows, window)`, 14-day window:

   | Rows on the file                                    | Passed live |
   | --------------------------------------------------- | ----------- |
   | live pass                                           | yes         |
   | live pass, then a newer mocked failure              | yes         |
   | live pass, then a newer live failure                | no          |
   | live pass and live failure at the same time         | no          |
   | live pass, then a newer live skip                   | yes         |
   | live pass before the window                         | no          |
   | live pass with no date, or dated after now          | no          |
   | disputed pass, mocked pass, fake pass, unknown pass | no          |

   And for `labelCounts`: a file with a live and a mocked row in the window
   counts once under each. Two live rows on one file count once. Skipped rows
   and rows outside the window count nowhere.

2. Run them. They fail because the module doesn't exist.
3. Export `RAN`, `latest` and `msOf` from `cell.ts`. Write the module:

   ```ts
   /**
    * What the results in a window ran against, and whether a file passed live
    * (ADR 0057). Separate from cell.ts: a label never changes a cell's state.
    */
   import type { ResultRow } from '../results/rows.js';
   import { RAN, latest, msOf } from './cell.js';

   export const LABELS = [
     'live',
     'disputed',
     'fake-backend',
     'mocked',
     'unknown',
   ] as const;
   type Label = (typeof LABELS)[number];
   export type LabelCounts = Record<Label, number>;
   type Rows = ReadonlyMap<string, readonly ResultRow[]>;

   export interface Window {
     cutoffMs: number;
     nowMs: number;
   }

   const labelIn = (r: ResultRow): Label =>
     r.disputed ? 'disputed' : (r.ranAgainst ?? 'unknown');

   export function countLabels(labels: Iterable<Label>): LabelCounts {
     const out: LabelCounts = {
       live: 0,
       disputed: 0,
       'fake-backend': 0,
       mocked: 0,
       unknown: 0,
     };
     for (const l of labels) out[l] += 1;
     return out;
   }

   /** The file's rows that ran inside the window. */
   export const ranInWindow = (
     file: string,
     rows: Rows,
     w: Window,
   ): ResultRow[] =>
     (rows.get(file) ?? []).filter((r) => {
       const ms = msOf(r);
       return (
         RAN.has(r.outcome) && ms !== null && ms >= w.cutoffMs && ms <= w.nowMs
       );
     });

   /** Test files by label; a file under two labels counts once under each. */
   export const labelCounts = (
     files: readonly string[],
     rows: Rows,
     w: Window,
   ): LabelCounts =>
     countLabels(
       files.flatMap((f) => [...new Set(ranInWindow(f, rows, w).map(labelIn))]),
     );

   /** Single results by label. */
   export const resultCounts = (rows: Iterable<ResultRow>): LabelCounts =>
     countLabels([...rows].map(labelIn));

   /**
    * True when a file's newest live run is in the window with no failure. Rows
    * outside the window can be left out first: the newest one inside it is the
    * newest there is, or there is none.
    */
   export const passedLive = (
     files: readonly string[],
     rows: Rows,
     w: Window,
   ): boolean =>
     files.some((f) => {
       const live = ranInWindow(f, rows, w).filter(
         (r) => labelIn(r) === 'live',
       );
       return live.length > 0 && latest(live).outcome === 'pass';
     });
   ```

4. Run them with `coverage-map-cell.test.ts`, unedited. Both pass. Run
   `harness validate`.
5. Commit: `feat(coverage-map): count labels and live passes`

### Task 10: Grade the map with labels

**Depends on:** 9 | **Files:** `ts/src/coverage-map/grading/types.ts`,
`ts/src/coverage-map/grading/grade-map.ts`, `ts/src/coverage-map/build.ts`,
`ts/test/coverage-map-ran-against.test.ts`,
`ts/test/coverage-map-grade-map.test.ts`, `ts/test/coverage-map-grid.test.ts`

1. Before any edit, save today's JSON for criterion 9: run
   `coverage-map report --json` on the `monorepo` fixture with the
   `monorepo-graded` manifest and report and a fixed `--now`, and commit it as
   `ts/test/fixtures/coverage-map/monorepo-graded/before-labels.json`.
2. Add the failing tests:
   - The same command now gives JSON where every key in `before-labels.json` is
     present and equal at every depth (`expect(now).toMatchObject(before)`, plus
     equal array lengths). Leave `commit` out: it is the checkout's HEAD.
   - With no labels, `headline.passedLive` is `null`.
   - `apps/web/e2e/login.spec.ts` with a live pass gives `passedLive: 1`. With
     an unknown, mocked or `fake-backend` pass it gives 0 when another row is
     labelled.
   - A live pass on a `unit` file gives `passedLive: 0`.
   - `cells.ui_e2e.ranAgainst.live` is 1 for that journey.
   - A result on a file two journeys share counts once in
     `grading.ranAgainst.inWindow`.
   - An excluded journey adds nothing to either number.
3. Run them. They fail: the fields don't exist.
4. In `types.ts`: `passedLive: number | null` on `Headline`,
   `ranAgainst: LabelCheck & { inWindow: LabelCounts }` on `Grading`,
   `labels: LabelCheck` on `GradeInputs`, and
   `graded: Record<Depth, GradedCell & { ranAgainst: LabelCounts }>` on
   `GradedRow`.
5. In `grade-map.ts`, pull `filesAt(j, depth, ctx)` and
   `windowAt(depth, inp): Window` out of `gradeDepth`, then:

   ```ts
   /** Depths that show a behavior is right against a real system. */
   const LIVE_DEPTHS: readonly Depth[] = ['api', 'ui_e2e'];

   const depthsOf = (j: JourneyRow, depths: readonly Depth[]) =>
     depths.filter((d) => applies(d, j.ui));

   const journeyPassedLive = (j: JourneyRow, ctx: Context): boolean =>
     depthsOf(j, LIVE_DEPTHS).some((d) =>
       passedLive(filesAt(j, d, ctx), ctx.rows, windowAt(d, ctx.inp)),
     );

   /** Each result once, however many journeys and depths its file is at. */
   function rowsInWindow(live: readonly JourneyRow[], ctx: Context): Set<Row> {
     const seen = new Set<Row>();
     for (const j of live)
       for (const d of depthsOf(j, DEPTHS))
         for (const f of filesAt(j, d, ctx))
           for (const r of ranInWindow(f, ctx.rows, windowAt(d, ctx.inp)))
             seen.add(r);
     return seen;
   }
   ```

   `gradeDepth` returns
   `{ ...gradeCell(...), ranAgainst: labelCounts(files, ctx.rows, w) }`.
   `headline(live, ctx)` sets `passedLive` to `null` when it abstains or when
   `ctx.inp.labels.labelled === 0`, else the count of `journeyPassedLive`.
   `grading` adds `ranAgainst`: the fields of `inp.labels`, plus
   `inWindow: resultCounts(rowsInWindow(live, ctx))`.

6. In `build.ts`, `gradeInputs` runs the check on what it collected:

   ```ts
   const collected = collectResults({/* as today */});
   const { rows, labels } = checkLabels(collected.rows, i.read);
   return { results: { ...collected, rows }, labels /* as today */ };
   ```

7. Give the helpers in the two existing test files the new required fields.
   Change no expected value except to add the new keys.
8. Run every `coverage-map-*.test.ts` and `npm --prefix ts run typecheck`. All
   pass. Run `harness validate`.
9. Commit: `feat(coverage-map): grade which journeys passed live`

### Task 11: Say it in the report

**Depends on:** 10 | **Files:** `ts/src/coverage-map/report/ran-against.ts`,
`ts/src/coverage-map/report/render.ts`,
`ts/test/coverage-map-ran-against.test.ts`,
`ts/test/coverage-map-render.test.ts`

1. Add the failing tests on the Markdown:
   - With labels it holds `2 of 12 journeys passed live`,
     `Results in the window: 40 live, 6 disputed, 120 mocked, 300 unknown`, and
     a disputed line with the file, line 14 and
     `labelled live, but uses route.fulfill`.
   - With none it holds `No result says what it ran against` and
     `--ran-against`, and doesn't match `/passed live/`.
   - It names unreadable, unchecked and invalid files when there are any, and
     has none of those lines when there aren't.
   - With no journeys it adds nothing.
2. Run them. They fail.
3. Write the module and call it in `render.ts` right after
   `...headlineLines(m.headline)`:

   ```ts
   /** What the results ran against, under the headline (ADR 0057). */
   import { md } from '../../core/md-code.js';
   import { RAN_AGAINST } from '../../core/ran-against.js';
   import { LABELS } from '../grading/ran-against.js';
   import type { GradedMap } from '../grading/types.js';

   const UNSAID = `No result says what it ran against. Label a run with \`canary history record --ran-against <${RAN_AGAINST.join('|')}>\`, or set the Playwright reporter's \`ranAgainst\` option.`;

   const fileLine = (what: string, files: readonly string[]): string[] =>
     files.length === 0
       ? []
       : [
           '',
           `${what} (${files.length}): ${files.map((f) => md(f)).join(', ')}`,
         ];

   export function ranAgainstLines(m: GradedMap): string[] {
     const { headline: h, grading } = m;
     const r = grading.ranAgainst;
     if (h.abstained) return [];
     if (h.passedLive === null) return ['', UNSAID];
     const counts = LABELS.filter((l) => r.inWindow[l] > 0)
       .map((l) => `${r.inWindow[l]} ${l}`)
       .join(', ');
     return [
       '',
       `**${h.passedLive} of ${h.journeys} journeys passed live**`,
       '',
       `Results in the window: ${counts === '' ? 'none' : counts}`,
       ...(r.disputes.length === 0 ? [] : ['', 'Disputed:', '']),
       ...r.disputes.map(
         (d) =>
           `- ${md(d.file)}:${d.line} labelled live, but uses ${md(d.pattern)}`,
       ),
       ...fileLine(
         'Labelled live, but the test file could not be read, so unknown',
         r.unreadable,
       ),
       ...fileLine(
         'Labelled live, but not checked for mocks (no patterns for this language)',
         r.unchecked,
       ),
       ...fileLine(
         `Label not one of ${RAN_AGAINST.join(', ')}, so unknown`,
         r.invalid,
       ),
     ];
   }
   ```

4. Update exact Markdown in `coverage-map-render.test.ts` for the one new line.
   Run every `coverage-map-*.test.ts`. All pass. Run `harness validate`.
5. Commit: `feat(coverage-map): report which journeys passed live`

### Task 12: Register the new modules

**Depends on:** 11 | **Files:** `harness.config.json` | **Category:**
integration

1. The spec expects the new engine modules in both `entropy.entryPoints` and
   `performance.entryPoints`. The existing `coverage-map` modules are in neither
   list, because `ts/src/cli.ts` is and it reaches them. Add the two `core`
   modules to both lists. Run the entropy check, and add a `coverage-map` module
   only if the check names it.
2. Run `harness validate`, `harness check-deps` and the entropy check from the
   repo root. All pass with no raised ceiling.
3. Commit: `chore(harness): register the ran-against modules`

### Task 13: The ADR

**Depends on:** 11 | **Files:**
`docs/knowledge/decisions/0057-what-a-result-ran-against.md`,
`docs/knowledge/decisions/README.md` | **Category:** integration

1. Write ADR 0057, "What a result ran against is a claim canary can only lower",
   with 0056's frontmatter and headings. Decision: the team states it, canary
   may dispute it and never raises it, the weaker of two wins, and it never
   changes a cell's state. It extends 0056 and supersedes nothing. Consequences:
   the three limits in the spec, and the languages with no patterns.
2. Add its README row. Run `ts/test/adr-index.test.ts`, prettier and
   markdownlint. All pass. Run `harness validate`.
3. Commit: `docs(adr): record what a result ran against as a claim`

### Task 14: The docs

**Depends on:** 11 | **Files:** `docs/guides/coverage-map.md`,
`docs/specs/canary-run-contract.md`, `docs/wiki/Ingest-Reporter.md` |
**Category:** integration

1. `coverage-map.md`: under "Results and grading", add "What a result ran
   against" with the three labels, the four ways to set one, what passed live
   means, and what gets disputed. State the three limits from the spec in full,
   plus two more: other languages aren't checked, and `history push` doesn't
   carry the label. Add the new lines to "Reading the report" and the new files
   to "Source map".
2. `canary-run-contract.md`: add `run.ran_against` and `results[].ran_against`
   to "Optional fields". Say that `null` on a result means its label wasn't
   valid.
3. `Ingest-Reporter.md`: add the option, `CANARY_RAN_AGAINST` and the
   annotation. Say it goes in the run file, not the push.
4. Run prettier and markdownlint on the three files, then `harness validate`.
5. Commit: `docs: explain what a result ran against and what the check misses`

### Task 15: Changelog

**Depends on:** 14 | **Files:** `CHANGELOG.md` | **Category:** integration

1. Under `## [Unreleased]`, `### Added`:

   ```markdown
   - **Results can say what they ran against.** Label a run `live`,
     `fake-backend` or `mocked` with `canary history record --ran-against`, the
     reporter's `ranAgainst` option or a `ran-against` annotation.
     `canary coverage-map report` then shows how many journeys passed live, and
     disputes a `live` label when the test file has a mock in it.
   ```

2. Run prettier and markdownlint, then `harness validate`.
3. Commit: `docs(changelog): add the ran-against labels`

### Task 16: Use it here

**Depends on:** 12 | **Files:** `.github/workflows/dogfood.yml` | **Category:**
integration

1. In "Run the suite and record it", add `--ran-against mocked` to the
   `history record` line. The engine suite has mocks and no live system, so
   `mocked` is the honest label.
2. Build, then run the engine suite with the JSON reporter and record it to a
   scratch store with the same label. Write a scratch manifest with two or three
   canary journeys, and run `coverage-map report` with `--config` and
   `--history`. Expect 0 passed live, no disputes, and no `live` count.
3. Record the same report again as `live` in a second scratch store. Expect a
   dispute for each engine test file that uses `vi.mock`. Open five disputed and
   five not disputed files and check each by eye.
4. If a Playwright JSON report can be made locally from the browser tests, add
   the annotation to a scratch copy and confirm it is read. If not, say so in
   the PR.
5. Fix a wrong dispute or a missed mock with a new row in task 2's test first.
   Anything outside the spec goes in the PR text.
6. Run the workflow lint and `harness validate`.
7. Commit: `ci(dogfood): label the engine suite as mocked`

### Task 17: The gates

**Depends on:** all | **Files:** none | **Category:** nfr

1. From `ts/`: `npm run build`, `npm run typecheck`, `npm run format:check`,
   `npm test`. Read each exit status on its own.
2. Run `npm --prefix npm run test` and the `agents/skills` tests.
3. Confirm
   `git diff --exit-code origin/main -- ts/test/harness-calls-contract.test.ts`
   exits 0 and that test passes (criterion 10).
4. From the repo root: `harness validate`, `harness check-deps`, and the perf,
   arch, entropy and dead-export ratchets.
5. Confirm `wc -l` is at or under 300 for every touched source file.
6. Read the full diff as a reviewer. Fix what it finds, one commit per fix.
