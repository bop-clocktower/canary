# QA Site

A static site that answers two questions about a project's tests: what should I
worry about, and which features are tested at what level? It is plain files. No
server, database or login.

## See it first

From a checkout of this repository, build the demo: an invented birdhouse shop
whose feed shows every state a panel can.

```bash
node scripts/demo-feed.mjs --out demo.site.json
node agents/skills/claude-code/canary-barda/scripts/cli.mjs \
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

The last panel, _What this project reports_, lists what is still missing and how
to add it. Nothing on it is required.

## Worth adding next

| Add                                     | What you get                                 |
| --------------------------------------- | -------------------------------------------- |
| `suites` in the config                  | A suite that never reports is noticed        |
| A `level` per suite, and a `featureMap` | The feature table                            |
| `description` annotations               | Plain words beside each failed or flaky test |
| `tagGroups`                             | Tests grouped by promotion, release or case  |
| The katana ledger, with `--ledger`      | Skipped tests, and the ones past their date  |
| `canary ci-ready --json`, `--ci-ready`  | Quality measures                             |
| `notApplicable`, with a reason          | An item marked as one you do not need        |

The keys are described in the `canary-starling` skill.

## Several projects in one build

`--sites` builds a front page with a card per project, the reporting standard
side by side, and one complete site in a directory per project:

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

## What the page will not do

- **Give a score.** It lists reasons (ADR 0036).
- **Call old results current.** A suite with no run in seven days is dark, and
  its results are left out of the counts and named.
- **Show an empty panel.** It says what is missing instead.
- **Hide that data is invented.** A feed with `sample: true` puts a banner on
  its page and a label on its card.

Everything in the feed is readable by anyone who can open the page: test titles,
file paths, error messages and descriptions. The reporter redacts known secret
patterns, which is not a guarantee. Read a feed before you publish it.

## Where the code is

- `scripts/demo-feed.mjs` and `scripts/lib/demo-shop.mjs`: the demo.
- `agents/skills/claude-code/canary-barda/scripts/cli.mjs`,
  `agents/skills/claude-code/canary-barda/scripts/sites.mjs`,
  `agents/skills/claude-code/canary-barda/scripts/build.mjs` and
  `agents/skills/claude-code/canary-barda/scripts/page.mjs`: the builder.
- `agents/skills/lib/site-kit/suites.js`: whether a suite's latest run counts.
- `agents/skills/lib/site-kit/attention.js`: what needs a person.
- `agents/skills/lib/site-kit/standard.js`: the reporting standard.
- `agents/skills/lib/site-kit/tally.js`: counting tests into a cell.
- `agents/skills/lib/site-kit/lists.js`: the ten-row limit.
- `agents/skills/lib/site-kit/picker.js` and
  `agents/skills/lib/site-kit/site-card.js`: the front page.
- `agents/skills/lib/site-kit/panels/attention.js`,
  `agents/skills/lib/site-kit/panels/feature-matrix.js` and
  `agents/skills/lib/site-kit/panels/tag-groups.js`: three of the panels.
