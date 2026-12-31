---
name: canary-blackhawk
description:
  Temporal-dependency linter for test files — statically flags tests that lean
  on wall-clock time, a real delay, or the local timezone, the ones that pass
  all day and fail at midnight, across a DST boundary, or on Feb 29. Suppresses
  itself when the file already installs a frozen clock (fake timers, freezegun,
  time_machine, MockDate, ClockMock, php-mock, Carbon::setTestNow). Python,
  JS/TS and PHP (including WordPress idioms). Self-contained, deterministic,
  advisory by default.
cli: scripts/cli.mjs
requires: [node>=20]
---

# Canary Blackhawk

> If `canary` is not on the PATH, put `npx -y -p canary-test-cli@latest` in
> front of each `canary` command here. It runs the same CLI without installing
> it.

A test that reads the wall clock is a test with a scheduled outage. It passes
every run you watch, then fails at 23:59:59, on the Sunday the clocks move, or
on Feb 29. Blackhawk finds those lines before the calendar does.

Tier-0 deterministic analysis: no LLM, no network, no secrets, no dependency on
any other skill.

## Rules

| Rule                           | Severity | Fires on                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BH001-wall-clock`             | high     | `Date.now()`, bare `new Date()`, `moment()`, `datetime.now()` / `.today()` / `.utcnow()`, `date.today()`, `time.time()`, `pd.Timestamp.now()`                                                                                                                                                                                                                                |
| `BH002-real-delay`             | medium   | `time.sleep(n)` and `setTimeout(fn, n)` with a literal `n > 0`                                                                                                                                                                                                                                                                                                               |
| `BH003-local-timezone`         | medium   | `toLocaleString` / `toLocaleDateString` / `toLocaleTimeString` unless the call's options (second) argument pins `timeZone` to a string literal (`d.toLocaleString('en-US', { timeZone: 'UTC' })`; an object in the locales slot does not pin), `strftime('…%Z…')` or `%z`. A numeric-literal receiver (`(5000).toLocaleString('en-US')`, `5000n.toLocaleString()`) is exempt |
| `BH004-naive-datetime-compare` | low      | a comparison against `datetime(2024, …)` or `strptime(…)` with no `tzinfo` / `timezone.utc` / `ZoneInfo` / `pytz` on the line                                                                                                                                                                                                                                                |

### PHP (core + WordPress)

A `.php` file is matched against a separate PHP token set, and only that set —
`date(2024, 1, 1)` is a Python constructor and `sleep(1)` a plausible JS helper,
so the PHP tokens never fire on other languages (and JS/Python tokens never fire
on PHP). PHP names are matched case-insensitively, and a method, static or
variable call (`$clock->time()`, `Clock::date()`, `$date(`) or a declaration
(`function time()`) is never read as the builtin.

| Rule    | Fires on (PHP)                                                                                                                                                                                                                                                                                                                                                            |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BH001` | `time()`, `date(fmt)` / `gmdate(fmt)` with no timestamp, `mktime()`, `strtotime('now' / '+1 day' / 'tomorrow' / …)` with no base timestamp, `microtime()`, `hrtime()`, `new DateTime` / `DateTimeImmutable` with no argument or `'now'`, `date_create()`, `Carbon::now()` / `today()`; WordPress `current_time()`, `current_datetime()`, `wp_date(fmt)`, `date_i18n(fmt)` |
| `BH002` | `sleep(n)`, `usleep(n)`, `time_nanosleep(s, ns)` with a literal delay `> 0`                                                                                                                                                                                                                                                                                               |
| `BH003` | `date(…)` (the local-time twin of `gmdate`), `mktime(…)` with arguments, `strftime(…)`, `new IntlDateFormatter` / `IntlDateFormatter::create()`, `setlocale(…)` to anything but `'C'` / `'POSIX'`, `date_default_timezone_set(…)` / `new DateTimeZone(…)` to anything but a UTC literal, `date_default_timezone_get()`                                                    |
| `BH004` | a comparison against `new DateTime('2024-…')` or `strtotime(…)` with no `DateTimeZone` / `UTC` / `GMT` / `+00:00` / `Z` on the line; `DAY_` / `WEEK_` / `MONTH_` / `YEAR_IN_SECONDS` in `+` / `-` timestamp arithmetic (a calendar day is not always 86400 s)                                                                                                             |

`checkdate()` is a pure validator, so it fires only through a clock read in its
arguments: `checkdate(2, 29, (int) date('Y'))` is a `BH001`,
`checkdate(2, 29, 2024)` is fine. The `gmdate()` → `date()` swap that passes on
a UTC runner and fails anywhere else is exactly a `BH003`:
`gmdate('Y-m-d', $ts)` fires nothing, `date('Y-m-d', $ts)` fires `BH003`.

A pinned constructor is never flagged: `new Date('2024-01-01T00:00:00Z')`,
`moment('2024-01-01')`, and `datetime(2024, 1, 1)` on its own are all fine.

## Framework-conditioned suppression (the important part)

The single biggest failure mode of a temporal linter is firing on tests that
**already handle time correctly**. So when a file installs a frozen clock, every
clock-dependent rule (`BH001`, `BH002`, `BH004`) goes quiet for that file.
Markers:

`vi.useFakeTimers` · `vi.setSystemTime` · `jest.useFakeTimers` ·
`jest.setSystemTime` · `sinon.useFakeTimers` · `MockDate` · `freeze_time` /
`freezegun` · `time_machine`

PHP: `ClockMock` / `@group time-sensitive` (Symfony) · `PHPMock` /
`getFunctionMock` / `php-mock` · `setTestNow` (Carbon) · the WordPress
`pre_option_gmt_offset` / `pre_option_timezone_string` filters

Two deliberate choices inside that:

- **Suppression is file-wide, not block-scoped.** `vi.useFakeTimers()` inside a
  `beforeEach` governs tests declared above it, and answering "is the clock
  frozen _here_" accurately needs a real parser. Blackhawk errs toward silence.
- **`BH003` is never suppressed.** Freezing the clock pins _when_ a test runs,
  never _where_. A frozen clock does not stop `toLocaleString()` from returning
  a different string on a developer laptop than on a UTC runner.
- **`BH003` cannot see types.** `count.toLocaleString('en-US')` stays flagged
  even when `count` is a number, because the receiver may be a `Date`; only a
  numeric literal is exempt. A pinned locale alone never exempts a call, since a
  date still renders in the host zone. Only a string-literal zone exempts a
  call: `{ timeZone: tz }`, the `{ timeZone }` shorthand, `undefined`,
  `process.env.TZ` and `resolvedOptions().timeZone` may all be the host zone, so
  they stay flagged, and so does a pin inside a comment, a string, a nested call
  or one branch of a ternary. The literal must also be the last thing in the
  object that can set the zone: `{ ...opts, timeZone: 'UTC' }` is exempt, but
  `{ timeZone: 'UTC', ...opts }`, a later `timeZone` key, or a later computed
  key (`[key]: tz`) can override it, so the call stays flagged. The exemption is
  line-based: a call whose arguments continue onto a later line is not seen, so
  it stays flagged.

`BH001` also stays quiet on a baseline captured only for comparison: a bare
clock read (`const before = Date.now()`) whose every later use is one end of a
bracket (#2096). The same value must be asserted at or after it and at or before
a later clock read. A one-sided bound still reports, because
`expect(FIXTURE.expiresAt).toBeGreaterThan(now)` is a calendar bomb of the same
shape.

## Inline suppression (per-line escape hatch)

File-wide frozen-clock suppression is too coarse when one intentional real wait
sits among otherwise-deterministic tests. An inline pragma silences a single
finding:

```js
// blackhawk-ignore BH002 -- real MongoDB claim race; deterministic wait impossible
await new Promise((r) => setTimeout(r, 25));
```

- **Reason required** (the `-- reason` tail) — keeps suppressions honest and
  greppable, like `eslint-disable-next-line` / `# noqa`.
- **Rule-scoped** (`BH002`, or the full `BH002-real-delay`) so it never
  blanket-silences the line; a `BH001` on the same line still fires.
- **Placement:** the pragma may trail the offending line or sit on the line
  directly above it. Comma-separate ids to suppress several (`BH002,BH004`).
- **In JSX children, use a comment container.** Between JSX tags, a
  `// blackhawk-ignore ...` line is rendered text, not a comment, so it does not
  apply (#1188); write `{/* blackhawk-ignore BH001 -- reason */}` instead.
- **Counted separately:** suppressed findings are reported as `N suppressed`,
  out of the actionable total — so a genuinely clean suite can read zero
  findings while the known-OK waits stay visible.

## Fidelity limits (regex/AST-lite, on purpose)

Blackhawk is a line scanner with no TypeScript parser dependency, so it ships
anywhere `node` does. The cost, stated plainly:

- **Line-scoped.** A call split across lines (`setTimeout(\n  fn,\n  500\n)`) is
  missed, as is a `setTimeout` whose callback body contains a comma.
- **Comment-blind, one level deep.** Lines starting with `#`, `//`, `*`, `/*`,
  or a docstring quote are skipped; a multi-line block comment whose inner lines
  do not start with `*` is still scanned. In a `.php` file a trailing `//`, `#`
  or `/*` comment after code is cut off too (`#[…]` is an attribute, not a
  comment); other languages keep the whole line. The cut is at the first marker,
  so code after an inline `/* … */` on the same line is not scanned.
- **String-aware, one line deep.** A match that _starts_ inside a string literal
  on its own line is rejected as fixture data (`pyFile('time.sleep(1)')` does
  not fire), while an anchor whose pattern merely reaches into quotes
  (`strftime('..%Z')`) still does; template `${...}` interpolation is code. A
  string spanning lines is only seen on its opening line, so a fixture blob's
  continuation lines are still scanned like code. In `.tsx`/`.jsx`, JSX children
  text is prose: it is masked before the line is read, so an apostrophe in it
  (`<p>It's</p>`) opens no string and a rule pattern in it never fires (#1188).
  In every JS/TS file a quote inside a comment or a regex literal (`/* it's */`,
  `/it's/`) is not a delimiter either, so it cannot turn a later fixture string
  into code (#1192). Python and PHP comments are not lexed this way.
- **No type awareness.** `.toLocaleString()` on a `Number` reads the same as on
  a `Date`.
- **Suppression is a substring match.** A mention of `freezegun` in a comment
  silences the file. That direction is intentional: a missed finding costs less
  than a false one. The PHP markers are broad on purpose, and it costs coverage:
  `getFunctionMock` silences the clock rules even when it mocks `rand()`, and
  the WordPress `pre_option_*` filters (which pin the site timezone, not the
  clock) are grouped with the frozen clocks as #1107 asks. A PHP call inside a
  PHPUnit argument list (`assertGreaterThan(strtotime(…), $x)`) is not a
  comparison, so it is not a `BH004`.

## Which files get scanned

A directory walk only visits **test** files — `*.test.*`, `*.spec.*`,
`test_*.py`, `*_test.py`, PHPUnit's `*Test.php`, WordPress's `test-*.php`, or
any supported source under `tests/`, `test/`, `__tests__/`, `e2e/`, `spec/`. A
file named explicitly on the command line is always scanned, test-looking or
not. Supported suffixes: `.py`, `.js`, `.jsx`, `.ts`, `.tsx`, `.mjs`, `.cjs`,
`.php`.

A walk leaves out what git ignores, and any nested checkout: a directory below
the root with its own `.git`, such as a worktree, clone or submodule (#1362).
One that git does not ignore is listed in the JSON
`summary.skipped_nested_repos`, so a narrowed scan is visible. A test file it
can't read is not counted as scanned, and is listed in
`summary.unreadable_files`.

## Invocation

```bash
# Scan the repo's test files (advisory — always exits 0):
canary skills run canary-blackhawk

# Scan a specific suite:
canary skills run canary-blackhawk -- tests/e2e

# Machine-readable findings:
canary skills run canary-blackhawk -- tests --json

# Fail the step on any finding:
canary skills run canary-blackhawk -- tests --strict

# Usage, options, and the full rule list (exits 0):
canary skills run canary-blackhawk -- --help
```

An unknown flag is rejected with `unrecognized arguments: <flag>` and exit 2;
use `--` to end option parsing when a path itself starts with a dash.

Exit codes:

| Code | Meaning                                                                   |
| ---- | ------------------------------------------------------------------------- |
| `0`  | Advisory run (the default), or `--strict` with no findings                |
| `1`  | `--strict` and at least one finding                                       |
| `2`  | Usage error: unknown flag, or a path not found (`path not found: <path>`) |
| `3`  | `--strict` and zero files scanned (abstained, not clean)                  |

The text report shows a control or invisible character in a flagged line or a
file path as an escape (`\x1b`, `\u{202e}`), never raw, so a comment on a
scanned line cannot drive the terminal or CI log (#1959). `--json` and the
baseline keep the snippet exactly as scanned.

`--json` shape:

```json
{
  "schema_version": 1,
  "findings": [
    {
      "file": "tests/clock.spec.ts",
      "line": 12,
      "rule_id": "BH001-wall-clock",
      "severity": "high",
      "snippet": "const t = Date.now();",
      "why": "reads the wall clock, so the assertion depends on when the suite runs..."
    }
  ],
  "summary": {
    "files_scanned": 8,
    "findings": 1,
    "by_severity": { "high": 1 },
    "suppressed": 0,
    "skipped_nested_repos": [],
    "unreadable_files": []
  }
}
```

## Baseline mode (ratchet)

An advisory scanner whose count nobody watches stops being read. Baseline mode
commits today's findings to a file and fails only on a finding that file does
not hold, so the backlog can shrink without blocking anyone while a new offender
still fails the PR (#1322). The same file format, comparison and exit codes are
shared by `canary-savant`, `canary-blackhawk` and `canary vacuity-check`.

```bash
# Record the current findings (refuses to grow an existing file):
canary skills run canary-blackhawk -- tests --update-baseline .canary/canary-blackhawk-baseline.json

# In CI: fail only on findings the baseline does not hold:
canary skills run canary-blackhawk -- tests --baseline .canary/canary-blackhawk-baseline.json

# Accept new findings on purpose:
canary skills run canary-blackhawk -- tests \
  --update-baseline .canary/canary-blackhawk-baseline.json --allow-growth
```

- **Identity** is `(file, rule, anchor)`, never the line number. The anchor is
  the offending source line with whitespace runs collapsed, so adding an import
  above a finding or re-indenting it keeps it baselined. Paths are stored
  relative to the git top-level of the baseline file (its own directory outside
  a repository), so the same baseline reads the same from the repo root, a
  package directory or a workspace script. Report lines print a path as the
  scanner reported it.
- **Duplicates count.** Identical identities form a multiset: a file holding one
  baselined line that gains a second copy has one new finding.
- **Fixed findings never fail.** They are reported as shrinkage; run
  `--update-baseline` to lock the smaller file in.
- The file is JSON with sorted entries, so it diffs cleanly in review:

  ```json
  {
    "schemaVersion": 1,
    "tool": "canary-blackhawk",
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
| `0`  | No finding outside the baseline (fixed ones never fail), or the file was written |
| `1`  | A finding outside the baseline, or `--update-baseline` refused to grow the file  |
| `2`  | Usage error, or a baseline file that is missing, unreadable or malformed         |
| `3`  | The scan checked zero files: abstained, never a pass. Nothing is written         |

A malformed baseline, or one written by a different tool, is exit 2, never an
empty baseline: a broken file must not be a quiet way to switch the check off.

## CI wiring (GitHub Actions)

Advisory first, then promote to blocking once the backlog is drained and the
signal is trusted — the same path every canary gate takes.

```yaml
- name: Temporal-dependency lint (advisory)
  run: canary skills run canary-blackhawk --allow-executable-skills -- tests
# Once clean, add --strict to make new offenders fail the PR:
# run: canary skills run canary-blackhawk --allow-executable-skills -- tests --strict
```

## Fixing what it finds

| Finding | Fix                                                                                                                                                                                             |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BH001` | Freeze the clock (`vi.useFakeTimers()` + `vi.setSystemTime(...)`, `@freeze_time("2024-01-01")`, `ClockMock`, `Carbon::setTestNow()`) or inject a clock the test controls.                       |
| `BH002` | Advance a fake timer (`vi.advanceTimersByTime(500)`) or await the real condition instead of a duration.                                                                                         |
| `BH003` | Assert on a UTC representation (`toISOString()`, `strftime('%Y-%m-%dT%H:%M:%SZ')` on a UTC datetime), or pin the locale and timezone explicitly.                                                |
| `BH004` | Attach a timezone: `datetime(2024, 1, 1, tzinfo=timezone.utc)`, `new DateTime('2024-01-01', new DateTimeZone('UTC'))`; step whole days with `->modify('+1 day')` instead of `+ DAY_IN_SECONDS`. |
