# Plan: QA site showcase, phase 3 — project shapes and the reporting standard

Issue: [#1151](https://github.com/bop-clocktower/canary/issues/1151) · Spec:
[proposal.md](../proposal.md), phase 3 · Date: 2026-12-19 · Criteria 25–27 · one
pull request

## Goal

Every panel is tested against every kind of project, and a page says what its
project does and does not report.

## Planning decisions

| #   | Decision                                                                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1  | Shapes are generated, pure ESM with no node import, so a browser test can load them. `unit-only` has 3,000 tests, which is too big for a checked-in fixture. |
| P2  | Shapes are exported from the npm package as `./project-shapes`. Without an `exports` entry a consumer could not import them.                                 |
| P3  | The standard's states come from one pure function, `standard.js`, which the picker reuses in phase 5. Its keys are tested equal to the schema's enum.        |
| P4  | A test in a run carried without results counts as having said nothing. It ran, so leaving it out would overstate what is reported.                           |
| P5  | An empty `suites` list is "not reported": it gives a page no suite to miss, the rule pipeline health already uses.                                           |
| P6  | The panel goes last, where the spec's page order ends. Reordering the rest is phase 4.                                                                       |

## Tasks

1. Shapes: seven, valid, deterministic, each with the trait that defines it.
2. `standard.js` and `<canary-reporting>`: four states per item (criterion 27).
3. The panel × shape test, with planted bad panels that it must name (criterion
   25), and the rename test (criterion 26).
4. ADR 0053, exports, entry points, docs.
