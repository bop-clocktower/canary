# Plan: put AGENTS.md under the CI prettier gate

Issue: [#1777](https://github.com/bop-clocktower/canary/issues/1777), item 1
only. Fleet: cicd-fleet, run fc1130. Pipeline: `harness:workflow-audit` (scoped
to the format gate), then `harness:tdd`. Date: 2026-11-30. Base: `origin/main` @
`283bca6f`.

---

## 1. Workflow audit (scoped)

**Inventory.** The format gate is `npm run format:check` in `ts/package.json`.
CI runs it in two jobs of `.github/workflows/harness-quality.yml`: `ts-validate`
("TS engine (pilot)", `working-directory: ts`, about line 426) and the skills
job (`working-directory: agents/skills`, about line 514, which runs the skills
package's own script). The workflow triggers on every `pull_request` and on
`push` to `main`, with no `paths:` filter, so M1 (path-filter correctness) has
nothing to resolve. The step is wired and fires.

**Finding, J2 gate completeness, error.** The `ts/` script globs only
`src/**/*.ts test/**/*.ts *.ts ../.github/workflows/*.yml`. No CI step runs
prettier on repo-root markdown. AGENTS.md is the canonical knowledge map and
agents edit it all the time, and at `283bca6f` it failed `prettier --check`
(lines 1576 to 1579) while every check was green. The only thing that ever ran
prettier on it was the local `.harness/hooks/quality-warner.js` write hook, so
an edit made outside that hook drifted with nothing reporting it.

Running `prettier --check '*.md'` from the root at `283bca6f` reports two files:
`AGENTS.md` and `DEPLOY_CHECKLIST.md`. Only AGENTS.md is in scope (see
assumptions).

## 2. Root cause

There are two causes, and the second is why the file was hand-wrapped:

1. **Coverage gap.** `format:check` never listed AGENTS.md, so drift could not
   go red in CI.
2. **Prettier and markdownlint conflict on that paragraph.** The text was
   `... came off it in` / `PR #1439, when ...`. Prettier's `proseWrap: always`
   reflows it so `#1439` starts a line. markdownlint (a required check, via
   `docs-lint.yml`) then reads that line as an ATX heading with no space after
   the hash (MD018). Someone wrapped it by hand to satisfy markdownlint, which
   left it out of prettier format. A plain `prettier --write` would have broken
   the required docs-lint check.

## 3. Fix

- `ts/package.json`: append `"../AGENTS.md"` to `format:check`. There is no
  `format` (write) script, so nothing else changes.
- `AGENTS.md`: reword the sentence so no wrap can start a line with `#1439`. The
  new text says that #1439 took `release.yml` off the allowlist by moving
  `contents: write` down to its publishing jobs. Then run `prettier --write`.
  The meaning is unchanged.
- Test (`ts/test/workflow-hygiene.test.ts`, describe
  `#1777 AGENTS.md is under the prettier gate`):
  - `format:check covers ../AGENTS.md` asserts the glob is in the script. It
    failed before the fix.
  - `the TS engine job runs format:check from ts/` asserts the `ts-validate` job
    still runs the script with `working-directory: ts`, which is where
    `../AGENTS.md` resolves to the root file.

## 4. Verification

- Prettier run from the root and from `ts/` (`npm run format:check`) gives the
  same result. Config is found by walking up from the file (`../.prettierrc`
  from `ts/`). `.prettierignore` is cwd-relative, but it does not list
  AGENTS.md, so the result is the same either way.
- Planted positive: with AGENTS.md restored to its `283bca6f` content,
  `npm run format:check` exits 1. With the fix, it exits 0.
- `markdownlint-cli@0.50.1 AGENTS.md` (the version CI uses) exits 0 on the
  reformatted file. It linted 1 file.

## 5. Assumptions and remediation notes

- The scope stays at AGENTS.md, as the human decided at CONFIRM (Q3 a). A root
  `*.md` glob would also reformat `DEPLOY_CHECKLIST.md`, which fails today. That
  file is left alone and reported as an adjacent finding.
- No CHANGELOG entry. The change is contributor-facing CI hygiene (a `chore`
  title), and `changelog-entry.yml` exempts it.
- The fix extends the existing step and adds no new workflow job or step, so
  `.github/required-checks.json` and `workflow-false-green.test.ts` are not
  affected.
- Item 2 of #1777 (the ratchet files) is parked and not touched here.
