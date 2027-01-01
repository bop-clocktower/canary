# Troubleshooting

Common problems and how to fix them.

## "Canary needs an API key"

It doesn't. Canary runs as a Claude Code plugin and uses your Claude Code
session for all LLM work — there is no provider API key to set. The CLI commands
(`recommend`, `init`, `run`, `migrate`) are deterministic and make no LLM calls.
If a doc, script, or older fork tells you to set `ANTHROPIC_API_KEY` or
`CANARY_LLM_PROVIDER`, it predates v3 and is out of date.

## Canary Command Not Found

**Error:** `canary: command not found`

Canary wasn't installed, the install didn't complete, or npm's global `bin`
directory isn't on your `PATH`.

**Fix:** Install `canary-test-cli` from npm with one of the methods in the
README's [Installation section][install] (Volta, mise, or npm), on Node 22 or
later. For example:

```bash
npm install -g canary-test-cli@latest
```

If it installed but the command is still missing, add npm's global `bin`
directory (`$(npm prefix -g)/bin`) to your `PATH`, or run Canary without
installing it: `npx -p canary-test-cli canary --version`.

Canary is not a Python package. A guide that tells you to install it with `pip`
predates v6.0.0 and is out of date.

[install]: https://github.com/bop-clocktower/canary#-installation

## `canary migrate` Reports `Framework: unknown` in a Monorepo

**Symptom:** In a pnpm/npm/yarn workspace repo, `canary migrate` prints
`Framework: unknown` even though packages carry real test suites.

`migrate` resolves **one** framework for the root. It walks the workspace globs
(`pnpm-workspace.yaml`, `package.json` `workspaces`) and probes each package,
but when the packages disagree — Playwright in one, Vitest in another — no
single root framework applies, so the scalar abstains rather than picking a
winner.

The report says what the walk actually found, and that is the part to read:

```text
## Workspace

- pnpm workspace — 3 packages scanned, 2 carrying a test config.
- `apps/web-e2e/` — playwright / e2e_ui (`playwright.config.ts`)
- `apps/web/` — vitest / frontend_unit (`vitest.config.ts`)
```

**Fix:** Either re-run `canary migrate` from inside the package you want to
migrate (no flag needed — that package's own config detects normally), or name
the framework for the root with `canary migrate --framework playwright`, which
resolves its shape from the package that already declares it.

Note what `migrate` will _not_ do: propose a suite at the workspace root when a
package already carries one for that framework. It names the existing suite
under **Existing Suites Found** and proposes nothing, on `--apply` too.

## No Framework Resolved

**Error:** `No framework found for category: ...`

The classifier produced a test type that has no matching entry in the framework
registry.

**Fix:** This usually means the prompt was vague or the classifier made an
unexpected guess. Try adding the test type explicitly:

```text
/canary-write-test  API test: GET /v1/users returns 200
```

Or list the frameworks Canary knows, each with its category:

```bash
canary frameworks
```

If the category genuinely has no entry, a new registry entry is needed. See the
[canary-add-framework skill][add-framework] for how to add one.

[add-framework]: ../../agents/skills/claude-code/add-framework/SKILL.md

## Test Execution Fails After Generation

**Error:** The generated test exits with a non-zero code.

First, determine what kind of failure it is:

**Syntax/import error in the generated file:**

Canary produced code that doesn't run. This is a generation quality issue. Try a
more specific prompt and regenerate — don't hand-edit more than a line or two.

**Environment error (missing creds, wrong URL):**

The test ran but couldn't reach the system under test. Fix your environment (set
the right base URL, credentials, etc.), then rerun the test. Don't change the
test itself.

**Assertion failure (the SUT returned something unexpected):**

This is the most useful outcome — the test ran and found a real mismatch between
what you expected and what the system does. Review whether the assertion is
wrong (your prompt was imprecise) or the system is wrong (genuine bug). If it's
the latter, you just found a bug automatically.

## Classifier Confidence Is Low

**Symptom:** Canary generates a test for the wrong type (e.g., unit test when
you wanted an API test).

Low-confidence classifications happen when the prompt is ambiguous.

**Fix:** Be more explicit. Add the test type to the prompt:

```text
/canary-write-test  API test: POST /v1/orders with a valid payload
should return 201 and an order ID
```

See [Writing Good Prompts](Writing-Good-Prompts.md) for more guidance on
avoiding this.

## A Check Fails on Your Pull Request to Canary

The [contributor guide to our checks](Understanding-the-Harness.md) explains
each one and what to do when it fails.

The most common CI failures:

- **Broken markdown link** — fix the path or change to plain text
- **Line too long in docs** — wrap prose at 80 characters
- **Stale security ledger** — run `node scripts/security_ledger.mjs` and commit
  the result

## Generated File Is Empty or Malformed

**Symptom:** The output file exists but contains no test code, or contains
garbled output.

This usually means the model response in your Claude Code session was truncated
or interrupted.

**Fix:** Re-run the `/canary-write-test` command in Claude Code. If the problem
persists, narrow the prompt to a single behavior so the generation fits
comfortably in one response.

## Can't Find the Generated File

Canary always prints the output path at the end of a successful run. If you
missed it, generated files are always under:

```text
tests/generated/<category>/
```

For example, an API test for `/v1/orders` might be at:

```text
tests/generated/api/test_orders_post_201.py
```

Note: `tests/generated/` is gitignored, so it won't show in `git status`. Use
`ls` or `find` to locate files there. This lists the ones from the last hour:

```bash
find tests/generated -type f -mmin -60
```

## Plugin Install Fails: "source type not supported"

**Error:**

```text
Failed to install: This plugin uses a source type your Claude Code version
does not support. Update Claude Code and try again.
```

This error was caused by the plugin source using the `git-subdir` format, which
requires a specific Node.js runtime version to parse correctly. The root cause
is fixed — the plugin now lives at the repo root and `marketplace.json` uses a
plain GitHub URL.

If you are on an older checkout that still uses `git-subdir`, install
[Volta](https://volta.sh) to fix the Node version:

```bash
brew install volta
volta install node
```

Then restart your terminal (or `source ~/.zshrc`) and retry:

```bash
/plugin marketplace add https://github.com/bop-clocktower/canary#latest
/plugin install canary@bop-clocktower
```

## Still Stuck?

Open an issue on GitHub with:

1. The exact command you ran
2. The full error output
3. Your Node version (`node --version`)
4. Your Canary version (`canary version`)
