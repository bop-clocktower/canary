/**
 * Fails when a built page links to a page, file or heading that is not there,
 * or does not load the script that counts visits.
 *
 *   node check-links.mjs <dist>
 *
 * The QA reports are built separately and added at deploy time, so those
 * addresses are not in <dist>. The demo report is the only one we link to.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ANALYTICS = '/_vercel/insights/script.js';
const ADDED_LATER = new Set(['/reports/demo/', ANALYTICS]);
const ORIGIN = 'https://meet-canary.vercel.app';

const root = process.argv[2];
if (!root || !existsSync(root)) {
  console.error('usage: node check-links.mjs <dist>');
  process.exit(2);
}

const files = readdirSync(root, { recursive: true }).filter((f) =>
  f.endsWith('.html'),
);
const pages = new Map(
  files.map((f) => [
    `/${f
      .split(sep)
      .join('/')
      .replace(/(^|\/)index\.html$/, '$1')}`,
    readFileSync(join(root, f), 'utf8'),
  ]),
);
// One pass, so text that spells out an entity is not decoded twice.
const decode = (s) => s.replace(/&(?:amp|#38);/g, '&');
const idsOf = new Map(
  [...pages].map(([url, html]) => [
    url,
    new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => decode(m[1]))),
  ]),
);

const problems = [];
let checked = 0;
for (const [url, html] of pages) {
  if (!html.includes(`src="${ANALYTICS}"`))
    problems.push(`${url}: does not load ${ANALYTICS}`);
  for (const [, raw] of html.matchAll(/\s(?:href|src)="([^"]*)"/g)) {
    const target = new URL(decode(raw), ORIGIN + url);
    if (target.origin !== ORIGIN) continue;
    checked += 1;
    const path = decodeURI(target.pathname);
    if (ADDED_LATER.has(path)) continue;
    const isFile = statSync(join(root, path), {
      throwIfNoEntry: false,
    })?.isFile();
    if (!pages.has(path) && !isFile) {
      problems.push(`${url}: ${raw} is not on the site`);
      continue;
    }
    const anchor = decodeURIComponent(target.hash.slice(1));
    if (anchor && pages.has(path) && !idsOf.get(path).has(anchor))
      problems.push(`${url}: ${raw} has no such heading`);
  }
}

if (checked === 0) problems.push(`no links found in ${relative('.', root)}`);
if (problems.length) {
  console.error(`check-links: ${problems.length} broken`);
  console.error([...new Set(problems)].join('\n'));
  process.exit(1);
}
console.log(`check-links: ${checked} links on ${pages.size} pages`);
