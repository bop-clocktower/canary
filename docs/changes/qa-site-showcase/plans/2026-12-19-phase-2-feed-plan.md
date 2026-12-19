# Plan: QA site showcase, phase 2 — feed config, tags and expiry

Issue: [#1151](https://github.com/bop-clocktower/canary/issues/1151) · Spec:
[proposal.md](../proposal.md), phase 2 · Date: 2026-12-19 · Criteria 7–9 · one
pull request

## Goal

`canary-starling` fills the optional feed fields phase 1 defined, from
`canary-site.config.json`, the history store and the quarantine ledger. Every
existing config builds the feed it built before, plus explicit `null`s.

## Planning decisions

| #   | Decision                                                                                                                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | Config parsing moves out of `feed.mjs` into `config.mjs`. A wrong value is an error that names the config key, not a validator path the author never wrote.   |
| P2  | The glob rules are a copy of the reporter's, because a shipped skill cannot import the npm package's TypeScript. A parity test fails if the two ever differ.  |
| P3  | `{a,b}` and `[ab]` globs, which the reporter warns about, are refused here: the spec makes an invalid map an error, and such a glob can only match literally. |
| P4  | Undeclared lists are written as `null`, like `suites`, so a reader sees "none declared" rather than a missing key.                                            |
| P5  | A history tag loses one leading `@`, the form the reporter sends. Otherwise `@case:ABC-1` and `case:ABC-1` would be two groups.                               |
| P6  | `featureMap` is applied after runs are selected, so it only touches results the feed carries.                                                                 |

## Tasks

1. `config.mjs`: suites with a level, `features`, `featureMap`, `tagGroups`,
   `notApplicable`; refusals name the key.
2. `fillFeatures`: first match wins, never changes a result that has a
   `features` key, including `[]` (criterion 7).
3. `runs.mjs`: history tags reach the feed (criterion 8).
4. `register.mjs`: `expires_on`, and a note for an unreadable one (criterion 9).
5. Docs: `SKILL.md`, the site feed contract, `CHANGELOG.md`.
