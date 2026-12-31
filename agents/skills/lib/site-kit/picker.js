// picker -- the front page of a build with several sites (#1151, S9).
//
// Reads sites.json, which canary-barda writes: per site its slug, title, a
// trimmed feed (each suite's latest run, with only the tests its verdict reads)
// and its reporting standard, worked out at build time. The cards judge that feed with the same
// rules as the panels, against the reader's clock, so a site that stopped
// reporting turns dark here too. No score (ADR 0036).

import { CanaryPanel, el } from './panel.js';
import { table } from './lists.js';
import { STATE_TEXT } from './standard.js';
import { cardFacts } from './site-card.js';

/** @import { FetchJson, Finding, SiteEntry, SitesIndex } from '../site-kit.types.d.mts' */

const CONTRACT = 'canary.sites/1';

/**
 * One site: the same verdict its own page opens with, and what it left out.
 * @param {SiteEntry} site
 * @param {number} now
 */
function card(site, now) {
  const { tone, title, lines, missing } = cardFacts(site, now);
  return el(
    'li',
    { 'data-site': site.slug, 'data-tone': tone, class: 'band' },
    el(
      'h3',
      { class: 'project' },
      site.title + (site.sample ? ' (sample data)' : ''),
    ),
    el('p', { class: 'title' }, title),
    ...lines.map((line) => el('p', {}, line)),
    missing.length ? el('p', {}, `Not measured: ${missing.join('; ')}.`) : null,
    el(
      'a',
      {
        href: `${site.slug}/`,
        'aria-label': `See the report for ${site.title}`,
      },
      'See the report',
    ),
  );
}

export class Sites extends CanaryPanel {
  get heading() {
    return 'Sites';
  }

  /** @param {SitesIndex} doc */
  build({ sites }) {
    const now = this.now();
    return {
      nodes: [el('ul', { class: 'bands' }, ...sites.map((s) => card(s, now)))],
      abstentions: sites.length ? [] : ['No sites were built.'],
    };
  }
}

/** The reporting standard, one row per item and one column per site. */
export class Standards extends CanaryPanel {
  get heading() {
    return 'What each project reports';
  }

  /** @param {SitesIndex} doc */
  build({ sites }) {
    const cell = (/** @type {Finding} */ { state, detail, why }) =>
      el(
        'td',
        { 'data-cell': state },
        el('span', { class: 'state', 'data-state': state }, STATE_TEXT[state]),
        detail ? el('div', { class: 'muted num' }, detail) : null,
        // Without it, "Partly reported 25 of 25 tests" reads as a mistake.
        state === 'partly-reported' && why
          ? el('div', { class: 'muted' }, why)
          : null,
      );
    const rows = (sites[0]?.standard ?? []).map(({ item, label }, i) =>
      el(
        'tr',
        { 'data-item': item },
        el('th', { scope: 'row' }, label),
        ...sites.map((s) => cell(s.standard[i])),
      ),
    );
    const head = ['Item', ...sites.map((s) => s.title)];
    const node = table(this.heading, head, rows);
    // Equal columns, each wide enough to read; past that the table scrolls.
    /** @type {HTMLTableElement} */ (
      node.querySelector('table')
    ).style.minWidth = `${head.length * 11}rem`;
    return {
      nodes: rows.length ? [node] : [],
      abstentions: rows.length ? [] : ['No sites were built.'],
    };
  }
}

const ELEMENTS = { 'canary-sites': Sites, 'canary-standards': Standards };

/**
 * Loads sites.json into both elements; a failure is said on each.
 * @param {ParentNode} [root]
 * @param {FetchJson} [fetchImpl]
 */
export async function loadSites(root = document, fetchImpl = globalThis.fetch) {
  const url = root
    .querySelector('meta[name="canary-sites"]')
    ?.getAttribute('content');
  if (!url) return;
  const panels = /** @type {NodeListOf<CanaryPanel>} */ (
    root.querySelectorAll(Object.keys(ELEMENTS).join(','))
  );
  try {
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const doc = /** @type {{ contract?: unknown } | null} */ (await res.json());
    if (doc?.contract !== CONTRACT) throw new Error(`not ${CONTRACT}`);
    for (const p of panels) p.feed = doc;
  } catch (exc) {
    for (const p of panels)
      p.refuse(
        `${url} could not be loaded: ${/** @type {Error} */ (exc).message}`,
      );
  }
}

for (const [tag, cls] of Object.entries(ELEMENTS))
  if (!customElements.get(tag)) customElements.define(tag, cls);
loadSites();
