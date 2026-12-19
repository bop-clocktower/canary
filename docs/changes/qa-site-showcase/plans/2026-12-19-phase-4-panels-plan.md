# Plan: QA site showcase, phase 4 — attention, feature matrix and tag groups

Issue: [#1151](https://github.com/bop-clocktower/canary/issues/1151) · Spec:
[proposal.md](../proposal.md), phase 4 · Date: 2026-12-19 · Criteria 10–16 · one
pull request

## Goal

The page answers the two questions people open a QA dashboard for: what should I
worry about, and which features are tested at what level.

## Planning decisions

| #   | Decision                                                                                                                                                          |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | One module, `suites.js`, decides whether a suite's latest run counts. Summary, attention, matrix and tag groups all ask it, so they cannot disagree.              |
| P2  | A suite whose every test was skipped measured nothing, the rule pass rate already uses. It is left out of counts and named.                                       |
| P3  | An undated or future-dated latest run is listed with the dark suites. The spec's table has no row for it, and leaving it out would hide it.                       |
| P4  | A partial run that already has failed tests says how many. Its state alone would hide them.                                                                       |
| P5  | A `ci_url` becomes a link only when it starts with `http://` or `https://`. The page does not re-validate its feed, so a copied one could carry a script address. |
| P6  | Each panel element gets an `id` equal to its tag, which is what an attention item links to.                                                                       |
| P7  | The failures panel lists the failed tests under the area table. It had no test rows for a description to appear on.                                               |
| P8  | Styles moved out of `panel.js` into `styles.js`, to stay under the file-length limit.                                                                             |

After review:

- A run that reports `passed` over failed tests is listed as failed. The
  contract does not tie a run's status to its totals.
- The panel says which of its questions the feed gave no answer to: no declared
  suites, no per-test results, no quality measures. Without that, a minimal
  project's page read as "nothing needs attention".
- Every item carries its scope, and a sharded run links to the shard that
  failed.

## Tasks

1. `suites.js`, `lists.js`, `tally.js`; existing panels moved onto them.
2. `attention.js` and its panel (criteria 10, 11).
3. Feature matrix (criteria 12, 13, 14) and tag groups (criterion 14).
4. Ten-row limit on every row list (criterion 15); expiry and descriptions.
5. Page order, panel ids, docs. Criterion 16 stays covered by the review tests.
