# Product site

The site at [meet-canary.vercel.app](https://meet-canary.vercel.app/): the home
page, Features, Guides, Docs and Examples. Built with Astro and Starlight.

```bash
npm ci --prefix site
npm run dev --prefix site
```

Features, Guides, Docs and Examples are the Markdown files under
[`docs/`](../docs/). Edit those, not the copies in `src/content/docs/`, which
every build writes again and git ignores. To publish another file, add it to
[`scripts/pages.mjs`](scripts/pages.mjs), or to
[`scripts/feature-pages.mjs`](scripts/feature-pages.mjs) for Features and
Examples. The sidebar comes from there too. A link to a file that isn't
published goes to GitHub.

Command output on a page is copied from a real run. Leave lines out if you need
to, but don't reword them. An example says what the app was, what was wrong, how
Canary helped and how it ended, and links to the pull request.

`npm run build --prefix site` fails on a link to a page, file or heading that
doesn't exist. [`site-build.yml`](../.github/workflows/site-build.yml) runs it
on every PR and has to pass before a merge, and
[`site-deploy.yml`](../.github/workflows/site-deploy.yml) publishes the site
every day. See [QA site](../docs/wiki/QA-Site.md) for the reports beside it.

## Critical journeys

[`e2e/`](e2e/) opens the site in a real browser: the home page, a guide and the
demo report. [`canary verify`](../docs/guides/verify.md) runs them on PRs that
change the site, and on the public site after each deploy. The journeys are in
[`.canary/coverage.json`](../.canary/coverage.json).

To run them here, install Chromium once, build, then verify. They open the last
build, so build again after a change:

```bash
npm ci --prefix ts && npm run build --prefix ts
site/node_modules/.bin/playwright install chromium
npm run build --prefix site && npm run demo-report --prefix site
node ts/bin/canary.js verify
```

Set `SITE_URL=https://meet-canary.vercel.app` on the last line to open the
public site instead.
