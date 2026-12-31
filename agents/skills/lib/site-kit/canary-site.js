// canary-site -- registers the QA site panels and loads the feed (#1151
// phase 3). The kit's one entry point.
//
// A page opts in with <meta name="canary-feed" content="site.json">; every
// canary-* panel on it then gets the parsed feed. A failed fetch, or a feed
// of another contract or major (D3), is refused on every panel with the
// reason: a panel never renders "all clear" over a feed it could not read.
// The kit does not re-validate the feed; canary-barda refuses an invalid one
// before it is ever published.

import { Attention } from './panels/attention.js';
import { FeatureMatrix } from './panels/feature-matrix.js';
import { FlakySkipped } from './panels/flaky-skipped.js';
import { Pillars } from './panels/pillars.js';
import { Reporting } from './panels/reporting.js';
import { Suites } from './panels/suites.js';
import { TagGroups } from './panels/tag-groups.js';
import { Verdict } from './panels/verdict.js';
import { pageFeed } from './panel.js';

/** @import { SiteFeed } from '../contracts/records.d.mts' */
/** @import { FetchJson } from '../site-kit.types.d.mts' */

const CONTRACT = 'canary.site/1';

/** Every panel, by tag. Tests read this, so a new panel is covered at once. */
export const PANELS = {
  'canary-verdict': Verdict,
  'canary-attention': Attention,
  'canary-suites': Suites,
  'canary-feature-matrix': FeatureMatrix,
  'canary-tag-groups': TagGroups,
  'canary-flaky-skipped': FlakySkipped,
  'canary-pillars': Pillars,
  'canary-reporting': Reporting,
};

export function define(registry = customElements) {
  for (const [tag, cls] of Object.entries(PANELS))
    if (!registry.get(tag)) registry.define(tag, cls);
}

/**
 * @param {string} url
 * @param {FetchJson} fetchImpl
 * @returns {Promise<SiteFeed>}
 */
async function read(url, fetchImpl) {
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const doc = /** @type {{ contract?: unknown } | null} */ (await res.json());
  if (doc?.contract !== CONTRACT)
    throw new Error(
      `${url} is ${JSON.stringify(doc?.contract ?? null)}, not ${CONTRACT}`,
    );
  // The contract string is all that is checked here: canary-barda validated the
  // feed before it was published.
  return /** @type {SiteFeed} */ (doc);
}

/**
 * Loads the page's declared feed into every panel; resolves either way.
 * @param {ParentNode} [root]
 * @param {FetchJson} [fetchImpl]
 */
export async function loadFeed(root = document, fetchImpl = globalThis.fetch) {
  const url = root
    .querySelector('meta[name="canary-feed"]')
    ?.getAttribute('content');
  if (!url) return;
  try {
    pageFeed.doc = await read(url, fetchImpl);
    pageFeed.problem = null;
  } catch (exc) {
    pageFeed.doc = null;
    pageFeed.problem = `The feed could not be loaded: ${/** @type {Error} */ (exc).message}`;
  }
  // Each panel contains its own render errors (panel.js), so one panel that
  // cannot render a field never blanks the others.
  for (const p of /** @type {NodeListOf<import('./panel.js').CanaryPanel>} */ (
    root.querySelectorAll(Object.keys(PANELS).join(','))
  ))
    if (pageFeed.doc) p.feed = pageFeed.doc;
    else p.refuse(pageFeed.problem);
}

define();
loadFeed();
