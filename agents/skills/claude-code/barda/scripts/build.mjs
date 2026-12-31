// build -- a validated canary.site/1 feed into a static site directory
// (#1151 phase 3b).
//
// The feed is validated before anything is written: an invalid feed builds
// nothing (spec criterion 21). The kit is copied verbatim from lib/site-kit/,
// which ships beside this skill in the npm package. The out dir must be new or
// empty -- barda never deletes or overwrites a file it did not write.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  page,
  pickerPage,
  REVIEW_SLUG,
  reviewLink,
  reviewPage,
} from './page.mjs';

const KIT_DIR = fileURLToPath(
  new URL('../../../lib/site-kit/', import.meta.url),
);

/** `p` with symlinks resolved, though its tail may not exist yet. */
function realish(p) {
  const abs = path.resolve(p);
  if (fs.existsSync(abs)) return fs.realpathSync(abs);
  const parent = path.dirname(abs);
  return parent === abs ? abs : path.join(realish(parent), path.basename(abs));
}

/** Why `out` cannot be built into, or null. */
export function outProblem(out) {
  // cpSync cannot copy a tree into itself: it recurses to ENAMETOOLONG and
  // leaves the wreckage in the kit source (review F2).
  const kit = fs.realpathSync(KIT_DIR);
  if (realish(out).startsWith(kit + path.sep))
    return `${out} is inside the site kit (${kit}); build somewhere else`;
  if (!fs.existsSync(out)) return null;
  if (!fs.statSync(out).isDirectory()) return `${out} is not a directory`;
  if (fs.readdirSync(out).length > 0)
    return `${out} is not empty; build into a new or empty directory`;
  return null;
}

const countFiles = (dir) =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile()).length;

/** What writeDir puts in a directory, and writeReview beside it. */
const pageFiles = (dataName, caseReview) => [
  'index.html',
  'kit',
  dataName,
  ...(caseReview ? [REVIEW_SLUG] : []),
];

/** case-review/index.html; it uses the kit already at out/kit/ (#1884). */
function writeReview(out, home) {
  fs.mkdirSync(path.join(out, REVIEW_SLUG));
  const file = path.join(out, REVIEW_SLUG, 'index.html');
  fs.writeFileSync(file, reviewPage({ home }));
}

/** The link to the review page from `up` above a page, or none. */
const linkFrom = (caseReview, up) => (caseReview ? reviewLink(up) : '');

/** One page: index.html, its data file and its own copy of the kit. */
function writeDir(dir, dataName, data, html) {
  fs.mkdirSync(dir, { recursive: true });
  fs.cpSync(KIT_DIR, path.join(dir, 'kit'), { recursive: true });
  fs.writeFileSync(path.join(dir, dataName), JSON.stringify(data) + '\n');
  fs.writeFileSync(path.join(dir, 'index.html'), html);
}

const writeSite = (doc, dir, options) =>
  writeDir(dir, 'site.json', doc, page({ doc, ...options }));

/**
 * Runs `write`; on failure removes `names` from `out`, or the whole of an
 * `out` it made. Only those names: another program may share an `out` that was
 * empty when the build began.
 */
function build(out, names, write) {
  const existed = fs.existsSync(out);
  try {
    write();
  } catch (exc) {
    const ours = existed ? names.map((f) => path.join(out, f)) : [out];
    for (const p of ours) fs.rmSync(p, { recursive: true, force: true });
    throw exc;
  }
  return countFiles(out);
}

/**
 * Writes index.html, site.json and kit/ into `out`, and case-review/ when
 * asked; returns the file count. On failure it removes what it wrote before
 * rethrowing, so a retry is not refused over barda's own half-built output
 * (review S1).
 */
export const buildSite = (doc, out, { title, caseReview = false, home = '' }) =>
  build(out, pageFiles('site.json', caseReview), () => {
    writeSite(doc, out, { title, home, review: linkFrom(caseReview, '') });
    if (caseReview) writeReview(out, home);
  });

/**
 * Writes the picker, sites.json and one complete site per entry of `sites`
 * (readSites) into `out`, and one review page at the top when asked; returns
 * the file count. Cleans up like buildSite.
 */
export const buildSites = (
  { sites, index },
  out,
  { title, caseReview = false, home = '' },
) =>
  build(
    out,
    [...pageFiles('sites.json', caseReview), ...sites.map((s) => s.slug)],
    () => {
      const review = linkFrom(caseReview, '');
      writeDir(out, 'sites.json', index, pickerPage({ title, review, home }));
      for (const { slug, title: name, doc, unlisted = false } of sites)
        writeSite(doc, path.join(out, slug), {
          title: name,
          inPicker: !unlisted,
          unlisted,
          home,
          review: linkFrom(caseReview, '../'),
        });
      if (caseReview) writeReview(out, home);
    },
  );
