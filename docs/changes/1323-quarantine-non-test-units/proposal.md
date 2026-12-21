# Quarantine for suites that aren't test files (#1323)

## Problem

Katana's ledger and every skip detector assume a test is a function in a test
file. Some suites are not:

- **Postman/Newman collections** (JSON). A consumer quarantines one by moving it
  into a `deferred/` or `pending/` folder. The runner never sees it, so the skip
  is invisible to every report.
- **Maestro flows** (YAML), quarantined the same way.
- **Data-driven flows**, where one test file runs a manifest of flows and a
  `quarantine` field on a flow makes the runner skip it.

Today such a unit has no ledger row, `canary-katana --check` cannot see it, and
a hand-written row breaks the readers: `canary-unquarantine audit` classes it
`stale` and exits 1, and the ingest publish lists it as unmatched.

## Decisions

Approved by the maintainer on 2026-12-21.

| #   | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Why                                                                                                                                                                                                                             |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | A ledger row gains one optional field, `unit`: `collection` or `flow`. Its `test` holds the unit's name. `kind` keeps its meaning (`removed`/`skipped`), and the issue goes in `issue`.                                                                                                                                                                                                                                                                                                                                                                                                                                             | The issue's sketch reused `kind` and `ticket`. Four readers branch on `kind`, and four that parse the ledger themselves never see `ticket`. With the name in `test`, starling, manhunter and the supersede rule work unchanged. |
| D2  | `canary-katana --check` finds units under a quarantine folder: any path segment named `deferred` or `pending` (configurable). A Postman collection is JSON whose `info.schema` names getpostman.com or that has `info._postman_id`; a Maestro flow is YAML with a top-level `appId`. An unledgered unit fails the check, and `--record` writes its row.                                                                                                                                                                                                                                                                             | Sniffing the content keeps fixture folders named `pending/` out.                                                                                                                                                                |
| D3  | A data-driven manifest's own `quarantine` field is not read. Its flows take a hand-written row with `unit: "flow"`, and the docs tell runners to report a quarantined flow as a visible skip, never to drop it.                                                                                                                                                                                                                                                                                                                                                                                                                     | Every consumer's manifest has its own format.                                                                                                                                                                                   |
| D4  | In the ingest publish, a row with a `unit` matches a result whose full title ends with its `test`, whatever the result's file. A unit row that matches nothing is reported as "quarantined, not run", apart from the unmatched rows.                                                                                                                                                                                                                                                                                                                                                                                                | Newman and Maestro results carry the JUnit report's path as their file, and a unit in a quarantine folder never runs.                                                                                                           |
| D5  | `canary-unquarantine audit` gives unit rows their own class: listed, never `stale`, and actionable only once past `expiry`. `trial` and `verdict` refuse a unit row and say to lift it by moving it out of the quarantine folder. `canary-ci-ready` follows the audit.                                                                                                                                                                                                                                                                                                                                                              | Trying a unit would mean running Newman or Maestro.                                                                                                                                                                             |
| D6  | Released as v10.2.0, a minor: every change is additive.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | A ledger without `unit` reads exactly as before.                                                                                                                                                                                |
| D7  | Hardening from the security review, 2026-12-21. (a) Only `collection` and `flow` make a row a unit; any other `unit` (a typo, `''`) is an ordinary row in katana's reader, the audit and the ingest publish alike, with the list kept once per package. (b) A unit row that tags more than one result is listed in the summary with its count; D4's matching is unchanged. (c) An unmatched unit row is "quarantined, not run" only while its `file` is on disk under the ledger's checkout (the nearest directory above it with a `.git`); a missing file, or no checkout to resolve, keeps it unmatched, and the second says why. | A typo must not drop the file check; an over-broad name must be visible; a stale row whose file is gone must not read as parked.                                                                                                |
| D8  | Review fixes, 2026-12-21 (a maintainer-level decision, narrowing D5). In `canary-unquarantine audit`, a unit row with no `issue` is `unlinked`, exactly as an ordinary row would be: actionable, and it fails `--strict`. A unit row whose `file` no longer exists (resolved from the repo root, as the audit resolves every file) is `stale`. Only a unit row with an `issue` and its file on disk is classed `unit`, actionable once past `expiry`.                                                                                                                                                                               | A parked suite nobody linked to an issue is the same untracked debt as an unlinked skip; a row for a suite that was lifted or moved is lingering, not parked.                                                                   |

## The unit's name

The Postman collection's `info.name`, the Maestro flow's `name` from its config
section, or else the file name with `.postman_collection.json`, `.json`, `.yaml`
or `.yml` removed.

## Criteria

1. A row with `unit` round-trips through katana's ledger: read, appended and
   rewritten with `unit` kept, and two units in one file stay apart.
2. `--check` fails on an unledgered collection or flow under `deferred/` or
   `pending/`, naming the file and the unit, and passes once the row exists. The
   same file outside a quarantine folder, and a non-unit JSON or YAML file
   inside one, are ignored. The units scanned count toward the check's
   denominator.
3. `--check --record` writes `unit`, `test`, `file`, `kind: "skipped"` and a
   marker naming the folder.
4. The quarantine folders can be changed, and the change is documented.
5. `canary-unquarantine audit` lists a unit row in its own class and does not
   exit 1 for it; an expired unit row is actionable. `trial` and `verdict` on a
   unit row refuse with the lift-by-moving message.
6. The ingest publish tags a result whose title ends with a unit row's `test`,
   in any file, and reports an unmatched unit row as "quarantined, not run".
7. Starling's register, the site's register panel and manhunter's tally show a
   unit row by its name.
8. A ledger with no `unit` rows behaves exactly as before, in every reader.

## Not in scope

- Recording a `git mv` into a quarantine folder in katana's diff mode. `--check`
  already fails CI for an unledgered unit. Filed as a follow-up.
- Reading data-driven manifests (D3).
- Running Newman or Maestro to try a unit (D5).
- Walking the tree once for test files and parked units together. `--check`
  walks it twice; merging the walks is a refactor with no change in output.
- Making the supersede rule look at `unit`. It works on the (`test`, `file`)
  pair, which already tells a unit row from a skip in the same file.

## Documentation

- canary-katana `SKILL.md`: "The ledger" and "Check mode".
- canary-unquarantine `SKILL.md` and canary-ci-ready `SKILL.md`. The latter
  still says no tool writes a quarantine ledger, which is out of date.
- `docs/wiki/Ingest-Reporter.md`: unit matching, and the runner guidance from
  D3.
- `CHANGELOG.md`, and the #1323 row in `docs/roadmap.md`.
