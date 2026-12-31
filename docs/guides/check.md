# canary check

Did this PR add a test that proves nothing, or one that only passes in a certain
order or before midnight? Did it delete or skip one without saying so?
`canary check` scans your tests and fails only on problems in files the PR
changed. Older ones are one count, so a suite with a backlog can turn it on
today. It makes no network calls and calls no model.

## Run it

```bash
canary check tests --base origin/main
canary check tests --base origin/main --json
canary check tests
```

| Exit | Meaning                                                              |
| ---- | -------------------------------------------------------------------- |
| 0    | No new finding. Older ones may be counted                            |
| 1    | A new finding                                                        |
| 2    | A usage error, a missing path, or a baseline file that can't be read |
| 3    | A check read no test, or didn't finish. That is not a pass           |

A new finding wins over 3: if one check doesn't finish and another finds
something new, the exit code is 1 and the unfinished check is still named.

## What it checks

| Name            | Finds                                          | Same scan as                                                             |
| --------------- | ---------------------------------------------- | ------------------------------------------------------------------------ |
| `vacuity`       | Tests that pass without proving anything       | [`canary vacuity-check`](./repository-structure.md)                      |
| `isolation`     | Tests that depend on each other or their order | [`canary-savant`](../../agents/skills/claude-code/savant/SKILL.md)       |
| `time-dep`      | Tests that depend on the clock or the timezone | [`canary-blackhawk`](../../agents/skills/claude-code/blackhawk/SKILL.md) |
| `removed-tests` | Tests deleted or skipped without a record      | [`canary-katana`](../../agents/skills/claude-code/katana/SKILL.md)       |

All of them run unless `--only` picks some by name, separated by commas. More
are planned in the
[proof-first spec](../changes/proof-first/proposal.md#canary-check).

Each finding says what is wrong, why it matters and what to do. A test it could
read but not fully judge is counted as "Only partly checked", and `--json` says
which and why.

`isolation` and `time-dep` findings are suspects: they read the test files and
never run them. If the code is right as it is, put a comment with a reason on
the line or just above it, and it is no longer reported:

```ts
// savant-ignore SV003 -- the runner starts a new process for each file
process.env.MODE = 'x';

// blackhawk-ignore BH002 -- waits for a real server, which has no ready signal
await sleep(500);
```

`--json` gives the rule name to use. To confirm an `isolation` suspect by
shuffling the suite, run `canary skills run canary-savant -- tests --confirm`.

`isolation` and `time-dep` also read PHP tests, and the other two don't. On a
PHP suite run `--only isolation,time-dep`, or the exit code is 3.

## Deleted and skipped tests

`removed-tests` fails on four things:

| It finds                                       | A record excuses it |
| ---------------------------------------------- | ------------------- |
| A test that is switched off, such as `it.skip` | Yes                 |
| A test the PR deleted                          | Yes, with `--base`  |
| A marker that runs one test alone, `it.only`   | No                  |
| A record whose date has passed                 | With a later date   |

The record is `.canary/quarantine.json`, at the top of the repo. `check` reads
it and never writes it. Each finding prints the command that adds the record.
For a deleted test, commit the deletion first, run the command, then commit the
file:

```bash
BASE_REF=origin/main canary skills run canary-katana --allow-executable-skills
```

- **Deleted tests need `--base`,** because only a diff shows them. Without one
  it checks skipped tests and says that deleted ones were not checked.
- **If it can't use the base or read the record, it didn't finish.** That is
  exit 3 unless there is a new finding.
- **A renamed test counts as deleted,** and so does one moved to another file.
  When the body looks the same, the finding says what the test may be called
  now. Record it the same way. Renaming the whole file is fine.
- **A date is optional.** It is the entry's `expiry`, written as `YYYY-MM-DD`,
  and it counts until that day ends in UTC. After that, turn the test back on
  and delete the entry, or give it a later date. If a test has several entries,
  the latest date counts.
- **With `--base`, a passed date fails the run only if the PR changed that test
  file.** Run `check` without `--base` on a schedule to catch the rest.
- **A date it can't read doesn't fail.** That test is counted as "Only partly
  checked", and `--json` names it.

## With a base

- It compares your files with the commit where the branch left the base. Work
  that landed on the base since then isn't counted as yours. Uncommitted and
  untracked files are.
- It always scans the whole path. `--base` only decides what can fail.
- **Only findings the PR added fail it.** In a changed file, it scans the file's
  copy at the base too, and a finding that was already there is counted as
  older. A finding is matched by its rule and what it's on, not its line number.
  For `vacuity` that is the test's name. For `isolation` and `time-dep` it is
  the text of the line. A second copy of an old finding is new.
- A finding on a line the PR added or rewrote is new. Each added line that holds
  the finding's name or text also means one fewer can be older. So an old test
  fixed and a new one written under its name fails. An old test moved within its
  file can count as new too, when git shows it as added. An old line moved into
  another test can stay older, when git shows the lines around it as the change.
  A change to line endings alone adds no lines.
- It reads the base with `git cat-file`, so no git filter runs and nothing is
  fetched. Only the `tsconfig`/`jsconfig` files and the changed files with a new
  finding are read. Every other file at the base is laid out empty, so path
  aliases can check what exists. On a repo with tens of thousands of files that
  takes a few seconds.
- A renamed or moved test file counts as changed, and all its findings as new.
- `removed-tests` reads the checkout itself, so every skip it finds in a changed
  file counts as new.
- If it can't scan the files at the base, every finding in a changed file
  counts, and it says why.
- If a lockfile or a test config changed, it says so. That can affect tests in
  files the PR didn't change, but those findings still don't fail the run.
- **If it can't use the base, every finding counts.** It says why. Without
  `--base`, every finding counts too. `removed-tests` can't finish without the
  base it was given.

### In CI

Most CI checkouts have one commit and no base. In GitHub Actions, fetch the
history:

```yaml
- uses: actions/checkout@v7
  with:
    fetch-depth: 0
- run: npx canary check tests --base "origin/$GITHUB_BASE_REF"
```

This repo runs it on its own PRs, in
[`canary-check.yml`](../../.github/workflows/canary-check.yml).

An empty `--base` is a usage error, because it usually means a variable wasn't
set. `GITHUB_BASE_REF` is empty on a push, so run this on pull requests.

## Baselines

A baseline is a file of findings you already know about. `--baseline <file>`
lets those pass, even in a changed file. It takes the files
`canary vacuity-check`, `canary-savant` and `canary-blackhawk` write with
`--update-baseline`, and can be given more than once. `check` reads a baseline
and never writes one.

`removed-tests` takes no baseline. Its record is `.canary/quarantine.json`.

A file that is missing, unreadable or written by a tool `check` doesn't run is
exit 2, and the message names the file.

## What this can't catch

- **A PR that breaks a test it didn't change,** by editing the code or a helper
  the test uses. The finding shows up as an older one. Run `canary check tests`
  on `main` to catch it.
- **A wrong test that does check something.** It finds tests that can't fail for
  the right reason, not tests that expect the wrong value.
- **A target imported through a workspace package or a bundler-only alias.**
  Those tests are only partly checked. Aliases in `tsconfig.json` or
  `jsconfig.json` are followed. For the rest, name the target with
  `// @covers <symbol>`.

- **Some deleted tests.** A test whose title is a variable isn't seen. A record
  of an earlier deletion also excuses a later one of the same test in the same
  file.
- **Anything git ignores,** for `removed-tests`.

## How it works

| File                                                                        | What it does                                    |
| --------------------------------------------------------------------------- | ----------------------------------------------- |
| [`cli.ts`](../../ts/src/check/cli.ts)                                       | The command and its options                     |
| [`run.ts`](../../ts/src/check/run.ts)                                       | Runs the checks, decides what is new            |
| [`changes.ts`](../../ts/src/check/changes.ts)                               | What the change touched, from git               |
| [`at-base.ts`](../../ts/src/check/at-base.ts)                               | Which findings the base already had             |
| [`baselines.ts`](../../ts/src/check/baselines.ts)                           | Opens the `--baseline` files                    |
| [`vacuity.ts`](../../ts/src/check/vacuity.ts)                               | Calls the scanner behind `vacuity-check`        |
| [`isolation.ts`](../../ts/src/check/isolation.ts)                           | What each `canary-savant` rule tells the reader |
| [`time-dep.ts`](../../ts/src/check/time-dep.ts)                             | The same for `canary-blackhawk`                 |
| [`removed-tests/detector.ts`](../../ts/src/check/removed-tests/detector.ts) | Finds skipped and deleted tests with no record  |
| [`removed-tests/katana.ts`](../../ts/src/check/removed-tests/katana.ts)     | Runs `canary-katana` and reads its JSON         |
| [`script-detector.ts`](../../ts/src/check/script-detector.ts)               | Turns a skill script's JSON into findings       |
| [`shipped-script.ts`](../../ts/src/check/shipped-script.ts)                 | Starts a skill script that ships with canary    |
| [`render.ts`](../../ts/src/check/render.ts)                                 | Prints the report, and builds the JSON          |
| [`types.ts`](../../ts/src/check/types.ts)                                   | Shared shapes                                   |

The reasons behind it are in
[ADR 0058](../knowledge/decisions/0058-check-fails-only-on-changed-files.md) and
[ADR 0059](../knowledge/decisions/0059-check-runs-the-shipped-detectors.md).
