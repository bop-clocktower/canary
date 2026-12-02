# Learnings rewrap guard (#1820)

**Keywords:** pre-commit, markdownlint, MD013, learnings, word-wrap,
append-only, harness-skills

## Overview

`.harness/learnings.md` is append-only, and most appends come from harness
skills that write each learning as one unwrapped bullet. PR #1815 rewrapped the
file to 80 columns and named it explicitly in the required `docs-lint` workflow
(`.github/workflows/docs-lint.yml`), so `MD013` (`.markdownlint.json`,
`line_length: 80`) now runs on it. The next skill append past 80 columns would
turn `docs-lint` red on whatever PR carries it, and its author would have to
rewrap lines they did not write.

Goal: a learning appended by a harness skill as a single long bullet passes
`markdownlint` with no manual rewrap, and a test proves it.

Out of scope: making the upstream harness learnings writer wrap (tracked by the
issue as the upstream option), and the `markdownlint-disable-file MD013`
fallback. Both were declined by the human in the fleet route.

## Decisions made

The fleet route settled the main fork (canary-side guard, chosen by the human).
Brainstorming ran autonomously; the EVALUATE answers below come from that
settled scope rather than an interactive round.

| #   | Decision                                                                                                         | Rationale                                                                                                                                                                                                                                           |
| --- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Guard runs in `.githooks/pre-commit`, before the markdownlint step                                               | The hook already lints staged markdown (`.githooks/pre-commit`, step 2). Running the rewrap first means markdownlint verifies the rewrap's output in the same commit.                                                                               |
| D2  | Wrap with a zero-dependency Node word-wrapper, not `prettier --prose-wrap always`                                | Prettier reformats the whole file (emphasis, list markers, untouched paragraphs), which breaks the "do not reflow history" rule. A worktree also has no root `node_modules` (there is no root `package.json`), so prettier is not resolvable there. |
| D3  | "New" means a staged line that is not present in the `HEAD` version of the file (line multiset)                  | Overlong lines already in `HEAD` are either lint-clean (no whitespace past column 80) or are someone else's problem. Untouched lines are never rewritten.                                                                                           |
| D4  | Only overlong new lines are split. Lines are never joined                                                        | Splitting is enough to satisfy MD013 and keeps the diff to the lines the author added.                                                                                                                                                              |
| D5  | Continuation indent = width of the list marker (a dash marker gives two spaces), otherwise the line's own indent | Matches the existing file, which #1815 rewrapped with two-space continuations.                                                                                                                                                                      |
| D6  | Unbreakable tokens (URLs, long code spans) overflow on their own line; no loop                                   | MD013 ignores a line with no whitespace past the limit, so an overflowing single token is lint-clean. Greedy wrapping always consumes at least one word per line, so it terminates.                                                                 |
| D7  | Never start a continuation line with a block marker (`-`, `*`, `+`, `1.`, `1)`, `#`, `>`)                        | Inside a list item, a continuation that starts with a dash marker would become a nested list and change the rendered document.                                                                                                                      |
| D8  | Skip headings, tables, and fenced code blocks                                                                    | `.markdownlint.json` sets `code_blocks: false` and `tables: false`; headings in this file are short.                                                                                                                                                |
| D9  | The rewrap applies to the index blob, and to the working tree only when it matched the index                     | Re-staging with `git add` would also stage unstaged hunks of a partially staged file. Writing the index directly (`git hash-object -w` + `git update-index --cacheinfo`) keeps those hunks out of the commit.                                       |
| D10 | Loud `SKIPPED` line when node or the script cannot be resolved; no silent skip                                   | A zero-denominator skip is an abstention, not a pass (#650 precedent in the same hook). The commit still proceeds, and markdownlint plus CI still gate the file.                                                                                    |

## Approaches considered

**Approach 1: zero-dependency Node wrapper over new lines (chosen).** A pure
function `rewrapNewLines(staged, head, width)` plus a small CLI that reads the
index and `HEAD` blobs through git and writes the index. Complexity: low. Risk:
the wrapper must not change markdown semantics; mitigated by D7 and D8 and by
tests.

**Approach 2: `prettier --prose-wrap always` scoped to the file.** Complexity:
low to write. Tradeoffs: reflows untouched history and other markdown
constructs, needs a resolvable prettier (absent in worktrees), and its output
depends on the prettier version. Rejected (D2).

**Approach 3: CI-side autofix commit.** A workflow that rewraps and pushes a fix
commit. Tradeoffs: needs a write token on PR runs, which the read-only
`docs-lint` workflow deliberately avoids (#1267), and it fixes the problem after
the red check, not before. Rejected.

## Technical design

- `scripts/lib/learnings-wrap.mjs` exports
  `rewrapNewLines(staged, head, width = 80)` returning `{ text, wrapped }`,
  where `wrapped` counts the lines split. Pure, no I/O.
- `scripts/learnings_rewrap.mjs` is the CLI. It works from `process.cwd()` (the
  hook runs at the repo root) and takes an optional `--file <path>` (default
  `.harness/learnings.md`).
  1. Read the staged blob with `git show :<path>`. If the path is not staged as
     added or modified, print that nothing was checked and exit 0.
  2. Read `git show HEAD:<path>`; treat a missing blob as empty (new file).
  3. Run `rewrapNewLines`. With zero lines wrapped, exit 0 and say so.
  4. Otherwise write the new blob to the index. If the working-tree file was
     byte-identical to the staged blob, write it there too; else leave the
     working tree alone and say so.
  5. Exit 2 on any git failure, with the reason.
- `.githooks/pre-commit` gains a step before markdownlint: when
  `.harness/learnings.md` is staged, run the CLI. If `node` or the script is
  missing, print a `SKIPPED` line that states the file was not rewrapped.

## Integration points

### Entry points

New script
[`scripts/learnings_rewrap.mjs`](../../../scripts/learnings_rewrap.mjs) and
library
[`scripts/lib/learnings-wrap.mjs`](../../../scripts/lib/learnings-wrap.mjs),
called from `.githooks/pre-commit`.

### Registrations required

Both files go into both `entropy.entryPoints` lists in `harness.config.json`.

### Documentation updates

- `CHANGELOG.md` Unreleased entry.
- `AGENTS.md` ("First-time clone setup") lists the hook's steps and is now
  missing this one. Out of this PR's scope (another PR owns `AGENTS.md`); noted
  as a follow-up in the PR body.

### Architectural decisions

None. Small change.

### Knowledge impact

None beyond the hook's own comment.

## Success criteria

- When a commit stages `.harness/learnings.md` with a new bullet longer than 80
  columns, the hook shall rewrap it so the committed file passes `markdownlint`
  MD013.
- Lines present in `HEAD` shall be byte-identical after the hook runs.
- When a new line holds a token longer than the width, the result shall
  terminate and contain no whitespace past column 80.
- Running the rewrap twice shall produce the same output as running it once.
- When `.harness/learnings.md` is not staged, the hook shall not run the rewrap
  and shall leave the file untouched.
- When the file is partially staged, unstaged hunks shall stay out of the
  commit.
- If the rewrap cannot run, the hook shall print a `SKIPPED` line.

## Implementation order

1. Failing tests: unit tests for `rewrapNewLines`, and hermetic git-repo tests
   for the hook step.
2. Library and CLI.
3. Hook step.
4. Registrations, CHANGELOG, provenance.
