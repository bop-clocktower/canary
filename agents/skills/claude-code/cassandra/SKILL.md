---
name: canary-cassandra
description: >
  Vacuous-test detection — finds tests that PASS WITHOUT PROVING ANYTHING: an
  assertion that compares a value with itself, a test that never invokes the
  target it claims to cover, and a test whose every assertion is an absence, or
  a trivially true presence check, observed on a bystander rather than on the
  code under test. Use when the user says "why did this pass against the bug",
  "are these tests actually testing anything", "audit my suite for vacuous
  tests", "green but worthless", or after a bug shipped through a green suite.
  Advisory and deterministic — no LLM, no execution. NOT for tests with zero
  assertions (that is `canary review-test`'s LINT-006), NOT for flaky tests
  (canary-flake-hunter), and NOT a coverage tool — a vacuous test has coverage,
  which is exactly why coverage never caught it.
cli: scripts/cli.mjs
requires: [node>=20]
---

# Canary Cassandra

> Cassandra Cain reads the fake. So does this skill.
>
> If `canary` is not on the PATH, put `npx -y -p canary-test-cli@latest` in
> front of each `canary` command here. It runs the same CLI without installing
> it.

A test with no assertions is easy to find and everybody already looks for it.
The dangerous test is the one with assertions that **cannot fail** — it has
coverage, it goes green, and it goes green identically against the bug it was
written to catch. Three of those shipped in this project in a single cycle
(recorded in [#486]) and every gate the repo owned read all three as healthy.

Cassandra is Tier-0: deterministic, no LLM, no network, no execution.

## What it finds

| Rule      | Severity | Fires on                                                                                                                                                          |
| --------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VAC-001` | critical | An assertion whose expectation is identical to the value it checks — `expect(true).toBe(true)`, `assert x == x`, `expect(res.code).toBe(res.code)`                |
| `VAC-002` | warning  | The test never references the target it claims to cover                                                                                                           |
| `VAC-003` | warning  | Every assertion in the test asserts an _absence_, and none of them observes the target — so nothing proves it ran                                                 |
| `VAC-005` | warning  | Every assertion is a trivially true _presence_ check (`toBeDefined`, `toBeTruthy`, `assert x is not None`) on a value the test built itself before the target ran |

`VAC-001` is deterministic, hence `critical`: no implementation can fail it. It
fires only when both sides are the same **binding** — a literal, an identifier
or a member path, compared with string contents included, so `'a b'` and `'ab'`
differ. A side with a call, a tagged template, `new` or `await` is a separate
evaluation, so it is never a self-comparison: `expect(f(1)).toBe(f(1))` is a
determinism test and is not reported (#1233), and calls with different arguments
are not either (#1171). `VAC-005` abstains (no finding) whenever it cannot prove
the subject is a bystander, such as a name bound in a hook or a multi-line
initialiser. `VAC-004` is reserved for the self-excusing-skip rule
(`docs/changes/vac-004-self-excusing-skip/`). `VAC-002` and `VAC-003` depend on
resolving a target, which is inference, so they are `warning` and carry a
fidelity tier.

## Run it

Two doors, one detector. Both run the same engine rules, so they cannot disagree
about a finding or about the denominator.

```bash
canary vacuity-check tests/            # human-readable, skips counted per reason
canary vacuity-check tests/ --verbose  # ...plus every skipped test at file:line
canary vacuity-check tests/ --json     # verdict + denominator + skips
canary vacuity-check tests/a.test.ts   # one file
```

As a skill, for an orchestrator or a CI step composing all four Tier-0
detectors:

```bash
canary skills run canary-cassandra -- tests/
canary skills run canary-cassandra -- tests/ --json --strict
```

Usage, flags, and the full rule list — this one is runnable verbatim, needs no
fixtures, and is what CI executes to prove the doc still matches the CLI:

```bash
canary skills run canary-cassandra -- --help
```

The `--json` envelope matches `canary-savant` / `canary-blackhawk` /
`canary-katana` — `schema_version`, a `findings` array of
`{file, line, rule_id, severity, snippet, why}`, and a `summary` — so findings
from all four merge without special-casing one. Cassandra adds `suggestion` and
`fidelity` per finding, and `tests_checked` and `vac002_abstained` to the
summary, because its denominator is tests rather than files.

**Advisory by design.** Findings exit **0**. This is the repo's established
shape for a new detector — advisory first, ratchet to strict only after triage
(see the dogfooding jobs, [#485]). Do not wire it as a required check on the day
you adopt it; run it, triage the count, then decide.

A collapsed denominator is **not** advisory and exits **3**. See below.

Exit codes:

| Code | Meaning                                                                       |
| ---- | ----------------------------------------------------------------------------- |
| `0`  | Advisory run (the default), or `--strict` with no findings                    |
| `1`  | `--strict` and at least one finding, or the vacuity engine could not be found |
| `2`  | Usage error: unknown flag, or a path not found (`path not found: <path>`)     |
| `3`  | `--strict` and zero tests checked (abstained, not clean)                      |

## The fidelity ladder (the part that decides whether to trust a finding)

A test's "declared target" is declared nowhere, so `VAC-002`/`VAC-003` have to
resolve one. Three rungs, and the finding says which one it used:

| Tier              | How the target was resolved                                                                                              | Trust                                 |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| `annotated`       | The author wrote `// @covers <symbol>`. Every tag is checked.                                                            | High — the author stated the contract |
| `import-inferred` | The symbols imported from first-party modules (relative, or a `tsconfig` path alias), plus one level of same-file helper | Medium — read the test before acting  |
| _(skipped)_       | Neither available. Reported as a skip with its reason; the test is **not** reported as clean.                            | None — the check did not run          |

**E2E / browser-driver specs skip `import-inferred` VAC-002** (#971). A spec
that drives `page`/`browser`/`driver` targets the application, not the symbols
it imports, so "references none of its first-party imports" is true by
construction. When the file imports `@playwright/test`, `playwright`, `@wdio/*`,
`cypress`, `selenium-webdriver` or `appwright`, or the test callback
destructures a `page`/`browser`/`driver` fixture, that finding moves to the skip
list as `E2E context, target is the application`. The file path is never
evidence (`*.spec.ts` is a vitest convention too). An `annotated` VAC-002 still
reports, and the no-assertion skip is unaffected — so real no-assertion E2E
tests stay visible.

`import-inferred` reads four binding forms, not one: a named or default import,
a **namespace** import (`import * as store from './store.js'`), a **dynamic**
import (`const { save } = await import('./store.js')`), and a handle bound to a
first-party **script path** that a `spawnSync`/`execFileSync`-family call then
runs. The last is what a subprocess test has instead of a symbol; the
discriminator is the path, so spawning a bare command (`spawnSync('git', …)`)
still counts as reaching nothing. Any one-line declaration holding a script
literal is a handle, however the path is built, except when the literal is only
compared (`p === 'x.mjs'`) or is handed to a same-file helper that launches
nothing and whose result no launch is given: `found = parse('x.sh', text)`
(#1231). A test that launches a script path written inline, or that carries a
bare `await import('./x.js')`, is likewise read as reaching its target — but
`VAC-003` stays dark for it and says so in the skip list, because "did an
assertion observe the target" needs a symbol that a subprocess boundary does not
provide (#705).

The same evidence makes a **same-file declaration** a handle when its own body
carries it (#1365): a subprocess helper — arrow or `function`, wrapped across
lines or not — that launches a script written inline, a binding such as
`const Route = (await import('../route')).default` (`.default`, `.named`, or a
destructured `({ save } = await import('./store.js'))` in a hook), and an import
wrapper, `const importRoute = () => import('../route.js')`, so that
`const { POST } = await importRoute()` reaches the target one helper level deep.
A module-scope `let` reassigned later is read the same way (#1672). The
assignment is matched anywhere in the file, not only in a hook (#1681):
`let mod; beforeAll(async () => { mod = await import('../x') })` binds `mod` as
a handle (a relative `require(` counts too), and `store = makeStore()` binds
`store` as a one-level helper of the imported `makeStore`.

Since #1365 and #1751 the import specifier may also be a **name bound to a
script path**: `const { schedulerStatus } = (await import(SCRIPT_URL)) as T`,
where `SCRIPT_URL` is `pathToFileURL(join(..., 'install-siren.mjs')).href`, and
`lib = await import(LIB)`. A name holding a non-script value
(`import('node:fs')` through a variable) binds nothing.

**Rebinding is not a helper level** (#1751). `const { a, b } = mod as T` makes
`a` and `b` as direct as `mod`. A `describe.each`/`it.each` table naming a
target binds the callback parameter that receives it — by column for a table of
rows, so `(_name, mod)` binds `mod` and leaves the label `_name` a bystander. A
table passed by name, `describe.each(ROWS)`, is read where `ROWS` is declared in
the same file (#1231). The parameter counts only inside its own callback.

**A testkit is not the target** (#1751). When every inferred target is a name
imported from a `*testkit*` module — shared test plumbing — the inference says
nothing about the code under test, so the test's `VAC-002`/`VAC-003`/`VAC-005`
findings become a named skip instead. A workflow-lint suite that parses YAML and
imports one helper from a testkit is the shape. `// @covers <symbol>` still
checks such a test, and a real module imported alongside the testkit keeps the
inference armed.

**Same-file helpers count one level deep** (#1170). A test that calls a helper
defined in the same file — an arrow, a `function` declaration, or a
`const`-bound function expression, wrapped across lines or not — invokes the
target when that helper's own body names it:

```ts
const parse = (...argv: string[]) => parseArgv(['node', 'cli', ...argv]); // the test calling parse() invokes parseArgv
```

Deeper than that — a helper that reaches the target only through another helper
— or a helper whose body cannot be resolved (declared with no initializer and
assigned later to something that reaches no target), and `VAC-002` **abstains**
for that test: no finding, a `skipped` entry with the reason, and a count. It is
never passed in silence. A helper that does not reach the target at all is still
a `VAC-002`.

**A comment is not an invocation** (#1681). VAC-002 reads the test body with its
comment lines removed, so a comment naming the target or a one-level helper —
including the comment above the next test, which the body would otherwise own —
does not count as the test invoking it.

To upgrade a finding from inferred to annotated, add the annotation above the
test:

```ts
// @covers resolveOverlay
it('falls back to the tracked overlay', () => {
  /* ... */
});
```

That is also the fix for a false positive: if the target is reached several
frames deep and the inference cannot see it, `@covers` tells the check what to
look for instead of arguing with the heuristic.

**A tag can name a member** (#1986). `// @covers list.GET` needs the test to use
`GET` from `list`: written out, destructured, or called on an instance for
`// @covers Store.save`. If the object is handed on whole, so the member can't
be seen, `VAC-002` abstains. With several `@covers` lines, each one is checked.
A tag is followed through one level of same-file helper, like an inferred target
(#1982).

**A setup hook can wire the target** (#1388). `let app;` with
`beforeEach(async () => { app = Fastify(); await app.register(routes); })` makes
`app` a handle on `routes`, so a test that drives `app` reaches the target. Only
a name in the same statement as the target counts, so a test that never uses
`app` is still reported.

**A type-level test abstains** (#1366). A test that checks an inline type import
(`import { type Props, save }`) with `satisfies`, `expectTypeOf` or `assertType`
is proved by `tsc`, not the runner. It becomes a named skip. Make sure your test
files are typechecked.

## What clears `VAC-003`

- **A Testing Library query that throws** (#1364): `getBy*`, `getAllBy*`, or an
  awaited `findBy*`/`findAllBy*`. Not in a browser-driver test, where a
  Playwright `getByText` is a lazy locator that never throws.
- **A negated absence** (#1364): `.not.toBeNull()`, `.not.toEqual([])` and
  `.not.toBe('')` assert presence.
- **A sibling that proves the target runs** (#1363, JS/TS only). "Refuses a
  delivery with no zone" asserts only that nothing was credited. If another test
  in the same `describe` names the same target and asserts something stronger
  than an absence or `toBeDefined()`, the first is a guard, not a vacuous test.

The sibling case is a skip, not a pass. On its own, such a test still cannot
tell "refused" from "never ran", so `canary vacuity-check --json` marks the
`skipped` entry `"sibling_positive": true`. List them to audit the guards.

## Which files a directory scan reads

Test files that git does not ignore. A nested checkout (a worktree, clone or
submodule: any directory below the root with its own `.git`) is left out too
(#1362). One that git does not ignore is named in `skipped_nested_repos` in the
`canary vacuity-check --json` output. A path you name yourself is always read.

## Why a zero denominator exits 3

The whole point of this skill is that **green can mean nothing**. A vacuity
detector that reported its own silence as success would be the joke telling
itself, so:

- **No test file matched** → exit 3, `Abstained — verified zero items`.
- **Files matched but held zero tests** → also exit 3. This is the subtler zero:
  the file-level count looks healthy, and a scanner that only guarded that one
  prints a clean tick.
- **A test whose target could not be resolved** → a `skipped` entry naming the
  test and the reason, rendered in every summary line.
- **A test whose target sits behind a helper chain** → the same, plus a count:
  `vac002_abstained` in the `--json` summary (always present, `0` included) and
  an `N test(s) abstained on VAC-002` line in text output.

- **A skipped test** → not scanned and not counted in `checked`, but listed as a
  skip (`declared skipped (...): it never runs, so it cannot pass vacuously`)
  (#1669, #1686). The exempt forms are a test's own `.skip`, `xit`/`xtest`, and
  every test inside a `describe.skip`/`xdescribe` block, each with or without a
  table (`xit.each`, `describe.skip.each`, #1703). It never runs, so it cannot
  pass vacuously, and `LINT-006` exempts it too. Un-skipping it puts it back in
  the scan. A file whose only tests are skipped checks zero tests and abstains.
  `.only` tests run, so they are scanned.

`checked` in the JSON payload is the number of **tests** read, not files. Always
read it before believing a zero. A parameterised test (`it.each(table)(...)`, a
tagged-template table, or vitest's `it.for`) counts once, however many rows its
table has (#1703). A test that may be skipped at run time
(`it.skipIf(cond)(...)`, `it.runIf(cond)(...)`) counts as one that runs.

## Reading the output

```text
[CRITICAL] tests/cli.test.ts:41 (VAC-001)
  --help does not write the ledger: Assertion compares a value with itself; no implementation can fail it.
  → Assert the value the code under test should have produced, not the input.

3 finding(s) across 214 checked (11 skipped: VAC-002/VAC-003 (adds two numbers) [target unresolvable: ...])
2 test(s) abstained on VAC-002: the target is reached only through more than one same-file helper, ...
```

The summary line always carries the denominator and the skips. A finding count
with no denominator is not a result.

A skip is one check on one test, so a test can be counted and still have a check
it never got. With skips and no findings the line reads
`No findings in 25 test(s), but not every check ran`, never `All 25 passed`.

Test names, messages and suggestions quote the suite under review, so the text
report prints each through the shared `plain` (ADR 0051, issue 1965): a test
name cannot add a line, an escape sequence or a hidden character. `--json`
carries the values unchanged.

## Rationalizations to reject

| Rationalization                                          | Why it is wrong                                                                                                                                   |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| "It's covered, so it's tested"                           | A vacuous test executes the line and asserts nothing about it. Coverage is the reason this class survives — it satisfies the metric perfectly.    |
| "VAC-002 flagged a test I know is correct, so it's junk" | Add `// @covers <symbol>`. That converts a guess into a checked claim, permanently, for every future run.                                         |
| "0 findings, we're clean"                                | Only if `checked` is greater than zero. Read the denominator; exit 3 means the check never ran.                                                   |
| "We'll make it a required check right away"              | A new detector lands advisory. Triage the existing count first, then ratchet — otherwise the first red build teaches the team to bypass the gate. |
| "The absence assertion is fine, the test passes"         | That is the `VAC-003` defect exactly: it also passed when the code exited before doing anything. One positive assertion makes it load-bearing.    |

## Escalation

- **A VAC-001 finding is never a false positive.** It is a comparison of a value
  with itself. Fix the test.
- **A large VAC-002 count on first run usually means an unread binding form.**
  The dynamic-import and subprocess forms above are read. So is a plain
  reassignment of a module-scope `let`, anywhere in the file (#1672), when it
  reaches the target: `mod = await import('../x')`,
  `mod = (await import('../x')).default`, `mod = require('../x')`, or a
  right-hand side that names an imported binding (`store = makeStore()`). A
  reassignment that reaches nothing the scanner can read leaves the name
  unresolved: a direct call of it abstains on VAC-002 rather than being flagged;
  a method call on it is still judged. Annotate what remains, or accept the tier
  and move on — do not rewrite the suite to satisfy a heuristic.
- **An E2E suite that still shows many VAC-002 findings** is not being detected
  as browser-driver context — check that it imports its driver package or uses a
  `page`/`browser`/`driver` fixture, and read the
  `E2E context, target is the application` skip count on the summary line.
- **A finding you disagree with is a doc gap, not an argument.** Write the
  `@covers` annotation; the next reader gets the answer for free.

## Related

- `canary review-test` — `LINT-006` (zero assertions) and `SOUND-001/002/003` (a
  test that pins a value no correct implementation must produce). Cassandra
  deliberately does not duplicate either.
- `canary-promote-test` — consumes these findings as a structured verdict and
  blocks promotion on the deterministic ones.
- `canary-katana`, `canary-savant`, `canary-blackhawk` — the other Tier-0
  deterministic scanners.

[#485]: https://github.com/bop-clocktower/canary/issues/485
[#486]: https://github.com/bop-clocktower/canary/issues/486
