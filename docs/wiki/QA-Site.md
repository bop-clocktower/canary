# QA Site

A static site that answers two questions about a project's tests: what should I
worry about, and which features are tested at what level? It is plain files. No
server, database or login.

## See it first

From a checkout of this repository, build the demo: an invented birdhouse shop
whose feed shows every state a panel can.

```bash
node scripts/demo-feed.mjs --out demo.site.json
node agents/skills/claude-code/barda/scripts/cli.mjs \
  --feed demo.site.json --out demo-site
npx --yes serve demo-site
```

A page opened straight from disk (`file://`) cannot load its script, so serve
the directory.

## Your own project in five minutes

1. **Write a run file.** Give the [ingest reporter](Ingest-Reporter.md) a
   `runFile`, `scopeId` and `scopeEnv`, then run your Playwright suite. For
   other tools, `canary.run/1` files can come from anything that follows the
   [contract](../specs/canary-run-contract.md).

2. **Say who you are**, with the same scope, in `canary-site.config.json`:

   ```json
   { "scope": { "id": "shop", "env": "ci" }, "suites": ["checkout-e2e"] }
   ```

3. **Compose the feed, then build the page:**

   ```bash
   canary skills run canary-starling -- \
     --config canary-site.config.json --out site.json test-results/run.json
   canary skills run canary-barda -- --feed site.json --out site-out
   ```

The last panel, _Not measured, or only partly_, lists what is still missing and
how to add it. Nothing on it is required.

## Worth adding next

| Add                                     | What you get                                 |
| --------------------------------------- | -------------------------------------------- |
| `suites` in the config                  | A suite that never reports is noticed        |
| A `level` per suite, and a `featureMap` | The feature table                            |
| `description` annotations               | Plain words beside each failed or flaky test |
| A `ran-against` label on each run       | Whether a result is live, faked or mocked    |
| `tagGroups`                             | Tests grouped by promotion, release or case  |
| The katana ledger, with `--ledger`      | Skipped tests, and the ones past their date  |
| `canary ci-ready --json`, `--ci-ready`  | Quality measures                             |
| `notApplicable`, with a reason          | An item marked as one you do not need        |

The keys are described in the `canary-starling` skill.

## What a result ran against

Suites says what each run ran against: a live system (`live`), a fake backend
(`fake-backend`) or mocks (`mocked`). A run nobody labelled reads unknown. When
its tests differ, every label is listed. An older run has no test list in the
feed, so it shows only its weakest label. The site prints what the team said and
doesn't check it.
[`canary coverage-map`](../guides/coverage-map.md#what-a-result-ran-against) has
the ways to set a label, and it does check `live` ones.

## Several projects in one build

`--sites` builds a front page with a colored band per project, the reporting
standard side by side, and one complete site in a directory per project:

```json
[
  { "slug": "shop", "title": "Shop", "feed": "shop.site.json" },
  { "slug": "demo", "title": "Demo shop", "feed": "demo.site.json" }
]
```

```bash
canary skills run canary-barda -- --sites sites.json --out site-out
```

Feed paths are relative to the list. One invalid feed builds nothing, and the
error names it. The sites share no data, but anyone who can open the front page
can open all of them: do not put two clients in one build.

If the reports sit inside a larger site, `--home /` makes the logo on every page
a link to that site's home page. It also takes a full `https://` address.

## Reviewing manual test cases

`--case-review` adds a "Review cases" page to the build:

```bash
canary skills run canary-barda -- --feed site.json --out site-out --case-review
```

Someone writes a manual case, or opens a CSV file exported from a test case
tool, and sees what would stop a tester from running it: no steps, a last step
that does not say what should happen, a vague result such as "works as
expected", or the same case twice. The page shows its guess at the file's
columns and layout, with the first three cases as read, and either can be
changed. Notes are advice: nothing is blocked and there is no score.

The cases never leave the computer. The page sends nothing, saves nothing and
uses no cookies. Written cases can be downloaded as a CSV file, and the page
asks before closing while some have not been. How to use it is in
[For Manual Testers](For-Manual-Testers.md#reviewing-your-cases).

## Canary's own site

None of canary's own suites is labelled `live`. The three unit suites are
`mocked`. The browser suite is `fake-backend`: it runs the real skills in a real
browser, against a small shop its tests start themselves. The labels are in
[`site-record.mjs`](../../scripts/site-record.mjs).

[`site-deploy.yml`](../../.github/workflows/site-deploy.yml) builds canary's
results and the demo every day and publishes them. It also runs on demand, and
never on a pull request. A run on demand shows the last recorded results; tick
`run_suites` to run the tests again first. After each deploy it opens the public
site and checks its [critical journeys](../../site/README.md#critical-journeys).
One deploy holds the whole site, because each deploy replaces the last:

| Address                                  | Shows                                     |
| ---------------------------------------- | ----------------------------------------- |
| `meet-canary.vercel.app/`                | The [product site](../../site/README.md)  |
| `meet-canary.vercel.app/reports/`        | The demo                                  |
| `meet-canary.vercel.app/reports/canary/` | Canary's own results                      |
| `canary-reports.vercel.app/`             | Redirects to the same page in `/reports/` |
| `canary-is-testing.vercel.app/`          | A preview of the `dev` branch             |

A push to `dev` publishes the whole site as a preview at
`canary-is-testing.vercel.app` and runs the same journeys there. It shows main's
last recorded results and records none, so the history stays main's. Production
moves only from `main`.

Canary's own results are public, but nothing links to them. Their entry in
[`sites.json`](../../.github/site/sites.json) has `"unlisted": true`, which
keeps them off the front page of `/reports/` and asks search engines to skip
them. The demo is the report we show people. The logo on every report page links
back to the product site.

An edit to the product site goes live with the next deploy, and a failed reports
build holds it back too.

The site counts visits with Vercel Web Analytics, which sets no cookies. The
product site loads it from `site/src/components/Analytics.astro`. The deploy adds
it to the report pages with `scripts/site-analytics.mjs`, so barda's own output
stays free of it. The review page never loads it: nothing written there leaves
the browser. Visits only count once Web Analytics is turned on in the Vercel
project; until then Vercel answers 404 for the script.

Three settings turn it on: the repository secrets `VERCEL_TOKEN`,
`VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`. Without them it builds the site, keeps
it as the `qa-site` artifact, says NOT DEPLOYED and fails.

A failing suite is published as failing. A feed with no runs is not published,
and neither is a site that the leak check did not pass.

To copy the pattern:
[`node-junit-reporter.mjs`](../../scripts/node-junit-reporter.mjs) gives a
`node --test` suite the file names a feed needs, and
[`site-leak-check.mjs`](../../scripts/site-leak-check.mjs) is the check before
publishing.

## What the page will not do

- **Give a score.** It lists reasons (ADR 0036).
- **Call old results current.** A suite with no run in seven days is dark, and
  its results are left out of the counts and named.
- **Show an empty panel.** It says what is missing instead.
- **Hide that data is invented.** A feed with `sample: true` puts a banner on
  its page and a label on its band.

Everything in the feed is readable by anyone who can open the page: test titles,
file paths, error messages and descriptions. The reporter redacts known secret
patterns, which is not a guarantee. Read a feed before you publish it.

## Where the code is

- The demo: [`demo-feed.mjs`](../../scripts/demo-feed.mjs) and
  [`demo-shop.mjs`](../../scripts/lib/demo-shop.mjs).
- The builder:
  [`sites.mjs`](../../agents/skills/claude-code/barda/scripts/sites.mjs),
  [`build.mjs`](../../agents/skills/claude-code/barda/scripts/build.mjs) and
  [`page.mjs`](../../agents/skills/claude-code/barda/scripts/page.mjs).
- Did the tests pass?
  [`verdict.js`](../../agents/skills/lib/site-kit/verdict.js). Does a suite's
  latest run count? [`suites.js`](../../agents/skills/lib/site-kit/suites.js).
  What needs a person?
  [`attention.js`](../../agents/skills/lib/site-kit/attention.js). What does a
  project report? [`standard.js`](../../agents/skills/lib/site-kit/standard.js).
- Counting tests into a cell:
  [`tally.js`](../../agents/skills/lib/site-kit/tally.js). Ten rows at a time:
  [`lists.js`](../../agents/skills/lib/site-kit/lists.js).
- The front page: [`picker.js`](../../agents/skills/lib/site-kit/picker.js) and
  [`site-card.js`](../../agents/skills/lib/site-kit/site-card.js).
- The base every panel extends:
  [`panel.js`](../../agents/skills/lib/site-kit/panel.js).
