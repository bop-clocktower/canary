// <canary-attention> -- the first question a QA page is opened for: what
// should I worry about? (#1151, S6). The rules are attention.js; this draws
// them, and says what was measured when there is nothing to list.

import { CanaryPanel, el } from '../panel.js';
import { attentionOf } from '../attention.js';
import { limited, rowsList } from '../lists.js';
import { count } from '../words.js';

/** @import { SiteFeed } from '../../contracts/records.d.mts' */
/** @import { AttentionItem } from '../../site-kit.types.d.mts' */

/** What kind of trouble, in a word; the text beside it says which. */
const KIND = /** @type {Record<string, string>} */ ({
  failed: 'Failed',
  critical: 'Critical',
  'never-reported': 'Never ran',
  dark: 'Stopped',
  partial: 'Unfinished',
  expired: 'Overdue',
  degraded: 'Degraded',
  flaky: 'Flaky',
});

/**
 * Where an item leads: its CI run, else its panel when that is on the page.
 * @param {AttentionItem} item
 * @param {Document} page
 */
function href({ url, panel }, page) {
  // The feed is data from elsewhere: only a web address becomes a link.
  if (url && /^https?:\/\//i.test(url)) return url;
  const id = page.querySelector(panel)?.id;
  return id ? `#${id}` : null;
}

/**
 * @param {AttentionItem} item
 * @param {Document} page
 */
function itemNode(item, page) {
  const to = href(item, page);
  return el(
    'li',
    { 'data-kind': item.kind, 'data-state': item.state, class: 'flag' },
    el('span', { class: 'state' }, KIND[item.kind]),
    ' ',
    el('span', {}, to ? el('a', { href: to }, item.text) : item.text),
  );
}

export class Attention extends CanaryPanel {
  get heading() {
    return 'Needs attention';
  }

  /** @param {SiteFeed} doc */
  build(doc) {
    const { items, measured, notes } = attentionOf(doc, this.now());
    const page = this.ownerDocument;
    const clear = `Nothing needs attention in the ${count(measured, 'suite')} measured.`;
    const nodes = items.length
      ? limited(
          items.map((i) => itemNode(i, page)),
          'items',
          rowsList,
        )
      : measured
        ? [el('p', { class: 'note' }, clear)]
        : [];
    return { nodes, abstentions: notes };
  }
}
