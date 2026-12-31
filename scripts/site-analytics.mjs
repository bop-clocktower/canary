#!/usr/bin/env node
// Adds Vercel Web Analytics to the report pages of the deployed site.
//
//   node scripts/site-analytics.mjs <reports dir>
//
// Barda stays host-neutral: other people run it, and off Vercel the script
// would 404. So the deploy adds it here, to our build only. The product site
// gets it from site/src/components/Analytics.astro. The review page is skipped
// because it promises that nothing a person writes leaves the browser.
//
// Exit 0 tagged, 1 a page has no </head>, 2 usage, 3 no pages to tag.

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const TAG = '<script defer src="/_vercel/insights/script.js"></script>';
const SKIP = 'case-review';

const dir = process.argv[2];
if (!dir || !existsSync(dir)) {
  console.error('usage: site-analytics.mjs <reports dir>');
  process.exit(2);
}

const pages = readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile() && e.name.endsWith('.html'))
  .map((e) => relative(dir, join(e.parentPath, e.name)))
  .filter((rel) => rel.split(sep)[0] !== SKIP);

if (pages.length === 0) {
  console.error(`site-analytics: no pages to tag under ${dir}`);
  process.exit(3);
}

const headless = [];
for (const rel of pages) {
  const file = join(dir, rel);
  const html = readFileSync(file, 'utf8');
  if (html.includes(TAG)) continue;
  const at = html.indexOf('</head>');
  if (at === -1) {
    headless.push(rel);
    continue;
  }
  // Match the indent of </head> so the tag sits inside the head block.
  const indent = html.slice(html.lastIndexOf('\n', at) + 1, at);
  writeFileSync(file, `${html.slice(0, at)}${TAG}\n${indent}${html.slice(at)}`);
}

if (headless.length > 0) {
  console.error(`site-analytics: no </head> in ${headless.join(', ')}`);
  process.exit(1);
}
console.log(`site-analytics: Web Analytics on ${pages.length} pages`);
