---
project: canary
created: 2026-07-19
---

# PR Guardian — operator guide

`canary-pr-guardian` is a per-change test-quality loop. On every pull request
(and, optionally, at pre-commit) it scopes the diff, decides whether the
new/changed code is tested, and posts ranked, **fidelity-labeled** findings —
then, where an agent runtime exists, authors the missing tests. It is the
PR-scoped, write-capable sibling of the on-demand `canary-test-pipeline`.

Its defining property is **graceful degradation**: the deterministic core
(diff-coverage → comment) runs on stock CI with no agent, no secret, and no
write token, so the baseline value — findings on every PR — is guaranteed.
LLM-driven audit and authoring are additive tiers that engage only where a
runtime lives. See ADR 0007 (capability boundary) and ADR 0008 (ownership) for
the design rationale.

## Quick setup

Add this as `.github/workflows/guardian.yml`. Replace the two `npm` lines with
your own install and test commands. The tests must write an lcov report, which
Vitest does with `--coverage.reporter=lcov`. If yours isn't at
`coverage/lcov.info`, change that path in both places:

```yaml
name: PR Guardian
on: pull_request
permissions:
  contents: read
  pull-requests: write
jobs:
  guardian:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: actions/setup-node@v7
        with:
          node-version: 22
      - run: npm ci
      - run: npm test -- --coverage
      - name: Stop if there is no coverage report
        run: test -s coverage/lcov.info
      - name: Check the pull request
        env:
          GITHUB_TOKEN: ${{ github.token }}
        run: |
          code=0
          npx -y -p canary-test-cli@12 canary guardian pr-check \
            --coverage coverage/lcov.info --post-comment || code=$?
          if [ "$code" -eq 3 ]; then
            echo "::warning::PR Guardian checked nothing. This is not a pass."
            exit 0
          fi
          exit "$code"
```

Findings go in one comment on the pull request and don't block it, unless you
set the gate to `hard`. On a pull request from a fork the token can't comment,
so they are printed in the job's log. Exit 3 means nothing was checked, for
example when only docs changed. [PR check](#pr-check) has the details.

The tests are the pull request's own code, and they run in a job that can write
comments. If you don't trust everyone who can push a branch, run them in a
separate job and pass the report on as an artifact.

## What it does

- **Scopes the diff** (`git diff`), filtering out non-source paths via
  `skipGlobs` (docs, lockfiles, build output, generated command artifacts).
- **Resolves coverage** at the highest available fidelity per changed unit (see
  [Fidelity labels](#fidelity-labels)).
- **Renders findings** ranked by severity onto a sticky PR comment (upsert by
  marker `<!-- canary-pr-guardian -->`, so re-runs replace rather than stack).
  The marker counts only on a comment guardian's own identity wrote; see
  [Sticky-comment identity](#sticky-comment-identity).
- **Saves its findings** (`--emit-analysis`) to `.canary/analyses/`, or to
  `.harness/analyses/` in a harness repo, where the harness gate flow picks them
  up. A harness repo is one with a `.harness/` folder or a
  `harness.config.json`.
- **Authors tests** at the desk (in-session / pre-commit) when a runtime exists.
- **Flags weak added tests** — an added test that defines a test function but
  asserts nothing gets an **advisory** `weak-test` finding. It is **never
  gating**, even under `gate: hard` — it surfaces the gap, never blocks the
  merge. Disable by setting `canary.guardian.pr.weakTests` to `false`.

  Advisory does not mean it counts as a check, though ([#1305]). A test-only
  diff checks no source unit, so it **abstains** (exit 3, `abstained: true`)
  under either gate — and it still abstains when the added test is weak. The
  weak-test findings stay on every surface, under the headline
  `abstained: no source unit checked (only added tests were judged)`. Before
  #1305 the weak finding lifted that run to exit 0, so a worse test turned an
  abstention into a pass.

  The signal is tuned for precision over recall (it should not nag on correct
  tests): snapshot/table-driven tests and the common assertion styles (`expect`,
  `assert`, chai `.should`, `pytest.raises`, `assert_*` helpers in Python and
  `expect*` helpers in JS/TS) all count as asserting, and a rename that adds
  only a signature line is ignored. The `expect*` half is [#738] — a Playwright
  suite that routes its checks through `expectRouteTestId(...)`, the pattern
  Playwright's own docs recommend, had every added spec flagged; the pytest side
  had recognised the same convention under its own spelling since day one.

  The span it scores is the **enclosing test block** of each changed line, not
  the changed hunk ([#747]). Scoring the added lines alone reported every
  arrange/act-only edit as assertion-free, because a test's setup is edited far
  more often than its `expect` — the assertion sat one line past the last `+`
  line, as a context line. The block is resolved from the diff's own context
  lines by walking up to the nearest `it`/`test`/`def test_` declaration and
  down to the end of that block; a `describe` group does not count, so an empty
  test beside an asserting sibling is still caught. A changed line whose
  enclosing test **cannot** be resolved — a Playwright `setup(...)` fixture, a
  bare helper — is abstained on rather than reported.

  Known limits — the span is bounded by what the diff shows, so an assertion
  further down a block than the diff's context window may be missed; and a test
  whose only check is a custom helper named on neither convention (e.g.
  `verify_response(resp)`) may be flagged. Since the finding is advisory, the
  escape hatch is the `weakTests` toggle.

## Surfaces and how to enable them

Configuration lives in `canary.config.json` at the root of your repo. Commit it,
so CI reads the same settings you do. Each surface toggles independently; a
malformed file warns loudly (never silently defaults).

```json
{
  "guardian": {
    "pr": { "enabled": true, "tier": 0, "gate": "soft" },
    "preCommit": { "enabled": false, "authorTests": true, "gate": "soft" },
    "coveragePaths": ["coverage.xml", "coverage/lcov.info"],
    "skipGlobs": ["docs/**", "**/*.md"]
  }
}
```

If your repo uses harness, you can keep the same block in `harness.config.json`
under `canary.guardian`. When both files exist, only `canary.config.json` is
read. Elsewhere in this guide, `canary.guardian.pr.gate` means
`guardian.pr.gate` in `canary.config.json`. `--config <path>` picks a file by
hand.

Three different exclusion knobs, easily confused:

| Key                   | Scope                   | Effect                                                                                                                                                |
| --------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `skipGlobs`           | the whole gate          | The path is dropped before any tier runs — no finding at any fidelity.                                                                                |
| `pr.heuristicExclude` | the heuristic tier only | The path is still scored; only an **uncovered heuristic** verdict is suppressed. A coverage- or graph-verified finding on that same path still fires. |
| `coverageExempt`      | the coverage tier only  | The path has no coverage instrumentation. It leaves the coverage denominator, is still judged at graph/heuristic, and the skip is always disclosed.   |

`coverageExempt` (ADR 0024) takes bare globs or `{ "glob", "reason" }` entries.
A PR whose source files are all exempt reports
`⚠️ coverage skipped: N files coverage-exempt (<globs>)`, never a pass; a mixed
PR lists `- N files: skipped as coverage-exempt (<globs>)` under its verdict.
Each entry is a recorded gap: instrument the tree, then delete the entry.

Reach for `heuristicExclude` when a path _can_ carry real coverage evidence but
the naming heuristic would only guess (generated clients, ambient `.d.ts`,
`.d.mts` and `.d.cts` declarations). Reach for `skipGlobs` when the path should
never be judged at all.

Both follow the same present-vs-absent contract: omit the key to keep the
built-in default, or supply an explicit list — including `[]`, which means
"nothing" rather than "use the default".

Underneath `heuristicExclude` sits a built-in **source floor** that is not
configurable: only files with a programming-language extension are heuristic
source. Data, config, markup, and style are outside it, and since [#933] so is
shell (`.sh`, `.bash`, `.zsh`, `.ps1`, `.psm1`). Ops and seed scripts drew "no
test file references" findings that could never be satisfied. A coverage- or
graph-verified finding on a shell file still fires.

[#933]: https://github.com/bop-clocktower/canary/issues/933

There are also two suppressions that are **not** configurable, because no repo
should want them off.

The first (#565): a file that is _test support by name_ — a pytest `conftest`
(`conftest.py`, `conftest_otel.py`), or a module with a `fixture` / `fixtures`
basename component (`playwright-fixture.ts`, `fixture_helpers.py`,
`user.fixtures.ts`) — is dropped before any tier runs, alongside test paths
themselves. Such a file _is_ the setup the tests run inside, so "write a test
covering it" inverts the relationship the gate exists to check, at every
fidelity. Matching is on `-`/`_`/`.`-separated basename components, so
`conftestimonial.py` and `prefixtures.ts` are ordinary source and still judged.

The second (#562): a **type-only module** — a TypeScript file whose every
top-level statement is erased at compile time (interfaces, type aliases, type
imports). An interface has no runtime existence, so no test can execute its
lines; lcov reports them all uncovered, accurately, and the resulting finding is
still unsatisfiable. Note this is the one class `heuristicExclude` cannot help
with: the verdict arrives `coverage-verified`, on real evidence, so the
heuristic-tier knob never applies.

A third distinction is per-**line** rather than per-file ([#655]). A changed
line with no record in the coverage report is **not coverable** — a comment, an
import, a `type`/`interface` declaration, a blank line, a closing brace — and is
counted by neither side of the ratio, because lcov and Cobertura both enumerate
every line they instrumented. Scoring absence as a miss made a wholly-new,
fully-tested file report as almost entirely uncovered, since every line of a new
file is a changed line: the finding's size came out as exactly
`file length − instrumented lines`. If no changed line in a unit is coverable,
the report has nothing to say about it and the guardian abstains for that unit,
falling through to the graph or heuristic tier rather than inventing either a
pass or a finding.

"No record" is not the same as "not executable" for a statement that spans lines
([#1314]). lcov (v8 and istanbul alike) and coverage.py record a multi-line
statement on **one** line, so a ternary's arms, the terms of a multi-line `a +`
initializer, the links of a method chain and the properties of a multi-line
object literal carry no record of their own, yet they run. The report tier reads
the changed file's source at head and scores such a continuation line by its
statement's recorded line: covered when that line was hit, a finding when it was
not. The one exception is an arrow function without braces ([#2130]). Its body
has a record of its own, on the line it starts on, and that record scores the
lines of the body until it ends. So a callback that never ran is a finding even
inside a call that did, and so is a `const f = (x) =>` that nothing calls. If
the line the body starts on has no record, its lines take the statement's. The
judgement is lexical: one linear pass that tracks open brackets, object literals
versus blocks, trailing and leading operators, regex literals and multi-line
template literals. A statement with no recorded line anywhere is one the
instrumenter itself judged non-executable (a type, a signature, an import), and
only it, blank lines and comments stay "not coverable". Everything else fails
**closed**, toward "code", since a wrong "code" costs one noisy finding and a
wrong "not code" hides untested code. If the brackets do not balance, every
non-blank line is scored by the nearest recorded line above it; a line with no
recorded line above it (the imports and signature before the first record) has
nothing to inherit and stays "not coverable" (#1408). If the source is
unreadable, larger than 2 MB, or shorter than the diff (not the source the diff
describes), the file is scored as if the report never said what it measured:
every changed line counts, and absence means uncovered.

That judgement reads the source by the rules of its language, picked from the
file extension ([#2119]). A line is only ever dropped as a comment where those
rules are known:

| Files                                                                                                                                                                                             | How comments and strings are read                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| JavaScript and TypeScript (`.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`)                                                                                                          | JavaScript rules.                                                                                                                                                                            |
| Python (`.py`, `.pyi`)                                                                                                                                                                            | Python rules: `#` comments, triple-quoted strings, f-strings, `//` as division. Docstrings are not coverable. A file with a quote that never closes is read as unsupported.                  |
| C-style (`.vue`, `.svelte`, `.astro`, `.php`, `.java`, `.kt`, `.kts`, `.scala`, `.groovy`, `.cs`, `.go`, `.rs`, `.c`, `.h`, `.cc`, `.cpp`, `.cxx`, `.hpp`, `.hh`, `.m`, `.mm`, `.swift`, `.dart`) | JavaScript rules, but a dropped line must itself be a comment, see below. A file with a heredoc (`<<<`), or a quote still open at a line's end, is read as unsupported, less those comments. |
| Everything else, such as Ruby, shell, Perl, Lua, R, Julia, Elixir, Erlang, Clojure, F# and Visual Basic                                                                                           | **Unsupported**: nothing is dropped.                                                                                                                                                         |

In a C-style file a dropped line is a comment if it starts with `//` or `/*`, or
starts with `*` in a block whose `/*` started a line. The other lines of such a
block are dropped only in Java, Kotlin, Go, C#, Swift, Dart, C, C++ and
Objective-C, and only if the file has no string that could hold a line starting
with `/*` (a text block or a raw string, for example). Elsewhere they count as
code. A line of a multi-line string that starts like one of those comments can
be dropped too.

In an unsupported file the guardian cannot tell a comment from code, so every
changed line that is not blank counts as code and is scored by the nearest
recorded line above it. A changed comment inside an untested function is then
reported. That is noise, and it is the safe direction: the alternative is to
hide untested code. That includes a line that is only a `#` comment in Ruby or
shell: the same line may be text in a heredoc or a multi-line string. Lines
above the first recorded line stay "not coverable", as above, unless their
statement has a record.

The rule is per-**report**, because absence only means "not coverable" where the
report says what it measured. lcov and Cobertura say so by construction. The
`coverage.json` contract does not: a line absent from both of its fields is
uncovered, and its `covered_lines` shorthand cannot express an unhit line at
all, so absence there counts as a miss. For the same reason the coverage delta
(`--base-coverage`) cannot score a file whose entry declares no
`instrumented_lines` and records no `line_hits` 0: every line it lists is
covered, so its ratio is 100% on both sides whatever changed. Such a file is
reported head-only, never as compared-and-clean.

A report's paths are anchored to the repo before any changed file is matched to
them ([#1291]). vitest run under `pkg-a/` writes `src/index.ts`, and matching
that raw key by path suffix bound a changed `pkg-b/src/index.ts`, a file the
report never instrumented, to `pkg-a`'s hit counts: a fabricated
coverage-verified verdict, a falsely matched count, and a coverage delta drawn
from the wrong package.
[`report-anchor.ts`](../../ts/src/guardian/diff-coverage/report-anchor.ts)
re-keys each relative entry under the nearest ancestor of the report's directory
where its files exist, the repo root included, and an anchored entry then binds
by exact path only, so neither a sibling's `pkg-b/src/index.ts` nor a root-level
`src/index.ts` can claim it. A report rooted at the repo itself
(`coverage/lcov.info` naming `src/index.ts`) anchors at the root the same way.
The ladder, the delta, the public `resolveFromReport` when given a repo root
([#1414]), and the instrumented-tree denominator all read that one anchoring.

A key anchored at the repo root, or under no ancestor at all, says nothing about
which package wrote it ([#1415]). A package's report written to a root
`coverage/` directory names `src/index.ts`, relative to the package. So such a
key is looked up across the repo (dependency and build trees skipped). If it
exists under exactly one directory, it binds there by exact path. If it exists
under more than one (`pkg-a/` and `pkg-b/`, or the root and a package), the
entry is dropped and every candidate falls through to a lower tier: fail closed,
never a borrowed coverage-verified verdict. Only absolute keys, and relative
keys found nowhere, keep the suffix fallback.

A coverage-json producer can opt in to the lcov rule per file by declaring
`instrumented_lines` ([#657]) — the set of lines its tool actually measured.
Changed lines outside that set are then not coverable, exactly as for lcov. A
document without the field is read as before, so this changed no existing
producer. `canary guardian validate-coverage` warns when a document leans on
`covered_lines` and cannot express a miss at all, which is what transcoding lcov
into the format produces.

Detection is two-stage and content-confirmed, never name-only. A filename gate
(`types.ts`, `*.types.ts`, a `types/` directory, `*.d.ts`, `*.d.mts`, `*.d.cts`)
decides which files are worth reading; the file is then suppressed **only** if
it contains no runtime code. A `types.ts` that also exports an `enum`, a `const`
map, or runs a statement is ordinary TypeScript and keeps its findings. Every
uncertainty — an unreadable file, an unrecognised construct — resolves to "not
type-only", so the finding survives.

Suppressed paths are always named in the skip list with their cause, grouped by
reason so a shared cause is stated once
(`3 skipped: docs/x.md, docs/y.md [skipGlobs]; src/types.ts [type-only module]`),
never folded into a pass. Under `--format json` the payload carries the same
list as `skipped: [{name, reason}]` — on the abstain path since #579, and on
every ordinary run since #582 — so a machine consumer can tell _what_ was
dropped and _why_, not merely that the gate declined to answer. See
[What did this run decline to judge?](#what-did-this-run-decline-to-judge) for
the reason vocabulary.

### PR check

Set `canary.guardian.pr.enabled` to `true` and run
`canary guardian pr-check --post-comment` (Tier 0) on `pull_request`.
Docs/config-only diffs (matching `skipGlobs`) are skipped with a "nothing to
verify" notice.

A diff with no findings-eligible units exits 3 (abstained) for one of two
reasons, and since [#1748] the run tells you which. If the diff held only docs,
tests or config, there was nothing to check. If it changed an executable script
that no coverage rung can reach (`.sh`, `.bash`, `.zsh`, `.ps1`, `.psm1`, kept
below the source floor since #933), guardian prints a line that starts
`guardian: abstained on unverified code:` and names the paths. It also emits a
`::notice`, appends the line to the step summary, and adds
`unverified_code: [<paths>]` to `--format json`. That field is `[]` on the
nothing-to-check case. The sticky headline reads `not verified`, not
`nothing to test`. Both cases still exit 3, and canary's own workflow maps both
to a green job with different warning titles.

Canary's own `.github/workflows/guardian.yml` is the self-hosted version, not a
drop-in template. It builds canary from `ts/` (`npm --prefix ts ci` and
`run build`), runs canary's own test suite to produce `ts/coverage/lcov.info`,
looks up base coverage in a `ts-coverage-lcov-<sha>` artifact that only canary's
own CI uploads, and calls `node ts/bin/canary.js guardian pr-check`. Copied into
another repo, it fails at the build step. A fork of canary keeps `ts/` and can
copy it as is. Any other project adapts the copy:

- install the published CLI (`npm i -g canary-test-cli`) instead of building
  `ts/`, and call `canary guardian pr-check --post-comment`
- point `--coverage` at the project's own lcov report, produced by its own test
  step; without a report the guardian falls back to the heuristic tier
- drop the `ts-coverage-lcov` lookup, or replace it with an artifact your own
  pushes to the default branch upload and pass it as `--base-coverage`; without
  one the coverage delta reports head-only
- drop the advisory `mutation` job, which also builds `ts/`

Keep the job id `guardian` if the check is required, since that is the check
name a required-checks ruleset matches.

#### Sticky-comment identity

Guardian updates its sticky comment in place by finding a comment that starts
with the marker **and** was written by guardian's own identity. It never trusts
the marker alone, because a human can paste it (#931). The default identity is
`github-actions[bot]`, the author of a `GITHUB_TOKEN` post. If the job posts
with another token, set the matching identity on the step, or every run stacks a
new comment ([#1352]):

| Variable                   | Effect                                                                                                          |
| -------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `CANARY_GUARDIAN_LOGIN`    | Replaces the `github-actions[bot]` default. Use the PAT user's login, or a GitHub App's `<slug>[bot]` login.    |
| `CANARY_GUARDIAN_APP_SLUG` | Adds a match for a `Bot` author acting through the GitHub App with this slug (`performed_via_github_app.slug`). |

Both are optional and unset by default, which keeps the `github-actions[bot]`
behavior. An empty or whitespace-only value counts as unset. A comment is
adopted only when its author matches the configured login, or is a `Bot` acting
through the configured App; any other comment carrying the marker is never
adopted. Logins compare case-insensitively, and a leading `@` is ignored
([#1685]). `canary guardian precision` reads stickies under the same identity,
so set the variables on that workflow too. `canary briefing --comment` honors
the same two variables for its charter comment ([#1678]), so set them on a
briefing step that posts with the same token.

Setting `CANARY_GUARDIAN_LOGIN` means the old `github-actions[bot]` sticky is no
longer adopted, so the first run after you set it posts one extra comment. Every
later run updates that new comment in place. You can delete the old one by hand.

If guardian posts a comment that its configured identity would not adopt, it
warns on stderr and in the step summary with the login to configure, such as
`posted as ci-service-user; set CANARY_GUARDIAN_LOGIN=ci-service-user`. Without
that setting, every run would add another comment.

[#1352]: https://github.com/bop-clocktower/canary/issues/1352
[#1678]: https://github.com/bop-clocktower/canary/issues/1678
[#1685]: https://github.com/bop-clocktower/canary/issues/1685

### At-desk check and authoring (the `preCommit` surface)

Set `canary.guardian.preCommit.enabled` to `true`, and opt in to authoring with
`authorTests: true`. When new code is untested the guardian authors the missing
tests, `git add`s them, and **stops once** with a "N tests authored & staged —
review and re-commit" message. No autonomous commit, no push. `authorTests`
defaults to `false` so a runtime-less desk degrades quietly.

**There is no bundled git hook.** This surface is driven **in-session by the
`canary-pr-guardian` skill**, which calls the engine through two CLI seams:

- `canary guardian author-plan --json` — the authoritative plan (per-gap intents
  plus the block decision). The engine's guards (opt-in, tier, fork, collision,
  loop-guard) are decided here; the skill honors every `skipped` reason verbatim
  and never overrides one.
- `canary guardian mark-authored --path <p> …` — records the authored paths in a
  loop-guard sentinel (`canary-guardian-authored`, inside the real git dir)
  before stopping.

The `preCommit.*` config keys are live and govern this surface — `authorTests`
sets the requested tier, `preCommit.gate` sets the graph-coverage depth — but
they are read by `author-plan`, **not** by any git hook. The repo's own git hook
(`.githooks/pre-commit`, installed with `git config core.hooksPath .githooks`)
runs markdownlint, the roadmap comment guard, and the security ledger; it does
not invoke the guardian.

**The loop guard expires on your next commit.** `mark-authored` stamps the
sentinel with the `HEAD` it authored at (a `HEAD <sha>` header above the paths),
and `author-plan` honors the guard **only while `HEAD` still matches**. Review
the staged tests, commit them, and `HEAD` moves — the stamp stops matching and
authoring is available again with no manual step. Nothing needs to clear the
file. Any sentinel that cannot be verified — missing, unreadable, no `HEAD`
header, or an unresolvable `HEAD` — **fails open**, so a stale file can never
wedge authoring off (#456).

## Fidelity labels

Every finding is labeled by **how it was derived** — never treat a heuristic
guess as execution truth. Highest available fidelity wins per unit:

| Label               | Derived from                                           | Meaning                                                           |
| ------------------- | ------------------------------------------------------ | ----------------------------------------------------------------- |
| `coverage-verified` | a coverage report (`coverage.xml`/`lcov.info`/`.json`) | changed lines mapped to covered/uncovered — strongest             |
| `graph-verified`    | the harness graph (`.harness/graph/`, via CLI/file)    | a changed file has no covering-test edge                          |
| `heuristic`         | naming/AST                                             | no `*.test.*`/`test_*.py` references the changed symbol — weakest |

Recognized coverage-report formats: `lcov.info` (`DA:` records), the canary
coverage-json shape ([contract](../specs/coverage-json-contract.md); validate a
producer with `canary guardian validate-coverage <file>`), and Cobertura
`coverage.xml` (line-level; the canonical `<class filename><line number hits>`
shape emitted by coverage.py, Istanbul, SimpleCov, and Jacoco→Cobertura
converters — branch data is not yet consumed). A well-formed XML that is not
Cobertura is rejected rather than guessed at, and falls through to the next
tier.

If no coverage report exists, the guardian falls back to the graph; with no
graph, it falls back to the heuristic. Absence degrades — it never blocks.

### What mode was this run in?

Degrading quietly is correct; degrading _unrecorded_ is not. Every run states
the coverage input's actual state, so "no coverage findings" can never be
misread as "the changed lines are covered":

| Status        | Means                                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| `verified`    | the report spoke to **every** changed file                                                                |
| `partial`     | it spoke to some; the rest fell back to graph/heuristic                                                   |
| `unavailable` | it spoke to **none** — no report, missing file, unparseable, or a report that matched nothing in the diff |

The state appears in three places:

- the analysis record's `coverage` block (`schemaVersion` 1.1, additive) —
  `{status, requested, found, parsed, filesInReport, unitsMatched, unitsTotal}`,
  plus the same fact in prose in `degradedNotice`;
- the sticky PR comment body, which drops the ✅ all-clear headline when
  coverage was not `verified`;
- `--format json` output (`coverage` + `degraded_notice`) and an Actions
  `::warning::` annotation.

`unitsMatched` of `unitsTotal` is the denominator to read. **Zero files matched
is an abstention, not a pass.**

Since [#761] the run says so with its exit code and its headline, not only in
the body. A run that judged units but resolved **no** coverage, and whose every
finding is therefore a naming-heuristic guess, **abstains**: it exits 3, and its
headline reads `abstained: no coverage data (N files judged heuristically)`
instead of `N files need test coverage`. The findings stay in the comment, the
`--format json` payload, and the analysis record (with `abstained: true`) — they
are useful, they are simply not a coverage verdict, and a count headline is what
makes a reader take them for one. This is a **different denominator** from the
abstention below: that one fires when the diff carried no findings-eligible
units at all, while this one fires on a diff full of them whose lcov never
reached the runner. A single coverage- or graph-verified finding means the run
measured something and is a result, not an abstention.

A run with **no** findings is left as it was: it states nothing a reader can
mistake for a measurement, because its headline already says
`no gaps found, but coverage was unavailable`.

Both `schemaVersion` bumps since 1.0 are purely additive: every 1.0 field keeps
its name, type, and meaning. Consumers should compare the **major** component
(`1`) rather than the whole string — a strict `=== "1.0"` check rejects a record
it can read perfectly well.

The minor bumps when an added field carries a _verifiability_ claim — one whose
absence would otherwise read as good news. `coverage` is such a field: missing,
it looks like "coverage was fine" when it actually means "this producer could
not say". So `>= 1.1` is what licenses a reader to trust the `coverage` block.
Fields that are merely more detail do not move it.

`skipped` (1.2) is the same kind of field, which is why it moved the minor too:
absent, it reads as "nothing was filtered out", when it may mean "this producer
never said". `>= 1.2` is what licenses a reader to trust it.

### What did this run decline to judge?

`checked` is a numerator. `skipped` is the rest of the fraction — one entry per
filtered path, carrying the class that filtered it:

| `reason`               | The path was                                                |
| ---------------------- | ----------------------------------------------------------- |
| `skipGlobs`            | matched by a configured `skip_globs` pattern                |
| `test path`            | a test itself — a test does not need its own test           |
| `test support`         | test infrastructure (a `conftest`/fixture module)           |
| `type-only module`     | types with no runtime content, so uncovered by construction |
| `re-export barrel`     | a pure re-export with nothing to execute                    |
| `heuristic-ineligible` | outside what a naming heuristic can judge                   |

It appears in `--format json` and in the analysis record, always as an array —
`[]` means "nothing was dropped", never "unknown". The reasons are distinct
tokens on purpose: adjudication measures suppression classes over time from
them, which is what makes a precision regression in a single filter visible
rather than averaged away.

Without it, `checked: 3` cannot distinguish a diff of three source files from a
diff of eight where five were filtered out — the same "the engine knows
something the output never says" class the `coverage` block closed one layer up.

One historical caveat: `checked` and `abstained` were added additively _under_
"1.0", before that rule existed. A "1.0" record may or may not carry them, and
no version comparison will tell you which — test for the key, not the version.

## The tier ladder

| Tier  | Adds                     | Runtime           | Write | Status                  |
| ----- | ------------------------ | ----------------- | ----- | ----------------------- |
| **0** | diff-coverage → comment  | none              | no    | default, ships now      |
| **1** | + LLM test-quality audit | agent (read-only) | no    | opt-in (desk in v1)     |
| **2** | + author + push tests    | agent             | yes   | opt-in (desk authoring) |

`pr.tier` defaults to `0`. Tiers 1/2 are opt-in and require a Claude-compatible
runtime. The agent tiers sit behind the `AgentTier` capability boundary
(`ts/src/guardian/agent-tier.ts`); the Tier 0 engine never imports them. The
`CANARY_GUARDIAN_AGENT` environment marker signals when an agent runtime is
present so the guardian can engage Tiers 1/2.

**Loud degradation.** Opting into a tier whose runtime is absent runs Tier 0 and
emits a notice — `⚠ degraded: tier N unavailable — ran tier 0` — on both the PR
comment and the Actions step summary. Never a silent under-delivery.

**A failed comment post is not a failed check.** The comment client retries a
GitHub 5xx, a 429, or a rate-limited 403 up to 3 attempts in total, waiting 1s
then 2s, or the `retry-after` the response names (capped at 60s). The comment
lookup and the comment update retry all three. Creating the comment is a POST,
which is not idempotent: a 5xx can arrive after GitHub has already created it,
so the POST is retried only on a 429 or a rate-limited 403 (rejected before
processing) and a 5xx goes straight to the degrade path rather than risk a
second sticky. If the post still fails, or the token cannot write at all (a
plain 403, as on a fork), `pr-check` prints a `::warning::` naming the HTTP
status. It then writes the rendered verdict to the job log and the step summary
and exits with the **computed verdict's** code, so a GitHub outage cannot turn a
passing gate red. Any other 4xx, such as a 404 or a 422, is not retried and
fails the run loudly, because it says the request itself is wrong ([#1467]). A
network-level failure, such as a reset socket, a DNS error, or a connect
timeout, is retried the same way on the lookup and the update. The create POST
is never re-sent after one, since the request may already have landed. If the
failure outlives the retries, `pr-check` degrades exactly as it does for a 5xx,
and the `::warning::` names the error code ([#1478]).

## Suppression

To accept an untested unit deliberately, annotate it in the diff:

```text
// canary:allow-untested <reason>
```

A suppressed finding is cleared from the `gate: hard` exit calculation but stays
**visible** in the comment (labeled `suppressed`), so the decision is auditable
rather than hidden.

## Adjudication

Adjudication is derived from what you already do on a PR; nothing asks for a
reaction and nothing is stored
([ADR 0025](../knowledge/decisions/0025-adjudication-without-reactions.md)). For
each finding on the guardian sticky's **first** revision of a merged PR:

| What happened by merge                                                                                                                                     | Verdict               |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| a later commit covered it (coverage-verified finding gone, file still in the diff)                                                                         | true positive         |
| the merged diff adds `// canary:allow-untested <reason>` on that file                                                                                      | intentional, excluded |
| the reason starts with `fp:`, e.g. `// canary:allow-untested fp: type-only barrel`                                                                         | **false positive**    |
| it disappeared without coverage evidence (heuristic tier, file left the diff, or the last revision omitted rows for size or had no usable coverage report) | ambiguous, excluded   |
| still on the last revision at merge                                                                                                                        | unresolved, excluded  |

So when a finding is wrong, say so where the reasoning lives: suppress it with
an `fp:` reason.

```bash
canary guardian precision --repo o/r          # needs GITHUB_TOKEN; --days 14 by default
canary guardian precision --repo o/r --json   # precision null = unknown
```

The report reads each sticky's edit history (GraphQL `userContentEdits`) and the
merged diff. Below **30** adjudicated findings (TP + FP) it says
`unknown (N < 30)`, and the sample size always rides alongside the number. PRs
with no retrievable edit history or an unparseable sticky are counted in the
report, never silently dropped. `fp:` is a convention: under-use biases
precision upward. The advisory `Guardian precision` workflow runs it weekly and
writes the result to its step summary.

## Soft → hard promotion

The gate starts **soft** and earns its way to **hard** — do not flip a repo to
`hard` before the baseline has proven itself there. Promotion is earned by
derived adjudication feeding `precision = TP / (TP + FP)` (see
[Adjudication](#adjudication) above); `canary guardian harden-gate` points at
the `precision` report in its readiness output.

- **`gate: soft` (default).** The guardian always exits `0`. Findings are
  advisory: they post to the PR and emit an analysis, but never block a merge.
  Run here until the team trusts the findings on real PRs.
- **`gate: hard`.** The CLI exits non-zero when an unaddressed `critical`/`high`
  `untested-new-code` finding remains — where _addressed_ means either a
  covering test was added in the same diff (the finding no longer reproduces on
  re-run) or an explicit `// canary:allow-untested` suppression.

### What severity means

Severity is what `gate: hard` filters on, so it has to discriminate. Only the
**coverage-verified** tier is graded, because only that tier knows which lines
ran — the graph and heuristic tiers can say a unit is unreached but not how much
of it is, and a spread invented from that would be noise dressed as ranking.

| Severity   | Coverage-verified finding                                            |
| ---------- | -------------------------------------------------------------------- |
| `critical` | 20+ uncovered lines **and** 80%+ of the unit's coverable lines unhit |
| `high`     | 5+ uncovered lines **or** 50%+ of the coverable lines unhit          |
| `medium`   | a handful of unhit lines in an otherwise-tested change               |

The share is measured against **coverable** lines — the changed lines the report
could speak to at all — not every changed line ([#655]). On a new file that is
largely imports, type declarations and blanks, those two denominators differ by
an order of magnitude, and dividing by the larger one drives every share toward
zero. Where the count is unknown the added-line count is used instead.

Graph-verified findings are always `high`; heuristic findings are always
`medium`. Both unknowns escalate rather than downgrade: a coverage-verified
finding that carries no line numbers, or a unit whose added-line count cannot be
determined, is graded as though the gap were total. An absent measurement is
never allowed to read as a low score.

Before this grading existed, every coverage-verified finding was `high` — so a
`critical`/`high` gate was exactly "block on any coverage-verified finding", and
a reviewer facing 68 findings had no way to tell which one mattered ([#553]).

[#553]: https://github.com/bop-clocktower/canary/issues/553
[#655]: https://github.com/bop-clocktower/canary/issues/655
[#657]: https://github.com/bop-clocktower/canary/issues/657
[#1314]: https://github.com/bop-clocktower/canary/issues/1314
[#2119]: https://github.com/bop-clocktower/canary/issues/2119
[#2130]: https://github.com/bop-clocktower/canary/issues/2130
[#1291]: https://github.com/bop-clocktower/canary/issues/1291
[#1414]: https://github.com/bop-clocktower/canary/issues/1414
[#1415]: https://github.com/bop-clocktower/canary/issues/1415
[#738]: https://github.com/bop-clocktower/canary/issues/738
[#747]: https://github.com/bop-clocktower/canary/issues/747
[#761]: https://github.com/bop-clocktower/canary/issues/761
[#1748]: https://github.com/bop-clocktower/canary/issues/1748
[#1305]: https://github.com/bop-clocktower/canary/issues/1305
[#1467]: https://github.com/bop-clocktower/canary/issues/1467
[#1478]: https://github.com/bop-clocktower/canary/issues/1478

Promotion is **per-repo** and has two parts: the **exit gate** (`gate: hard` in
config, which makes `canary guardian pr-check` exit non-zero on an unaddressed
finding) and the **required status check** in branch protection (what actually
blocks the merge button). Until the check is required, `gate: hard` blocks the
guardian's own exit code but not the merge.

Register the required check with:

```bash
canary guardian harden-gate                 # dry-run: shows the plan + manual steps
canary guardian harden-gate --apply         # register it (needs an admin token)
```

It requires the guardian's status-check context (`guardian` by default; pass
`--check` if your workflow job differs) on the branch, **merging** into any
existing protection rather than replacing it — it only ever creates fresh
protection when the branch is genuinely unprotected, so a branch that already
requires reviews keeps them. Two safety rails:

- **Phantom-context guard.** Before registering, it verifies the context is one
  a recent commit actually reported. Requiring a check that never runs would
  leave every PR permanently un-mergeable, so if the context isn't found it
  refuses and lists the real ones (override with `--force` only if you know the
  context will report). Confirm the exact name from a recent PR's checks.
- **Fail-loud.** No admin scope, an unsupported plan, a bad token, or a network
  error → it prints the exact manual steps and exits non-zero, never a silent
  no-op.

Then set `gate: hard` in config, confirm a few PRs behave, and you're promoted.

## Related

- [Adoption Signals Guide](adoption-signals.md) — `canary adoption` reads the
  `--emit-analysis` records locally to show whether findings are acted on.
- [Mission Briefing Guide](mission-briefing.md) — `canary briefing` writes an
  advisory test charter from the same Tier-0 scoping. It is **not** guardian
  output and never a gate; the guardian's sticky comment is the gate.
- [ADR 0007](../knowledge/decisions/0007-guardian-agent-capability-boundary.md)
  — agent capability boundary
- [ADR 0008](../knowledge/decisions/0008-guardian-canary-owned.md) —
  canary-owned ownership stance
- `docs/changes/canary-pr-guardian/proposal.md` — full spec and success criteria
