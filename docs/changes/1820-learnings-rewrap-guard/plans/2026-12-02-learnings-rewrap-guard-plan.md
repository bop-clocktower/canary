# Plan: learnings rewrap guard (#1820)

**Spec:** `docs/changes/1820-learnings-rewrap-guard/proposal.md` **Phase:** 1 of
1 (complexity: low). **Integration tier:** small.

## Observable truths

1. A staged `.harness/learnings.md` whose new bullet runs past 80 columns is
   committed wrapped, and `markdownlint` MD013 passes on it.
2. Lines present in `HEAD` are byte-identical after the hook runs.
3. A token longer than the width overflows on its own line; wrapping terminates.
4. The rewrap is idempotent.
5. A commit that does not stage the file never runs the rewrap.
6. Unstaged hunks of a partially staged file stay out of the commit.
7. A missing script produces a `SKIPPED` line, not silence.

## Tasks

### Task 1: failing unit tests for the wrapper (RED)

**Files:** `ts/test/learnings-wrap.test.ts`

Import `rewrapNewLines` from `scripts/lib/learnings-wrap.mjs`. Cases: long
appended bullet is wrapped with a two-space continuation and every line is at
most 80; lines from `HEAD` are untouched even when long; an unbreakable URL
overflows alone and the call terminates; the output is idempotent; a
continuation never starts with a block marker; fenced code, headings and tables
are skipped; a new file (empty `HEAD`) wraps all overlong lines.

### Task 2: failing hook tests (RED)

**Files:** `ts/test/precommit-learnings-rewrap.test.ts`

Hermetic git repo, copying `.githooks/pre-commit` and the two scripts. Cases:
staged long bullet is rewrapped in the index and working tree; an unrelated
commit leaves an unwrapped working-tree learnings file alone; a partially staged
file keeps its unstaged hunk out of the index; a missing script prints
`SKIPPED`. Then run `markdownlint` (when resolvable) on the rewrapped output.

Commit and push both RED tasks.

### Task 3: implement the wrapper (GREEN)

**Files:** `scripts/lib/learnings-wrap.mjs`

Greedy word wrap per spec D3-D8.

### Task 4: implement the CLI (GREEN)

**Files:** `scripts/learnings_rewrap.mjs`

Reads `:path` and `HEAD:path` via git, writes the index with
`git hash-object -w --stdin` and `git update-index --cacheinfo`, mirrors to the
working tree only when it equalled the staged blob (D9).

### Task 5: wire the hook

**Files:** `.githooks/pre-commit`

New step 2, before markdownlint, gated on the file being staged, with a loud
`SKIPPED` when node or the script is missing.

### Task 6: registrations and docs

**Files:** `harness.config.json` (both `entropy.entryPoints` lists),
`CHANGELOG.md`, `docs/changes/1820-learnings-rewrap-guard/provenance.json`.

`[checkpoint:human-verify]` is not used: the fleet lane is autonomous.

## Verification

Four gates from `ts/` (build, typecheck, format:check, test) plus
`markdownlint-cli@0.50.1` over the changed markdown. The lane's own commits go
through the edited hook.
