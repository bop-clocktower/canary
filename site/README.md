# Product site

The site at [meet-canary.vercel.app](https://meet-canary.vercel.app/): the home
page, Features, Guides, Docs and Examples. Built with Astro and Starlight.

```bash
npm ci --prefix site
npm run dev --prefix site
```

The guides and docs are the Markdown files under [`docs/`](../docs/). Edit
those, not the copies in `src/content/docs/`, which every build writes again and
git ignores. To publish another file, add it to
[`scripts/pages.mjs`](scripts/pages.mjs). A link to a file that isn't published
goes to GitHub.

`npm run build --prefix site` fails on a link to a page, file or heading that
doesn't exist. [`site-build.yml`](../.github/workflows/site-build.yml) runs it
on a PR, and [`site-deploy.yml`](../.github/workflows/site-deploy.yml) publishes
the site every day. See [QA site](../docs/wiki/QA-Site.md) for the reports
beside it.
