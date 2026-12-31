// jobs -- what one canary-barda run builds: one feed, or a list of sites
// (#1151). Reading and validating happen here, before anything is written.

import { buildSite, buildSites } from './build.mjs';
import { readFeed } from './feed.mjs';
import { panelsFor, REVIEW_SLUG } from './page.mjs';
import { readSites } from './sites.mjs';

const reviewed = (caseReview) => (caseReview ? ', a review page' : '');

/** One feed as a job: what to write, and what to say about it. */
function feedJob({ feed, title, caseReview = false, home }) {
  const { doc, errors } = readFeed(feed);
  if (!doc) return { errors };
  return {
    errors,
    write: (out) =>
      buildSite(doc, out, { title: title ?? 'QA site', caseReview, home }),
    empty: doc.runs.length === 0 ? ['a feed'] : [],
    built: `${panelsFor(doc).length} panels, ${doc.runs.length} run(s)${reviewed(caseReview)}`,
  };
}

/** A list of sites as a job; `empty` names each site with no runs. */
function sitesJob({ sites: file, title, caseReview = false, home }) {
  // The slug is kept only when the page is built (criterion 18).
  const reserved = caseReview ? { [REVIEW_SLUG]: 'the review page' } : {};
  const { sites, index, errors } = readSites(file, { reserved });
  if (!sites) return { errors };
  const named = (list) => list.map((s) => s.slug).join(', ');
  const full = sites.filter((s) => s.doc.runs.length);
  return {
    errors,
    write: (out) =>
      buildSites({ sites, index }, out, {
        title: title ?? 'QA sites',
        caseReview,
        home,
      }),
    empty: sites.filter((s) => !s.doc.runs.length).map((s) => s.slug),
    built: `${sites.length} site(s): ${named(sites)}${reviewed(caseReview)}`,
    others: full.length ? ` Also built, with runs: ${named(full)}.` : '',
  };
}

/** The job for the parsed flags; without `write`, its `errors` say why not. */
export const jobFor = (args) => (args.sites ? sitesJob(args) : feedJob(args));
