---
name: canary-fail-fast
description:
  Surface test failures fast and loud — audit a Playwright config for fail-fast
  knobs (maxFailures/forbidOnly/retries) and print a loud, categorized failure
  digest to the CI log + ::error annotations at run end, failing the step so the
  signal can't be missed. Self-contained (bundles its own Playwright JSON parser
  and failure categorizer).
cli: scripts/cli.mjs
requires: [node>=20]
---

# Canary Fail-Fast

> If `canary` is not on the PATH, put `npx -y -p canary-test-cli@latest` in
> front of each `canary` command here. It runs the same CLI without installing
> it.

Make test failures **fast** (abort a broken run early) and **loud** (surface in
the CI log + Checks, not a file). Two halves:

1. **Fail-fast config audit** — flags the absence of `maxFailures`,
   `forbidOnly`, and `retries` in a `playwright.config.*`.
2. **Loud run-end digest** — a terse, categorized failure summary to stdout +
   `::error` annotations, with a non-zero exit.

Self-contained: it bundles a minimal Playwright JSON parser and the failure
categorizer, so it has no dependency on any other skill.

Test titles and files are a pull request's text in CI, so every `::error` is
built by the shared `lib/hardening/workflow-command.mjs` and each digest line
goes through `plain` (ADR 0051, #1965): a newline in a title cannot forge a
second annotation. An unparseable results file is reported by position, never by
quoting its bytes.

## Fail-fast config (paste into `playwright.config.ts`)

```ts
export default defineConfig({
  // Fail fast in CI: abort once enough has clearly broken, never on local runs.
  forbidOnly: !!process.env.CI, // a stray test.only fails the build
  maxFailures: process.env.CI ? 10 : 0, // stop the run after 10 failures in CI
  retries: process.env.CI ? 2 : 0, // absorb flakes in CI; surface them locally
  // ...your existing config
});
```

## Invocation

```bash
# Loud failure digest from a Playwright JSON run (exits non-zero on failures):
canary skills run canary-fail-fast -- --results test-results/results.json

# Audit the fail-fast config:
canary skills run canary-fail-fast -- --config playwright.config.ts

# Both at once:
canary skills run canary-fail-fast -- \
  --results test-results/results.json \
  --config playwright.config.ts

# Usage and the full flag list (exits 0):
canary skills run canary-fail-fast -- --help
```

At least one of `--results` / `--config` is required. The config audit alone
never fails the build. Exit codes:

| Code | Meaning                                                                                              |
| ---- | ---------------------------------------------------------------------------------------------------- |
| `0`  | At least one test executed and none failed, or the config audit alone ran                            |
| `1`  | A test failed (so the CI step fails), a file is unreadable, or no flag given                         |
| `2`  | Usage error: an unknown flag or a flag missing its value                                             |
| `3`  | Abstained: no test executed — none listed, or every one skipped (#1934) or of unknown status (#2074) |

An abstention prints `ABSTAINED: 0 of N tests executed` and never the
`0 failing tests` line. "0 failing" out of zero executed tests is not a pass:
nothing was checked, so the denominator is tests executed, not tests listed.

A test of unknown status (no `status`, or `unknown`) counts as not executed, in
this skill and in `canary-test-reporter` alike: a run of only such tests
abstains, and beside real results the real results decide, with the unknown ones
counted on the pass line. If one of its attempts failed, the test did run, and
it counts as a failure (or as flaky, if a retry passed).

## CI wiring (GitHub Actions)

Run after the Playwright step with `if: always()` so the digest surfaces even
when the test step already failed:

```yaml
- name: Run Playwright
  run:
    npx playwright test --reporter=json --output-file=test-results/results.json

- name: Fail-fast digest
  if: always()
  run: |
    canary skills run canary-fail-fast --allow-executable-skills -- \
      --results test-results/results.json
```
