// sites -- the --sites list: read, checked, and summed up for the picker
// (#1151, S9). Every feed is validated before anything is written, so one bad
// feed builds nothing, and the error names it.

import path from 'node:path';

import { hasResults, trimFeed } from '../../../lib/site-kit/site-card.js';
import { standardItems } from '../../../lib/site-kit/standard.js';
import { readFeed, readJson } from './feed.mjs';

const SLUG = /^[a-z0-9-]+$/;
const isText = (v) => typeof v === 'string' && v.trim() !== '';

/**
 * Why one slug cannot be used, or null. `reserved` maps each slug this build
 * writes a page at, beyond kit/, to what takes it: case-review only when the
 * review page is built, so a build without it keeps that slug usable.
 */
function slugProblem(slug, seen, reserved) {
  if (!isText(slug) || !SLUG.test(slug))
    return 'slug must be lowercase letters, digits and hyphens';
  if (slug === 'kit') return 'slug "kit" is taken by the site kit';
  if (Object.hasOwn(reserved, slug))
    return `slug "${slug}" is taken by ${reserved[slug]}`;
  if (seen.has(slug)) return `slug "${slug}" is used twice`;
  return null;
}

/** Why one entry cannot be built, or null. */
function entryProblem(entry, seen, reserved) {
  const { slug, title, feed, unlisted = false } = entry ?? {};
  const problem = slugProblem(slug, seen, reserved);
  if (problem) return problem;
  if (!isText(title)) return 'title is missing';
  if (!isText(feed)) return 'feed is missing';
  if (typeof unlisted !== 'boolean') return 'unlisted must be true or false';
  return null;
}

function readList(file) {
  const { value: list, error } = readJson(file);
  if (error) return { list: null, error };
  if (!Array.isArray(list) || list.length === 0)
    return { list: null, error: `${file} must be a list of at least one site` };
  if (list.every((entry) => entry?.unlisted === true))
    return { list: null, error: `${file} has only unlisted sites` };
  return { list, error: null };
}

/**
 * {sites, index, errors}: every site as `{slug, title, doc, unlisted}` with
 * the picker's own document, or every problem found. An unlisted site is built
 * at its address, and the picker does not name it.
 * A feed path is relative to the list's own directory.
 */
export function readSites(file, { reserved = {} } = {}) {
  const { list, error } = readList(file);
  if (error) return { sites: null, errors: [error] };
  const seen = new Set();
  const sites = [];
  const errors = [];
  list.forEach((entry, i) => {
    const problem = entryProblem(entry, seen, reserved);
    if (problem) return errors.push(`site ${i + 1}: ${problem}`);
    seen.add(entry.slug);
    const at = path.resolve(path.dirname(file), entry.feed);
    const { doc, errors: found } = readFeed(at);
    for (const e of found) errors.push(`${entry.slug} (${entry.feed}): ${e}`);
    const { slug, title, unlisted = false } = entry;
    return sites.push({ slug, title, doc, unlisted });
  });
  return errors.length
    ? { sites: null, errors }
    : { sites, index: sitesDoc(sites.filter((s) => !s.unlisted)), errors };
}

/** What the picker reads: trimmed feeds, and the panel's own standard items. */
const sitesDoc = (sites) => ({
  contract: 'canary.sites/1',
  sites: sites.map(({ slug, title, doc }) => ({
    slug,
    title,
    sample: doc.sample === true,
    latest: trimFeed(doc),
    has_results: hasResults(doc),
    standard: standardItems(doc),
  })),
});
