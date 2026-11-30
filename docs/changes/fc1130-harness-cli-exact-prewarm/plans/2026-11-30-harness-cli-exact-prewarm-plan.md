# Prewarm `$HARNESS_CLI_EXACT` through the retry (#1683)

Fleet-command run fc1130, cicd-fleet lane. Refs #1683, #1533.

## Root cause

Each harness workflow resolves the floating `HARNESS_CLI` (`@14`) once, through
`scripts/retry-fetch.mjs`. That warms the npx cache for the **range** spec.
Every later step then runs `npx --yes -p "$HARNESS_CLI_EXACT"`, a **different**
spec (`@14.x.y`), so npx can resolve and fetch again. Those fetches have no
retry. A registry blip there, such as the E404 on a just-published transitive
tarball in run 45224318526, turns a required check red with no `::warning::`.

`harness-architecture.yml` already prewarms the exact spec inside its resolve
step. Two required-check workflows did not:

| Workflow               | Required check | Unwarmed exact-spec uses                         |
| ---------------------- | -------------- | ------------------------------------------------ |
| `harness-security.yml` | `security`     | 3 (validate, check-deps, check-security)         |
| `harness-quality.yml`  | `validate`     | 8 (drift gates, check-docs, cleanup, check-perf) |

The issue named only `harness-security.yml`. The lane found the same gap in
`harness-quality.yml`.

## Fix

In each resolve step (`id: harness-cli`), build `HARNESS_CLI_EXACT`, prewarm it,
then export it:

```sh
node scripts/retry-fetch.mjs -- \
  npx --yes -p "$HARNESS_CLI_EXACT" harness --version >/dev/null
```

(The workflows keep it on one line.) This is the same shape as
`harness-architecture.yml`. Only the fetch is retried; no check runs inside the
helper.

Putting the prewarm in the resolve step, not in a new step, keeps the existing
`steps.harness-cli.outcome == 'success'` guards in `harness-quality.yml`
correct. A prewarm that never succeeds fails the resolve step, and the scans
abstain as they already do for a failed resolve.

## Tests (written first, watched fail)

`ts/test/harness-cli-fetch-retry.test.ts`:

- **General invariant:** every workflow under `.github/workflows` that runs
  `-p "$HARNESS_CLI_EXACT"` must, in each job, have a retry-wrapped exact-spec
  `--version` prewarm before its first use. Before the fix this reported 11
  violations (8 in quality, 3 in security). The denominator asserts that
  architecture, quality and security are all found.
- **Planted positive:** removing the prewarm from `harness-architecture.yml`
  makes the checker report its check-deps and validate steps.
- The fetch counts for quality and security go from 1 to 2.
- The resolve-step run under bash with a stub `npx` now covers all three
  workflows. It asserts the prewarm asks for the exact spec, and that a blip on
  the prewarm itself is retried with one `::warning::`.

`ts/test/harness-cli-exact-pin.test.ts`: the export assertion now accepts the
build-then-export form used by architecture.

## Assumptions

- npx caches per runner, so the invariant is per job. Today only one job in each
  workflow uses the exact spec.
- Workflows that use only the range `$HARNESS_CLI` (`arch-snapshot.yml`), or
  `npm install -g` (`harness.yml`, `refresh-arch-baseline.yml`), are out of
  scope. The general test confirmed that no other workflow uses the exact spec.
- The prewarm adds one npx call per job, and it is a cache hit in the normal
  case.

## Workflow audit (harness:workflow-audit, scoped to the two files)

Neither file has path filters. Both have top-level
`permissions: contents: read`, and every action is SHA-pinned. No
`${{ github.event.* }}` value is interpolated into `run:`. The only finding is
the #1683 gap, an unretried fetch on a required check, which this change fixes.
