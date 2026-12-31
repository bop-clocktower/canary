---
name: canary-savant
description:
  Order-dependence and isolation detector for test suites. A deterministic
  static scan flags the shared-state smells which predict order-dependent tests
  - a module-level mutable a test writes to, a setup with no matching teardown,
  a mutated process singleton, an order-coupled name - with no test execution,
  so it runs anywhere node does and on every PR. An opt-in confirming pass
  (--confirm) shuffles the suite under a pinned seed and bisects the prefix to
  name the polluting test. Advisory by default; pytest, vitest and
  PHPUnit/WordPress idioms.
cli: scripts/cli.mjs
requires: [node>=20]
---

# Canary Savant

> If `canary` is not on the PATH, put `npx -y -p canary-test-cli@latest` in
> front of each `canary` command here. It runs the same CLI without installing
> it.

A test that only passes because of the tests that ran before it is a lie that
passes CI. Savant finds shared-state leakage and names the culprit. The **static
pass** is the cheap half that runs on every PR and points at the _suspects_. The
**confirming pass** (`--confirm`, opt-in) proves a leak by shuffling the suite
under a pinned seed and bisecting the prefix to name the polluter — not just the
victim.

Tier-0 by the definition in
[ADR 0015](../../../../docs/knowledge/decisions/0015-skill-capability-vocabulary.md):
deterministic, no network, no agent or LLM. Also no secrets and no dependency on
any other skill. Both passes qualify — `--confirm` runs the suite locally, which
needs no network and no model.

## Rules (static pass — suspects)

| Rule                              | Severity | Fires on                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SV001-module-mutable-global`     | medium   | A module-scope mutable (`= {}`, `= []`, `set()`, `dict()`, `list()`, or a top-level JS `let`/`var`/`const` object/array) that some line later mutates in place (`.append`/`.add`/`[...] =`/`+=`/`.attr =`). Fires on the **declaration**, the leak's source. PHP: a column-0 `$x = [` / `array(`, a `static $x` (local or class property) or a `global $x` import, fired when the file mutates it in place. A static property counts only mutations spelled `self::$x`/`static::$x`/`Name::$x`; a column-0 array counts only unindented mutations, or any mutation when some function imports it with `global` (a file-wide approximation) (`[]=`, `[..] =`, `.=`/`+=`/`??=`, `++`/`--`, `array_push`/`array_shift`/…, `->prop =`). A plain reassign never counts.                                                                                                                                                                                                                                                                                                                                                                                   |
| `SV002-missing-teardown`          | medium   | A **class/all-scoped** setup whose matching teardown is absent: pytest `setup_class`/`setUpClass`, or vitest/jest `beforeAll`. Per-test setup (`setUp`/`setup_method`/`beforeEach`) is excluded - it rebuilds state each test, so it does not leak. PHP: PHPUnit `setUpBeforeClass`/`tearDownAfterClass`, WordPress `set_up_before_class`/`tear_down_after_class` (`wpSetUpBeforeClass` is excluded: the WP base class deletes its factory data); per-test `setUp`/`set_up` are excluded.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `SV003-shared-singleton-mutation` | low      | A process-global singleton assigned without restore: `os.environ[...] =`, `sys.modules[...] =`, `process.env.X =`. Reads and `==` comparisons never fire, and neither does a file that demonstrably restores the global — a same-key (or computed-loop) restore in `afterEach`/`afterAll`/teardown/post-`yield` fixture code or an in-test `try`/`finally`, or a write-back from a snapshot saved from that global. PHP: superglobal writes (`$_GET`, `$_POST`, `$_COOKIE`, `$_SERVER`, `$_ENV`, `$_SESSION`, `$_REQUEST`, `$_FILES`, `$GLOBALS`), `putenv`, `ini_set`, `date_default_timezone_set`, `define` (never restored: a constant cannot be undefined, so only a `savant-ignore` pragma silences it), and WordPress `add_filter`/`add_action` and `update_option`/`add_option`. Only a global call counts: `$obj->add_action(...)` or `Cls::update_option(...)` is a method and never fires. Restores are `unset`, a family reassign, `putenv('K')`, `ini_restore` and `delete_option` in a `tearDown*`/`tear_down*`/`wpTearDown*` body or a `finally`, plus a matching `remove_filter`/`remove_action`/`remove_all_*` anywhere in the file. |
| `SV004-order-coupled-name`        | low      | A test name or comment that encodes ordering: `test_1_…`, a **terminal** ordinal (`test_first()`, `test_last()` - not `test_first_match_wins`), `must run before …`, `it('… run first')`. PHP files only: `function testFirst()`, `function test_first()`, `function test_1_…` (Python and JS keep the patterns above, unchanged).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

A finding is a **suspect, not a verdict.** A module dict that is only ever read
is a legitimate constant and does not fire; only a _mutated_ one does.

## Framework conditioning

The setup/teardown idioms (`SV002`) differ by ecosystem, so the rule is
conditioned on the file: Python files are read with pytest/unittest markers, JS
and TS with vitest/jest markers, and `.php` files with PHPUnit/WordPress
markers. The idioms do not collide across languages, so each file is judged by
its own ecosystem's conventions. In a PHP class that `extends` a
`WP_*UnitTestCase*` base, hook and option mutations count as restored (the
framework backs up and restores hooks and rolls back the DB per test);
superglobals do not.

## Fidelity limits (AST-lite, on purpose)

The static pass is a scanner with no parser dependency, so it ships anywhere
`node` does. The cost, stated plainly:

- **`SV001` mutation is file-scoped, not flow-scoped.** Any in-place mutation of
  a module-level name anywhere in the file indicts the declaration, even if the
  mutation sits in a helper rather than a test body. A shared-state leak is a
  shared-state leak regardless of which function does the writing.
- **`SV002` is presence-based, not pairing-based.** A file with one `setUpClass`
  and one `tearDownClass` is considered balanced even if a _second_ class lacks
  teardown. It also only judges class/all-scoped setup, so a genuinely leaky
  per-test setup (rare) is missed - the deliberate false-positive/false-negative
  trade from dogfooding.
- **Comment-blind for code rules.** `SV003` skips commented-out lines, and
  `SV002` judges both halves of its pair against a code-only projection of the
  file (comments dropped, string contents blanked) - so neither a prose mention
  of `afterAll` nor a fixture string containing one can stand in for the real
  teardown (#732). `SV004` deliberately is _not_ comment-blind, because an
  ordering note in a comment is exactly the self-reported dependence it looks
  for. The exception is a comment inside a Python or JS/TS test body that names
  no test, spec, suite or `describe`: "the replay runs before the upload"
  narrates that test's own steps (#1390). The other is a JS/TS test title in
  which a run is a thing, "suffixes a sharded run before the extension", and no
  word could make it an order (`must`, `needs`, `last`) or names a test (#2096).
- **String-aware for code anchors.** An `SV003` (or `SV004` name-pattern) match
  that _starts_ inside a string literal on its own line is rejected as fixture
  data. `SV004`'s directive-text alternatives stay unfiltered on purpose: their
  signal (test titles, docstrings) legitimately lives inside strings. In
  `.tsx`/`.jsx`, JSX children text is prose: it is masked before lines are read,
  so an apostrophe in it (`<p>It's</p>`) opens no string, and the teardown and
  restore checks read the masked source too (#1188). In every JS/TS file a quote
  inside a comment or a regex literal (`/* it's */`, `/it's/`) is not a
  delimiter either, so it cannot turn a later fixture string into code (#1192).
  Python and PHP comments are not lexed this way.
- **Template literals are data for `SV001` in JS/TS.** A `const out = {}` on a
  line inside a template (a child process's script) is not a module binding
  (#1389). Python triple-quoted strings are not read this way.
- **Restoration check is file-level.** `SV003` suppression cannot verify that a
  fixture actually applies to the mutating test, and a computed-key loop restore
  is assumed to cover the whole family — the same file-wide trade blackhawk
  makes for frozen clocks. `vi.unstubAllEnvs`/`monkeypatch` never suppress a
  direct assignment: they only undo their own mutations.
- **Line-scoped.** A declaration or call split across lines can be missed.
- **PHP heredoc/nowdoc bodies and multi-line calls** are line-scoped like every
  other multi-line construct. Continuation lines read as code.
- **PHP `$old = ini_set('k', 'v')`** (inline capture) is not recognised as a
  restore on its own; the restore must be spelled out in teardown.
- **An intermediate custom WordPress base**
  (`extends My_TestCase extends WP_UnitTestCase`) is not followed, so hooks
  there still fire.
- **PHPUnit `backupGlobals`** (phpunit.xml or attribute) is invisible to a file
  scan, so superglobal writes in such suites can be false suspects.
- **A trailing comment on a code line is not stripped for `SV003`**, the same as
  JS and Python today.
- **`--confirm` has no PHPUnit runner:** a `.php` path, or a directory whose
  test files are PHP, declines as `unknown_framework` even when the working
  directory holds a `vitest.config.*` or pytest marker.
- **A missed suspect costs less than a false one** — the same bias as
  canary-blackhawk.

## Inline suppression (per-line escape hatch)

A suite that legitimately contains a suspect line — most commonly a fixture
string feeding a tool that _tests_ these detections — can suppress a single
finding with an inline pragma, same dialect as `blackhawk-ignore`:

```py
# savant-ignore SV004 -- fixture: directive-text input the rule under test must detect
```

- **Reason required** (the `-- reason` tail) — keeps suppressions honest and
  greppable, like `eslint-disable-next-line` / `# noqa`. A bare
  `savant-ignore SV004` suppresses nothing.
- **Rule-scoped** (`SV004`, or the full `SV004-order-coupled-name`) so it never
  blanket-silences the line; another rule firing on the same line still fires.
- **Placement:** the pragma may trail the offending line or sit on the line
  directly above it. Comma-separate ids to suppress several (`SV003,SV004`).
- **Counted separately:** suppressed findings are reported as
  `N suppressed (inline savant-ignore)` and in the JSON `summary.suppressed`,
  out of the actionable total — so a genuinely clean suite can read zero
  findings while the known-OK fixtures stay visible.
- **String-guarded:** pragma text that itself sits _inside_ a string literal is
  fixture data, not a directive — it neither suppresses its own line nor the
  next one.
- **In JSX children, use a comment container.** Between JSX tags, a
  `// savant-ignore ...` line is rendered text, not a comment, so it does not
  apply (#1188); write `{/* savant-ignore SV003 -- reason */}` instead.

## Which files get scanned

A directory walk only visits **test** files — `*.test.*`, `*.spec.*`,
`test_*.py`, `*_test.py`, `*Test.php` (PHPUnit), `test-*.php` (WordPress), or
any JS/Python source under `tests/`, `test/`, `__tests__/`, `e2e/`, `spec/`. A
PHP file is walked only when its name says test, so `tests/bootstrap.php` and
`wp-tests-config.php` (whose `define()`s are the point) are not scanned. A file
named explicitly on the command line is always scanned. Supported suffixes:
`.py`, `.js`, `.jsx`, `.ts`, `.tsx`, `.mjs`, `.cjs`, `.php`. Dependency
directories (`node_modules`, `vendor`, `.venv`, …) are never walked.

A walk leaves out what git ignores, and any nested checkout: a directory below
the root with its own `.git`, such as a worktree, clone or submodule (#1362).
One that git does not ignore is listed in the JSON
`summary.skipped_nested_repos`, so a narrowed scan is visible. A test file it
can't read is not counted as scanned, and is listed in
`summary.unreadable_files`.

## Invocation

```bash
# Scan the repo's test files (advisory - always exits 0):
canary skills run canary-savant

# Scan a specific suite:
canary skills run canary-savant -- tests/unit

# Machine-readable findings:
canary skills run canary-savant -- tests --json

# Fail the step on any suspect:
canary skills run canary-savant -- tests --strict

# Usage, options, and the full rule list (exits 0):
canary skills run canary-savant -- --help
```

Exit codes:

| Code | Meaning                                                                                 |
| ---- | --------------------------------------------------------------------------------------- |
| `0`  | Advisory run (the default), or `--strict` with no suspects                              |
| `1`  | `--strict` and at least one suspect                                                     |
| `2`  | Usage error: unknown flag, bad `--seed`, or a path not found (`path not found: <path>`) |
| `3`  | `--strict` and zero files scanned (abstained, not clean)                                |

An unknown flag is rejected with `unrecognized arguments: <flag>` and exit 2.
`--seed` is validated as a determinism flag rather than being allowed to decay
into a random seed. All three failures exit 2:

| Input                              | Error                                                        |
| ---------------------------------- | ------------------------------------------------------------ |
| missing value, or a following flag | `argument --seed: expected one argument`                     |
| `abc`, `3.7`, `1e999`, `0x10`, ``  | `argument --seed: invalid int value: '<value>'`              |
| beyond ±(2^53 − 1)                 | `argument --seed: seed out of safe integer range: '<value>'` |

The last one matters because `Number()` rounds silently above 2^53 − 1, so the
seed actually used would differ from the seed asked for — the same lie the whole
flag exists to prevent.

`--seed 42` and `--seed=42` are equivalent, and both accept negative seeds
(`--seed -5`, `--seed=-5`). Use `--` to end option parsing when a path itself
starts with a dash.

### The confirming pass — dynamic confirmation (`--confirm`, opt-in)

`--confirm` runs the suite in declared order, re-runs it shuffled under a pinned
seed, and for each order-dependent victim runs it alone and **bisects the prefix
to name the polluter** — the earlier test whose state leaked. Opt-in because a
shuffled re-run at least doubles wall-clock; always prints the seed and a
copy-pasteable reproduce command.

```bash
# Confirm order-dependence, pinning the seed for reproducibility:
canary skills run canary-savant -- tests --confirm --seed 424242
```

**pytest and vitest** are both supported; savant auto-detects from the target
(extensions, then a directory scan, then config files). pytest needs a shuffle
plugin (`pytest-randomly` or `pytest-random-order`) and declines loudly if none
is installed; vitest's shuffle is built in (`--sequence.shuffle`), so no plugin
is required. Node drives the project's _own_ runner — savant orchestrates it, it
does not run in the target's language. PHP targets are static-pass only:
`--confirm` declines them (see the fidelity limits above).

**Polluter bisect is pytest-only.** vitest has no CLI-driven ordered per-test
execution, so a vitest target gets victim _detection_ (which tests break under
shuffle) but not culprit _naming_. For pytest, node ids are captured via
`--collect-only`, so class-based layouts (`file.py::Class::test`) re-run
correctly.

The text report shows a control or invisible character in a flagged line, a file
path or a confirming-pass test name as an escape (`\x1b`, `\u{202e}`), never
raw, so a comment on a scanned line cannot drive the terminal or CI log (#1959).
`--json` and the baseline keep the snippet exactly as scanned.

`--json` shape:

```json
{
  "schema_version": 1,
  "findings": [
    {
      "file": "tests/test_cache.py",
      "line": 3,
      "rule_id": "SV001-module-mutable-global",
      "severity": "medium",
      "snippet": "_CACHE = {}",
      "why": "a module-level mutable is written by a test, so state leaks into whatever test runs next"
    }
  ],
  "summary": {
    "files_scanned": 8,
    "findings": 1,
    "by_severity": { "medium": 1 },
    "suppressed": 0,
    "skipped_nested_repos": [],
    "unreadable_files": []
  }
}
```

## Baseline mode (ratchet)

An advisory scanner whose count nobody watches stops being read. Baseline mode
commits today's suspects to a file and fails only on a suspect that file does
not hold, so the backlog can shrink without blocking anyone while a new offender
still fails the PR (#1322). The same file format, comparison and exit codes are
shared by `canary-savant`, `canary-blackhawk` and `canary vacuity-check`.

```bash
# Record the current suspects (refuses to grow an existing file):
canary skills run canary-savant -- tests --update-baseline .canary/canary-savant-baseline.json

# In CI: fail only on suspects the baseline does not hold:
canary skills run canary-savant -- tests --baseline .canary/canary-savant-baseline.json

# Accept new suspects on purpose:
canary skills run canary-savant -- tests \
  --update-baseline .canary/canary-savant-baseline.json --allow-growth
```

- **Identity** is `(file, rule, anchor)`, never the line number. The anchor is
  the offending source line with whitespace runs collapsed, so adding an import
  above a suspect or re-indenting it keeps it baselined. Paths are stored
  relative to the git top-level of the baseline file (its own directory outside
  a repository), so the same baseline reads the same from the repo root, a
  package directory or a workspace script. Report lines print a path as the
  scanner reported it.
- **Duplicates count.** Identical identities form a multiset: a file holding one
  baselined line that gains a second copy has one new suspect.
- **Fixed suspects never fail.** They are reported as shrinkage; run
  `--update-baseline` to lock the smaller file in.
- The file is JSON with sorted entries, so it diffs cleanly in review:

  ```json
  {
    "schemaVersion": 1,
    "tool": "canary-savant",
    "findings": [
      {
        "file": "tests/a.spec.ts",
        "rule": "<rule id>",
        "anchor": "<line>",
        "count": 1
      }
    ]
  }
  ```

- `--json` adds a `baseline` block: `file`, `mode`, `verdict`, the counts
  `checked` (files scanned), `new`, `fixed`, `baselined`, and `entries.new` /
  `entries.fixed`.

With `--baseline` or `--update-baseline`, the baseline owns the exit code:

| Code | Meaning                                                                          |
| ---- | -------------------------------------------------------------------------------- |
| `0`  | No suspect outside the baseline (fixed ones never fail), or the file was written |
| `1`  | A suspect outside the baseline, or `--update-baseline` refused to grow the file  |
| `2`  | Usage error, or a baseline file that is missing, unreadable or malformed         |
| `3`  | The scan checked zero files: abstained, never a pass. Nothing is written         |

The baseline covers the static pass only. A victim the confirming pass
(`--confirm`) finds is never baselined, so `--strict` still fails on one.

A malformed baseline, or one written by a different tool, is exit 2, never an
empty baseline: a broken file must not be a quiet way to switch the check off.

## Fixing what it finds

| Finding | Fix                                                                                                                                             |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `SV001` | Move the mutable into a fixture that rebuilds it per test, or reset it in teardown. Module-level mutable state shared across tests is the leak. |
| `SV002` | Add the matching teardown (`teardown_method`, `afterEach`, a `yield` fixture) so acquired state is released.                                    |
| `SV003` | Use a restoring helper — pytest `monkeypatch.setenv`, or save/restore around the test — instead of assigning the global directly.               |
| `SV004` | Make the test self-contained so order stops mattering, then drop the ordering hint from the name/comment.                                       |

## Dogfooding and the `--strict` promotion path

canary runs savant's static pass over its **own** test suite on every PR
(`.github/workflows/harness-quality.yml`, the `Skills (JS)` job), **advisory**:
it prints suspects to the log and always exits 0. Tuning the rules against that
real suite dropped the backlog from 37 findings to a handful of genuine
suspects; the structural residue (savant's own suite testing SV004's
directive-text detection, #496) is suppressed with per-site `savant-ignore`
reasons and stays visible in the suppressed count. Promote to blocking by
appending `--strict` to that step once the remaining suspects are triaged (fixed
or confirmed benign) - the same advisory-first path every canary gate takes.

## Roadmap

- **Shipped:** the static pass; the dynamic confirming pass (baseline → shuffle
  → classify) with isolation + polluter bisect (pytest); vitest as a
  confirming-pass classify target; pytest node-id capture for class-based
  layouts; advisory CI gate dogfooded on canary's own suite (rules tuned to kill
  the dominant false positives).
- **Remaining:** flip the advisory gate to `--strict` once the suspect backlog
  is triaged; vitest polluter naming is out of scope until vitest gains ordered
  per-test execution. See `docs/changes/canary-savant/proposal.md`.
