---
name: canary-unquarantine
description:
  The release half of quarantine. Reads the canary-katana ledger
  (.canary/quarantine.json, schema v1 or v2) and every marker a quarantine can
  take in code (test.skip / describe.skip / fixme, runtime skips, pytest
  skip/xfail, tags like @known-failure), finds the ticket each one waits on —
  following hand-offs, so a closed issue that was "Filed as UP-123" waits on
  UP-123, not on nothing — and classifies every row as candidate, blocked,
  stale, unlinked or abstained, with a printed denominator. Use when the user
  asks "can any of these quarantined tests come back", "what is still skipped
  and why", "audit the quarantine ledger", or "trial-release the candidates".
  `audit` is read-only; `trial` opens one draft PR lifting the candidates'
  markers only after an explicit --yes, and `verdict` reads that PR's CI per
  test to release passes and re-quarantine failures. `quarantine` writes a
  marker and its ledger row together, and `migrate` turns tag-style
  (@known-failure) quarantine into ledger rows without losing a ticket link.
  Never releases a test on ticket state alone. NOT a test runner and NOT a flake
  diagnosis (that is canary-flake-hunter).
cli: scripts/cli.mjs
requires: [node>=20, gh]
---

# Canary Unquarantine

> If `canary` is not on the PATH, put `npx -y -p canary-test-cli@latest` in
> front of each `canary` command here. It runs the same CLI without installing
> it.

`canary-katana` puts tests into quarantine; nothing took them out. Its own rule
— "remove the row when the test passes live" — had no step that acted on it. And
a skipped test never runs, so it can never pass live: a quarantine with no
release step is permanent by construction.

This skill is that step. `audit` answers one question per ledger row: **is the
thing this test waits on resolved?** `trial` and `verdict` then let the suite's
own CI decide whether each candidate really comes back.

It is deliberately not "is the ticket closed?". The common way a quarantine's
tracking issue closes is that the finding was filed with the team that owns the
fix — "Filed as UP-123, stays quarantined until it goes green" — and the issue
is closed because the work moved. **Closed-to-upstream is not fixed.** The audit
follows that hand-off and asks the upstream ticket instead.

## Capability

Deterministic for a given tracker state; needs the **network** (it reads issues
through `gh`, and Jira when configured); invokes no agent or model. A tracker it
cannot read is never treated as an answer: those rows **abstain**, by name, with
the reason.

## The classes

| Class       | Meaning                                                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------------------------------- |
| `candidate` | Every blocker the row waits on is resolved. Ready for a trial release — not a release.                                    |
| `blocked`   | At least one blocker is open. Its owner (assignee) is named.                                                              |
| `stale`     | A ledger row whose marker is not in the code: the test is unskipped, renamed or gone.                                     |
| `unlinked`  | A row that names no ticket anywhere — no `issue`, no reference in comment/reason/title.                                   |
| `abstain`   | A blocker's tracker could not be read. **Never reported as clear.**                                                       |
| `removed`   | A katana `removed` row for a test that really is gone: a deletion record, nothing to lift.                                |
| `unit`      | A parked Postman collection or Maestro flow (a row with `unit` and an `issue`, #1323). Actionable only past its `expiry`. |

A katana `removed` row whose test is still in the file is `stale` (a phantom
removal, #783), not `removed`.

A `unit` row has no marker in a test file: the suite was moved into a quarantine
folder (`deferred/`, `pending/`) and runs again when it is moved back. No
tracker is asked about it. A unit row with an `issue` is classed `unit`, and is
not actionable until its `expiry` has passed (a row with no `expiry` never is).
Then it is listed with the way to lift it. A unit row with no `issue` is
`unlinked`, exactly as an ordinary row would be, so it is actionable and fails
`--strict` (D8). A unit row whose `file` no longer exists in the repo is
`stale`: the suite was lifted or moved, and the row should be dropped. `trial`
lists every unit row as refused. `verdict` refuses a manifest lift whose row on
the default branch's ledger is a unit. That check, in the trust step, is the
real guard: it reads the default branch, so a forged manifest that leaves `unit`
out cannot get past it. `verdict` also refuses a lift whose manifest rows carry
`unit`, as defence in depth. Trying a unit would mean running Newman or Maestro.
Lift it by moving it out of the quarantine folder, then drop its row. Only
`collection` and `flow` count as units; a row with any other `unit` value is
classed like any other row. A ledger with no unit rows has no `unit` count in
`--json`, and its output is unchanged.

Duplicate rows (same file, test, kind and marker) are each classified and the
later ones are marked `duplicateOf`.

Markers in the code with **no** ledger row are listed separately as
**unledgered**, with any ticket their comment names — a marker with no row is
reported, never silently ignored.

## Finding the blocker

For each row, the first source that names a ticket wins:

1. the ledger's v2 `issue` field (a producer asserted it);
2. the comment block directly above the marker, plus the marker statement itself
   (`test.skip(cond, 'blocked by #12')`, `@pytest.mark.skip(reason=…)`);
3. the ledger `reason` (the commit subject katana recorded);
4. the test title.

Within one source, a reference after a blocker phrase — "quarantined against",
"parked against", "blocked by", "filed as", "tracked in" — is a blocker, and
every such reference in the first sentence that carries one is taken.
"Quarantined against #12; also blocked by UP-7" waits on both; "Quarantined
against #12. Earlier it was blocked by #9." waits on #12. With no such phrase,
every reference in the source counts.

References: `#N` (in the suite's own repository), `owner/repo#N`, GitHub issue
or pull URLs, Jira `/browse/KEY-N` URLs, and bare Jira keys. A bare key is
believed only after a blocker phrase or when its project is in `jira_projects`,
and a key that appears in the test's own title (`CASE-065 …`) is a case id,
never a ticket.

### Hand-offs

When a blocker is a **closed** GitHub issue, its body and comments are read for
a hand-off: a line that says the work was filed, raised, moved, parked,
superseded or continued somewhere, and names where. Every bare key on such a
line is believed, and a line ending in `:` takes its target from the next line
("Filed upstream:\nUP-1"). A hand-off line that names nothing this audit can
read — another tracker's URL, a key with no project — abstains rather than read
as "no hand-off".

Every hand-off comment counts, not only the newest: a later "follow-up in #30"
must not erase an earlier "Filed as UP-1", so the targets are merged, which errs
toward blocked. Comments from outside the project (GitHub `author_association`
of `NONE`, `FIRST_TIMER`, `FIRST_TIME_CONTRIBUTOR` or `CONTRIBUTOR`) are not
read for hand-offs: anyone can comment on a public issue. When the hand-off
lines route several cases to several tickets, the lines naming the row's own
case id are the ones that count; otherwise every target counts. Chains are
followed up to 3 hops (A → B → C → D); a fourth hop abstains, and so does a
cycle.

A closed issue counts as resolved only when it was closed as **completed**, and
a pull request only once **merged**. Closed as not planned, as a duplicate, for
any reason the audit does not recognise, or a pull request closed unmerged, is
not a fix: the hand-off it names is followed, and with no hand-off the row
abstains.

A closed issue whose comments cannot be read abstains: a hand-off cannot be
ruled out, and ruling it out is the whole point.

### Combining blockers

One open blocker decides the row is `blocked`. Otherwise any unreadable blocker
makes it `abstain`. Only when every blocker is resolved is it a `candidate`.

## Trackers are adapters

- **GitHub** is built in, through `gh api`. A bare `#N` is in `--github-repo`,
  else the repository `gh repo view` reports for `--repo`.
- **Jira** is enabled per project by `.canary/company.json` `jira_projects`
  (company-specific configuration, not a separate skill). Credentials come from
  the environment — `CANARY_JIRA_EMAIL` and `CANARY_JIRA_API_TOKEN` (or the
  `JIRA_*` spellings) — and the site from `CANARY_JIRA_BASE_URL` (one https URL,
  or several separated by commas). Credentials go **only** to that configured
  site: a ticket URL is used to identify the ticket, never as the host to send
  to, and a `/browse/KEY-N` link on any other origin abstains. They are passed
  to `curl` on stdin, never in argv, and curl is held to https. A Jira project
  not in `jira_projects`, no configured site, or no credentials, abstains for
  that row. A status in Jira's `done` category is resolved only when its
  resolution is a fix — `Done` or `Fixed` by default, or the list in
  company.json `jira_fixed_resolutions`. Won't Do, Duplicate, Cannot Reproduce,
  or no resolution at all, is done without being fixed and abstains. `new` and
  `indeterminate` are open.

Tag-style quarantine reads its tags from `--tags`, else company.json
`quarantine_tags`, else `@known-failure,@quarantine`. A tag counts in the title
or in Playwright's details object (`test('t', { tag: '@known-failure' }, …)`, or
an array of tags). Vitest's `it.skipIf(cond)('t', …)` and
`describe.runIf(cond)('t', …)` are read as skips.

Pytest skips are read from the test's own decorators — `@pytest.mark.skip`,
`skipif`, `xfail`, `@mark.skip` after `from pytest import mark`, and
`@unittest.skip` and its variants — and from those of every class it is in. A
comment or blank line between a decorator and its `def` does not detach it. A
module-level `pytestmark` that skips makes that file's rows abstain: this reader
cannot tell which tests it covers, so it never calls one released.

An audit that read zero test files under `--repo` abstains, whatever the ledger
says: a wrong `--repo` is not a clean suite. A ledger `file` that resolves
outside `--repo` (`../`, an absolute path, a symlink out) is never read; its row
is stale.

## Invocation

```bash
# Audit the ledger in the current repo (advisory, exit 0):
canary skills run canary-unquarantine

# Another suite, machine-readable:
canary skills run canary-unquarantine -- --repo ../suite --json

# Usage and options:
canary skills run canary-unquarantine -- --help
```

`--strict` exits `1` when something needs action (a candidate, a stale or
unlinked row, an unledgered marker) and `3` when the audit abstained — zero rows
read, or any row whose blocker could not be read (ADR 0009). A finding outranks
an abstention, as in the rest of the family, but the abstention is still
printed.

### The denominator

Every run prints, before anything else:

```text
Denominator: 36 ledger row(s) read · 19 resolved by a tracker · 14 abstained · 3 answered from the code alone (stale/unlinked/removed)
```

"Nothing to release" is only ever printed when rows were read, none abstained,
and every one is blocked on an open ticket. Zero rows read prints
`⚠ Abstained — verified zero items; this is not a pass.`

With unit rows, the label reads `(stale/unlinked/removed/unit)`, unit rows are
counted among those answered from the code alone, and `denominator` adds
`units_expired`.

`--json` carries `checked` (rows read), `abstained`, `verdict`, `denominator`,
`counts`, `rows` (each with `class`, `why`, `blockers` and the `via` chain) and
`unledgered`.

## Trial release: `trial`, then `verdict`

A candidate is released only by the suite's own CI, never by ticket state.

### `trial`

```bash
# Show what would be lifted (writes nothing):
canary skills run canary-unquarantine -- trial

# The one confirm -- opens ONE draft PR lifting every candidate's marker:
canary skills run canary-unquarantine -- trial --yes
```

Without `--yes` the trial prints its plan and writes nothing. An agent running
this skill shows the user that plan and asks before passing `--yes`. That is the
single confirm.

With `--yes`:

1. A throwaway `git worktree` is created at `HEAD` on a new branch (`--branch`,
   default `canary/unquarantine-trial-<date>-<sha>`). The user's checkout is
   never switched, stashed or dirtied.
2. Each selected marker is lifted by a checked text edit:
   - `test.skip(`, `test.describe.skip(`, `it.skip(` and `test.fixme(` become
     the same call without `.skip` or `.fixme`;
   - `xit(`, `xtest(` and `xdescribe(` become `it(`, `test(` and `describe(`;
   - `it.skipIf(cond)(` and `describe.runIf(cond)(` become `it(` and
     `describe(`;
   - pytest `skip`, `skipif` and `xfail` decorators (and `@mark.…`,
     `@unittest.skip…`) are removed, every line of a wrapped one included;
   - a quarantine tag is removed from the title;
   - an `eslint-disable-next-line` directive that only permitted the skip goes
     with the skip.

   If the line no longer looks like the marker the audit saw, that test is not
   lifted. A runtime guard is never lifted either: it skips on a condition and
   lifts itself when the condition clears. A method skipped only through its
   class, and a tag in a Playwright details object, are refused with the reason:
   lifting them safely needs a person. A test file that is not UTF-8 text (an
   encrypted or binary one, or a Latin-1 comment) is refused the same way: the
   lift reads and writes the file as UTF-8, so its other bytes would change. A
   parameterised test (`it.skip.each(…)('adds %s')`) is found and audited, but
   not lifted: a run reports each case under its own title (`adds 1`), so a
   trial could not match the results to the row. Lift it by hand. Duplicate
   ledger rows lift one marker once.

3. The branch is pushed and `gh pr create --draft` opens the PR (`--pr-base` to
   choose its base). The trial's plan travels in the PR body as an HTML comment,
   so `verdict` needs only the PR number. The body's lift and refusal lines are
   Markdown-escaped, with every `@`, `#`, link and URL defanged, and each file
   name sits in a code span no backtick in it can close, so a test title cannot
   mention anyone or close an issue when the trial merges (#1962).

Candidates are always selected. `--include-abstained` also selects rows whose
tracker could not be read. Use it when the upstream tracker is out of reach but
the suite's CI is not: the trial run is the arbiter either way.

### `verdict`

```bash
# Read the trial PR's CI per test (writes nothing):
canary skills run canary-unquarantine -- verdict --pr 77 --artifact playwright-report-json

# Apply it: rewrite the trial PR and tell failing tickets:
canary skills run canary-unquarantine -- verdict --pr 77 --artifact playwright-report-json --apply
```

Results come from the newest **completed** CI run on the trial commit, through
`--artifact` (downloaded with `gh run download`). `--results PATH` takes a local
file or directory instead. Both read a Playwright JSON report or JUnit XML. A
lifted describe is judged on every case under it. A JUnit case carrying a retry
record (surefire `<flakyFailure>`/`<flakyError>`, pytest-rerunfailures
`<rerun>`) is flaky, not a pass. A lifted test is matched in the run by its
title as a whole segment; a case whose title only contains it can keep the row
quarantined (fail, flaky, skipped) but never release it, so a passing look-alike
such as `adds item twice` for `adds item` reads as missing.

| Outcome in the run      | `--apply` does                                                                                                                                                                                                                                                                                                                                            |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| pass (every case)       | the marker stays lifted; every ledger row for it is dropped                                                                                                                                                                                                                                                                                               |
| fail                    | the marker is restored. When the blocker is a ticket the row names on the default branch, the rows' `issue` is re-pointed at it and it gets a comment saying the test still fails (GitHub through `gh`, Jira when configured, otherwise listed for a person). A hand-off leaf gets neither: its note is listed for a person, and the row keeps its ticket |
| flaky (passed on retry) | the marker is restored and the test is listed for `canary-flake-hunter`. Dispatch that agent for each one; a retry pass is not a fix                                                                                                                                                                                                                      |
| missing / still skipped | the marker is restored and nothing else changes. A test the run never reached proved nothing                                                                                                                                                                                                                                                              |

Every touched file is rebuilt from the trial's base commit plus only the lifts
that passed. A restored marker comes back byte for byte, however many lifts
share its file. The rewrite is one commit pushed to the trial branch. A person
reviews and merges it.

The trial manifest lives in the PR body, so anyone who can edit the PR can
change it. Before anything is written, every path it names (the lifted files and
the ledger) must resolve, symlinks included, strictly inside the trial worktree,
must not be or pass through a symlink at all (each segment is `lstat`ed from the
worktree root down, #1562), and its `base` must be a commit id. Any of these
refuses the whole `--apply`: it exits non-zero and writes, pushes and comments
nothing.

`--apply` then checks the manifest against the tip of the default branch's
`refs/heads` ref on origin, not any local state or a tag of that name. The
ledger path is `--ledger` or the default, and the manifest must name the same
one. Each passing or failing lift's rows must be on that ledger and be its own:
the same test, or rows that locate to the same marker.

For a failing test's last blocker:

| The blocker                                                       | `--apply` does                                                |
| ----------------------------------------------------------------- | ------------------------------------------------------------- |
| is a ticket the row names (same sources as "Finding the blocker") | tells that ticket and re-points the row, from the trusted ref |
| is not named, but its recorded chain starts at a ticket that is   | lists the note for a person: no comment, no re-point          |
| is not named, and no such chain is recorded                       | refuses the whole `--apply`, like an escaping path            |

A hand-off leaf can only be confirmed by reading the tracker, which the verdict
does not do, so a chain is a claim and never earns a write. The next audit walks
the chain again from the row's own ticket. Two things follow:

- A trial opened against another branch (`--pr-base`) is refused if its row is
  only on that branch. Merge the row to the default branch first.
- A trial opened before chains were recorded is refused if a failing test's
  blocker was handed off. Open a new trial.

`verdict` reads only a trial whose head branch is in this repository. A
cross-repository head, or one `gh` does not report on, is refused before
anything is fetched. A ticket note and the verdict report (text and `--json`)
quote the test title and file as one line of plain text, capped at 200
characters each, so a longer title reads truncated in `flake_hunter` too. The
same rewrite turns control and line-break characters into spaces, drops
invisible format characters, and turns a backtick into `'`, so a consumer of
`--json` that matches a title must match it rewritten (`` adds `x` `` reads
`adds 'x'`). Every note that was not posted (a hand-off leaf, an unrecognised
ticket, a Jira ticket that could not be told, or a GitHub ticket whose
`gh issue comment` failed) is printed in full under its `NOT told` line, in the
plain report as well as under `--json`: a second `--apply` cannot list it again.
A failed `gh` call's `NOT told` line carries `gh`'s error as its reason, as one
line of plain text. A GitHub note is Markdown with the title and file in code
spans; a Jira note is Jira markup with each inside `{noformat}`, so no link,
image, mention or macro in a title renders there (#1962).

`--apply` also refuses, before anything is written:

- **A lift that appears twice**, or a failing lift with no blocker.
- **A head that is the default branch.**

**Your git programs are off for this one automated commit.** The settle works in
a tree the PR's editor wrote, and a program run there, or one that reads from
there, would run on this machine with your credentials. So every git call has
file-based hooks (whatever `core.hooksPath` says), config-defined hooks, filter
drivers, `core.fsmonitor`, commit signing and submodule recursion switched off.
The settle commit is therefore unsigned and unchecked by your hooks; a person
reviews it. That is a list of the programs known to run on this path, not a
guarantee: a later git can add another. A filter or hook named only by an
`includeIf` that matches the worktree stays on. A partial clone is refused,
because it could fetch from inside the tree; use a full clone. A path with a
segment spelled `.git` is refused too, and so is a manifest path that is or
passes through a symlink (#1562). That is a stopgap, not the redesign: the
settle still writes through the trial tree, so only run `--apply` on a trial you
trust until #1560 closes this. With filters off, files are rebuilt from their
stored blobs, so a pointer file goes back unchanged. A ledger stored encrypted,
or an encrypted test file on a passing lift, can't be read and the settle stops.
A test file that is not UTF-8 text at `base` (an encrypted or binary one) is
refused whatever its lift's outcome, before anything is pushed: it could not be
restored byte for byte. The push runs from your own repository, so
`credential.helper` and `core.sshCommand` work as usual and a relative one
resolves there.

What this check does not establish:

- **The run's results are editor-influenced**: that run executes the editor's
  branch. A failing lift for a row the trial never lifted can still tell the
  ticket that row names, and the note says "Its blocker was read as resolved"
  even if that ticket is open. Each such row can produce one comment.
- **Jira projects and tags come from what is checked out.** Running from the
  trial branch lets its editor set the Jira allow-list and which bare keys count
  as tickets. Run `--apply` from a checkout you trust, or pass `--company`.
- **The default branch's name comes from `gh`'s resolved repository, and the
  fetch is from `origin`.** In an upstream-and-fork clone, the trust source can
  be your fork.

`verdict` abstains (`--strict` exit `3`) when there is no per-test result. That
covers four cases: no `--results` or `--artifact`, CI not finished, no such
artifact, or a document with no test cases. It never falls back to the run's
overall conclusion. `--strict` exits `1` when a lifted test failed or was flaky.

### Restore the gates the quarantine moved

If quarantining the test loosened a gate, such as a coverage baseline or a skip
limit, restore the old value in the **same PR** that turns the test back on. The
tracking issue and the quarantine PR record it. `verdict` does not do this, so
add it to the trial PR after `--apply`, before the merge. If the gate cannot
return to its old value, say why in the PR.

A release is finished when the test passes and the old values are back.

## The producer side: `quarantine` and `migrate`

A marker with no ledger row is a skip nobody can chase. A row with no marker is
stale: it claims a quarantine the code no longer has. So nothing here writes one
without the other.

### `quarantine`: switch one test off

```bash
canary skills run canary-unquarantine -- quarantine \
  --file tests/api/stock.spec.ts --test 'an order reserves stock' \
  --cause product-defect --issue https://github.com/acme/suite/issues/7
```

This writes the marker and a caused ledger row together, or writes neither: the
marker goes in first, and if the ledger cannot be written the test file is
restored byte for byte. `--file` must resolve (symlinks included) to a file
inside `--repo`; a `../` path, an absolute path elsewhere or a symlink out of
the repo is refused, and the row records the repo-relative path.

The marker is `.skip` on the declaration: `test`, `it`, `describe` and
`test.describe` are handled. A pytest test gets a `@pytest.mark.skip(reason=…)`
decorator instead. With `--as-tag`, the first quarantine tag is added to the
title, for suites that quarantine by tag. A comment above the marker names the
ticket and the cause.

The row records the marker the way katana does (`describe.skip` for a
`test.describe.skip`), with `cause`, `issue` and `expiry`.

The command refuses, and touches nothing, in these cases:

- `--cause` is not one of katana's causes;
- `--issue` is missing for `product-defect`, `blocked-data` or
  `pending-feature`;
- the test is not in the file, or is already switched off;
- the ledger is corrupt.

#### Adjust the gates the skip moves

A skipped test still counts against gates such as a coverage baseline or a skip
limit. The command does not check them, so before you push:

1. Run every gate the skipped test can move.
2. If one goes red, adjust it in the **same PR** as the quarantine, and no
   further than the skip requires.
3. State the old value, the new value and why in the PR. Loosening a gate is a
   person's decision, so get their approval first.
4. Add a step to the tracking issue to restore the old value on release.

### `migrate`: one-shot, markers to rows

```bash
# Show the rows the unledgered markers would become (writes nothing):
canary skills run canary-unquarantine -- migrate

# Append them:
canary skills run canary-unquarantine -- migrate --yes
```

For a suite that quarantines by tag (`@known-failure` plus a ticket URL in the
comment above) or by bare skip, `migrate` turns every unledgered marker into a
ledger row. It is offline and asks no tracker.

**No ticket link is lost.** Every reference in the comment above the marker is
kept exactly as written: a URL stays a URL. The first reference becomes the
row's `issue`, and the rest go into its `reason`.

A tag row records the title without its tag, so the row still matches the test
after a trial removes the tag.

A marker that names no ticket becomes a row anyway. The audit then shows it as
`unlinked`, where before it was invisible.

Re-running finds nothing left to migrate, so no row is written twice. A suite
with no test files abstains rather than reporting "nothing to migrate".

`canary-ci-ready` reads these classes for its flakiness check. A row that is
`unlinked` or `stale` is a quarantine nobody can release.

## Fidelity limits

- **Titles are matched as text.** Exact first, then containment, the same rule
  the ledger's consumers use. A title assembled at run time is not found, and
  its row reads `stale`.
- **The comment is the block directly above the marker.** A blocker named only
  in a describe's docblock further up is not read; the row falls back to its
  `reason`.
- **Hand-off lines are read by verb.** A closing comment that moves work in
  words the patterns do not cover ("see the new issue") reads as no hand-off, so
  the row can show as a `candidate` when it is not one. That is why a candidate
  goes to a trial run and is never released on this audit alone.
